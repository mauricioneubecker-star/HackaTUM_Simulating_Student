/** T-CM116 checkpoint B (#220): appearance selector, catalogue and voices. Fakes only, no provider calls. */
import { loadRepoCase } from "@vip/shared/testing/contract";
import type { AppearanceDemographics, MvpCaseFile, MvpPersona } from "@vip/shared";
import { describe, expect, it } from "vitest";
import { LOOK_CATALOGUE, VOICES, appearanceSeed, resolveAppearance, selectAppearance, toCaseSummary } from "../../src/index.js";

/** Avatar ids and voices the authored personas had before the selector (old `anamAvatars.ts` table and case files). */
const AUTHORED: Record<string, Record<string, { avatarId: string; voice: string }>> = {
  "angina-stable-001": {
    "P-downplayer": { avatarId: "a64dd018-7dff-4f86-a623-0230f71fffa6", voice: "cedar" },
    "P-worrier": { avatarId: "c98240cb-78df-4ddf-a042-000ffa1821e6", voice: "marin" },
  },
  "pneumonia-cap-001": {
    "P-chatty": { avatarId: "f1135251-ff04-47c8-b4de-01dd2320513b", voice: "shimmer" },
    "P-withdrawn": { avatarId: "81b70170-2e80-4e4b-a6fb-e04ac110dc4b", voice: "ballad" },
  },
  "t2dm-newonset-001": {
    "P-impatient": { avatarId: "19d18eb0-5346-4d50-a77f-26b3723ed79d", voice: "ash" },
    "P-distrustful": { avatarId: "7318f791-ef13-42d5-9d66-a33c50f1513b", voice: "sage" },
  },
  "migraine-noaura-001": {
    "P-overthinker": { avatarId: "ae2ea8c1-db28-47e3-b6ea-493e4ed3c554", voice: "coral" },
    "P-pragmatic": { avatarId: "bdaaedfa-00f2-417a-8239-8bb89adec682", voice: "nova" },
  },
};

describe("catalogue and voices", () => {
  it("has neutral ids (no persona or style name), unique, and marks every annotation unreviewed", () => {
    const ids = LOOK_CATALOGUE.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of LOOK_CATALOGUE) {
      expect(e.id).toMatch(/^look-[fm]-\d0s-\d\d$/);
      expect(e.provenance.reviewedBy).toBe("unreviewed (agent draft)");
    }
    for (const v of VOICES) expect(v.provenance.reviewedBy).toBe("unreviewed (agent draft)");
    expect(LOOK_CATALOGUE).toHaveLength(8);
  });
});

describe("resolveAppearance on the authored cases", () => {
  for (const [caseId, personas] of Object.entries(AUTHORED)) {
    for (const [personaId, want] of Object.entries(personas)) {
      it(`${caseId}/${personaId} keeps its avatar and voice`, () => {
        const r = resolveAppearance(loadRepoCase(caseId), personaId as `P-${string}`);
        expect(r.entry?.providers.anam?.avatarId).toBe(want.avatarId);
        expect(r.voiceId).toBe(want.voice);
        expect(r.look.quality).toBe("good");
        expect(r.look.lookId).toBe(r.entry?.id);
      });
    }
  }

  it("does not need a pin in the case files", () => {
    for (const caseId of Object.keys(AUTHORED)) {
      for (const p of loadRepoCase(caseId).personas) expect(p.appearance).toBeUndefined();
    }
  });
});

const man: AppearanceDemographics = { age: 58, sex: "male", employmentStatus: "Erwerbstätig" };

describe("selectAppearance", () => {
  it("is deterministic", () => {
    expect(selectAppearance(man, "s1")).toEqual(selectAppearance(man, "s1"));
  });

  it("returns the same look for the same person in another disease (the seed is the person, not the case)", () => {
    const base = loadRepoCase("angina-stable-001");
    const other: MvpCaseFile = { ...base, caseId: "gen-keep-other-disease", medical: { ...base.medical, caseId: "gen-keep-other-disease" } } as MvpCaseFile;
    for (const p of base.personas) {
      expect(resolveAppearance(other, p.id)).toEqual(resolveAppearance(base, p.id));
    }
  });

  it("gives two personas of one case different looks and voices", () => {
    const base = loadRepoCase("angina-stable-001");
    const clone = (id: `P-${string}`): MvpPersona => ({ ...base.personas[0], id, person: { ...base.personas[0].person, name: id } });
    const twins: MvpCaseFile = { ...base, personas: [clone("P-a"), clone("P-b")] };
    const a = resolveAppearance(twins, "P-a");
    const b = resolveAppearance(twins, "P-b");
    expect(a.look.lookId).not.toBe(b.look.lookId);
    expect(a.voiceId).not.toBe(b.voiceId);
  });

  it("never coerces intersex to male", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const r = selectAppearance({ age: 40 + (i % 5), sex: "intersex" }, `seed-${i}`);
      expect(r.notes.join(" ")).toMatch(/intersex/);
      if (r.entry) seen.add(r.entry.presentation);
    }
    expect(seen.has("female")).toBe(true);
    expect(seen.has("male")).toBe(true);
  });

  it("falls back beyond the 12-year threshold: no look, no portrait, parametric face, reason", () => {
    const r = selectAppearance({ age: 95, sex: "male" }, "s");
    expect(r.look.quality).toBe("fallback");
    expect(r.look.lookId).toBeNull();
    expect(r.look.portrait).toBeUndefined();
    expect(r.entry).toBeNull();
    expect(r.look.face.ageMarks).toBe(3);
    expect(r.notes.join(" ")).toMatch(/12/);
    expect(VOICES.map((v) => v.id)).toContain(r.voiceId);
  });

  it("rates good <= 5 y, approximate <= 12 y", () => {
    expect(selectAppearance({ age: 85, sex: "male" }, "s").look.quality).toBe("good"); // 5 y above 80
    expect(selectAppearance({ age: 86, sex: "male" }, "s").look.quality).toBe("approximate");
    expect(selectAppearance({ age: 92, sex: "male" }, "s").look.quality).toBe("approximate"); // 12 y
    expect(selectAppearance({ age: 93, sex: "male" }, "s").look.quality).toBe("fallback");
  });

  it('noMatch "nearest" uses the nearest look instead and says so', () => {
    const r = selectAppearance({ age: 95, sex: "male" }, "s", { noMatch: "nearest" });
    expect(r.entry?.id).toBe("look-m-70s-01");
    expect(r.look.quality).toBe("approximate");
    expect(r.notes.join(" ")).toMatch(/nearest/);
  });

  it("keeps skin tone a neutral constant in the fallback face", () => {
    for (let i = 0; i < 20; i++) expect(selectAppearance({ age: 4 + i, sex: "female" }, `s${i}`).look.face.skinTone).toBe(3);
  });

  it("rejects a non-finite age as a fallback", () => {
    expect(selectAppearance({ age: Number.NaN, sex: "female" }, "s").look.quality).toBe("fallback");
  });
});

describe("resolveAppearance pins and voices", () => {
  const base = loadRepoCase("angina-stable-001");
  const withPin = (lookId: string): MvpCaseFile => ({ ...base, personas: [{ ...base.personas[0], appearance: { lookId } }, base.personas[1]!] });

  it("honours a pin and reports quality pinned", () => {
    const r = resolveAppearance(withPin("look-f-20s-01"), "P-downplayer");
    expect(r.look).toMatchObject({ lookId: "look-f-20s-01", quality: "pinned" });
    expect(r.notes.join(" ")).toMatch(/y off/);
  });

  it("ignores an unknown pin with a note", () => {
    const r = resolveAppearance(withPin("look-x-unknown"), "P-downplayer");
    expect(r.look.quality).toBe("good");
    expect(r.notes.join(" ")).toMatch(/not in the catalogue/);
  });

  it("replaces a voice that does not fit the sex or is not in the table", () => {
    const bad: MvpCaseFile = {
      ...base,
      personas: [{ ...base.personas[0], personality: { ...base.personas[0].personality, voice: { ...base.personas[0].personality.voice, ttsVoiceId: "marin" } } }, base.personas[1]!],
    };
    const v = resolveAppearance(bad, "P-downplayer").voiceId;
    expect(VOICES.find((x) => x.id === v)?.presentation).toBe("male");
  });

  it("throws for a persona that is not in the case", () => {
    expect(() => resolveAppearance(base, "P-nobody")).toThrow(/not in case/);
  });
});

describe("invariance (property test with a seeded generator)", () => {
  /**
   * Tiny deterministic PRNG (mulberry32); no new dependency.
   * @param a Seed.
   * @returns Generator of numbers in [0, 1).
   */
  const rng = (a: number) => () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it("the resolved look and voice do not change with migration background, style, disease or name", () => {
    const rand = rng(220);
    const base = loadRepoCase("pneumonia-cap-001");
    const styles = ["neutral", "anxious", "distrustful", "impatient", "stoic_minimiser", "verbose", "withdrawn"] as const;
    const origins = ["Ohne Einwanderungsgeschichte", "Mit Einwanderungsgeschichte"] as const;
    for (let i = 0; i < 200; i++) {
      const sex = (["male", "female", "intersex"] as const)[Math.floor(rand() * 3)]!;
      const age = Math.floor(rand() * 100);
      const rowId = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      const mk = (name: string, style: (typeof styles)[number], origin: (typeof origins)[number], disease: string): MvpCaseFile => {
        const p0 = base.personas[0];
        const persona: MvpPersona = {
          ...p0,
          person: { ...p0.person, name, age, sex, migrationBackground: origin as never, personaSource: { dataset: "d", rowId, licence: "l" } },
          personality: { ...p0.personality, behaviour: { ...p0.personality.behaviour, style }, voice: { ...p0.personality.voice, ttsVoiceId: "unlisted" } },
        };
        return { ...base, caseId: disease, personas: [persona] };
      };
      const a = resolveAppearance(mk("Anna Alpha", styles[0], origins[0], "d1"), "P-chatty");
      const b = resolveAppearance(mk(`Name ${i}`, styles[Math.floor(rand() * 7)]!, origins[1], "d2"), "P-chatty");
      expect(b).toEqual(a);
    }
  });

  it("appearanceSeed ignores the name", () => {
    const p = { age: 50, sex: "male" as const };
    expect(appearanceSeed(p)).toBe(appearanceSeed({ ...p, name: "Someone Else" } as typeof p));
  });
});

describe("toCaseSummary", () => {
  it("fills PersonaSummary.appearance with the look and never a provider id", () => {
    const s = toCaseSummary(loadRepoCase("angina-stable-001"));
    expect(s.personas[0]?.appearance).toMatchObject({ lookId: "look-m-60s-01", quality: "good", portrait: "personas/P-downplayer.webp" });
    expect(JSON.stringify(s)).not.toMatch(/avatarId|a64dd018/);
  });
});
