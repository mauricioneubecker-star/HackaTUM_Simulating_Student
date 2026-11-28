/**
 * Persona factory tests (T-CM3 S1.1).
 */
import { describe, expect, it } from "vitest";
import { EMOTION_TAGS } from "@vip/shared";
import type { PersonaId } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { moodSaysPain, personaFactory } from "../../src/persona/index.js";

const CASES = ["angina-stable-001", "t2dm-newonset-001", "pneumonia-cap-001"];

describe("personaFactory", () => {
  it("builds all 6 personas", () => {
    let n = 0;
    for (const id of CASES) {
      const c = loadRepoCase(id);
      for (const p of c.personas) {
        const prof = personaFactory.build(c, p.id);
        expect(prof.personaId).toBe(p.id);
        expect(prof.voice.ttsVoice).toBe(p.personality.voice.ttsVoiceId);
        expect(prof.voice.speed).toBeGreaterThanOrEqual(0.8);
        expect(prof.voice.speed).toBeLessThanOrEqual(1.2);
        for (const t of prof.voice.allowedTags) expect(EMOTION_TAGS).toContain(t);
        for (const line of p.personality.rules.do) expect(prof.styleRules).not.toContain(line); // #124: do-lines are printed once, as Habits
        expect(prof.baselineRapport).toBe(p.personality.behaviour.rapportStart);
        n++;
      }
    }
    expect(n).toBe(6);
  });

  it("throws for an unknown persona id", () => {
    expect(() => personaFactory.build(loadRepoCase("angina-stable-001"), "P-nobody" as PersonaId)).toThrow();
  });

  it("maps verbosity to maxSentences and gives impatient low, withdrawn high endpointing", () => {
    const t2 = loadRepoCase("t2dm-newonset-001");
    const pn = loadRepoCase("pneumonia-cap-001");
    expect(personaFactory.build(t2, "P-impatient" as PersonaId).maxSentences).toBe(2);
    expect(personaFactory.build(t2, "P-distrustful" as PersonaId).maxSentences).toBe(3);
    expect(personaFactory.build(pn, "P-chatty" as PersonaId).maxSentences).toBe(4);
    const imp = personaFactory.build(t2, "P-impatient" as PersonaId).timing;
    const wd = personaFactory.build(pn, "P-withdrawn" as PersonaId).timing;
    expect(imp.minEndpointingMs).toBeLessThan(wd.minEndpointingMs);
  });

  it("makes downplayer and worrier differ everywhere", () => {
    const c = loadRepoCase("angina-stable-001");
    const d = personaFactory.build(c, "P-downplayer" as PersonaId);
    const w = personaFactory.build(c, "P-worrier" as PersonaId);
    expect(d.baselineAffect.anxiety).not.toBe(w.baselineAffect.anxiety);
    expect(w.baselineAffect.label).toBe("concerned");
    expect(d.maxSentences).toBeLessThan(w.maxSentences);
    expect(d.voice.ttsVoice).not.toBe(w.voice.ttsVoice);
    expect(d.voice.speed).not.toBe(w.voice.speed);
    expect(d.timing).not.toEqual(w.timing);
  });

  it("keeps origin and occupation words out of baseInstructions", () => {
    for (const id of CASES) {
      const c = loadRepoCase(id);
      for (const p of c.personas) {
        const text = personaFactory.build(c, p.id).voice.baseInstructions;
        expect(text).toContain(p.person.name.split(" ")[0]);
        expect(text).toContain(String(p.person.age));
        expect(text).not.toMatch(/dispatcher|driver|german|turkish|origin|ethnic|immigra/i);
        expect(text.toLowerCase()).toContain("no accent");
      }
    }
  });

  it("review #2: no persona starts in pain unless its mood says pain or hurt", () => {
    for (const id of CASES) {
      const c = loadRepoCase(id);
      for (const p of c.personas) {
        const a = personaFactory.build(c, p.id).baselineAffect;
        if (!moodSaysPain(p.mood)) {
          expect(a.label, `${id} ${p.id}`).not.toBe("distressed");
          expect(a.pain, `${id} ${p.id}`).toBe(0);
        }
      }
    }
    const chatty = personaFactory.build(loadRepoCase("pneumonia-cap-001"), "P-chatty" as PersonaId).baselineAffect;
    const distrustful = personaFactory.build(loadRepoCase("t2dm-newonset-001"), "P-distrustful" as PersonaId).baselineAffect;
    expect(chatty.label).not.toBe("distressed");
    expect(distrustful.label).not.toBe("distressed");
  });

  it("#167 (D-CM65): the pain baseline is negation-aware ('no pain' is no pain)", () => {
    for (const m of ["in pain", "chest pain, scared", "it hurts when he breathes", "sore and in pain", "not sleeping, in a lot of pain",
      "no fever and chest pain", "fine but hurting", "painful knee", "doesn't sleep because of pain", "can't walk due to the pain",
      "not working owing to back pain"]) {
      expect(moodSaysPain(m), m).toBe(true);
    }
    for (const m of ["no pain", "No pain, just tired", "not in pain", "not in any pain right now", "without pain", "doesn't hurt",
      "doesn’t really hurt", "pain-free", "painless", "denies any chest pain", "never in pain", "free of pain", "painfully shy",
      "calm, slightly annoyed", "neither tired nor in pain", "no sign of pain", "not in pain because of the tablets"]) {
      expect(moodSaysPain(m), m).toBe(false);
    }
    const c = loadRepoCase("angina-stable-001");
    const build = (mood: string) =>
      personaFactory.build({ ...c, personas: c.personas.map((p) => (p.id === "P-worrier" ? { ...p, mood } : p)) as typeof c.personas }, "P-worrier" as PersonaId);
    expect(build("anxious, no pain right now").baselineAffect.pain).toBe(0);
    expect(build("anxious, doesn't hurt at the moment").voice.baselineAffect?.pain).toBe(0);
    expect(build("anxious and in pain").baselineAffect.pain).toBe(0.4);
  });

  it("is deterministic", () => {
    const c = loadRepoCase("angina-stable-001");
    expect(personaFactory.build(c, "P-worrier" as PersonaId)).toEqual(personaFactory.build(c, "P-worrier" as PersonaId));
  });
});
