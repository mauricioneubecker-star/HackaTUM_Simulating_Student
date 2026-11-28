/**
 * #159 (D-CM61): the slow-plan keeper's memory checks and staleness, without an engine. Memory is first-write-wins;
 * a detail must be grounded in a heard patient line, must not repeat case wording (facts, ICE, biography, opener)
 * and must not touch medical social history. A plan taken more than 3 turns after its call started is dropped.
 */
import { describe, expect, it } from "vitest";
import type { PersonaId } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { SLOW_PLAN_MAX_LAG, SlowPlanKeeper } from "../../src/slowbrain/keeper.js";
import { caseStems, caseWording, groundedInPatientLines, keyGrounded, overlapsCaseWording, sameDetail, socialHistoryTopic } from "../../src/slowbrain/memoryChecks.js";
import type { SlowResult } from "../../src/slowbrain/slowBrain.js";
import type { SlowPlan } from "../../src/slowbrain/schema.js";

const ANGINA = loadRepoCase("angina-stable-001");
const FRANK = caseStems(caseWording(ANGINA, "P-downplayer" as PersonaId));

/**
 * @param improvised Details of the plan.
 * @param fromTurn Turn after which the call started.
 * @param note Note.
 * @returns A successful slow result.
 */
function ok(improvised: SlowPlan["improvised"], fromTurn = 2, note = ""): SlowResult {
  return { ok: true, fromTurn, model: "m", latencyMs: 10, plan: { moodTarget: { anxiety: 0.5 }, note, improvised } };
}

/**
 * @param lines Heard patient lines.
 * @returns A keeper with Frank's case wording, no leaks, every 2 turns.
 */
function keeper(lines: string[]): SlowPlanKeeper {
  return new SlowPlanKeeper(2, { leaks: () => [], patientLines: () => lines, caseStems: FRANK });
}

describe("memory: case wording (#159)", () => {
  it("drops the daughter's-wedding entries and the allotment / football / job ones (Frank's ICE and biography)", () => {
    for (const t of [
      "family event his daughter's wedding is coming up",
      "event daughter’s wedding",
      "allotment he was lifting at the allotment",
      "garden allotment garden",
      "hobby football fan",
      "job he's a dispatcher at a depot",
      "wife name his wife is Petra",
    ])
      expect(overlapsCaseWording(t, FRANK), t).toBe(true);
  });

  it("keeps everyday details the case does not have", () => {
    for (const t of ["dog Max", "weekend washed the car", "grandson Tim plays the trumpet", "fishing"]) expect(overlapsCaseWording(t, FRANK), t).toBe(false);
  });

  it("cold review: the overlap is checked on the value only, so a generic key does not drop a novel detail", () => {
    const k = new SlowPlanKeeper(2, { leaks: () => [], patientLines: () => ["I go fishing most Sundays."], caseStems: caseStems(["His hobbies are many."]) });
    k.ingest(ok([{ key: "hobby", value: "fishing" }]), 4);
    expect(k.memory()).toEqual(["hobby: fishing"]);
  });

  it("the keeper drops the wedding entry with slow_brain_dropped:case_wording even when the patient said it", () => {
    const k = keeper(["I can't be in hospital, my daughter's wedding is coming up."]);
    const { events } = k.ingest(ok([{ key: "family event", value: "his daughter's wedding is coming up" }]), 4);
    expect(events).toContain("slow_brain_dropped:case_wording");
    expect(k.memory()).toEqual([]);
  });
});

describe("memory: social history deny (#159)", () => {
  it("flags smoking, alcohol, travel, sleep and stress words; harmless details pass", () => {
    expect(socialHistoryTopic("drinks two pints on Fridays")).toBe("alcohol");
    expect(socialHistoryTopic("weekend: went to the pub")).toBe("alcohol");
    expect(socialHistoryTopic("quit smoking last year")).toBe("smoking");
    expect(socialHistoryTopic("holiday in Spain")).toBe("travel");
    expect(socialHistoryTopic("sleeps badly")).toBe("sleep"); // cold review: other word forms too
    expect(socialHistoryTopic("can't sleep")).toBe("sleep");
    expect(socialHistoryTopic("works with chemical cleaners")).toBe("job_exposures");
    expect(socialHistoryTopic("drinker")).toBe("alcohol");
    expect(socialHistoryTopic("cigs after dinner")).toBe("smoking");
    expect(socialHistoryTopic("takes her pills at breakfast")).toBe("medication");
    expect(socialHistoryTopic("dog: Max")).toBeUndefined();
    expect(socialHistoryTopic("singing in the choir")).toBeUndefined(); // "sing" is no "sex" / "sleep" prefix
  });

  it("the keeper drops a social-history detail with slow_brain_dropped:social_history", () => {
    const k = keeper(["On Fridays I have a pint with my brother."]);
    const { events } = k.ingest(ok([{ key: "friday", value: "a pint with his brother" }]), 4);
    expect(events).toEqual(["slow_brain_plan:10ms", "slow_brain_dropped:social_history"]);
    expect(k.memory()).toEqual([]);
  });
});

describe("memory: grounding (#159)", () => {
  const lines = ["Oh, our dog Max keeps me busy, he's a terrier.", "We washed the car on Saturday."];
  it("a value counts only when a heard patient line carries its names and most of its words", () => {
    expect(groundedInPatientLines("Max", lines)).toBe(true);
    expect(groundedInPatientLines("a terrier called Max", lines)).toBe(true);
    expect(groundedInPatientLines("washed the car", lines)).toBe(true);
    expect(groundedInPatientLines("Rex", lines)).toBe(false); // name not said
    expect(groundedInPatientLines("a terrier called Rex", lines)).toBe(false); // name must match
    expect(groundedInPatientLines("went fishing at the lake", lines)).toBe(false);
    expect(groundedInPatientLines("the", lines)).toBe(false); // nothing to check
    expect(groundedInPatientLines("Max", [])).toBe(false);
    expect(groundedInPatientLines("Grandson Tim", ["My grandson Tim visits on Sundays."])).toBe(true); // first word no anchor
    expect(groundedInPatientLines("Grandson Tom", ["My grandson Tim visits on Sundays."])).toBe(false);
  });

  it("cold review: a key of two or more words must be heard too; a one-word label passes", () => {
    expect(keyGrounded("dog", [])).toBe(true);
    expect(keyGrounded("brother Tom", ["He works at the bakery."])).toBe(false);
    expect(keyGrounded("brother Tom", ["My brother Tom works at the bakery."])).toBe(true);
    const k = keeper(["He works at the bakery."]);
    expect(k.ingest(ok([{ key: "brother Tom", value: "works at the bakery" }]), 4).events).toContain("slow_brain_dropped:ungrounded");
  });

  it("the keeper drops an ungrounded detail and keeps a grounded one", () => {
    const k = keeper(lines);
    const { events } = k.ingest(ok([{ key: "dog", value: "Max" }, { key: "cat", value: "Luna" }]), 4);
    expect(events).toContain("slow_brain_dropped:ungrounded");
    expect(k.memory()).toEqual(["dog: Max"]);
  });

  it("a keeper without patient lines (leak check only) stores nothing", () => {
    const k = new SlowPlanKeeper(2, () => []);
    k.ingest(ok([{ key: "dog", value: "Max" }]), 4);
    expect(k.memory()).toEqual([]);
  });
});

describe("memory: first-write-wins (#159)", () => {
  const lines = ["Our dog Max is old now.", "Actually the dog is called Rex, Max was the old one.", "I washed the car on Saturday."];
  it("a later plan cannot overwrite a stored detail; the same value again is no drop", () => {
    const k = keeper(lines);
    k.ingest(ok([{ key: "dog", value: "Max" }]), 2);
    const second = k.ingest(ok([{ key: "Dog ", value: "Rex" }, { key: "weekend", value: "washed the car on Saturday" }], 4), 6);
    expect(second.events).toContain("slow_brain_dropped:overwrite");
    const third = k.ingest(ok([{ key: "dog", value: "max." }], 6), 8);
    expect(third.events.filter((e) => e.startsWith("slow_brain_dropped"))).toEqual([]);
    expect(k.memory()).toEqual(["dog: Max", "weekend: washed the car on Saturday"]);
    expect(k.improvisedPairs()).toEqual([{ key: "dog", value: "Max" }, { key: "weekend", value: "washed the car on Saturday" }]);
  });

  it("cold review: a value that contains or is contained in the stored one is the same detail, not an overwrite", () => {
    expect(sameDetail("Rex", "a dog named Rex")).toBe(true);
    expect(sameDetail("Rex", "a cat named Tibbles")).toBe(false);
    expect(sameDetail("dog Rex", "a dog named Rex")).toBe(true);
    expect(sameDetail("Max", "max.")).toBe(true);
    expect(sameDetail("Max", "Maxine")).toBe(false);
    const k = keeper(["Our dog Rex is old.", "A dog named Rex, yes."]);
    k.ingest(ok([{ key: "pet", value: "dog Rex" }]), 2);
    const again = k.ingest(ok([{ key: "pet", value: "a dog named Rex" }], 4), 6);
    expect(again.events.filter((e) => e.startsWith("slow_brain_dropped"))).toEqual([]);
    expect(k.memory()).toEqual(["pet: dog Rex"]);
  });

  it("once full, new keys are dropped (slow_brain_dropped:full) and the first ones stay", () => {
    const names = ["Alder", "Birch", "Cedar", "Dogwood", "Elm", "Fir", "Ginkgo", "Hazel", "Ivy", "Juniper", "Kapok", "Larch", "Maple"];
    const k = keeper(names.map((n) => `The boat is called ${n}.`));
    const details = names.map((n, i) => ({ key: `k${i}`, value: n }));
    k.ingest(ok(details.slice(0, 8)), 2);
    const { events } = k.ingest(ok(details.slice(8), 4), 6);
    expect(events).toContain("slow_brain_dropped:full");
    expect(k.memory()).toHaveLength(12);
    expect(k.memory()[0]).toBe("k0: Alder");
  });
});

describe("staleness (#159)", () => {
  it(`a plan taken more than ${SLOW_PLAN_MAX_LAG} turns after its call started is dropped; the previous plan stays`, () => {
    const k = keeper([]);
    k.ingest(ok([], 2, "first"), 4);
    expect(k.applied(4).events).toEqual(["slow_brain_applied"]);
    expect(k.active(5)?.note).toBe("first");
    const late = k.ingest(ok([], 3, "late"), 3 + SLOW_PLAN_MAX_LAG + 1);
    expect(late.events).toContain("slow_brain_dropped:stale");
    expect(k.active(7)?.note).toBe("first");
    expect(k.applied(7).block).toMatchObject({ fromTurn: 3, error: "stale", applied: false });
  });

  it("a stale call that finishes on the turn an earlier plan is first applied keeps its own log block", () => {
    const k = keeper([]);
    k.ingest(ok([], 2, "first"), 4);
    k.ingest(ok([], 1, "late"), 6);
    const r = k.applied(6);
    expect(r.events).toEqual(["slow_brain_applied"]);
    expect(r.block).toMatchObject({ fromTurn: 1, error: "stale" });
  });

  it(`a plan taken exactly ${SLOW_PLAN_MAX_LAG} turns after its call started is used`, () => {
    const k = keeper([]);
    const { events } = k.ingest(ok([], 3, "on time"), 3 + SLOW_PLAN_MAX_LAG);
    expect(events).not.toContain("slow_brain_dropped:stale");
    expect(k.active(6)?.note).toBe("on time");
  });
});
