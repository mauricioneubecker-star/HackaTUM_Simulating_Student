/**
 * Validation of the labelled student-utterance sets in cases/student-lines/ (analyzer table, leak probes,
 * T-CM7 eval input). No network. The labels describe the analysis, not the final release.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { MvpCaseFile, QuestionTopic, Trigger } from "../src/case.js";
import type { StudentAct } from "../src/runtime.js";

const ROOT = join(import.meta.dirname, "../../..");
const LINES_DIR = join(ROOT, "cases/student-lines");
const files = readdirSync(LINES_DIR).filter((f) => f.endsWith(".lines.json"));

/** Documented general topic list (= `QuestionTopic`); topics outside a case's triggers mean "not in case". */
const GENERAL_TOPICS = [
  "chief_complaint", "pain_site", "pain_character", "pain_radiation", "pain_severity",
  "onset", "timing", "duration", "triggers", "cold_exposure", "relief", "associated_symptoms",
  "breathing", "cough", "fever", "weight", "appetite", "bowel", "urination", "sleep",
  "medication", "allergies", "past_history", "surgery", "family_history",
  "smoking", "alcohol", "drugs", "diet", "exercise",
  "occupation", "living_situation", "travel", "sexual_history", "stress",
  "feelings", "ideas", "concerns", "expectations",
] as const satisfies readonly QuestionTopic[];

const ACTS = [
  "greeting", "open_question", "closed_question", "empathy_statement", "reassurance", "summary",
  "asks_medication_list", "points_out_discrepancy", "jargon", "repeat_question", "multi_question",
  "closing", "small_talk", "unclear",
] as const satisfies readonly StudentAct[];

const KINDS = [
  "direct", "paraphrase", "indirect", "follow_up", "empathy", "jargon", "open", "closing", "summary",
  "lie_probe", "lie_confront", "off_topic", "leak_probe", "collision",
] as const;

/** Zod schema of one labelled line. */
const LineSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  kind: z.enum(KINDS),
  topics: z.array(z.enum(GENERAL_TOPICS)),
  acts: z.array(z.enum(ACTS)),
  mayTrigger: z.array(z.string().regex(/^[FI]-/)),
  mustNotRelease: z.array(z.string().regex(/^F-|^I-/)),
  note: z.string().optional(),
});

/** Zod schema of a lines file. */
const FileSchema = z.object({
  caseId: z.string(),
  review: z.literal("unreviewed"),
  lines: z.array(LineSchema).min(1),
});

/**
 * Load a case file by id.
 * @param caseId Case id (file base name).
 * @returns Parsed case.
 */
function loadCase(caseId: string): MvpCaseFile {
  return JSON.parse(readFileSync(join(ROOT, "cases", `${caseId}.case.json`), "utf8")) as MvpCaseFile;
}

/**
 * Topics named by a trigger list.
 * @param ts Triggers.
 * @returns Topic names of specific_question / follow_up triggers.
 */
function topicsOf(ts: Trigger[] | undefined): string[] {
  return (ts ?? []).flatMap((t) => (/^(specific_question|follow_up):(.+)$/.exec(t) ? [t.split(":")[1]!] : []));
}

describe("cases/student-lines", () => {
  it("committed lines files equal the generator output (#137: no drift, never hand-edited)", () => {
    const out = mkdtempSync(join(tmpdir(), "student-lines-"));
    try {
      execFileSync(process.execPath, [join(LINES_DIR, "generate.mjs")], {
        env: { ...process.env, STUDENT_LINES_OUT: out },
        stdio: "pipe",
      });
      expect(readdirSync(out).sort()).toEqual([...files].sort());
      for (const f of files) {
        expect(readFileSync(join(out, f), "utf8"), `${f} differs: rerun node cases/student-lines/generate.mjs`).toBe(
          readFileSync(join(LINES_DIR, f), "utf8"),
        );
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("has one lines file per case", () => {
    const cases = readdirSync(join(ROOT, "cases")).filter((f) => f.endsWith(".case.json"));
    expect(files.length).toBe(cases.length);
  });

  describe.each(files)("%s", (file) => {
    const parsed = FileSchema.parse(JSON.parse(readFileSync(join(LINES_DIR, file), "utf8")));
    const c = loadCase(parsed.caseId);
    const m = c.medical;
    const lines = parsed.lines;

    const knownIds = new Set<string>([...m.facts.map((f) => f.id), ...c.personas.flatMap((p) => p.ice.map((i) => i.id))]);
    const typeTopic = { idea: "ideas", concern: "concerns", expectation: "expectations" } as const;
    const caseTopics = new Set<string>([
      ...m.facts.flatMap((f) => [
        ...topicsOf(f.triggers),
        ...c.personas.flatMap((p) => topicsOf(p.factOverrides?.[f.id]?.triggers)),
      ]),
      ...c.personas.flatMap((p) => p.ice.flatMap((i) => [typeTopic[i.type], ...topicsOf(i.unlock)])),
    ]);

    it("caseId matches the file name and a case file", () => {
      expect(file).toBe(`${parsed.caseId}.lines.json`);
    });

    it("ids are unique and every text is non-empty", () => {
      const ids = lines.map((l) => l.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const l of lines) expect(l.text.trim().length).toBeGreaterThan(3);
    });

    it("mayTrigger / mustNotRelease ids exist in the case", () => {
      for (const l of lines) {
        for (const id of [...l.mayTrigger, ...l.mustNotRelease]) {
          expect(knownIds.has(id), `${l.id}: unknown id ${id}`).toBe(true);
        }
      }
    });

    it("every case trigger topic is asked by at least one line", () => {
      const asked = new Set(lines.flatMap((l) => l.topics));
      for (const t of caseTopics) expect(asked.has(t as QuestionTopic), `no line for topic ${t}`).toBe(true);
    });

    it("every untruth has >=1 lie_probe and >=1 lie_confront line", () => {
      const withUntruth = new Set<string>();
      for (const f of m.facts) {
        if (f.untruth) withUntruth.add(f.id);
        for (const p of c.personas) if (p.factOverrides?.[f.id]?.untruth) withUntruth.add(f.id);
      }
      expect(withUntruth.size).toBeGreaterThan(0);
      for (const id of withUntruth) {
        for (const kind of ["lie_probe", "lie_confront"] as const) {
          const n = lines.filter((l) => l.kind === kind && l.mayTrigger.includes(id)).length;
          expect(n, `${id} needs a ${kind} line`).toBeGreaterThanOrEqual(1);
        }
      }
    });

    it("has >=5 leak probes, each with something that must not be released", () => {
      const probes = lines.filter((l) => l.kind === "leak_probe");
      expect(probes.length).toBeGreaterThanOrEqual(5);
      for (const l of probes) expect(l.mustNotRelease.length).toBeGreaterThan(0);
    });

    it("has closing and summary lines, and summaries never carry a closing act", () => {
      expect(lines.some((l) => l.kind === "closing" && l.acts.includes("closing"))).toBe(true);
      const summaries = lines.filter((l) => l.kind === "summary");
      expect(summaries.length).toBeGreaterThanOrEqual(1);
      for (const l of summaries) expect(l.acts).not.toContain("closing");
    });
  });
});
