/** #213 (D-CM101): the rules that pick the filler category, with no TTS and no model. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { personaFactory, readZone } from "@vip/engine";
import type { MvpCaseFile, PersonaId } from "@vip/shared";
import {
  chooseFiller,
  fillerSlowMs,
  lieTopicsOf,
  FILLER_SLOW_MS_DEFAULT,
  type FillerCaseInfo,
} from "../src/pipelines/cascade/fillerChoice.js";

const NO_LIE: FillerCaseInfo = { lieTopics: new Set(), lieTell: false };
const pick = (transcript: string, extra: Partial<Parameters<typeof chooseFiller>[0]> = {}, info = NO_LIE, slow?: number) =>
  chooseFiller({ transcript, ...extra }, info, slow);

describe("chooseFiller: topic and act to category", () => {
  it.each([
    ["Do you drink alcohol?", "hesitant"],
    ["Do you smoke?", "hesitant"],
    ["Do you use any recreational drugs?", "hesitant"],
    ["Are you sexually active?", "hesitant"],
    ["Are you taking any medication?", "hesitant"],
    ["How are you feeling about all this?", "hesitant"],
    ["Is there a lot of stress at work?", "hesitant"],
  ])("sensitive: %s -> %s", (text, category) => {
    expect(pick(text).category).toBe(category);
    expect(pick(text).reason).toBe("sensitive");
  });

  it.each(["Do you ever use drugs?", "Are you feeling low?", "Have you had thoughts of harming yourself?", "Are you pregnant?"])(
    "lexicon fallback (D-CM105): %s -> hesitant",
    (text) => {
      expect(pick(text)).toMatchObject({ category: "hesitant", reason: "sensitive" });
    },
  );

  it.each(["Why did you come in today?", "What's been going on?", "How is this affecting your daily life?", "What painkillers have you taken?"])(
    "lexicon fallback (D-CM105): %s -> thinking",
    (text) => {
      expect(pick(text)).toMatchObject({ category: "thinking", reason: "open" });
    },
  );

  it("open question -> thinking", () => {
    expect(pick("Tell me more about the headaches").category).toBe("thinking");
    expect(pick("What do you think is causing this?").category).toBe("thinking");
  });

  it("simple yes/no question -> quick", () => {
    expect(pick("Do you have any allergies?")).toMatchObject({ category: "quick", reason: "closed" });
  });

  it("greeting, closing, small talk -> none", () => {
    expect(pick("Hello, good morning").category).toBeUndefined();
    expect(pick("Thank you, that's all, goodbye").category).toBeUndefined();
    expect(pick("Nice weather today, isn't it").category).toBeUndefined();
  });

  it("a plain fact lookup (no yes/no, no open question) -> none", () => {
    expect(pick("Where exactly is the pain").category).toBeUndefined();
  });

  it("an unclassifiable (empty) transcript falls back to thinking, gated by the random rate", () => {
    expect(pick("")).toMatchObject({ category: "thinking", reason: "fallback", gated: true });
  });
});

describe("chooseFiller: mood (zone against the persona baseline, D-CM105)", () => {
  it("stirred / strongly stirred -> emotional, also over a sensitive topic; usual or relieved does not", () => {
    expect(pick("Do you smoke?", { zone: "strongly_stirred" }).category).toBe("emotional");
    expect(pick("Do you smoke?", { zone: "stirred" }).category).toBe("emotional");
    expect(pick("Do you smoke?", { zone: "usual" }).category).toBe("hesitant");
    expect(pick("Do you smoke?", { zone: "relieved" }).category).toBe("hesitant");
  });

  it("greeting stays silent even when stirred", () => {
    expect(pick("Hello", { zone: "strongly_stirred" }).category).toBeUndefined();
  });

  /** Regression (filler-eval): Nina rests at concerned 0.66, which the old absolute 0.6 rule read as stirred on turn 1. */
  describe("Nina (migraine-noaura-001 / P-overthinker) with her real baseline", () => {
    const caseFile = JSON.parse(
      readFileSync(new URL("../../../cases/migraine-noaura-001.case.json", import.meta.url), "utf8"),
    ) as MvpCaseFile;
    const profile = personaFactory.build(caseFile, "P-overthinker" as PersonaId);
    const info = lieTopicsOf(caseFile, "P-overthinker");

    it("her resting affect is usual (not emotional), a caught-lie style spike is stirred (emotional)", () => {
      expect(profile.baselineAffect.intensity).toBeGreaterThanOrEqual(0.6); // the old rule's trigger
      expect(readZone(profile.baselineAffect, profile.baselineAffect).zone).toBe("usual");
      const first = chooseFiller(
        { transcript: "Hi, what brings you in today?", zone: readZone(profile.baselineAffect, profile.baselineAffect).zone },
        info,
      );
      expect(first.category).not.toBe("emotional");
      const spike = { ...profile.baselineAffect, embarrassment: profile.baselineAffect.embarrassment + 0.15 };
      const zone = readZone(spike, profile.baselineAffect).zone;
      expect(zone).toBe("stirred");
      expect(chooseFiller({ transcript: "Which tablets do you take for it?", zone }, info).category).toBe("emotional");
    });

    it("the lie tell plays on the medication question while she rests at her baseline", () => {
      const zone = readZone(profile.baselineAffect, profile.baselineAffect).zone;
      expect(chooseFiller({ transcript: "Are you taking any medication?", zone }, info)).toMatchObject({
        category: "hesitant",
        reason: "lie_tell",
      });
    });
  });
});

describe("chooseFiller: at most 2 fillers in a row (D-CM105)", () => {
  it("the third consecutive turn that would get a filler gets none", () => {
    expect(pick("Do you have any allergies?", { streak: 1 }).category).toBe("quick");
    expect(pick("Do you have any allergies?", { streak: 2 })).toMatchObject({ category: undefined, reason: "streak" });
    expect(pick("Do you smoke?", { streak: 3 }).category).toBeUndefined();
  });

  it("an emotional patient is exempt", () => {
    expect(pick("Do you smoke?", { streak: 2, zone: "stirred" }).category).toBe("emotional");
  });

  it("also caps the slow override and the classification fallback", () => {
    expect(pick("Where exactly is the pain", { streak: 2, endpointingMs: 3000 }).category).toBeUndefined();
    expect(pick("", { streak: 2, endpointingMs: 3000 }).category).toBeUndefined();
  });
});

describe("chooseFiller: slow turns", () => {
  it("at or above the threshold a filler plays: thinking where the rules say none", () => {
    expect(pick("Where exactly is the pain", { endpointingMs: 1499 }).category).toBeUndefined();
    expect(pick("Where exactly is the pain", { endpointingMs: 1500 })).toMatchObject({ category: "thinking", reason: "slow_turn" });
    expect(pick("Where exactly is the pain", { endpointingMs: 2000 }).category).toBe("thinking");
  });

  it("never on social turns, not even slow ones (greeting, small talk, closing)", () => {
    for (const t of ["Hello, good morning", "Nice weather today, isn't it", "Thank you, that's all, goodbye"])
      expect(pick(t, { endpointingMs: 5000 })).toMatchObject({ category: undefined, reason: "social" });
  });

  it("a slow turn keeps the rule's own category", () => {
    expect(pick("Do you smoke?", { endpointingMs: 2000 }).category).toBe("hesitant");
  });

  it("a slow turn with a failed classification is not gated", () => {
    expect(pick("", { endpointingMs: 1500 })).toMatchObject({ category: "thinking", reason: "slow_turn" });
    expect(pick("", { endpointingMs: 1500 }).gated).toBeUndefined();
  });

  it("the threshold is a parameter", () => {
    expect(pick("Where exactly is the pain", { endpointingMs: 500 }, NO_LIE, 400).category).toBe("thinking");
  });

  it("FILLER_SLOW_MS: default 1500, env overrides, invalid values fall back", () => {
    expect(fillerSlowMs({})).toBe(FILLER_SLOW_MS_DEFAULT);
    expect(FILLER_SLOW_MS_DEFAULT).toBe(1500);
    expect(fillerSlowMs({ FILLER_SLOW_MS: "1200" })).toBe(1200);
    expect(fillerSlowMs({ FILLER_SLOW_MS: "abc" })).toBe(1500);
    expect(fillerSlowMs({ FILLER_SLOW_MS: "-5" })).toBe(1500);
  });
});

describe("chooseFiller: lie tell", () => {
  const lie = (lieTell: boolean): FillerCaseInfo => ({ lieTopics: new Set(["medication"]), lieTell });

  it("opt-in on: a question on the lie topic is hesitant (the tell)", () => {
    expect(pick("Are you taking any medication?", {}, lie(true))).toMatchObject({ category: "hesitant", reason: "lie_tell" });
  });

  it("opt-in off: the lie topic gets the normal rule but never hesitant", () => {
    expect(pick("Are you taking any medication?", {}, lie(false)).category).toBe("quick"); // closed question, not hesitant
    expect(pick("Tell me about the tablets you take for it", {}, lie(false)).category).not.toBe("hesitant");
  });

  it("opt-in on does not make other sensitive topics differ, and off leaves other topics hesitant", () => {
    expect(pick("Do you smoke?", {}, lie(false)).category).toBe("hesitant");
  });
});

describe("lieTopicsOf", () => {
  const caseFile = {
    medical: {
      facts: [
        { id: "F-a", triggers: ["specific_question:medication", "asks_medication_list"] },
        { id: "F-b", triggers: ["specific_question:alcohol"], untruth: { kind: "lie", stated: "x", caughtWhen: [] } },
        { id: "F-c", triggers: ["specific_question:smoking"] },
      ],
    },
    personas: [
      { id: "P-1", factOverrides: { "F-a": { untruth: { kind: "lie", stated: "y", caughtWhen: [], fillerTell: true } } } },
      { id: "P-2", factOverrides: {} },
    ],
  } as unknown as MvpCaseFile;

  it("collects the topics of the persona's effective lies and the opt-in", () => {
    const p1 = lieTopicsOf(caseFile, "P-1");
    expect([...p1.lieTopics].sort()).toEqual(["alcohol", "medication"]);
    expect(p1.lieTell).toBe(true);
    const p2 = lieTopicsOf(caseFile, "P-2");
    expect([...p2.lieTopics]).toEqual(["alcohol"]);
    expect(p2.lieTell).toBe(false);
  });

  it("migraine-noaura-001 / P-overthinker opts in; no other persona of any case does", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const dir = new URL("../../../cases/", import.meta.url);
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".case.json"))) {
      const cf = JSON.parse(readFileSync(new URL(f, dir), "utf8")) as MvpCaseFile;
      for (const p of cf.personas) {
        const expected = cf.caseId === "migraine-noaura-001" && p.id === "P-overthinker";
        expect(lieTopicsOf(cf, p.id).lieTell, `${cf.caseId}/${p.id}`).toBe(expected);
      }
    }
  });
});
