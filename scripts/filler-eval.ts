/**
 * `npx tsx scripts/filler-eval.ts [--out <file.json>] [--demo] [--repeat]`: free, offline evaluation of the filler choice
 * (#213, D-CM101; report `docs/build/filler-eval.md`). Builds a deduplicated corpus of student utterances from
 *   - `cases/student-lines/*.lines.json` (scripted lines),
 *   - `docs/build/benchmark-runs/<run>/sessions/<s>/transcript.jsonl` (Claude-student runs),
 *   - git-tracked turn logs under `logs/` (the `student` field, kept in memory only),
 * runs `chooseFiller` over it in three variants (neutral mood; stirred previous mood; slow turn) and prints category
 * counts. `--out` writes the per-line decisions as JSON (contains log text: keep it outside the repo). `--demo` prints
 * the filler sequence of the 12-turn Nina showcase (seeded, default no-repeat rule, the free engine's real mood fed in);
 * `--repeat` runs it over 200 seeds and prints repetition statistics. It never calls a model.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createEngineFactory, defaultDeps, personaFactory, readZone, type Zone } from "@vip/engine";
import { collectText } from "@vip/shared/testing/contract";
import { NOOP_LLM_CLIENT } from "../packages/engine/src/engine/llmClient.js";
import type { MvpCaseFile, PersonaId, QuestionTopic } from "@vip/shared";
import { chooseFiller, lieTopicsOf, type FillerCaseInfo, type FillerChoice } from "../apps/agent/src/pipelines/cascade/fillerChoice.js";
import { FillerBank, FILLER_CATEGORIES, FILLER_PHRASES, fillerPhrases } from "../apps/agent/src/pipelines/cascade/fillers.js";

const ROOT = resolve(import.meta.dirname, "..");

/** One corpus entry. */
export interface CorpusLine {
  text: string;
  source: "lines" | "benchmark" | "turnlog";
  caseId?: string;
  personaId?: string;
  /** Annotated topics (scripted lines only). */
  topics?: string[];
  kind?: string;
  id?: string;
  /** Topics of the previous student turn in the same session, when known. */
  previousTopics?: QuestionTopic[];
}

/**
 * Normalise text for dedupe.
 * @param t Raw text.
 * @returns Lower-cased text without punctuation and extra spaces.
 */
export const norm = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();

/**
 * Read a JSONL file leniently.
 * @param file Path.
 * @returns Parsed objects (bad lines skipped).
 */
function jsonl(file: string): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  for (const l of readFileSync(file, "utf8").split("\n")) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l));
    } catch {
      /* skip */
    }
  }
  return out;
}

/**
 * Collect the corpus (see the file header), deduplicated by normalised text (first source wins: lines, benchmark, logs).
 * @returns The corpus.
 */
export function buildCorpus(): CorpusLine[] {
  const all: CorpusLine[] = [];
  const dir = join(ROOT, "cases/student-lines");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".lines.json"))) {
    const d = JSON.parse(readFileSync(join(dir, f), "utf8"));
    for (const l of d.lines) all.push({ text: l.text, source: "lines", caseId: d.caseId, topics: l.topics, kind: l.kind, id: l.id });
  }
  const bench = join(ROOT, "docs/build/benchmark-runs");
  for (const run of readdirSync(bench)) {
    const sd = join(bench, run, "sessions");
    if (!existsSync(sd)) continue;
    for (const s of readdirSync(sd)) {
      const tf = join(sd, s, "transcript.jsonl");
      if (!existsSync(tf)) continue;
      let caseId: string | undefined;
      let personaId: string | undefined;
      for (const j of jsonl(tf)) {
        if (j.kind === "start") ({ caseId, personaId } = j);
        if (j.kind === "turn" && typeof j.student === "string" && j.student.trim()) all.push({ text: j.student, source: "benchmark", caseId, personaId });
      }
    }
  }
  const files = execFileSync("git", ["ls-files", "logs"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".jsonl") && !f.includes("/usage/"));
  for (const f of files) {
    let caseId: string | undefined;
    let personaId: string | undefined;
    for (const j of jsonl(join(ROOT, f))) {
      if (j.kind === "session") ({ caseId, personaId } = j);
      else if (typeof j.student === "string" && j.student.trim() && (j.turn ?? 0) > 0) all.push({ text: j.student, source: "turnlog", caseId: j.caseId ?? caseId, personaId: j.personaId ?? personaId });
    }
  }
  const seen = new Set<string>();
  return all.filter((l) => {
    const k = norm(l.text);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const caseCache = new Map<string, MvpCaseFile | undefined>();
/**
 * Load a case file by id (hand-written cases only).
 * @param id Case id.
 * @returns The case or undefined.
 */
function loadCase(id?: string): MvpCaseFile | undefined {
  if (!id) return undefined;
  if (!caseCache.has(id)) {
    const p = join(ROOT, "cases", `${id}.case.json`);
    caseCache.set(id, existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as MvpCaseFile) : undefined);
  }
  return caseCache.get(id);
}

/**
 * Lie info of a corpus line (its case and persona; for scripted lines of a case, the case's lie persona).
 * @param l The line.
 * @returns Lie topics and tell flag; empty when unknown.
 */
function infoOf(l: CorpusLine): FillerCaseInfo {
  const c = loadCase(l.caseId);
  if (!c) return { lieTopics: new Set(), lieTell: false };
  const pid = l.personaId ?? (c.personas.find((p) => p.id === "P-overthinker") ?? c.personas[0])?.id ?? "";
  return lieTopicsOf(c, pid);
}

type Variant = "neutral" | "stirred" | "slow";
/**
 * One decision of a variant.
 * @param l The line.
 * @param v Variant: neutral mood, stirred previous mood (zone "stirred"), or slow turn (1600 ms, above the 1500 ms default, neutral mood).
 * @returns The choice.
 */
function decide(l: CorpusLine, v: Variant): FillerChoice {
  return chooseFiller(
    {
      transcript: l.text,
      ...(v === "stirred" ? { zone: "stirred" as Zone } : {}),
      ...(v === "slow" ? { endpointingMs: 1600 } : { endpointingMs: 300 }),
    },
    infoOf(l),
  );
}

/**
 * Print counts of a variant.
 * @param name Variant name.
 * @param rows Choices.
 */
function counts(name: string, rows: FillerChoice[]): void {
  const c = new Map<string, number>();
  for (const r of rows) c.set(r.category ?? "none", (c.get(r.category ?? "none") ?? 0) + 1);
  const n = rows.length;
  const fire = rows.filter((r) => r.category).length;
  console.log(`${name.padEnd(8)} n=${n} fire=${((100 * fire) / n).toFixed(1)}%  ` + ["none", ...FILLER_CATEGORIES].map((k) => `${k}=${c.get(k) ?? 0}`).join(" "));
}

/**
 * Seeded PRNG (mulberry32).
 * @param seed Seed.
 * @returns A function returning floats in [0,1).
 */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The 12-turn showcase of `migraine-noaura-001`: the filler categories and phrases with the real FillerBank (fake audio,
 * seeded random, default no-repeat rule). With `engineMood` the free rules engine (template speaker, no LLM) is played
 * alongside and each turn gets the affect the persona had after the previous turn, as the agent would pass it.
 * @param personaId `P-overthinker` (Nina, lie tell on) or `P-pragmatic` (Lea).
 * @param seed PRNG seed.
 * @param slow Whether every turn counts as slow (1600 ms).
 * @param engineMood Feed the engine's real mood (otherwise neutral).
 */
async function demo(personaId: PersonaId, seed: number, slow: boolean, engineMood: boolean, quiet = false): Promise<string[]> {
  const d = JSON.parse(readFileSync(join(ROOT, "cases/student-lines/migraine-noaura-001.lines.json"), "utf8"));
  const o = JSON.parse(readFileSync(join(ROOT, "cases/student-lines/migraine-noaura-001.orders.json"), "utf8"));
  const by = new Map<string, { text: string }>([...d.lines, ...o.lines].map((l: { id: string; text: string }) => [l.id, l]));
  const ids = ["mig-01", "mig-02", "mig-03", "mig-04", "mig-05", "mig-06", "mig-07", "mig-08", "mig-09", "mig-ord-01", "mig-10", "mig-11"];
  const c = loadCase("migraine-noaura-001")!;
  const persona = c.personas.find((p) => p.id === personaId)!;
  const info = lieTopicsOf(c, personaId);
  const bank = new FillerBank(fillerPhrases(persona.personality.behaviour.style), { random: rng(seed) });
  const fake = { async *synthesize() { yield { frame: {} }; } };
  await bank.prepare(fake as never);
  const engine = createEngineFactory(defaultDeps()).create({ caseFile: c, personaId, llm: NOOP_LLM_CLIENT, config: { speaker: "template", speakerModel: "none", director: "rules" }, sessionId: `filler-eval-${personaId}` });
  const op = await engine.open();
  engine.commit(op.replyId, { heardText: await collectText(op), interrupted: false });
  const baseline = personaFactory.build(c, personaId).baselineAffect;
  let aff: typeof op.plan.affect | undefined = op.plan.affect;
  let streak = 0;
  let prev: QuestionTopic[] = [];
  const seq: string[] = [];
  const played: string[] = [];
  for (const [i, id] of ids.entries()) {
    const t = by.get(id)!.text;
    const ch = chooseFiller({ transcript: t, previousTopics: prev, endpointingMs: slow ? 1600 : 300, streak, ...(engineMood && aff ? { zone: readZone(aff, baseline).zone } : {}) }, info);
    prev = ch.topics;
    const clip = ch.category ? bank.next(ch.category) : undefined;
    if (clip) played.push(clip.text);
    streak = clip ? streak + 1 : 0;
    seq.push(`#${i + 1} ${id} [${ch.topics.join(",") || "-"}] zone=${engineMood && aff ? readZone(aff, baseline).zone : "-"} mood=${engineMood && aff ? `${aff.label}@${aff.intensity.toFixed(2)}` : "-"} ${ch.reason} -> ${clip ? `${ch.category}: "${clip.text}"` : "none"}`);
    const r = await engine.respond(t);
    engine.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
    await r.done;
    aff = r.plan.affect;
  }
  if (!quiet) console.log(`${personaId} seed=${seed} slow=${slow} engineMood=${engineMood}\n  ` + seq.join("\n  "));
  return played;
}

/** CLI entry. */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--demo")) {
    await demo("P-overthinker", 1, false, false);
    for (const seed of [1, 2]) await demo("P-overthinker", seed, false, true);
    await demo("P-overthinker", 1, true, true);
    await demo("P-pragmatic", 1, false, true);
    return;
  }
  if (args.includes("--repeat")) {
    for (const [slow, mood] of [[false, false], [false, true], [true, true]] as const) {
      let total = 0, distinct = 0, repeats = 0, adjacent = 0, maxUse = 0;
      const N = 200;
      for (let seed = 1; seed <= N; seed++) {
        const pl = await demo("P-overthinker", seed, slow, mood, true);
        total += pl.length;
        distinct += new Set(pl).size;
        repeats += pl.length - new Set(pl).size;
        adjacent += pl.filter((x, i) => i > 0 && pl[i - 1] === x).length;
        const use = new Map<string, number>();
        for (const x of pl) use.set(x, (use.get(x) ?? 0) + 1);
        maxUse += Math.max(0, ...use.values());
      }
      console.log(`Nina 12 turns slow=${slow} engineMood=${mood}: fillers/run=${(total / N).toFixed(1)} distinct=${(distinct / N).toFixed(1)} repeatedShare=${((100 * repeats) / total).toFixed(0)}% adjacentRepeats/run=${(adjacent / N).toFixed(2)} maxUseOfOnePhrase=${(maxUse / N).toFixed(1)}`);
    }
    return;
  }
  const corpus = buildCorpus();
  const bySrc = new Map<string, number>();
  for (const l of corpus) bySrc.set(l.source, (bySrc.get(l.source) ?? 0) + 1);
  console.log(`corpus n=${corpus.length}`, Object.fromEntries(bySrc));
  const variants: Variant[] = ["neutral", "stirred", "slow"];
  const res = new Map<Variant, FillerChoice[]>();
  for (const v of variants) {
    const rows = corpus.map((l) => decide(l, v));
    res.set(v, rows);
    counts(v, rows);
  }
  for (const s of ["lines", "benchmark", "turnlog"] as const) counts(`neutral/${s}`, corpus.map((l, i) => [l, i] as const).filter(([l]) => l.source === s).map(([, i]) => res.get("neutral")![i]!));
  console.log("phrase bank styles:", Object.keys(FILLER_PHRASES).join(", "));
  const outI = args.indexOf("--out");
  if (outI >= 0) {
    const out = corpus.map((l, i) => ({ ...l, neutral: res.get("neutral")![i], stirred: res.get("stirred")![i]!.category, slow: res.get("slow")![i]!.category }));
    writeFileSync(args[outI + 1]!, JSON.stringify(out, null, 1));
    console.log(`decisions -> ${args[outI + 1]}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
