/**
 * `npm run session` (STARTUP.md, D-RM4): start the local stack in one of two paid modes, chosen by ONE variable,
 * `VIP_MODE` (process env first, then the local `.env`, default `voice`; `.env.shared` sets none, D-CM108). There is no rules-brain mode any more
 * (D-CM106): the rule Director stays in the engine only as the automatic fallback when the brain times out or fails.
 *
 *   voice  voice and brain paid: server + agent + web, LLM brain and speaker, OpenAI STT/TTS, SVG face (no avatar).
 *   full   all paid additions: like `voice` plus the Anam avatar (needs a public LIVEKIT_URL and ANAM_API_KEY).
 *
 * The mode's settings override `.env` for this run only (the apps' dotenv never overrides variables already set).
 * A paid mode (voice / full) asks "Type yes" on a terminal before starting (D-CM100); `--yes` skips the question (the
 * human said yes for this run; ./start.sh passes it after its own question). Without a terminal and without `--yes` it
 * refuses. `--dry-run` never asks.
 * Usage: `npm run session` · `VIP_MODE=voice npm run session -- --yes` · `npm run session -- --dry-run` (prints, starts nothing).
 * Never prints variable values (keys), only names and the mode.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { loadEnv } from "@vip/shared/loadEnv";

/** The session modes (D-RM4, D-CM106: no `free` / rules-brain mode). */
export const SESSION_MODES = ["voice", "full"] as const;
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

/** The modes (both paid: LLM brain). */
export const MODES: Readonly<Record<SessionMode, ModeSpec>> = {
  voice: {
    label: "voice: LLM brain + speaker, OpenAI STT/TTS, SVG face (no avatar)",
    paid: "OpenAI (brain, speaker, STT, TTS)",
    env: {
      ENGINE: "real",
      SPEAKER: "llm",
      DIRECTOR: "llm",
      LLM_MODE: "live",
      AVATAR: "none",
      VOICE_PIPELINE: "cascade",
    },
    processes: ["server", "agent", "web"],
  },
  full: {
    label: "full: like voice, plus the Anam avatar",
    paid: "OpenAI (brain, speaker, STT, TTS) + Anam avatar minutes (Free plan: 30 min/month, 3-min sessions)",
    // The avatar needs the cascade pipeline. CASE_FACTORY_LIVE keeps its .env / .env.shared setting in voice and full (D-CM97, D-CM100); no mode blanks it.
    env: { ENGINE: "real", SPEAKER: "llm", DIRECTOR: "llm", LLM_MODE: "live", AVATAR: "anam", VOICE_PIPELINE: "cascade" },
    processes: ["server", "agent", "web"],
  },
};

/**
 * Tutor features for a local session (MN, 2026-11-29): the tutor view (ALLOW_DEBUG) and the Case lab (CASE_FACTORY) are
 * always on in every mode, whatever `.env` says, so `./start.sh` always offers the tutor toggle (no student-only run, D-CM107). The Case lab's paid live generate stays as the mode
 * sets it (CASE_FACTORY_LIVE). The server and the agent get the same values (generated cases need both, #168).
 * @returns Variables to set for this run.
 */
export function tutorEnv(): Record<string, string> {
  return { ALLOW_DEBUG: "true", CASE_FACTORY: "1" };
}

/**
 * Parse a dotenv file with `dotenv.parse` (as the apps do).
 * @param text File content.
 * @returns Map of name to value.
 */
export function parseDotenv(text: string): Map<string, string> {
  return new Map(Object.entries(dotenv.parse(text))); // the same parser the apps use (inline # comments, quotes)
}

/**
 * The selected mode: `VIP_MODE` from the process environment, else from the merged `.env` / `.env.shared`, else `voice`.
 * @param env Process environment.
 * @param dotenv Merged settings (`.env` over `.env.shared`).
 * @returns The mode.
 * @throws For an unknown value.
 */
export function readMode(env: Record<string, string | undefined>, dotenv: Map<string, string>): SessionMode {
  const raw = (env.VIP_MODE?.trim() || dotenv.get("VIP_MODE")?.trim() || "voice").toLowerCase();
  if (!(SESSION_MODES as readonly string[]).includes(raw)) {
    const gone = raw === "free" ? " ('free' was removed: the rule brain is only the automatic fallback, D-CM106)" : "";
    throw new Error(`VIP_MODE=${raw} is not a mode${gone}; use one of: ${SESSION_MODES.join(", ")} (STARTUP.md)`);
  }
  return raw as SessionMode;
}

/**
 * Whether a LiveKit URL points at this machine (then `livekit-server --dev` is started for voice modes).
 * @param url LIVEKIT_URL.
 * @returns True for localhost / 127.x (an empty URL is not local: planSession reports it as missing).
 */
export function isLocalLiveKit(url: string | undefined): boolean {
  if (!url) return false;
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
  /** Port `livekit-server --dev` listens on (from LIVEKIT_URL), when it is started. */
  livekitPort?: number;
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
  let livekitPort: number | undefined;
  if (!get("OPENAI_API_KEY")) errors.push("OPENAI_API_KEY is not set in .env (voice and full need it): cp .env.example .env and add the keys");
  const url = get("LIVEKIT_URL");
  if (!url) errors.push("LIVEKIT_URL is not set in .env (ws://localhost:7880 for a local LiveKit, or LiveKit Cloud)");
  else if (isLocalLiveKit(url)) {
    if (mode === "full") errors.push("full needs a public LIVEKIT_URL (LiveKit Cloud): Anam's engine joins the room from the internet (D-RM3)");
    else {
      processes.unshift("livekit");
      livekitPort = Number(new URL(url).port || 7880);
    }
  }
  if (!get("LIVEKIT_API_KEY") || !get("LIVEKIT_API_SECRET")) errors.push("LIVEKIT_API_KEY / LIVEKIT_API_SECRET are not set in .env");
  notes.push("Paid mode: start only after your human said yes for this run; planned BUDGET.md line before, actuals after (CLAUDE.md §4).");
  if (!env.VIP_MODE?.trim() && dotenv.get("VIP_MODE")?.trim()) notes.push("VIP_MODE comes from .env: a paid mode stored there makes every plain `npm run session` paid; prefer VIP_MODE=<mode> per run.");
  if (mode === "full" && !get("ANAM_API_KEY")) errors.push("full needs ANAM_API_KEY in .env");
  return { mode, spec, processes, errors, notes, ...(livekitPort !== undefined ? { livekitPort } : {}) };
}

/** Shell command per process (run from the repo root). */
export const COMMANDS: Readonly<Record<SessionProcess, string>> = {
  livekit: "livekit-server --dev",
  server: "npm run dev -w @vip/server",
  agent: "npm run dev -w @vip/agent",
  web: "npm run dev -w @vip/web",
};

/** What to do before starting a mode: nothing, ask the human, or refuse. */
export type Confirmation = "none" | "ask" | "refuse";

/**
 * Whether a start needs the human's yes (D-CM100): only paid modes, never with `--yes` or `--dry-run`; without a terminal
 * a paid mode refuses instead of hanging.
 * @param mode The selected mode.
 * @param flags `yes` (`--yes`), `dry` (`--dry-run`), `tty` (stdin is a terminal).
 * @returns "none" (start), "ask" (prompt) or "refuse" (paid, no terminal, no `--yes`).
 */
export function confirmation(mode: SessionMode, flags: { yes: boolean; dry: boolean; tty: boolean }): Confirmation {
  if (flags.yes || flags.dry) return "none";
  return flags.tty ? "ask" : "refuse";
}

/**
 * Start the planned session (or print it with `--dry-run`).
 * @returns Exit code, or -1 while the session runs.
 */
async function main(): Promise<number> {
  const root = join(fileURLToPath(import.meta.url), "..", "..");
  const merged: Record<string, string | undefined> = {}; // .env over .env.shared (#210); the apps warn on overrides themselves
  loadEnv(root, { env: merged, warn: () => {} });
  const dotenv = new Map(Object.entries(merged).filter((e): e is [string, string] => e[1] !== undefined));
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
  const tutor = tutorEnv();
  console.log(`[session] starts: ${plan.processes.join(", ")} · sets: ${[...Object.keys(plan.spec.env), ...Object.keys(tutor)].join(", ")}`);
  console.log(`[session] tutor view + Case lab: always on`);
  for (const n of plan.notes) console.log(`[session] ${n}`);
  if (plan.errors.length) {
    for (const e of plan.errors) console.error(`[session] cannot start: ${e}`);
    return 2;
  }
  if (dry) return 0;
  const yes = process.argv.includes("--yes") || process.argv.includes("-y");
  const need = confirmation(plan.mode, { yes, dry, tty: Boolean(process.stdin.isTTY) });
  if (need === "refuse") {
    console.error(`[session] '${plan.mode}' is a paid run (${plan.spec.paid}): no terminal to ask, so pass --yes once your human said yes (npm run session -- --yes)`);
    return 2;
  }
  if (need === "ask") {
    console.log(`[session] '${plan.mode}' is a PAID run (${plan.spec.paid}). Planned line in coordination/BUDGET.md first.`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Type yes to start it: ").catch(() => "");
    rl.close();
    if (answer.trim() !== "yes") {
      console.error("[session] not started");
      return 1;
    }
  }
  const env = { ...process.env, ...plan.spec.env, ...tutor, VIP_MODE: plan.mode };
  if (plan.processes.includes("agent")) {
    // #155: npm ci wipes the turn-detector model; fetch it (quick when present) before the agent starts.
    console.log("[session] npm run agent:models (turn-detector model, #155) …");
    const models = spawnSync("npm", ["run", "-s", "agent:models"], { cwd: root, env, stdio: ["ignore", "ignore", "inherit"], timeout: 180_000 });
    if (models.status !== 0) console.warn("[session] npm run agent:models failed; the agent may not start (see #155)");
  }
  const cmds = plan.processes.map((p) =>
    p === "agent" && plan.livekitPort !== undefined
      ? `node scripts/wait-for-port.mjs ${plan.livekitPort} 20000 && ${COMMANDS.agent}`
      : COMMANDS[p],
  );
  const child = spawn("npx", ["concurrently", "-n", plan.processes.join(","), "-c", "auto", "--kill-others-on-fail", ...cmds], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  // Pass stop signals on, so no server / agent outlives the session (an orphaned `full` agent would stay registered).
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(sig, () => child.kill(sig));
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 128 + (constants.signals[signal] ?? 0) : 0)));
  return -1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  void main().then((code) => {
    if (code >= 0) process.exit(code);
  });
}
