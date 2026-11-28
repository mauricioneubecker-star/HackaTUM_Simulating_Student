/**
 * T-LM13 (#135 follow-up): the deterministic order matcher. Pure; positives, negatives, past-test questions, the
 * body-part answer and the region guard for brain orders.
 */
import { describe, expect, it } from "vitest";
import {
  bodyPartAnswer,
  fallbackOrders,
  matchOrders,
  orderFallbackEvent,
  reconcileOrderRegions,
  withoutOrderWords,
} from "../../src/diagnostics/orderMatcher.js";
import { evidenceInUtterance } from "../../src/director/brainGuard.js";
import { NO_ORDER_PROBES } from "../fixtures/orderProbes.js";

/**
 * @param text Utterance.
 * @returns The matched orders as `method[:region|:other]`.
 */
const read = (text: string): string[] =>
  matchOrders(text).map((o) => `${o.method}${o.region ? `:${o.region}` : o.regionUnknown ? ":other" : ""}`);

describe("matchOrders: clear order intents", () => {
  it.each<[string, string[]]>([
    // The live failures (logs 2026-11-28).
    ["Hi, let's do a x-ray.", ["xray"]],
    ["lets do a chest xray", ["xray:chest"]],
    ["Let's do MRI", ["mri"]],
    ["lets do an x-ray", ["xray"]],
    ["Let's do an X-ray of your leg.", ["xray:other"]],
    // Order phrasings.
    ["Let's get a chest X-ray", ["xray:chest"]],
    ["Let's order a blood count.", ["labs"]],
    ["lets order a xray", ["xray"]],
    ["Well, let's then do an X-ray.", ["xray"]],
    ["And maybe let's finish it off with a blood count.", ["labs"]],
    ["Let's arrange an ECG.", ["ecg"]],
    ["I'll order an ECG.", ["ecg"]],
    ["I will order an X-Ray", ["xray"]],
    ["I will do a head X-Ray", ["xray:head"]],
    ["I will order a chest xray", ["xray:chest"]],
    ["We'll do an MRI of the knee.", ["mri:knee"]],
    ["We will also do an ECG.", ["ecg"]],
    ["I'd like to do an X-ray of your hand.", ["xray:hand"]],
    ["I would like to order some bloods.", ["labs"]],
    ["Can we get an ECG?", ["ecg"]],
    ["Could we do some blood tests?", ["labs"]],
    ["I'm going to order a chest X-ray.", ["xray:chest"]],
    ["I'm ordering an EKG now.", ["ecg"]],
    ["Let me order some blood work.", ["labs"]],
    ["Get a chest X-ray, please.", ["xray:chest"]],
    ["Okay, maybe also do an MRI. Hehe", ["mri"]],
    ["Order an electrocardiogram.", ["ecg"]],
    ["You need an X-ray of your lower back.", ["xray:lumbar_spine"]],
    ["How about an MRI of the head?", ["mri:head"]],
    ["Why don't we do an ECG?", ["ecg"]],
    // Synonyms.
    ["Let's do an x ray of the lungs.", ["xray:chest"]],
    ["Let's do a radiograph of the thorax.", ["xray:chest"]],
    ["Let's do an MR scan of the brain.", ["mri:head"]],
    ["Let's do an X-ray of the skull.", ["xray:head"]],
    ["Let's do an X-ray of your wrist.", ["xray:hand"]],
    ["Let's do an X-ray of your fingers.", ["xray:hand"]],
    ["Let's do an MRI of the lumbar spine.", ["mri:lumbar_spine"]],
    ["Let's do a lumbar X-ray.", ["xray:lumbar_spine"]],
    ["Let's do an MRI of your spine.", ["mri:lumbar_spine"]],
    ["Let's do an X-ray of your back.", ["xray:lumbar_spine"]],
    ["Let's do a knee MRI.", ["mri:knee"]],
    ["Let's get some labs.", ["labs"]],
    ["Let's do a full blood count.", ["labs"]],
    // Other body parts: region unknown.
    ["Let's do an X-ray of your shoulder.", ["xray:other"]],
    ["Let's do an MRI of the foot.", ["mri:other"]],
    ["Let's do an X-ray of your left ankle.", ["xray:other"]],
    ["I'll order an X-ray of the neck.", ["xray:other"]],
    ["Let's do an X-ray of your upper back.", ["xray:other"]],
    // Several orders in one turn.
    ["Let's get an ECG and an X-ray.", ["ecg", "xray"]],
    ["Let's get some bloods and an ECG.", ["labs", "ecg"]],
    ["Let's do an X-ray of the chest and the knee.", ["xray:chest", "xray:knee"]],
    ["Let's do an MRI instead of an X-ray.", ["mri"]],
    ["Do you smoke? And let's get an X-ray.", ["xray"]],
    ["Does your chest hurt? I'll order a chest X-ray.", ["xray:chest"]],
    ["No, let's do an X-ray.", ["xray"]],
    ["We don't need an ECG, but let's do an X-ray.", ["xray"]],
  ])("%s → %j", (text, want) => {
    expect(read(text)).toEqual(want);
  });
});

describe("matchOrders: no order", () => {
  it.each<string>([
    // Questions about past tests or results.
    "Have you ever had an X-ray?",
    "Have you ever had a chest X-ray?",
    "Did they do an ECG?",
    "When was your last blood test?",
    "Did you get an MRI before?",
    "Has anyone done an ECG on you?",
    "What did the X-ray show?",
    "Can we get your old X-rays?",
    "Let's talk about your blood test results.",
    "Was the MRI normal?",
    "Any X-rays in the past few years, did you have one?",
    // Negations.
    "Let's not do an MRI.",
    "We don't need an X-ray.",
    "I don't think we need an ECG.",
    "No need for an X-ray.",
    "We won't do an MRI today.",
    "Let's skip the blood tests.",
    // No order phrasing, or no test.
    "An X-ray?",
    "Do you know what an MRI is?",
    "Are you afraid of X-rays?",
    "Let's talk about your chest pain.",
    "I'll ask you a few questions about your health.",
    "The chest.",
    "Of your chest.",
    "Do you smoke?",
    "My knee hurts when I run, do you know an X-ray place?",
    "",
  ])("%j → nothing", (text) => {
    expect(matchOrders(text)).toEqual([]);
  });
});

describe("matchOrders: evidence", () => {
  it("is the original words from the trigger to the test / body part, found by the brain guard's evidence check", () => {
    for (const text of ["Hi, let's do a x-ray.", "Let's do an X-ray of your leg.", "I'll order a chest X-ray.", "Can we get an ECG?"]) {
      for (const o of matchOrders(text)) {
        expect(text.slice(o.start, o.end)).toBe(o.evidence);
        expect(evidenceInUtterance(o.evidence, text), text).toBe(true);
      }
    }
    expect(matchOrders("Hi, let's do a x-ray.")[0]?.evidence).toBe("do a x-ray");
    expect(matchOrders("Let's do an X-ray of your leg.")[0]?.evidence).toBe("do an X-ray of your leg");
    expect(matchOrders("You need an X-ray of your lower back.")[0]?.evidence).toBe("need an X-ray of your lower back");
    expect(matchOrders("Get a chest X-ray, please.")[0]?.evidence).toBe("Get a chest X-ray");
    expect(matchOrders("Let's get an ECG and an X-ray.").map((o) => o.evidence)).toEqual(["get an ECG", "X-ray"]);
  });

  it("is narrow: words before the trigger stay outside it (review: a history question in the same sentence)", () => {
    const text = "So about your back pain, let's do an X-ray of your knee.";
    const [o] = matchOrders(text);
    expect(o?.evidence).toBe("do an X-ray of your knee");
    expect(withoutOrderWords(text, matchOrders(text)).replace(/\s+/g, " ").trim()).toBe("So about your back pain, let's .");
  });

  it("withoutOrderWords blanks the order words and keeps the rest", () => {
    const text = "Does your chest hurt? I'll order a chest X-ray.";
    const rest = withoutOrderWords(text, matchOrders(text));
    expect(rest).toHaveLength(text.length);
    expect(rest.replace(/\s+/g, " ").trim()).toBe("Does your chest hurt? I'll .");
    const only = "Let's do a chest x-ray.";
    expect(withoutOrderWords(only, matchOrders(only)).replace(/[^\p{L}]/gu, "")).toBe("Lets");
  });
});

describe("bodyPartAnswer", () => {
  it.each<[string, ReturnType<typeof bodyPartAnswer>]>([
    ["The chest.", { region: "chest", methods: [] }],
    ["Of your chest.", { region: "chest", methods: [] }],
    ["My knee.", { region: "knee", methods: [] }],
    ["Lower back.", { region: "lumbar_spine", methods: [] }],
    ["Um, the head, please.", { region: "head", methods: [] }],
    ["my leg", { regionUnknown: true, methods: [] }],
    ["The left shoulder.", { regionUnknown: true, methods: [] }],
    ["An MRI of the knee", { region: "knee", methods: ["mri"] }],
    ["Hello.", undefined],
    ["Does your chest hurt?", undefined],
    ["Your chest?", undefined],
    ["The chest and the knee.", undefined],
    ["Blood test of the hand", undefined],
    ["Tell me more about the pain in your chest", undefined],
  ])("%j → %j", (text, want) => {
    expect(bodyPartAnswer(text)).toEqual(want);
  });
});

describe("fallbackOrders", () => {
  it("answers a pending ask-back with the body part, for the pending methods", () => {
    expect(fallbackOrders("The chest.", ["xray"])).toEqual([expect.objectContaining({ method: "xray", region: "chest" })]);
    expect(fallbackOrders("my leg", ["mri"])).toEqual([expect.objectContaining({ method: "mri", regionUnknown: true })]);
    expect(fallbackOrders("The chest.", [])).toEqual([]);
    expect(fallbackOrders("Do you smoke?", ["xray"])).toEqual([]);
  });

  it("a full order wins over the ask-back reading", () => {
    expect(fallbackOrders("Let's do an MRI of the knee.", ["xray"]).map((o) => [o.method, o.region])).toEqual([["mri", "knee"]]);
  });

  it("orderFallbackEvent names method and region", () => {
    expect(orderFallbackEvent({ method: "xray", region: "chest" })).toBe("order_fallback:xray:chest");
    expect(orderFallbackEvent({ method: "xray", regionUnknown: true })).toBe("order_fallback:xray:other");
    expect(orderFallbackEvent({ method: "labs" })).toBe("order_fallback:labs");
  });
});

describe("reconcileOrderRegions: the region guard for brain orders", () => {
  it("drops a region the utterance does not name (live: 'lets do an x-ray' → chest invented)", () => {
    const r = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "x-ray" }], "lets do an x-ray", []);
    expect(r.orders).toEqual([{ method: "xray", evidence: "x-ray" }]);
    expect(r.events).toEqual(["order_region_dropped:xray:chest"]);
  });

  it("keeps a named region, by synonym too", () => {
    for (const [text, region] of [
      ["Let's do a chest X-ray.", "chest"],
      ["Let's do an X-ray of your lungs.", "chest"],
      ["I'll order an MRI of your lower back.", "lumbar_spine"],
      ["Let's do an X-ray of the wrist.", "hand"],
    ] as const) {
      const r = reconcileOrderRegions([{ method: region === "lumbar_spine" ? "mri" : "xray", region, evidence: "x" }], text, []);
      expect(r.orders, text).toEqual([expect.objectContaining({ region })]);
      expect(r.events, text).toEqual([]);
    }
  });

  it("takes the one region the utterance names instead of a wrong one", () => {
    const r = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "x-ray" }], "Let's do an X-ray of your knee.", []);
    expect(r.orders).toEqual([{ method: "xray", region: "knee", evidence: "x-ray" }]);
    expect(r.events).toEqual(["order_region_set:xray:knee"]);
  });

  it("another body part named: regionUnknown; none named: regionUnknown dropped too", () => {
    expect(reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "x" }], "Let's do an X-ray of your leg.", []).orders).toEqual([
      { method: "xray", regionUnknown: true, evidence: "x" },
    ]);
    const r = reconcileOrderRegions([{ method: "mri", regionUnknown: true, evidence: "x" }], "Let's do an MRI.", []);
    expect(r.orders).toEqual([{ method: "mri", evidence: "x" }]);
    expect(r.events).toEqual(["order_region_dropped:mri:other"]);
  });

  it("an answer to the pending ask-back keeps the brain's region, and fills a missing one from the answer", () => {
    expect(reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "chest" }], "That one, the thoracic area", ["xray"]).orders).toEqual([
      { method: "xray", region: "chest", evidence: "chest" },
    ]);
    const r = reconcileOrderRegions([{ method: "xray", evidence: "knee" }], "My knee.", ["xray"]);
    expect(r.orders).toEqual([{ method: "xray", region: "knee", evidence: "knee" }]);
  });

  it("labs / ECG and malformed items pass unchanged; a non-list is no orders", () => {
    const items = [{ method: "labs", evidence: "bloods" }, null, "x", { method: "ecg", region: "chest", evidence: "ecg" }];
    expect(reconcileOrderRegions(items, "Let's get bloods and an ECG.", []).orders).toEqual(items);
    expect(reconcileOrderRegions(undefined, "x", [])).toEqual({ orders: [], events: [] });
  });
});

describe("matchOrders: review probes order nothing (round 1)", () => {
  it.each(NO_ORDER_PROBES.flatMap((text) => (["full", "explicit"] as const).map((mode) => [text, mode] as const)))(
    "%j (%s) → nothing",
    (text, mode) => {
      expect(matchOrders(text, mode)).toEqual([]);
    },
  );
});

describe("matchOrders: explicit mode (brain path) reads only explicit order clauses", () => {
  it.each<[string, string[]]>([
    // The live failures stay fixed with a valid brain decision next to them.
    ["Hi, let's do a x-ray.", ["xray"]],
    ["lets do a chest xray", ["xray:chest"]],
    ["Let's do MRI", ["mri"]],
    ["lets do an x-ray", ["xray"]],
    ["Let's do an X-ray of your leg.", ["xray:other"]],
    // The explicit triggers.
    ["I'll order an ECG.", ["ecg"]],
    ["I will order a chest xray", ["xray:chest"]],
    ["We'll do an MRI of the knee.", ["mri:knee"]],
    ["I'm going to order a chest X-ray.", ["xray:chest"]],
    ["Let me order some blood work.", ["labs"]],
    ["Let me arrange an MRI of your lower back.", ["mri:lumbar_spine"]],
    ["Can we get an ECG?", ["ecg"]],
    ["Could I order some bloods?", ["labs"]],
    ["Shall we do a chest X-ray?", ["xray:chest"]],
    ["How about we do an X-ray of your hand?", ["xray:hand"]],
    ["How about getting some bloods?", ["labs"]],
    ["Why don't we do an ECG?", ["ecg"]],
    ["Okay, so let's also do an ECG.", ["ecg"]],
    ["Do you smoke? And let's get an X-ray.", ["xray"]],
    ["We don't need an ECG, but let's do an X-ray.", ["xray"]],
    ["Let's get an ECG and an X-ray.", ["ecg", "xray"]],
  ])("%s → %j", (text, want) => {
    expect(read2(text, "explicit")).toEqual(want);
  });

  it.each<string>([
    // Read in full mode (brain failed), but not next to a valid brain decision.
    "Get a chest X-ray, please.",
    "Okay, maybe also do an MRI.",
    "You need an X-ray of your lower back.",
    "I'd like to do an X-ray of your hand.",
    "How about an MRI of the head?",
    "I'm ordering an EKG now.",
    "Let me get some bloods.",
    "I think we should do an X-ray.",
    "So I think let's do an X-ray.",
  ])("%j → nothing in explicit mode, an order in full mode", (text) => {
    expect(matchOrders(text, "explicit")).toEqual([]);
    expect(matchOrders(text, "full")).not.toEqual([]);
  });
});

describe("matchOrders: past markers, conditionals and fillers (round 1)", () => {
  it.each<[string, string[]]>([
    // Past markers count only up to the end of the test word's clause.
    ["Let's do an ECG, and then we can talk about how you were feeling.", ["ecg"]],
    ["Let's do an X-ray, the last one was years ago.", ["xray"]],
    ["Let's do an X-ray before we start any treatment.", ["xray"]],
    // A polite "if" keeps the order.
    ["Let's do an X-ray, if that's okay.", ["xray"]],
    ["Let's do an X-ray if you don't mind.", ["xray"]],
    // Spoken fillers before the body part.
    ["Let's do an X-ray, um, of your chest.", ["xray:chest"]],
    ["Let's do an X-ray uh of the knee.", ["xray:knee"]],
    // Body parts joined by "or" are a choice: no region (the patient asks back).
    ["Let's do an X-ray of the chest or the knee.", ["xray"]],
    // Weak verbs order with the test word right after.
    ["Let's take a chest X-ray.", ["xray:chest"]],
    ["And maybe let's finish it off with a blood count.", ["labs"]],
  ])("%s → %j", (text, want) => {
    expect(read(text)).toEqual(want);
  });
});

describe("reconcileOrderRegions: review round 1", () => {
  it("keeps the brain's region when its body word stands anywhere in the utterance", () => {
    for (const text of ["Let's do an X-ray, um, of your chest.", "chest, let's do an x-ray", "Let's do an X-ray like your chest one", "Does your chest hurt? Let's do an X-ray."]) {
      const r = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "x-ray" }], text, []);
      expect(r.orders, text).toEqual([{ method: "xray", region: "chest", evidence: "x-ray" }]);
      expect(r.events, text).toEqual([]);
    }
  });

  it("drops a region whose body word is nowhere in the utterance", () => {
    const r = reconcileOrderRegions([{ method: "xray", region: "head", evidence: "x-ray" }], "chest, let's do an x-ray", []);
    expect(r.orders).toEqual([{ method: "xray", evidence: "x-ray" }]);
    expect(r.events).toEqual(["order_region_dropped:xray:head"]);
  });

  it("a body part next to the test word wins over one elsewhere", () => {
    const r = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "x-ray" }], "My chest is fine, let's do an X-ray of your knee.", []);
    expect(r.orders).toEqual([{ method: "xray", region: "knee", evidence: "x-ray" }]);
    expect(r.events).toEqual(["order_region_set:xray:knee"]);
  });

  it("a pending ask-back: a body-part answer naming another region (or an uncovered body part) replaces the brain's", () => {
    const knee = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "knee" }], "My knee.", ["xray"]);
    expect(knee.orders).toEqual([{ method: "xray", region: "knee", evidence: "knee" }]);
    expect(knee.events).toEqual(["order_region_set:xray:knee"]);
    const leg = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "leg" }], "My leg.", ["xray"]);
    expect(leg.orders).toEqual([{ method: "xray", regionUnknown: true, evidence: "leg" }]);
    expect(leg.events).toEqual(["order_region_set:xray:other"]);
    const same = reconcileOrderRegions([{ method: "xray", region: "chest", evidence: "chest" }], "The chest.", ["xray"]);
    expect(same.orders).toEqual([{ method: "xray", region: "chest", evidence: "chest" }]);
    expect(same.events).toEqual([]);
  });
});

/**
 * @param text Utterance.
 * @param mode Match mode.
 * @returns The matched orders as `method[:region|:other]`.
 */
function read2(text: string, mode: "full" | "explicit"): string[] {
  return matchOrders(text, mode).map((o) => `${o.method}${o.region ? `:${o.region}` : o.regionUnknown ? ":other" : ""}`);
}
