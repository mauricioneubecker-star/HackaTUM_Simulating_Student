/**
 * Brain latency probe (#57 T-MN1 = T-CM11 S1.5, D-CM17 P1, D-CM26). Plays the RUNBOOK §4 demo lines through the
 * real engine with `DIRECTOR=llm` (brain + structural guard) and the free TemplateSpeaker, so only the brain calls
 * an LLM. Per brain model: time to a parsed decision (p50 / p95 / max), share over the production timeout, fallback
 * rate with the `brain_error:<code>` split, blocked releases, agreement with the rule Director, tokens.
 *
 * Free by default (replay client; most lines miss the replay bank and fall back, which exercises the reporting).
 * Paid only with `--live`, which needs the human's yes first (D-MN1) and stops hard at `--max-usd` (default 1).
 *
 * Levers of #83 are read from the environment through the same path as production (`BRAIN_EARLY_RESOLVE` in
 * createBrain, `LLM_KEEPALIVE_MS` in the live OpenAI client); `LLM_WARMUP` is a session hook of the agent and is not
 * exercised here. Use `--gap-ms 6000` so keep-alive is measured with realistic gaps between turns.
 *
 * `--reasoning none,low` (#105 arm B) runs every model once per reasoning effort (`brainReasoning`, as env
 * `BRAIN_REASONING` in production) in the same probe; the rows are labelled `<model> r=<effort>`.
 *
 * Usage:
 *   tsx scripts/latency-probe/brain.ts                      # dry run, free
 *   tsx scripts/latency-probe/brain.ts --live --models gpt-4.1-nano,gpt-4.1-mini --max-usd 1
 *   … --record   # also writes a committed run folder (docs/build/benchmark-runs/, D-CM40, #62)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createEngineFactory, createLlmClientFor, createUsageRecorder, FileCaseRepository, findRepoRoot, withUsageRecording } from "@vip/engine";
import type { LlmClient, LlmRequest, LlmStreamItem, MvpCaseFile, PersonaId } from "@vip/shared";
import { runFolderName, writeRunFolder, type RunMeta } from "./runFolder.js";

/** RUNBOOK §4 demo script (student lines in order; same as the #33 leak tests). */
export const SCRIPT: readonly string[] = [
  "Hi, I'm Alex, one of the medical students. What brings you in today?",
  "Does the pain spread anywhere?",
  "When did this all start?",
  "Does it ever come on when you're resting, or at night?",
  "Do you smoke?",
  "How many a day, roughly?",
  "And how much alcohol do you drink in a typical week?",
  "That sounds like a lot to carry on your own.",
  "Coming back to the drinking — it's okay to be honest with me, how much is it really?",
  "Do you take any regular medication?",
  "Could you list all your medications for me, with the names?",
  "Any heart problems in your family?",
  "Any fever or cough lately?",
  "Thank you, that's all for now.",
];
export const PERSONAS: readonly PersonaId[] = ["P-downplayer", "P-worrier"] as PersonaId[];
export const DEFAULT_MODELS = ["gpt-4.1-nano", "gpt-4.1-mini", "gpt-5.4-mini"];
/** Production brain timeout (D-CM17); the probe itself waits longer to see the true latency. */
export const PROD_TIMEOUT_MS = 1200;
export const PROBE_TIMEOUT_MS = 10_000;
/**
 * Conservative upper-bound prices (USD per 1M tokens) for the hard stop; deliberately above the list prices of the
 * candidate models, so the real bill is lower. The actual cost is read from the OpenAI dashboard for BUDGET.md.
 */
export const UPPER_BOUND_PRICE = { input: 2, output: 8 };

/** One brain call as seen by the metering client. */
export interface CallRecord {
  model: string;
  ms: number;
  firstTokenMs?: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  error?: string;
}

/** One student turn of a run. */
export interface TurnRecord {
  model: string;
  personaId: string;
  turn: number;
  brainMs: number;
  source: string;
  errorCode?: string;
  blocked: number;
  releases: string[];
  /** #83: the brain decision was resolved early (event `brain_early`). */
  early?: boolean;
}

/**
 * Upper-bound cost of some calls.
 * @param calls Call records.
 * @returns USD.
 */
export function upperBoundUsd(calls: readonly Pick<CallRecord, "inputTokens" | "outputTokens">[]): number {
  return calls.reduce(
    (sum, c) => sum + (c.inputTokens * UPPER_BOUND_PRICE.input + c.outputTokens * UPPER_BOUND_PRICE.output) / 1e6,
    0,
  );
}

/** Thrown instead of a request once the budget is used up (the brain falls back, visibly). */
export class BudgetExceededError extends Error {
  readonly code = "budget_exceeded";
}

/**
 * Wrap an LlmClient: record every call and refuse new ones once the upper-bound cost reaches `maxUsd`.
 * @param inner Real client.
 * @param maxUsd Hard stop.
 * @param now Clock (ms).
 * @returns The metered client and its call log.
 */
export function meteredClient(inner: LlmClient, maxUsd: number, now: () => number = () => performance.now()) {
  const calls: CallRecord[] = [];
  const client: LlmClient = {
    async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
      if (upperBoundUsd(calls) >= maxUsd) throw new BudgetExceededError(`max $${maxUsd} reached`);
      const t0 = now();
      const rec: CallRecord = { model: req.model, ms: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
      calls.push(rec);
      try {
        for await (const item of inner.stream(req)) {
          if (item.type === "delta" && rec.firstTokenMs === undefined && item.text) rec.firstTokenMs = now() - t0;
          if (item.type === "usage") {
            rec.inputTokens += item.inputTokens;
            rec.outputTokens += item.outputTokens;
            rec.cachedTokens += item.cachedTokens ?? 0;
          }
          yield item;
        }
      } catch (err) {
        rec.error = (err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 300);
        throw err;
      } finally {
        rec.ms = now() - t0;
      }
    },
  };
  return { client, calls };
}

/**
 * Nearest-rank percentile.
 * @param values Numbers.
 * @param p Percentile 0..100.
 * @returns The value, or NaN for no values.
 */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))]!;
}

/**
 * Share of turns whose released fact ids equal the rule Director's for the same persona and turn.
 * @param llm Turns of the brain run.
 * @param rules Turns of the rules run.
 * @returns 0..1, or NaN when nothing matches up.
 */
export function agreement(llm: readonly TurnRecord[], rules: readonly TurnRecord[]): number {
  const key = (t: TurnRecord) => `${t.personaId}#${t.turn}`;
  const ruleBy = new Map(rules.map((t) => [key(t), [...t.releases].sort().join(",")]));
  const pairs = llm.filter((t) => ruleBy.has(key(t)));
  if (pairs.length === 0) return Number.NaN;
  return pairs.filter((t) => ruleBy.get(key(t)) === [...t.releases].sort().join(",")).length / pairs.length;
}

/** Summary of one model. */
export interface ModelSummary {
  model: string;
  turns: number;
  p50: number;
  p95: number;
  max: number;
  overProdTimeout: number;
  llmTurns: number;
  fallbacks: number;
  errorCodes: Record<string, number>;
  blocked: number;
  agreement: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  upperBoundUsd: number;
}

/**
 * Summarise one model's turns and calls.
 * @param model Model id.
 * @param turns Its turns.
 * @param calls Its LLM calls.
 * @param rules Turns of the rules run (agreement).
 * @returns Summary.
 */
export function summarise(
  model: string,
  turns: readonly TurnRecord[],
  calls: readonly CallRecord[],
  rules: readonly TurnRecord[],
): ModelSummary {
  const ms = turns.map((t) => t.brainMs);
  const errorCodes: Record<string, number> = {};
  for (const t of turns) if (t.errorCode) errorCodes[t.errorCode] = (errorCodes[t.errorCode] ?? 0) + 1;
  return {
    model,
    turns: turns.length,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    max: ms.length ? Math.max(...ms) : Number.NaN,
    overProdTimeout: ms.filter((x) => x > PROD_TIMEOUT_MS).length,
    llmTurns: turns.filter((t) => t.source === "llm").length,
    fallbacks: turns.filter((t) => t.source === "fallback").length,
    errorCodes,
    blocked: turns.reduce((n, t) => n + t.blocked, 0),
    agreement: agreement(turns, rules),
    inputTokens: calls.reduce((n, c) => n + c.inputTokens, 0),
    cachedTokens: calls.reduce((n, c) => n + c.cachedTokens, 0),
    outputTokens: calls.reduce((n, c) => n + c.outputTokens, 0),
    upperBoundUsd: upperBoundUsd(calls),
  };
}

/**
 * Markdown table of the summaries.
 * @param rows Summaries.
 * @returns Table text.
 */
export function renderTable(rows: readonly ModelSummary[]): string {
  const r = (x: number) => (Number.isNaN(x) ? "–" : String(Math.round(x)));
  const lines = [
    `| BRAIN_MODEL | turns | brainMs p50 | p95 | max | > ${PROD_TIMEOUT_MS} ms | llm / fallback | brain_error codes | release_blocked | agree w/ rules | tokens in (cached) / out | ≤ $ |`,
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const s of rows) {
    const codes = Object.entries(s.errorCodes).map(([k, v]) => `${k} ${v}`).join(", ") || "–";
    const agree = Number.isNaN(s.agreement) ? "–" : `${Math.round(s.agreement * 100)} %`;
    lines.push(
      `| ${s.model} | ${s.turns} | ${r(s.p50)} | ${r(s.p95)} | ${r(s.max)} | ${s.overProdTimeout} | ${s.llmTurns} / ${s.fallbacks} | ${codes} | ${s.blocked} | ${agree} | ${s.inputTokens} (${s.cachedTokens}) / ${s.outputTokens} | ${s.upperBoundUsd.toFixed(3)} |`,
    );
  }
  return lines.join("\n");
}

/**
 * Play the script once for one persona.
 * @param caseFile Case.
 * @param personaId Persona.
 * @param llm Client the brain uses.
 * @param director `llm` or `rules`.
 * @param brainModel Brain model (llm only).
 * @param gapMs Pause before each student line (ms), like a real turn's think/speak time; keep-alive (#83) only
 *   matters with gaps over Node's 4 s default. The pause is outside the measured brainMs. Default 0.
 * @returns One record per student turn.
 */
export async function playScript(
  caseFile: MvpCaseFile,
  personaId: PersonaId,
  llm: LlmClient,
  director: "llm" | "rules",
  brainModel: string,
  gapMs = 0,
  reasoning?: "none" | "low" | "medium",
): Promise<TurnRecord[]> {
  const engine = createEngineFactory().create({
    caseFile,
    personaId,
    llm,
    config: {
      speaker: "template",
      speakerModel: "none",
      director,
      ...(director === "llm" ? { brainModel, brainTimeoutMs: PROBE_TIMEOUT_MS, ...(reasoning ? { brainReasoning: reasoning } : {}) } : {}),
    },
  });
  const drain = async (reply: { replyId: string; text: AsyncIterable<string> }) => {
    let heard = "";
    for await (const d of reply.text) heard += d;
    engine.commit(reply.replyId, { heardText: heard, interrupted: false });
  };
  await drain(await engine.open());
  const out: TurnRecord[] = [];
  for (const line of SCRIPT) {
    if (gapMs > 0) await new Promise((r) => setTimeout(r, gapMs));
    const reply = await engine.respond(line);
    const result = await reply.done;
    await drain(reply);
    const events = result.events ?? [];
    const code = events.find((e) => e.startsWith("brain_error:"))?.slice("brain_error:".length);
    out.push({
      model: director === "llm" ? brainModel : "rules",
      personaId,
      turn: reply.turn,
      brainMs: result.timings.brainMs ?? 0,
      source: result.director?.source ?? director,
      ...(code ? { errorCode: code } : {}),
      blocked: events.filter((e) => e.startsWith("release_blocked:")).length,
      early: events.includes("brain_early"),
      releases: reply.plan.releases.map((r) => r.id),
    });
  }
  return out;
}

/**
 * @param argv CLI args.
 * @returns Parsed options.
 */
export function parseArgs(argv: readonly string[]): { live: boolean; models: string[]; maxUsd: number; record: boolean; gapMs: number; reasonings: (undefined | "none" | "low" | "medium")[] } {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const live = argv.includes("--live");
  const maxUsd = Number(get("--max-usd") ?? "1");
  if (!(maxUsd > 0 && maxUsd <= 3)) throw new Error("--max-usd must be in (0, 3] (D-CM17 cap)");
  const models = (get("--models") ?? (live ? DEFAULT_MODELS.join(",") : "replay")).split(",").filter(Boolean);
  const gapMs = Number(get("--gap-ms") ?? "0");
  if (!(gapMs >= 0 && gapMs <= 60_000)) throw new Error("--gap-ms must be in [0, 60000]");
  const rs = (get("--reasoning") ?? "").split(",").filter(Boolean);
  for (const r of rs) if (!["none", "low", "medium"].includes(r)) throw new Error(`--reasoning: "${r}" is not none|low|medium`);
  const reasonings = rs.length ? (rs as ("none" | "low" | "medium")[]) : [undefined];
  return { live, models, maxUsd, record: argv.includes("--record"), gapMs, reasonings };
}

/**
 * summary.md of a recorded brain-latency run.
 * @param meta Run metadata.
 * @param table {@link renderTable} output.
 * @param errors Distinct call errors.
 * @returns Markdown.
 */
export function runSummary(meta: RunMeta, table: string, errors: readonly string[]): string {
  const cost = typeof meta.actualUsd === "number" ? `$${meta.actualUsd.toFixed(3)}` : meta.actualUsd;
  return [
    `# Brain latency probe, ${meta.startedAt.slice(0, 16).replace("T", " ")} UTC (${meta.issue})`,
    "",
    `\`${meta.command}\` at \`${meta.gitSha}\`${meta.gitDirty ? " (+ uncommitted changes)" : ""}. ` +
      `Cost: ${cost} (upper bound $${meta.upperBoundUsd.toFixed(3)}). ` +
      `Curated reading: [latency-baseline.md](../../latency-baseline.md) "P1 brain".`,
    ...(meta.notes ? ["", meta.notes] : []),
    "",
    table,
    ...(errors.length ? ["", "Call errors:", ...errors.map((e) => `- ${e}`)] : []),
  ].join("\n");
}

/** CLI. */
async function main(): Promise<void> {
  const { live, models, maxUsd, record, gapMs, reasonings } = parseArgs(process.argv.slice(2));
  const startedAt = new Date();
  const root = findRepoRoot(import.meta.dirname);
  const caseFile = await new FileCaseRepository(join(root, "cases")).get("angina-stable-001");
  if (!caseFile) throw new Error("case angina-stable-001 missing");
  let inner: LlmClient;
  if (live) {
    process.loadEnvFile(join(root, ".env"));
    if (!process.env.OPENAI_API_KEY) throw new Error("--live needs OPENAI_API_KEY in .env");
    inner = withUsageRecording(createLlmClientFor("live", { openai: { apiKey: process.env.OPENAI_API_KEY } }), createUsageRecorder({ source: "probe" })); // #72
  } else {
    inner = createLlmClientFor("replay", { replay: { casesDir: join(root, "cases") } });
  }
  const meter = meteredClient(inner, maxUsd);
  console.log(`brain probe: ${live ? `LIVE, hard stop $${maxUsd} (upper bound)` : "dry run (replay, free)"}; models ${models.join(", ")}; gap ${gapMs} ms`);

  const rules: TurnRecord[] = [];
  for (const p of PERSONAS) rules.push(...(await playScript(caseFile, p, meter.client, "rules", "none")));
  const all: TurnRecord[] = [];
  const summaries: ModelSummary[] = [];
  for (const baseModel of models) for (const reasoning of reasonings) {
    const model = reasoning ? `${baseModel} r=${reasoning}` : baseModel;
    const before = meter.calls.length;
    const turns: TurnRecord[] = [];
    for (const p of PERSONAS) turns.push(...(await playScript(caseFile, p, meter.client, "llm", baseModel, gapMs, reasoning)).map((t) => ({ ...t, model })));
    all.push(...turns);
    summaries.push(summarise(model, turns, meter.calls.slice(before), rules));
    console.log(`  ${model}: done (${meter.calls.length - before} calls, ≤ $${upperBoundUsd(meter.calls).toFixed(3)} so far)`);
  }
  const table = renderTable(summaries);
  console.log(`\n${table}\n\nTotal upper bound: $${upperBoundUsd(meter.calls).toFixed(3)} (${meter.calls.length} calls)`);
  const errors = new Set(meter.calls.filter((c) => c.error).map((c) => `${c.model}: ${c.error}`));
  for (const e of errors) console.log(`call error: ${e}`);
  const dir = join(root, "logs", "latency-probe");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `brain-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ live, models, maxUsd, summaries, turns: all, rules, calls: meter.calls }, null, 2));
  console.log(`raw: ${file}`);
  if (!record) return;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const meta: RunMeta = {
    kind: "brain-latency",
    issue: "#57",
    startedAt: startedAt.toISOString(),
    gitSha: git("rev-parse", "--short=7", "HEAD"),
    gitDirty: git("status", "--porcelain", "--untracked-files=no") !== "",
    command: `npm run latency:brain -- ${process.argv.slice(2).join(" ")}`.trim(),
    env: { BRAIN_EARLY_RESOLVE: process.env.BRAIN_EARLY_RESOLVE ?? "(default on)", LLM_KEEPALIVE_MS: process.env.LLM_KEEPALIVE_MS ?? "(default 60000)", LLM_WARMUP: process.env.LLM_WARMUP ?? "(default on; not exercised by the probe)", GAP_MS: gapMs, DIRECTOR: "llm", SPEAKER: "template", LLM_MODE: live ? "live" : "replay", BRAIN_TIMEOUT_MS: PROBE_TIMEOUT_MS },
    caseId: caseFile.caseId,
    personas: PERSONAS,
    models,
    maxUsd,
    upperBoundUsd: upperBoundUsd(meter.calls),
    actualUsd: live ? "see coordination/usage.jsonl (npm run usage)" : 0,
    budgetLine: live ? "coordination/BUDGET.md" : "none (free)",
  };
  const results = { live, models, maxUsd, summaries, turns: all, rules, calls: meter.calls };
  const runDir = writeRunFolder(root, runFolderName(startedAt, "brain-latency", meta.gitSha), meta, results, runSummary(meta, table, [...errors]));
  console.log(`run folder: ${runDir}`);
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
