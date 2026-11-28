/**
 * Cached, budget-guarded LLM client for the case-factory spike (#128).
 *
 * Principle: code decides, the LLM drafts, everything is cached. The cache key is
 * sha256(promptVersion, model, messages, JSON schema, params); responses are stored as JSON in `cache/<key>.json`
 * (committed), so replay runs are byte-identical and free. Modes: `replay` (default; a miss is an error) and `live`
 * (calls OpenAI Structured Outputs, strict json_schema, writes the cache, logs usage, enforces `--max-usd`).
 *
 * Docs verified for openai 6.49.0: `node_modules/openai/resources/chat/completions/completions.d.ts`
 * (`response_format`, `seed`), `resources/shared.d.ts` (`ResponseFormatJSONSchema.JSONSchema.strict`), and
 * https://developers.openai.com/api/docs/guides/structured-outputs (strict subset: all fields required,
 * `additionalProperties: false`, optional = union with null).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import OpenAI from "openai";
import { z } from "zod";
import { priceUsage, type UsageRecorder } from "@vip/shared";
import { modelParams } from "../../../packages/engine/src/llm/util.js";

/** Default pinned model (#128). */
export const DEFAULT_MODEL = "gpt-5.4-mini";

/** One chat message. */
export interface Msg {
  role: "system" | "user" | "assistant";
  content: string;
}

/** Sampling parameters that are part of the cache key. */
export interface LlmParams {
  temperature?: number;
  reasoning?: "none" | "minimal" | "low" | "medium" | "high";
  seed?: number;
  maxTokens?: number;
}

/** What a stage asks for. */
export interface LlmCall<T> {
  /** Stage name, for logs and the lock (not part of the key). */
  stage: string;
  /** Bump when the prompt text changes; part of the key. */
  promptVersion: string;
  messages: Msg[];
  schema: z.ZodType<T>;
  /** Strict-schema name (a-z, 0-9, _ and -). */
  schemaName: string;
  /** Overrides the client's model. */
  model?: string;
  /** Seed for the provider (deterministic sampling where supported). */
  seed?: number;
  maxTokens?: number;
  /** Reasoning effort override for reasoning-capable models (ignored for chat models); part of the cache key via the params. */
  reasoning?: LlmParams["reasoning"];
}

/** What is stored in `cache/failures/<key>.json`: a paid answer that did not parse. */
export interface FailureEntry {
  key: string;
  stage: string;
  promptVersion: string;
  model: string;
  params: LlmParams;
  usage: { inputTokens: number; cachedTokens: number; outputTokens: number };
  /** The raw model answer text. */
  raw: string;
}

/** What is stored in `cache/<key>.json`. */
export interface CacheEntry {
  key: string;
  stage: string;
  promptVersion: string;
  model: string;
  params: LlmParams;
  usage: { inputTokens: number; cachedTokens: number; outputTokens: number };
  /** Parsed model output (validated against the schema before it was stored). */
  output: unknown;
}

/** Result of a call. */
export interface LlmResult<T> {
  output: T;
  key: string;
  cached: boolean;
  usd: number;
}

/** Raw provider answer used by the live transport. */
export interface TransportResult {
  content: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
}

/** Request body handed to the transport. */
export interface TransportRequest {
  model: string;
  messages: Msg[];
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  params: LlmParams;
}

/** Live call seam; tests inject a fake, production uses {@link openAiTransport}. */
export type Transport = (req: TransportRequest) => Promise<TransportResult>;

/** Thrown in replay mode when a response is not cached. */
export class CacheMissError extends Error {
  constructor(readonly key: string, readonly stage: string) {
    super(`replay mode: no cached response for stage "${stage}" (key ${key}); re-run with --live (paid, needs approval)`);
    this.name = "CacheMissError";
  }
}

/** Thrown before a call that would push the spend over a cap (`process`: --max-usd, this run only; `total`: --max-usd-total over the ledger). */
export class BudgetExceededError extends Error {
  constructor(readonly spentUsd: number, readonly estimateUsd: number, readonly maxUsd: number, readonly scope: "process" | "total" = "process") {
    super(`${scope === "total" ? "--max-usd-total guard (ledger, all processes)" : "--max-usd guard (this process only)"}: spent $${spentUsd.toFixed(4)} + estimated $${estimateUsd.toFixed(4)} would exceed $${maxUsd.toFixed(2)}; aborting before the call`);
    this.name = "BudgetExceededError";
  }
}

/** Thrown when a paid response does not parse; the raw answer is kept in `cache/failures/<key>.json`, so it is never paid twice. */
export class ResponseParseError extends Error {
  constructor(readonly key: string, readonly stage: string, readonly detail: string) {
    super(`stage "${stage}": the model response (key ${key}) does not match the schema: ${detail}. The raw answer is stored in cache/failures/${key}.json and will not be paid for again; change the prompt/schema to try again.`);
    this.name = "ResponseParseError";
  }
}

/** Spend ledger shared by all processes (`--budget-ledger`). */
export interface SpendLedger {
  totalUsd: number;
  calls: { stage: string; model: string; key: string; usd: number }[];
}

/** Client options. */
export interface CachedLlmOptions {
  mode?: "replay" | "live";
  /** Cache folder (default `spikes/case-factory/cache`). */
  cacheDir?: string;
  model?: string;
  /** Spend cap in USD for THIS PROCESS only (live only); see `ledgerPath`/`maxUsdTotal` for a cap across processes. */
  maxUsd?: number;
  /** Spend ledger file; paid calls are added to it (read-modify-write) so spend accumulates across processes. */
  ledgerPath?: string;
  /** Cap in USD on the ledger total (all processes); needs `ledgerPath`. */
  maxUsdTotal?: number;
  /** Where usage goes (same format `npm run usage -- --collect` reads). */
  recorder?: UsageRecorder;
  /** Live transport (default OpenAI). */
  transport?: Transport;
}

/** The client. */
export interface CachedLlm {
  readonly mode: "replay" | "live";
  readonly model: string;
  /** Spend so far in this process (USD). */
  spentUsd(): number;
  /** Cache keys used so far, in call order (for the lock). */
  keys(): string[];
  call<T>(call: LlmCall<T>): Promise<LlmResult<T>>;
}

/**
 * Canonical JSON: object keys sorted recursively, so equal values hash equally.
 * @param v Any JSON value.
 * @returns Stable string.
 */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * Check that a JSON schema fits OpenAI strict mode (every object lists all its properties as required and forbids
 * extra ones). Optional zod fields must be written `.nullable()` instead.
 * @param schema JSON schema.
 * @param path Path for messages.
 * @throws If a node is not strict-compatible.
 */
export function assertStrictSchema(schema: unknown, path = "$"): void {
  if (!schema || typeof schema !== "object") return;
  const s = schema as Record<string, unknown>;
  if (s.type === "object" || s.properties) {
    const props = Object.keys((s.properties as object) ?? {});
    const req = new Set((s.required as string[] | undefined) ?? []);
    const missing = props.filter((p) => !req.has(p));
    if (missing.length) throw new Error(`strict schema: ${path} has optional properties ${missing.join(", ")} (use .nullable())`);
    if (s.additionalProperties !== false) throw new Error(`strict schema: ${path} must set additionalProperties false`);
  }
  for (const [k, v] of Object.entries(s)) {
    if (Array.isArray(v)) v.forEach((x, i) => assertStrictSchema(x, `${path}.${k}[${i}]`));
    else if (v && typeof v === "object") assertStrictSchema(v, `${path}.${k}`);
  }
}

/**
 * Request params that depend on the model family: temperature 0 where the model accepts one, reasoning "none" for
 * reasoning-capable families (they reject temperature), plus the seed.
 * @param model Model id.
 * @param seed Optional seed.
 * @param maxTokens Optional output cap.
 * @param reasoning Optional reasoning-effort override; only applied to reasoning-capable models.
 * @returns Params (part of the cache key).
 */
export function paramsFor(model: string, seed?: number, maxTokens?: number, reasoning?: LlmParams["reasoning"]): LlmParams {
  const mp = modelParams(model);
  return {
    ...(mp.reasoning ? { reasoning: reasoning ?? mp.reasoning } : { temperature: 0 }),
    ...(seed !== undefined ? { seed } : {}),
    ...(maxTokens !== undefined ? { maxTokens } : {}),
  };
}

/**
 * Cache key of a call.
 * @param promptVersion Prompt version.
 * @param model Model id.
 * @param messages Messages.
 * @param jsonSchema JSON schema of the output.
 * @param params Sampling params.
 * @returns sha256 hex.
 */
export function cacheKey(promptVersion: string, model: string, messages: Msg[], jsonSchema: unknown, params: LlmParams): string {
  return createHash("sha256").update(canonicalJson({ promptVersion, model, messages, schema: jsonSchema, params })).digest("hex");
}

/**
 * The live OpenAI transport (Chat Completions, strict json_schema). The key is read from `OPENAI_API_KEY` and never logged.
 * @param apiKey Optional key override.
 * @returns A transport.
 */
export function openAiTransport(apiKey?: string): Transport {
  let client: OpenAI | undefined;
  return async (req) => {
    client ??= new OpenAI({ apiKey: apiKey ?? process.env.OPENAI_API_KEY });
    const res = await client.chat.completions.create({
      model: req.model,
      messages: req.messages,
      response_format: { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema } },
      ...(req.params.temperature !== undefined ? { temperature: req.params.temperature } : {}),
      ...(req.params.reasoning ? { reasoning_effort: req.params.reasoning } : {}),
      ...(req.params.seed !== undefined ? { seed: req.params.seed } : {}),
      ...(req.params.maxTokens !== undefined ? { max_completion_tokens: req.params.maxTokens } : {}),
    });
    const choice = res.choices[0];
    if (!choice?.message.content) throw new Error(`empty or refused response (${choice?.message.refusal ?? choice?.finish_reason ?? "no choice"})`);
    return {
      content: choice.message.content,
      inputTokens: res.usage?.prompt_tokens ?? 0,
      cachedTokens: res.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
    };
  };
}

/**
 * Worst-case cost estimate before a call: input at chars/3 tokens (conservative: German text and JSON tokenise worse than chars/4),
 * output at the token cap.
 * @param model Model id.
 * @param messages Messages.
 * @param maxTokens Output cap.
 * @returns USD.
 */
export function estimateUsd(model: string, messages: Msg[], maxTokens: number): number {
  const inputTokens = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 3);
  return priceUsage({ model, inputTokens, outputTokens: maxTokens });
}

/**
 * Parse a raw model answer against the schema.
 * @param schema Output schema.
 * @param raw Raw answer text.
 * @param key Cache key (for the error).
 * @param stage Stage name (for the error).
 * @returns The parsed output.
 * @throws ResponseParseError on invalid JSON or a schema mismatch.
 */
function parseRaw<T>(schema: z.ZodType<T>, raw: string, key: string, stage: string): T {
  try {
    return schema.parse(JSON.parse(raw));
  } catch (e) {
    throw new ResponseParseError(key, stage, e instanceof Error ? e.message.replace(/\s+/g, " ").slice(0, 400) : String(e));
  }
}

/**
 * Write a cache entry.
 * @param cacheDir Cache folder.
 * @param file Entry file.
 * @param entry Entry.
 */
function writeEntry(cacheDir: string, file: string, entry: CacheEntry): void {
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(file, `${JSON.stringify(entry, null, 2)}\n`);
}

/**
 * Read the spend ledger (empty when the file does not exist yet).
 * @param path Ledger file.
 * @returns The ledger.
 */
export function readLedger(path: string): SpendLedger {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as SpendLedger) : { totalUsd: 0, calls: [] };
}

/**
 * Add one paid call to the ledger file (read-modify-write, synchronous so steps of one process cannot interleave).
 * @param path Ledger file.
 * @param call The call to add.
 */
export function appendLedger(path: string, call: SpendLedger["calls"][number]): void {
  const l = readLedger(path);
  l.calls.push(call);
  l.totalUsd = Math.round(l.calls.reduce((n, c) => n + c.usd, 0) * 1e8) / 1e8;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(l, null, 2)}\n`);
}

/**
 * Create the cached client.
 * @param opts Options; default replay, model {@link DEFAULT_MODEL}, cache `spikes/case-factory/cache`.
 * @returns The client.
 */
export function createCachedLlm(opts: CachedLlmOptions = {}): CachedLlm {
  const mode = opts.mode ?? "replay";
  const model = opts.model ?? DEFAULT_MODEL;
  const cacheDir = opts.cacheDir ?? join(import.meta.dirname, "..", "cache");
  const transport = opts.transport ?? openAiTransport();
  let spent = 0;
  const keys: string[] = [];
  return {
    mode,
    model,
    spentUsd: () => spent,
    keys: () => [...keys],
    async call<T>(c: LlmCall<T>): Promise<LlmResult<T>> {
      const m = c.model ?? model;
      const jsonSchema = z.toJSONSchema(c.schema, { target: "draft-7" }) as Record<string, unknown>;
      assertStrictSchema(jsonSchema);
      const params = paramsFor(m, c.seed, c.maxTokens, c.reasoning);
      const key = cacheKey(c.promptVersion, m, c.messages, jsonSchema, params);
      const file = join(cacheDir, `${key}.json`);
      if (existsSync(file)) {
        const entry = JSON.parse(readFileSync(file, "utf8")) as CacheEntry;
        keys.push(key);
        return { output: c.schema.parse(entry.output), key, cached: true, usd: 0 };
      }
      const failFile = join(cacheDir, "failures", `${key}.json`);
      if (existsSync(failFile)) {
        // A stored paid answer that did not parse: never pay again; re-raise (or promote it if it parses now).
        const f = JSON.parse(readFileSync(failFile, "utf8")) as FailureEntry;
        const output = parseRaw(c.schema, f.raw, key, c.stage);
        writeEntry(cacheDir, file, { key, stage: c.stage, promptVersion: c.promptVersion, model: m, params, usage: f.usage, output });
        keys.push(key);
        return { output, key, cached: true, usd: 0 };
      }
      if (mode === "replay") throw new CacheMissError(key, c.stage);
      const est = estimateUsd(m, c.messages, c.maxTokens ?? 4096);
      if (opts.maxUsd !== undefined && spent + est > opts.maxUsd) throw new BudgetExceededError(spent, est, opts.maxUsd);
      if (opts.ledgerPath && opts.maxUsdTotal !== undefined) {
        const total = readLedger(opts.ledgerPath).totalUsd;
        if (total + est > opts.maxUsdTotal) throw new BudgetExceededError(total, est, opts.maxUsdTotal, "total");
      }
      const raw = await transport({ model: m, messages: c.messages, jsonSchema, schemaName: c.schemaName, params });
      const usage = { inputTokens: raw.inputTokens, cachedTokens: raw.cachedTokens, outputTokens: raw.outputTokens };
      const usd = priceUsage({ model: m, ...usage });
      spent += usd;
      opts.recorder?.record({ kind: "analyzer", model: m, ...usage });
      if (opts.ledgerPath) appendLedger(opts.ledgerPath, { stage: c.stage, model: m, key, usd });
      // Spend is already counted and ledgered above. A paid answer that does not parse is stored raw (cache/failures/) before the
      // error propagates, so the same call is never paid twice; the stored failure re-raises the parse error on replay.
      let output: T;
      try {
        output = parseRaw(c.schema, raw.content, key, c.stage);
      } catch (e) {
        mkdirSync(join(cacheDir, "failures"), { recursive: true });
        const failure: FailureEntry = { key, stage: c.stage, promptVersion: c.promptVersion, model: m, params, usage, raw: raw.content };
        writeFileSync(failFile, `${JSON.stringify(failure, null, 2)}\n`);
        throw e;
      }
      writeEntry(cacheDir, file, { key, stage: c.stage, promptVersion: c.promptVersion, model: m, params, usage, output });
      keys.push(key);
      return { output, key, cached: false, usd };
    },
  };
}
