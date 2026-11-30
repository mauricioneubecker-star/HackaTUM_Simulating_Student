/**
 * Process-level configuration (T-CM2 S1.0): repo-root discovery and env → EngineEnvConfig.
 * Callers (agent, server, CLI) start with:
 * `const root = findRepoRoot(); dotenv.config({ path: join(root, ".env") }); const cfg = loadEngineConfig(process.env, { repoRoot: root });`
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { orderSpeechFromEnv } from "../encounter/switches.js";
import {
  DEFAULT_BRAIN_TIMEOUT_MS,
  DEFAULT_DIRECTOR_MODE,
  DEFAULT_LLM_MODE,
  DEFAULT_SPEAKER_MODE,
  DEFAULT_SPEC_STRICTNESS,
  type EngineEnvConfig,
  type FindRepoRoot,
  type LoadEngineConfig,
} from "@vip/shared";

/** Dialogue turns passed to the Speaker (runtime.ts EngineConfig.historyTurns, §5 0.1.2). No env var. */
export const DEFAULT_HISTORY_TURNS = 40;
/** LLM analyzer budget for `director: "hybrid"` (runtime.ts EngineConfig.analyzerTimeoutMs, §5 0.1.4). */
export const DEFAULT_ANALYZER_TIMEOUT_MS = 350;
/** Speaker model for SPEAKER=llm (docs/build/README.md §6; the T-CM3 latency probe may change it). */
export const DEFAULT_SPEAKER_MODEL = "gpt-5.4-mini";
/** Brain model used when DIRECTOR=llm and BRAIN_MODEL is unset (D-CM39, probe P1 #57; #81). */
export const DEFAULT_BRAIN_MODEL = "gpt-5.4-mini";
/** Slow brain (#105): reasoning effort, call cadence (turns) and hard budget (ms) when the env vars are unset. */
export const DEFAULT_SLOW_BRAIN_REASONING = "medium";
export const DEFAULT_SLOW_BRAIN_EVERY = 3;
export const DEFAULT_SLOW_BRAIN_TIMEOUT_MS = 20_000;

/**
 * Walk up from `from` to the first folder whose package.json has a `"workspaces"` field.
 * @param from Start folder; default `process.cwd()`.
 * @returns Absolute repo root.
 * @throws If no such package.json exists above `from`.
 */
export const findRepoRoot: FindRepoRoot = (from = process.cwd()) => {
  let dir = resolve(from);
  for (;;) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const json = JSON.parse(readFileSync(manifest, "utf8")) as { workspaces?: unknown };
        if (json.workspaces !== undefined) return dir;
      } catch {
        // Unreadable package.json: keep walking up.
      }
    }
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`findRepoRoot: no package.json with "workspaces" above ${from}`);
    dir = parent;
  }
};

const optionalModel = z.string().optional();
const onOff = z.enum(["on", "off"]);
const positiveInt = z.coerce.number().int().positive();

/** Env vars read by loadEngineConfig (README §6). Unknown keys are dropped by zod. */
const EnvSchema = z.object({
  SPEAKER: z.enum(["template", "llm"]).default(DEFAULT_SPEAKER_MODE),
  SPEAKER_MODEL: z.string().default(DEFAULT_SPEAKER_MODEL),
  LLM_MODE: z.enum(["live", "replay", "fake"]).default(DEFAULT_LLM_MODE),
  DIRECTOR: z.enum(["rules", "llm", "hybrid"]).default(DEFAULT_DIRECTOR_MODE),
  BRAIN_MODEL: optionalModel,
  BRAIN_TIMEOUT_MS: positiveInt.default(DEFAULT_BRAIN_TIMEOUT_MS),
  BRAIN_REASONING: z.enum(["none", "low", "medium"]).optional(), // #105 arm B
  SLOW_BRAIN: onOff.default("off"), // #105
  SLOW_BRAIN_MODEL: optionalModel,
  SLOW_BRAIN_REASONING: z.enum(["none", "low", "medium", "high"]).default(DEFAULT_SLOW_BRAIN_REASONING),
  SLOW_BRAIN_EVERY: positiveInt.default(DEFAULT_SLOW_BRAIN_EVERY),
  SLOW_BRAIN_TIMEOUT_MS: positiveInt.default(DEFAULT_SLOW_BRAIN_TIMEOUT_MS),
  SPEAKER_ANTI_REPEAT: onOff.default("off"), // #105 arm D
  SPECULATIVE_SPEAKER: onOff.default("off"), // #218
  SPECULATIVE_SPEAKER_STRICTNESS: z.enum(["neutral-direction-ignored", "strict"]).optional(), // #218
  ANALYZER_MODEL: optionalModel,
  ANALYZER_TIMEOUT_MS: positiveInt.default(DEFAULT_ANALYZER_TIMEOUT_MS),
  REFLECTOR_MODEL: optionalModel,
  CASES_DIR: z.string().default("cases"),
  VIP_LOG_DIR: z.string().default("logs"),
  ALLOW_DEBUG: z.enum(["true", "false", "1", "0"]).optional(),
});
type EnvKey = keyof typeof EnvSchema.shape;
const ENV_KEYS = Object.keys(EnvSchema.shape) as EnvKey[];

/**
 * Keep only our keys and treat empty / blank values as unset (dotenv writes `KEY=` as "").
 * @param env Raw environment.
 * @returns Trimmed, non-empty values of the known keys.
 */
function pickSetValues(env: Record<string, string | undefined>): Partial<Record<EnvKey, string>> {
  const out: Partial<Record<EnvKey, string>> = {};
  for (const key of ENV_KEYS) {
    const value = env[key]?.trim();
    if (value) out[key] = key === "ALLOW_DEBUG" ? value.toLowerCase() : value;
  }
  return out;
}

/**
 * Read the engine's env vars (README §6), fill defaults and resolve paths against the repo root.
 * Reads SPEAKER, SPEAKER_MODEL, LLM_MODE, DIRECTOR, BRAIN_MODEL, BRAIN_TIMEOUT_MS, BRAIN_REASONING, SLOW_BRAIN,
 * SLOW_BRAIN_MODEL, SLOW_BRAIN_REASONING, SLOW_BRAIN_EVERY, SLOW_BRAIN_TIMEOUT_MS, SPEAKER_ANTI_REPEAT (#105),
 * SPECULATIVE_SPEAKER, SPECULATIVE_SPEAKER_STRICTNESS (#218; on → `speculativeSpeaker`, absent when off), ANALYZER_MODEL,
 * ANALYZER_TIMEOUT_MS, REFLECTOR_MODEL, CASES_DIR, VIP_LOG_DIR, ALLOW_DEBUG and (#135) ORDER_SPEECH (off →
 * `orderSpeech: false`, `orderSpeechFromEnv`); everything else is ignored.
 * Defaults (D-CM46): speaker `llm`, llmMode `live` (paid, needs OPENAI_API_KEY), director `llm` (brain `gpt-5.4-mini`); tests pin `replay`/`template`.
 * @param env Usually `process.env` after dotenv has loaded `<root>/.env`.
 * @param opts repoRoot: absolute repo root; default `findRepoRoot()` from the cwd.
 * @returns Config with `speaker` always set and absolute `casesDir` / `logDir`.
 * ALLOW_DEBUG accepts true/false/1/0 (any case); anything else throws, so a typo can't silently keep debug off.
 * @throws `loadEngineConfig: <VAR>: <reason>` for an invalid value (e.g. SPEAKER=gpt, BRAIN_TIMEOUT_MS=abc).
 */
export const loadEngineConfig: LoadEngineConfig = (env, opts = {}) => {
  const parsed = EnvSchema.safeParse(pickSetValues(env));
  if (!parsed.success) {
    const reasons = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`loadEngineConfig: ${reasons.join("; ")}`);
  }
  const e = parsed.data;
  const repoRoot = resolve(opts.repoRoot ?? findRepoRoot());
  const brainModel = e.BRAIN_MODEL ?? (e.DIRECTOR === "llm" ? DEFAULT_BRAIN_MODEL : undefined);
  const absolute = (p: string): string => (isAbsolute(p) ? p : join(repoRoot, p));
  return {
    speaker: e.SPEAKER,
    speakerModel: e.SPEAKER_MODEL,
    llmMode: e.LLM_MODE,
    director: e.DIRECTOR,
    // Unset models are left out (not `undefined`), so `{ brainModel: "x", ...cfg }` keeps "x".
    // Only DIRECTOR=llm gets the default brain model, so a free rules config still needs no LLM (#81).
    ...(brainModel ? { brainModel } : {}),
    brainTimeoutMs: e.BRAIN_TIMEOUT_MS,
    ...(e.BRAIN_REASONING ? { brainReasoning: e.BRAIN_REASONING } : {}),
    // #105: only present when on, so every existing config (and `toEqual` test) stays unchanged by default.
    ...(e.SLOW_BRAIN === "on"
      ? {
          slowBrain: {
            enabled: true,
            model: e.SLOW_BRAIN_MODEL ?? brainModel ?? DEFAULT_BRAIN_MODEL,
            reasoning: e.SLOW_BRAIN_REASONING,
            every: e.SLOW_BRAIN_EVERY,
            timeoutMs: e.SLOW_BRAIN_TIMEOUT_MS,
          },
        }
      : {}),
    ...(e.SPEAKER_ANTI_REPEAT === "on" ? { speakerAntiRepeat: true } : {}),
    // #218: only present when on, so every existing config stays unchanged by default.
    ...(e.SPECULATIVE_SPEAKER === "on"
      ? { speculativeSpeaker: { enabled: true, strictness: e.SPECULATIVE_SPEAKER_STRICTNESS ?? DEFAULT_SPEC_STRICTNESS } }
      : {}),
    ...(e.ANALYZER_MODEL ? { analyzerModel: e.ANALYZER_MODEL } : {}),
    analyzerTimeoutMs: e.ANALYZER_TIMEOUT_MS,
    ...(e.REFLECTOR_MODEL ? { reflectorModel: e.REFLECTOR_MODEL } : {}),
    historyTurns: DEFAULT_HISTORY_TURNS,
    repoRoot,
    casesDir: absolute(e.CASES_DIR),
    logDir: absolute(e.VIP_LOG_DIR),
    allowDebug: e.ALLOW_DEBUG === "true" || e.ALLOW_DEBUG === "1",
    // #135: only the kill switch is written (`ORDER_SPEECH=off`); unset = on, so every other config is unchanged.
    ...(orderSpeechFromEnv(env) ? {} : { orderSpeech: false }),
  } satisfies EngineEnvConfig;
};
