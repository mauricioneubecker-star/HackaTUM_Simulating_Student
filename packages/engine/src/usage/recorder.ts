/**
 * File-backed `UsageRecorder` (T-CM41, #72): appends one JSON line per paid call to
 * `logs/usage/<YYYY-MM-DD>/<source>-<sessionId or runId>.jsonl` (one file per process run: `logs/` is tracked in git and
 * several machines commit there, D-CM42; no absolute paths or usernames are written). It never writes `coordination/usage.jsonl` (a running app must not dirty the tree;
 * `npm run usage -- --collect` merges later). Writes nothing for free models. Context: env `VIP_WHO`, `VIP_ISSUE`.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { FREE_MODELS, priceUsage, type UsageEntry, type UsageRecord, type UsageRecorder, type UsageSource } from "@vip/shared";
import { findRepoRoot } from "../engine/config.js";

/** Options of {@link createUsageRecorder}. */
export interface UsageRecorderOptions {
  source: UsageSource;
  sessionId?: string;
  /** Initials; default env `VIP_WHO`. */
  who?: string;
  /** Issue, e.g. "#72"; default env `VIP_ISSUE`. */
  issue?: string;
  /** Short id naming the file when there is no session (default: random 8 hex). */
  runId?: string;
  /** Folder of the day folders (default `<repo root>/logs/usage`). */
  dir?: string;
  /** Clock (tests). */
  now?: () => Date;
  /** Environment for `VIP_WHO` / `VIP_ISSUE` (default `process.env`). */
  env?: Record<string, string | undefined>;
}

/** A recorder that also remembers what it recorded (for the session-end spend line). */
export interface TallyingUsageRecorder extends UsageRecorder {
  /** Everything recorded so far (free models excluded). */
  readonly records: readonly UsageRecord[];
}

/**
 * Local `YYYY-MM-DD`.
 * @param d Date.
 * @returns Day string.
 */
function dayOf(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Create the default recorder.
 * @param opts Source and context.
 * @returns A recorder; `record` queues an append and swallows I/O errors (logged once), `flush` awaits the queue.
 */
export function createUsageRecorder(opts: UsageRecorderOptions): TallyingUsageRecorder {
  const env = opts.env ?? process.env;
  const who = opts.who ?? (env.VIP_WHO || undefined);
  const issue = opts.issue ?? (env.VIP_ISSUE || undefined);
  const now = opts.now ?? ((): Date => new Date());
  let dir = opts.dir;
  const fileId = (opts.sessionId ?? opts.runId ?? randomBytes(4).toString("hex")).replace(/[^A-Za-z0-9._-]+/g, "-");
  let queue: Promise<void> = Promise.resolve();
  let warned = false;
  const records: UsageRecord[] = [];
  return {
    records,
    record(entry: UsageEntry): void {
      if (FREE_MODELS.has(entry.model)) return;
      const at = now();
      const rec: UsageRecord = {
        ts: at.toISOString(),
        ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
        source: opts.source,
        ...(who ? { who } : {}),
        ...(issue ? { issue } : {}),
        ...entry,
      };
      records.push(rec);
      queue = queue
        .then(async () => {
          dir ??= join(findRepoRoot(), "logs", "usage");
          const dayDir = join(dir, dayOf(at));
          await mkdir(dayDir, { recursive: true });
          await appendFile(join(dayDir, `${opts.source}-${fileId}.jsonl`), `${JSON.stringify(rec)}\n`);
        })
        .catch((e: unknown) => {
          if (!warned) console.warn(`[vip] usage log write failed: ${e instanceof Error ? e.message : String(e)}`);
          warned = true;
        });
    },
    flush: () => queue,
  };
}

/**
 * Build the session-end spend line.
 * @param records What the session recorded.
 * @returns `[vip] session spend ~$X (speaker $a, brain $b, stt $c, tts $d)`; kinds without records are left out;
 *   unpriced models count as 0 and are flagged.
 */
export function formatSpendLine(records: readonly UsageRecord[]): string {
  const byKind = new Map<string, number>();
  let unpriced = 0;
  for (const r of records) {
    let usd = 0;
    try {
      usd = priceUsage(r);
    } catch {
      unpriced += 1;
    }
    byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + usd);
  }
  const total = [...byKind.values()].reduce((a, b) => a + b, 0);
  const parts = [...byKind].map(([k, v]) => `${k} $${v.toFixed(3)}`);
  return `[vip] session spend ~$${total.toFixed(3)} (${parts.join(", ") || "no paid calls"})${unpriced ? ` [${unpriced} unpriced call(s) not counted]` : ""}`;
}
