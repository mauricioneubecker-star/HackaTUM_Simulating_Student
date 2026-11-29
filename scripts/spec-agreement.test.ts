/**
 * #218 (T-CM114 checkpoint 0): the offline agreement replay. A free rules-only text-runner session relabelled as brain
 * turns must replay to its own plans (every turn a hit: the replay reconstructs the logged state); a changed field
 * is reported under its name; the direction counts per predicate; copies of a session count once.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PersonaId } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { findRepoRoot } from "../packages/engine/src/engine/config.js";
import { createEngineFactory } from "../packages/engine/src/engine/factory.js";
import { replay, type EvalScript } from "../packages/engine/src/eval/replay.js";
import { FakeLlmClient } from "../packages/engine/src/llm/fake.js";
import {
  addToSummary,
  agreementOf,
  compareTurn,
  emptySummary,
  replaySession,
  sessionKey,
  turnLinesOf,
  type AgreementLine,
} from "./spec-agreement.js";

const ANGINA = loadRepoCase("angina-stable-001");
const LINES = [
  "Hello, what brings you in?",
  "Where exactly is the pain?",
  "Does it spread anywhere?",
  "Do you smoke?",
  "How many a day?",
  "Any family history of heart problems?",
  "Thank you, that is all.",
];

/**
 * A free rules-only session (rule Director, template speaker), its brain turns faked by relabelling `director.source`.
 * @returns Logged turn lines.
 */
async function rulesSessionAsBrain(): Promise<AgreementLine[]> {
  const script: EvalScript = { id: "t", description: "", caseId: "angina-stable-001", personas: ["P-worrier"], kind: "long", turns: LINES };
  const lines = await replay(script, createEngineFactory(), {
    caseFile: ANGINA,
    personaId: "P-worrier" as PersonaId,
    llm: new FakeLlmClient(() => ""),
    config: { speaker: "template", speakerModel: "none", llmMode: "fake", director: "rules" },
  });
  const parsed = JSON.parse(JSON.stringify(lines)) as AgreementLine[];
  return turnLinesOf(parsed).map((l) => (l.turn! >= 1 ? { ...l, director: { ...l.director, source: "llm" as const } } : l));
}

const PROFILE = {
  baselineAffect: { label: "neutral", intensity: 0, anxiety: 0.2, irritation: 0, sadness: 0, pain: 0, embarrassment: 0 },
  allowedTags: [] as string[],
} as const;
const PLAN = {
  releases: [{ id: "F-smoking", toStage: "full", say: "x", because: "t" }],
  iceReleases: [],
  deflections: [],
  affect: { ...PROFILE.baselineAffect },
  rapport: 0.5,
} as unknown as Parameters<typeof compareTurn>[0];
const LINE: AgreementLine = {
  released: [{ id: "F-smoking", toStage: "full" }],
  iceRevealed: [],
  deflections: [],
  affect: { ...PROFILE.baselineAffect } as AgreementLine["affect"],
  rapport: 0.5,
  director: { source: "llm" },
};

describe("spec-agreement (#218)", () => {
  it("a rules session relabelled as brain turns replays to its own plans: every turn is a hit", async () => {
    const lines = await rulesSessionAsBrain();
    const results = await replaySession(lines, ANGINA);
    expect(results).toHaveLength(LINES.length);
    expect(results.filter((r) => r.agreement.diff.length > 0)).toEqual([]);
    const sum = emptySummary();
    addToSummary(sum, results);
    expect(sum.hitNeutralIgnored).toBe(LINES.length);
    expect(sum.hitStrict).toBe(LINES.length);
  });

  it("a release the brain withheld is a `releases` miss", () => {
    expect(compareTurn(PLAN, LINE, PROFILE, "neutral-direction-ignored").diff).toEqual([]);
    expect(compareTurn(PLAN, { ...LINE, released: [] }, PROFILE, "neutral-direction-ignored").diff).toEqual(["releases"]);
    expect(compareTurn(PLAN, { ...LINE, deflections: [{ topic: "travel", reason: "not_in_case" }] }, PROFILE, "strict").diff).toEqual(["deflections"]);
    expect(compareTurn(PLAN, { ...LINE, director: { source: "llm", brain: { end: { proposed: true, honoured: true } } } }, PROFILE, "strict").diff).toEqual(["end"]);
    expect(compareTurn(PLAN, { ...LINE, events: ["order:xray:chest"] }, PROFILE, "strict").diff).toEqual(["orders"]);
  });

  it("a kept neutral direction misses only under `strict`; a non-neutral one misses under both; a dropped one never", () => {
    const withDir = (intent: "neutral" | "worry", kept = true): AgreementLine => ({ ...LINE, director: { source: "llm", brain: { direction: { intent, kept } } } });
    expect(compareTurn(PLAN, withDir("neutral"), PROFILE, "neutral-direction-ignored").diff).toEqual([]);
    expect(compareTurn(PLAN, withDir("neutral"), PROFILE, "strict").diff).toEqual(["direction"]);
    expect(compareTurn(PLAN, withDir("worry"), PROFILE, "neutral-direction-ignored").diff).toEqual(["direction"]);
    expect(compareTurn(PLAN, withDir("worry", false), PROFILE, "strict").diff).toEqual([]);
  });

  it("the same session in two folders counts once; a rerun with other replies counts again", async () => {
    const lines = await rulesSessionAsBrain();
    const dir = mkdtempSync(join(tmpdir(), "spec-agreement-"));
    const text = lines.map((l) => JSON.stringify(l)).join("\n");
    writeFileSync(join(dir, "a.jsonl"), text);
    writeFileSync(join(dir, "copy.jsonl"), text);
    const rerun = lines.map((l) => (l.turn === 2 ? { ...l, patientHeard: `${l.patientHeard ?? ""} (rerun)` } : l));
    writeFileSync(join(dir, "rerun.jsonl"), rerun.map((l) => JSON.stringify(l)).join("\n"));
    expect(sessionKey(lines)).not.toBe(sessionKey(rerun));
    const sum = await agreementOf([dir], findRepoRoot());
    expect(sum.sessions).toBe(2);
    expect(sum.turns).toBe(2 * LINES.length);
  });
});
