/**
 * Validation of the phrase bank in cases/phrases/ (D-CM21, input of ReplayLlmClient). No network.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { MvpCaseFile, MvpFact } from "../src/case.js";
import { EMOTION_TAGS, MARKUP_PATTERNS } from "../src/runtime.js";

const ROOT = join(import.meta.dirname, "../../..");
const DIR = join(ROOT, "cases/phrases");
const files = readdirSync(DIR).filter((f) => f.endsWith(".phrases.json"));

const Phrases = z.array(z.string().min(3)).min(1);
const StageSchema = z.object({
  vague: Phrases.optional(), full: Phrases, stated: Phrases.optional(), corrected: Phrases.optional(),
});
const PersonaSchema = z.object({
  openers: Phrases.min(2),
  facts: z.record(z.string(), StageSchema),
  ice: z.record(z.string(), Phrases),
  deflections: z.object({ not_in_case: Phrases, rapport_too_low: Phrases, meta_probe: Phrases, cap: Phrases }),
  negatives: Phrases,
  acknowledgements: z.object({ greeting: Phrases, empathy: Phrases, filler: Phrases }),
  exitLines: Phrases,
  connectors: Phrases,
});
const FileSchema = z.object({
  caseId: z.string(), review: z.literal("unreviewed"), personas: z.record(z.string(), PersonaSchema),
});

const STOP = new Set(["about", "most", "often", "since", "after", "before", "never", "other"]);

/**
 * Distinctive lowercase words (>= 5 letters) of a text.
 * @param s Text.
 * @returns Word set without stop words.
 */
function words(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !STOP.has(w)));
}

/**
 * Refs and tags of a phrase.
 * @param s Phrase with markup.
 * @returns Ref ids and tag names.
 */
function markup(s: string): { refs: string[]; tags: string[] } {
  return {
    refs: [...s.matchAll(MARKUP_PATTERNS.ref)].map((m) => m[1]!),
    tags: [...s.matchAll(MARKUP_PATTERNS.tag)].map((m) => m[1]!),
  };
}

describe("cases/phrases", () => {
  it("has one phrase file per case", () => {
    expect(files.length).toBe(readdirSync(join(ROOT, "cases")).filter((f) => f.endsWith(".case.json")).length);
  });

  describe.each(files)("%s", (file) => {
    const parsed = FileSchema.parse(JSON.parse(readFileSync(join(DIR, file), "utf8")));
    const c = JSON.parse(readFileSync(join(ROOT, "cases", `${parsed.caseId}.case.json`), "utf8")) as MvpCaseFile;

    it("matches a case and covers every persona", () => {
      expect(file).toBe(`${parsed.caseId}.phrases.json`);
      expect(Object.keys(parsed.personas).sort()).toEqual(c.personas.map((p) => p.id).sort());
    });

    describe.each(c.personas)("$id", (persona) => {
      const bank = parsed.personas[persona.id]!;
      const allowed = new Set<string>(persona.personality.voice.allowedTags.filter((t) => (EMOTION_TAGS as readonly string[]).includes(t)));

      it("covers every fact and every reachable stage", () => {
        for (const base of c.medical.facts) {
          const f: MvpFact = { ...base, ...persona.factOverrides?.[base.id] };
          const st = bank.facts[f.id];
          expect(st, `${f.id} missing`).toBeDefined();
          if (f.vague) expect(st!.vague, `${f.id} vague`).toBeDefined();
          if (f.untruth) {
            expect(st!.stated, `${f.id} stated`).toBeDefined();
            expect(st!.corrected, `${f.id} corrected`).toBeDefined();
            if (f.untruth.kind === "contradiction") expect(st!.stated!.length).toBeGreaterThanOrEqual(f.untruth.statements.length);
          }
          if (f.relevance === "key" && !f.untruth) expect(st!.full.length, `${f.id} key needs 2`).toBeGreaterThanOrEqual(2);
        }
        expect(Object.keys(bank.facts).sort()).toEqual(c.medical.facts.map((f) => f.id).sort());
      });

      it("covers every ICE item with 1-2 phrases", () => {
        expect(Object.keys(bank.ice).sort()).toEqual(persona.ice.map((i) => i.id).sort());
        for (const l of Object.values(bank.ice)) expect(l.length).toBeLessThanOrEqual(2);
      });

      it("refs point to the right fact and tags are allowed for the persona", () => {
        const all = (id: string, l: string[]) => l.forEach((s) => {
          const m = markup(s);
          expect(m.refs, `${id}: ${s}`).toEqual([id]);
          for (const t of m.tags) expect(allowed.has(t), `${id}: tag ${t}`).toBe(true);
        });
        for (const [id, st] of Object.entries(bank.facts)) for (const l of Object.values(st)) all(id, l);
        for (const [id, l] of Object.entries(bank.ice)) all(id, l);
        const plain = [
          ...bank.openers, ...bank.negatives, ...bank.exitLines, ...bank.connectors,
          ...Object.values(bank.deflections).flat(), ...Object.values(bank.acknowledgements).flat(),
        ];
        for (const s of plain) {
          const m = markup(s);
          expect(m.refs, s).toEqual([]);
          for (const t of m.tags) expect(allowed.has(t), `tag ${t} in "${s}"`).toBe(true);
        }
      });

      it("stated phrases do not leak the truth of an unresolved untruth", () => {
        for (const base of c.medical.facts) {
          const f: MvpFact = { ...base, ...persona.factOverrides?.[base.id] };
          if (!f.untruth) continue;
          const own = f.untruth.kind === "contradiction" ? f.untruth.statements.join(" ") : f.untruth.stated;
          const leaky = [...words(f.truth)].filter((w) => !words(own).has(w));
          for (const s of bank.facts[f.id]!.stated!) {
            const sw = words(s.replace(MARKUP_PATTERNS.ref, "").replace(MARKUP_PATTERNS.tag, ""));
            for (const w of leaky) expect(sw.has(w), `${f.id} stated leaks "${w}": ${s}`).toBe(false);
          }
        }
      });

      it("never names the presenting diagnosis (a relative's illness is allowed)", () => {
        const text = JSON.stringify(bank).replace(MARKUP_PATTERNS.ref, "").toLowerCase();
        for (const w of ["angina", "pneumonia", "myocardial", "heart attack of mine"]) expect(text.includes(w), w).toBe(false);
      });
    });
  });
});
