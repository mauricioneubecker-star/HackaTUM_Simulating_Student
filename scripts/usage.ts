/**
 * `npm run usage`: the team's OpenAI spend, computed from logged usage (D-MN1). The dashboard of the Avelios key is
 * not visible to us, so every paid run appends its usage to `coordination/usage.jsonl` (committed, append-only, one
 * JSON object per model per run) and this script prices and adds it up against the $30 cap.
 *
 *   npm run usage                                  # totals per person / model, remaining budget, warning < $10
 *   npm run usage -- --from <file…> --who MN --issue "#57" --what "brain probe run 3" [--date "…"] [--append]
 *        # build usage lines from a probe result JSON (calls[] with tokens; only `live: true` files)
 *        # or from turn logs (*.jsonl; speaker + analyzer tokens; pass ONLY logs of live sessions: replay logs
 *        # carry estimated tokens). Without --append the lines are printed; with it they are appended.
 *
 *   npm run usage -- --collect [--who XX] [--issue "#n"] [--since 2026-11-28] [--append]
 *        # #72: aggregate the automatic spend logs `logs/usage/<day>/*.jsonl` (written by every live run, voice session
 *        # and scenario / probe run) to ledger lines, one per model per session, skipping sessions already in the
 *        # ledger (`key` field, so it is idempotent). Printed, or with --append added to coordination/usage.jsonl.
 *
 * Usage line: {date, who, issue, what, model, inputTokens, cachedTokens, outputTokens, audioMinutes?,
 * audioOutputTokens?, audioInputTokens?, usd?, note?, key?}. `usd` overrides the computed price (e.g. a voice session whose STT minutes are
 * known only roughly). STT is priced per audio minute; TTS per text input token + audio output token.
 */
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { FREE_MODELS, priceUsage, type UsageRecord } from "@vip/shared";

/** Team hard limit (D-MN1). */
export const CAP_USD = 30;
/** Ask Avelios for more credits before Sat 18:00 when less than this is left (D-MN1). */
export const WARN_REMAINING_USD = 10;
export const USAGE_FILE = join("coordination", "usage.jsonl");

/** One line of usage.jsonl. */
export interface UsageLine {
  date: string;
  who: string;
  issue: string;
  what: string;
  model: string;
  inputTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
  audioMinutes?: number;
  audioOutputTokens?: number;
  audioInputTokens?: number;
  usd?: number;
  note?: string;
  /** `--collect` dedupe key: `<sessionId or run file>|<model>`. */
  key?: string;
}

/**
 * Cost of one usage line (the shared price table, `@vip/shared` pricing.ts).
 * @param line Usage line.
 * @returns USD.
 * @throws If the model has no price and the line gives no `usd`.
 */
export const costOf = (line: UsageLine): number => priceUsage(line);

/**
 * Parse usage.jsonl text (blank lines and `#` comments ignored).
 * @param text File content.
 * @returns Lines.
 */
export function parseUsage(text: string): UsageLine[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l, i) => {
      try {
        return JSON.parse(l) as UsageLine;
      } catch {
        throw new Error(`usage.jsonl line ${i + 1} is not JSON: ${l.slice(0, 60)}`);
      }
    });
}

/** Totals for the report. */
export interface UsageTotals {
  total: number;
  remaining: number;
  byWho: Record<string, number>;
  byModel: Record<string, number>;
}

/**
 * Add up usage lines.
 * @param lines Usage lines.
 * @returns Totals.
 */
export function totals(lines: readonly UsageLine[]): UsageTotals {
  const byWho: Record<string, number> = {};
  const byModel: Record<string, number> = {};
  let total = 0;
  for (const l of lines) {
    const c = costOf(l);
    total += c;
    byWho[l.who] = (byWho[l.who] ?? 0) + c;
    byModel[l.model] = (byModel[l.model] ?? 0) + c;
  }
  return { total, remaining: CAP_USD - total, byWho, byModel };
}

/**
 * Human-readable report.
 * @param t Totals.
 * @param n Number of lines.
 * @returns Text.
 */
export function renderReport(t: UsageTotals, n: number): string {
  const rows = (r: Record<string, number>) =>
    Object.entries(r)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `  ${k.padEnd(24)} $${v.toFixed(3)}`);
  return [
    `OpenAI usage (${n} lines, computed from logged tokens × list prices):`,
    "By person:",
    ...rows(t.byWho),
    "By model:",
    ...rows(t.byModel),
    `Total: $${t.total.toFixed(3)} of $${CAP_USD} · remaining $${t.remaining.toFixed(2)}`,
    ...(t.remaining < WARN_REMAINING_USD ? [`WARNING: less than $${WARN_REMAINING_USD} left: ask Avelios for credits (D-MN1).`] : []),
  ].join("\n");
}

/** Token sums per model. */
type Sums = Map<string, { inputTokens: number; cachedTokens: number; outputTokens: number }>;

/**
 * @param sums Accumulator.
 * @param model Model.
 * @param input Input tokens.
 * @param cached Cached input tokens.
 * @param output Output tokens.
 */
function add(sums: Sums, model: string | undefined, input: number, cached: number, output: number): void {
  if (!model || FREE_MODELS.has(model) || input + output === 0) return;
  const s = sums.get(model) ?? { inputTokens: 0, cachedTokens: 0, outputTokens: 0 };
  s.inputTokens += input;
  s.cachedTokens += cached;
  s.outputTokens += output;
  sums.set(model, s);
}

/**
 * Token sums from a probe result JSON (`{live, calls: [{model, inputTokens, cachedTokens, outputTokens}]}`) or a
 * turn-log JSONL (TurnLogLine: `models.speaker` / `models.analyzer` + `tokens`; order lines count nothing).
 * @param text File content.
 * @param file File name (for errors).
 * @returns Sums per model.
 * @throws For a probe file that was not live (replay tokens are estimates).
 */
export function sumsFromFile(text: string, file: string): Sums {
  const sums: Sums = new Map();
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && !trimmed.includes("\n{")) {
    const d = JSON.parse(trimmed) as { kind?: unknown; live?: boolean; calls?: { model: string; inputTokens: number; cachedTokens?: number; outputTokens: number }[] };
    // A session log with a single order line (§3 0.2.13, #77: orders without a turn) is not a probe result: no tokens.
    if (d && typeof d === "object" && "kind" in d) return sums;
    if (!Array.isArray(d.calls)) throw new Error(`${file}: no calls[] (not a probe result)`);
    if (d.live !== true) throw new Error(`${file}: not a live run (replay tokens are estimates, not cost)`);
    for (const c of d.calls) add(sums, c.model, c.inputTokens, c.cachedTokens ?? 0, c.outputTokens);
    return sums;
  }
  for (const raw of trimmed.split("\n")) {
    if (!raw.trim()) continue;
    // Order lines (§3 0.2.13, #77) carry no `models` / `tokens`, so add() ignores them without an explicit skip.
    const l = JSON.parse(raw) as { models?: { speaker?: string; analyzer?: string }; tokens?: Record<string, number | undefined> };
    const t = l.tokens ?? {};
    add(sums, l.models?.speaker, t.speakerIn ?? 0, t.speakerCached ?? 0, t.speakerOut ?? 0);
    add(sums, l.models?.analyzer, t.analyzerIn ?? 0, 0, t.analyzerOut ?? 0);
  }
  return sums;
}

/** A spend-log record with the file it came from (the run key of records without a session). */
export interface LoggedRecord extends UsageRecord {
  file: string;
}

/**
 * Read every `*.jsonl` under a folder (recursive), skipping unparsable lines.
 * @param dir Folder (missing = no records).
 * @returns Records with their file's base name.
 */
export function readSpendLogs(dir: string): LoggedRecord[] {
  if (!existsSync(dir)) return [];
  const out: LoggedRecord[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".jsonl")) {
        for (const l of readFileSync(p, "utf8").split("\n")) {
          if (!l.trim()) continue;
          try {
            out.push({ ...(JSON.parse(l) as UsageRecord), file: basename(p, ".jsonl") });
          } catch {
            // a half-written line: ignore
          }
        }
      }
    }
  };
  walk(dir);
  return out;
}

/** Options of {@link aggregateRecords}. */
export interface CollectOptions {
  /** Fills `who` / `issue` of records without one. */
  who?: string;
  issue?: string;
  /** Only records with `ts` on or after this date (`YYYY-MM-DD`). */
  since?: string;
  /** Keys already in the ledger. */
  existingKeys?: ReadonlySet<string>;
}

/**
 * Local `YYYY-MM-DD HH:MM` of an ISO timestamp (ledger date format).
 * @param iso ISO timestamp.
 * @returns Local date string.
 */
function ledgerDate(iso: string): string {
  const d = new Date(iso);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Aggregate spend-log records to ledger lines: one per model per session (or per run file when there is no session).
 * Skips free models, records before `since`, and groups whose key is in `existingKeys`.
 * @param records Spend-log records.
 * @param opts Filters and defaults.
 * @returns New ledger lines, oldest first.
 * @throws If a group has no `who` (recorded or from the flag).
 */
export function aggregateRecords(records: readonly LoggedRecord[], opts: CollectOptions = {}): UsageLine[] {
  const groups = new Map<string, { first: LoggedRecord; line: UsageLine; notes: Set<string> }>();
  for (const r of records) {
    if (FREE_MODELS.has(r.model) || (opts.since && r.ts.slice(0, 10) < opts.since)) continue;
    const id = r.sessionId ?? r.file;
    const key = `${id}|${r.model}`;
    if (opts.existingKeys?.has(key)) continue;
    let g = groups.get(key);
    if (!g) {
      const who = r.who ?? opts.who;
      if (!who) throw new Error(`records of ${id} have no "who": set VIP_WHO or pass --who <initials>`);
      g = {
        first: r,
        notes: new Set(),
        line: {
          date: ledgerDate(r.ts),
          who,
          issue: r.issue ?? opts.issue ?? "",
          what: `auto: ${r.source} ${r.sessionId ? "session" : "run"} ${id.slice(0, 8)}`,
          model: r.model,
          key,
        },
      };
      groups.set(key, g);
    }
    const l = g.line;
    for (const f of ["inputTokens", "cachedTokens", "outputTokens", "audioMinutes", "audioOutputTokens", "audioInputTokens"] as const) {
      if (r[f] !== undefined) l[f] = (l[f] ?? 0) + r[f];
    }
    if (r.usd !== undefined) l.usd = (l.usd ?? 0) + r.usd;
    if (r.note) g.notes.add(r.note);
  }
  const sorted = [...groups.values()].sort((a, b) => a.first.ts.localeCompare(b.first.ts));
  return sorted.map((g) => (g.notes.size ? { ...g.line, note: [...g.notes].join("; ") } : g.line));
}

/**
 * @param argv CLI args.
 * @param name Flag.
 * @returns The flag's value.
 */
function flag(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** CLI. */
function main(): void {
  const argv = process.argv.slice(2);
  const root = join(import.meta.dirname, "..");
  const usagePath = join(root, USAGE_FILE);
  if (argv.includes("--collect")) {
    const existing = existsSync(usagePath) ? parseUsage(readFileSync(usagePath, "utf8")) : [];
    const lines = aggregateRecords(readSpendLogs(join(root, "logs", "usage")), {
      who: flag(argv, "--who"),
      issue: flag(argv, "--issue"),
      since: flag(argv, "--since"),
      existingKeys: new Set(existing.flatMap((l) => (l.key ? [l.key] : []))),
    });
    for (const l of lines) console.log(`${JSON.stringify(l)}   # $${costOf(l).toFixed(4)}`);
    const append = argv.includes("--append");
    if (append && lines.length) {
      appendFileSync(usagePath, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
      console.log(`appended ${lines.length} line(s) to ${USAGE_FILE}`);
    } else if (!lines.length) console.log("nothing new to collect");
    const all = append ? [...existing, ...lines] : existing;
    console.log(renderReport(totals(all), all.length));
    return;
  }
  const from = flag(argv, "--from");
  if (from) {
    const rest = argv.slice(argv.indexOf("--from") + 1);
    const end = rest.findIndex((a) => a.startsWith("--"));
    const files = end < 0 ? rest : rest.slice(0, end);
    const who = flag(argv, "--who");
    const issue = flag(argv, "--issue") ?? "";
    const what = flag(argv, "--what") ?? "";
    if (!who) throw new Error("--who <initials> is required with --from");
    const sums: Sums = new Map();
    for (const f of files) {
      for (const [m, s] of sumsFromFile(readFileSync(f, "utf8"), f)) add(sums, m, s.inputTokens, s.cachedTokens, s.outputTokens);
    }
    const date = new Date();
    const p = (n: number) => String(n).padStart(2, "0");
    const stamp = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`;
    const lines = [...sums].map(
      (([model, s]): UsageLine => ({ date: flag(argv, "--date") ?? stamp, who, issue, what, model, ...s })),
    );
    const text = lines.map((l) => JSON.stringify(l)).join("\n");
    for (const l of lines) console.log(`${JSON.stringify(l)}   # $${costOf(l).toFixed(4)}`);
    if (argv.includes("--append") && lines.length) {
      appendFileSync(usagePath, `${text}\n`);
      console.log(`appended ${lines.length} line(s) to ${USAGE_FILE}`);
    }
    return;
  }
  const lines = existsSync(usagePath) ? parseUsage(readFileSync(usagePath, "utf8")) : [];
  console.log(renderReport(totals(lines), lines.length));
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) main();
