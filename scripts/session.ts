/**
 * `npm run session` (STARTUP.md, D-RM4): start the local stack in one of three cost modes, chosen by ONE variable,
 * `VIP_MODE` (environment first, then `.env`, default `free`):
 *
 *   free   text interview only: server + web, rules brain, template speaker, replay LLM, no voice, no avatar. $0.
 *   voice  voice and brain paid: server + agent + web, LLM brain and speaker, OpenAI STT/TTS, SVG face (no avatar).
 *   full   all paid additions: like `voice` plus the Anam avatar (needs a public LIVEKIT_URL and ANAM_API_KEY).
 *
 * The mode's settings override `.env` for this run only (the apps' dotenv never overrides variables already set).
 * Paid modes need the human's yes and a BUDGET.md line first (CLAUDE.md §4); the script only reminds, it cannot ask.
 * Usage: `npm run session` · `VIP_MODE=voice npm run session` · `npm run session -- --dry-run` (prints, starts nothing).
 * Never prints variable values (keys), only names and the mode.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The three session modes (D-RM4). */
export const SESSION_MODES = ["free", "voice", "full"] as const;
export type SessionMode = (typeof SESSION_MODES)[number];

/** A process the session starts. */
export type SessionProcess = "livekit" | "server" | "agent" | "web";

/** What a mode sets and starts. */
export interface ModeSpec {
  /** One line for the banner. */
  label: string;
  /** What costs money in this mode (empty = nothing). */
  paid: string;
  /** Variables forced for this run (override `.env`). */
  env: Readonly<Record<string, string>>;
  /** Processes to start (LiveKit is added for `voice` / `full` when LIVEKIT_URL is local). */
  processes: readonly Exclude<SessionProcess, "livekit">[];
}

/** The modes. `free` blanks the LiveKit credentials so the server offers text only. */
export const MODES: Readonly<Record<SessionMode, ModeSpec>> = {
  free: {
    label: "free: text interview, rules brain, template speaker (no voice, no avatar)",
    paid: "",
    env: {
      ENGINE: "real",
      SPEAKER: "template",
      DIRECTOR: "rules",
      LLM_MODE: "replay",
      AVATAR: "none",
      LIVEKIT_URL: "",
      LIVEKIT_API_KEY: "",
      LIVEKIT_API_SECRET: "",
    },
    processes: ["server", "web"],
  },
  voice: {
    label: "voice: LLM brain + speaker, OpenAI STT/TTS, SVG face (no avatar)",
    paid: "OpenAI (brain, speaker, STT, TTS)",
    env: { ENGINE: "real", SPEAKER: "llm", DIRECTOR: "llm", LLM_MODE: "live", AVATAR: "none" },
    processes: ["server", "agent", "web"],
  },
  full: {
    label: "full: like voice, plus the Anam avatar",
    paid: "OpenAI (brain, speaker, STT, TTS) + Anam avatar minutes (Free plan: 30 min/month, 3-min sessions)",
    env: { ENGINE: "real", SPEAKER: "llm", DIRECTOR: "llm", LLM_MODE: "live", AVATAR: "anam" },
    processes: ["server", "agent", "web"],
  },
};

/**
 * Parse `NAME=value` lines of a dotenv file (comments and blanks ignored; quotes stripped; later lines win).
 * @param text File content.
 * @returns Map of name to value.
 */
export function parseDotenv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out.set(m[1]!, m[2]!.replace(/^(['"])(.*)\1$/, "$2"));
  }
  return out;
}

/**
 * The selected mode: `VIP_MODE` from the environment, else from `.env`, else `free`.
 * @param env Process environment.
 * @param dotenv Parsed `.env`.
 * @returns The mode.
 * @throws For an unknown value.
 */
export function readMode(env: Record<string, string | undefined>, dotenv: Map<string, string>): SessionMode {
  const raw = (env.VIP_MODE?.trim() || dotenv.get("VIP_MODE")?.trim() || "free").toLowerCase();
  if (!(SESSION_MODES as readonly string[]).includes(raw)) {
    throw new Error(`VIP_MODE=${raw} is not a mode; use one of: ${SESSION_MODES.join(", ")} (STARTUP.md)`);
  }
  return raw as SessionMode;
}

/**
 * Whether a LiveKit URL points at this machine (then `livekit-server --dev` is started for voice modes).
 * @param url LIVEKIT_URL.
 * @returns True for localhost / 127.x / empty.
 */
export function isLocalLiveKit(url: string | undefined): boolean {
  if (!url) return true;
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host.startsWith("127.") || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

/** The plan `main` executes (pure, tested). */
export interface SessionPlan {
  mode: SessionMode;
  spec: ModeSpec;
  /** Processes in start order. */
  processes: SessionProcess[];
  /** Problems that stop the start (e.g. `full` without a public LiveKit URL). */
  errors: string[];
  /** Hints printed with the banner. */
  notes: string[];
}

/**
 * Plan a session from the environment and `.env`.
 * @param env Process environment.
 * @param dotenv Parsed `.env`.
 * @returns Mode, processes, errors and notes.
 */
export function planSession(env: Record<string, string | undefined>, dotenv: Map<string, string>): SessionPlan {
  const mode = readMode(env, dotenv);
  const spec = MODES[mode];
  const get = (k: string): string | undefined => env[k] ?? dotenv.get(k);
  const errors: string[] = [];
  const notes: string[] = [];
  const processes: SessionProcess[] = [...spec.processes];
  if (mode !== "free") {
    if (!get("OPENAI_API_KEY")) errors.push("OPENAI_API_KEY is not set in .env (voice and full are paid modes)");
    const url = get("LIVEKIT_URL");
    if (isLocalLiveKit(url)) {
      if (mode === "full") errors.push("full needs a public LIVEKIT_URL (LiveKit Cloud): Anam's engine joins the room from the internet (D-RM3)");
      else processes.unshift("livekit");
    }
    if (!get("LIVEKIT_API_KEY") || !get("LIVEKIT_API_SECRET")) errors.push("LIVEKIT_API_KEY / LIVEKIT_API_SECRET are not set in .env");
    notes.push("Paid mode: start only after your human said yes, and add a BUDGET.md line first (CLAUDE.md §4).");
  }
  if (mode === "full" && !get("ANAM_API_KEY")) errors.push("full needs ANAM_API_KEY in .env");
  return { mode, spec, processes, errors, notes };
}

/** Shell command per process (run from the repo root). */
export const COMMANDS: Readonly<Record<SessionProcess, string>> = {
  livekit: "livekit-server --dev",
  server: "npm run dev -w @vip/server",
  agent: "npm run dev -w @vip/agent",
  web: "npm run dev -w @vip/web",
};

/**
 * Start the planned session (or print it with `--dry-run`).
 * @returns Exit code.
 */
function main(): number {
  const root = join(fileURLToPath(import.meta.url), "..", "..");
  const dotenvPath = join(root, ".env");
  const dotenv = existsSync(dotenvPath) ? parseDotenv(readFileSync(dotenvPath, "utf8")) : new Map<string, string>();
  let plan: SessionPlan;
  try {
    plan = planSession(process.env, dotenv);
  } catch (e) {
    console.error(`[session] ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
  const dry = process.argv.includes("--dry-run");
  console.log(`[session] VIP_MODE=${plan.mode} · ${plan.spec.label}`);
  console.log(`[session] paid: ${plan.spec.paid || "nothing ($0)"}`);
  console.log(`[session] starts: ${plan.processes.join(", ")} · sets: ${Object.keys(plan.spec.env).join(", ")}`);
  for (const n of plan.notes) console.log(`[session] ${n}`);
  if (plan.errors.length) {
    for (const e of plan.errors) console.error(`[session] cannot start: ${e}`);
    return 2;
  }
  if (dry) return 0;
  const env = { ...process.env, ...plan.spec.env, VIP_MODE: plan.mode };
  if (plan.processes.includes("agent")) {
    // #155: npm ci wipes the turn-detector model; fetch it (quick when present) before the agent starts.
    const models = spawnSync("npm", ["run", "agent:models"], { cwd: root, env, stdio: "ignore" });
    if (models.status !== 0) console.warn("[session] npm run agent:models failed; the agent may not start (see #155)");
  }
  const cmds = plan.processes.map((p) =>
    p === "agent" && plan.processes.includes("livekit") ? `node scripts/wait-for-port.mjs 7880 20000 && ${COMMANDS.agent}` : COMMANDS[p],
  );
  const child = spawn("npx", ["concurrently", "-n", plan.processes.join(","), "-c", "auto", "--kill-others-on-fail", ...cmds], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  child.on("exit", (code) => process.exit(code ?? 0));
  return -1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const code = main();
  if (code >= 0) process.exit(code);
}
