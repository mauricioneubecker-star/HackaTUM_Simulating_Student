/**
 * #218 (T-CM114 checkpoint 0, corrected after the cold review): the offline agreement replay uses the engine's own
 * predicate (real `SpeakerContext`s, `Speaker.fingerprint` after `normaliseForSpec`). A free rules-only text-runner
 * session relabelled as brain turns must replay to its own requests (every turn an exact hit); release order and cues
 * count; inputs the log does not hold make a turn uncertain; reruns with the same session id in one file are separate
 * sessions; copies of a session count once.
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
  emptySummary,
  parseLines,
  replaySession,
  sessionKey,
  splitSessions,
  type AgreementLine,
} from "./spec-agreement.js";

const ANGINA = loadRepoCase("angina-stable-001");
const LINES = [
  "Hello, what brings you in?", // turn 1 releases two facts (order matters)
  "Where exactly is the pain?",
  "Does it spread anywhere? Do you smoke?",
  "How many a day?",
  "Any family history of heart problems?",
  "What do you think it is?",
  "Let's do an X-ray.", // order without a body part: the patient asks back
  "The chest.", // the ask-back answer completes the order
  "Thank you, that's all my questions. Goodbye.", // closing: the persona's end trigger fires
];

/**
 * A free rules-only session (rule Director, template speaker) whose turns are relabelled as brain turns with a brain
 * block (no direction; the end honoured on the closing turn, where the persona's end trigger fires).
 * @returns Logged lines (opener first).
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
  return parsed.map((l) =>
    l.turn! >= 1
      ? { ...l, director: { ...l.director, source: "llm" as const, brain: l.acts?.includes("closing") ? { end: { proposed: true, honoured: true } } : {} } }
      : l,
  );
}

/**
 * Replace the line of one turn.
 * @param lines Session lines.
 * @param turn The turn.
 * @param change The new line from the old.
 * @returns The changed session.
 */
function withTurn(lines: AgreementLine[], turn: number, change: (l: AgreementLine) => AgreementLine): AgreementLine[] {
  return lines.map((l) => (l.turn === turn ? change(l) : l));
}

describe("spec-agreement (#218)", () => {
  it("a rules session relabelled as brain turns replays to its own requests: every turn an exact hit under both predicates", async () => {
    const lines = await rulesSessionAsBrain();
    expect(lines[1]!.released).toHaveLength(2);
    expect(lines.find((l) => l.turn === 7)!.events).toContain("order_incomplete:xray");
    expect(lines.at(-1)!.director?.brain?.end?.honoured).toBe(true);
    const results = await replaySession(lines, ANGINA);
    expect(results).toHaveLength(LINES.length);
    expect(results.filter((r) => !r.neutral.hit || !r.strict.hit || !r.neutral.exact)).toEqual([]);
    const sum = emptySummary();
    addToSummary(sum, results);
    expect(sum.neutral).toEqual({ exactTurns: LINES.length, exactHits: LINES.length, uncertainTurns: 0, uncertainHits: 0, iceOnlyTurns: 0, iceOnlyHits: 0 });
  });

  it("release order counts (the prompt lists facts in plan order): swapped releases are an exact `releases` miss", async () => {
    const lines = withTurn(await rulesSessionAsBrain(), 1, (l) => ({ ...l, released: [...l.released!].reverse() }));
    const t1 = (await replaySession(lines, ANGINA)).find((r) => r.turn === 1)!;
    expect(t1.neutral).toEqual({ hit: false, diff: ["releases"], exact: true });
  });

  it("a release's cue counts: a carried release gets the carry cue", async () => {
    const lines = withTurn(await rulesSessionAsBrain(), 3, (l) => ({ ...l, released: l.released!.map((r, i) => (i === 0 ? { ...r, because: `carry_over:t2|${r.because}` } : r)) }));
    const t3 = (await replaySession(lines, ANGINA)).find((r) => r.turn === 3)!;
    expect(t3.neutral).toMatchObject({ hit: false, diff: ["releases"], exact: true });
  });

  it("orders count: a brain plan without the ask-back order misses on `orders`", async () => {
    const lines = withTurn(await rulesSessionAsBrain(), 7, (l) => ({ ...l, events: (l.events ?? []).filter((e) => !e.startsWith("order")) }));
    const t7 = (await replaySession(lines, ANGINA)).find((r) => r.turn === 7)!;
    expect(t7.neutral.hit).toBe(false);
    expect(t7.neutral.diff).toContain("orders");
  });

  it("a kept neutral direction misses only under `strict`; a non-neutral one under both; a dropped one never", async () => {
    const dir = (intent: "neutral" | "worry", kept = true) =>
      withTurn(lines0, 2, (l) => ({ ...l, director: { source: "llm", brain: { direction: { intent, kept } } } }));
    const lines0 = await rulesSessionAsBrain();
    const at2 = async (lines: AgreementLine[]) => (await replaySession(lines, ANGINA)).find((r) => r.turn === 2)!;
    const neutral = await at2(dir("neutral"));
    expect(neutral.neutral.hit).toBe(true);
    expect(neutral.strict).toEqual({ hit: false, diff: ["direction"], exact: true });
    const worry = await at2(dir("worry"));
    expect(worry.neutral).toEqual({ hit: false, diff: ["direction"], exact: true });
    expect((await at2(dir("worry", false))).strict.hit).toBe(true);
  });

  it("inputs the log does not hold make a turn uncertain, not a guess: no `iceReleased`, no brain block", async () => {
    const lines = (await rulesSessionAsBrain()).map((l) => {
      const { iceReleased: _i, ...rest } = l;
      return l.turn === 2 ? { ...rest, director: { source: "llm" as const } } : rest;
    });
    const results = await replaySession(lines, ANGINA);
    expect(results.every((r) => r.unknown.includes("ice"))).toBe(true);
    expect(results.find((r) => r.turn === 2)!.unknown).toEqual(["brain_block", "ice"]);
    expect(results.every((r) => r.neutral.hit && !r.neutral.exact)).toBe(true); // best guess: hit, counted apart
    const sum = emptySummary();
    addToSummary(sum, results);
    expect(sum.neutral).toMatchObject({ exactTurns: 0, uncertainTurns: LINES.length, uncertainHits: LINES.length, iceOnlyTurns: LINES.length - 1 });
    expect(sum.unknown).toEqual({ ice: LINES.length, brain_block: 1 });
  });

  it("an ICE item planned but not heard: with `iceReleased` an exact miss, with the heard-ICE proxy an uncertain hit", async () => {
    const base = await rulesSessionAsBrain();
    expect(base[1]!.iceReleased).toEqual(["I-expect"]);
    const unheard = withTurn(base, 1, (l) => ({ ...l, iceRevealed: [] }));
    const exact = (await replaySession(unheard, ANGINA)).find((r) => r.turn === 1)!;
    expect(exact.neutral.hit).toBe(true); // the plan is what counts, not what was heard
    const brainPlannedMore = withTurn(base, 1, (l) => ({ ...l, iceReleased: ["I-expect", "I-concern"], iceRevealed: ["I-expect"] }));
    expect((await replaySession(brainPlannedMore, ANGINA)).find((r) => r.turn === 1)!.neutral).toEqual({ hit: false, diff: ["ice"], exact: true });
    const proxy = withTurn(base, 1, (l) => {
      const { iceReleased: _i, ...rest } = l;
      return { ...rest, iceRevealed: [] };
    });
    const t1 = (await replaySession(proxy, ANGINA)).find((r) => r.turn === 1)!;
    expect(t1.neutral).toEqual({ hit: false, diff: ["ice"], exact: false }); // a false miss of the proxy, flagged
  });

  it("two runs with the same session id in one file are two sessions (turn goes back, or a session start line)", async () => {
    const lines = await rulesSessionAsBrain();
    const rerun = lines.map((l) => (l.turn === 2 ? { ...l, patientHeard: `${l.patientHeard ?? ""} (rerun)` } : l));
    expect(splitSessions([...lines, ...rerun]).map((s) => s.lines.length)).toEqual([lines.length, lines.length]);
    const start = { kind: "session", phase: "start", sessionId: lines[0]!.sessionId, switches: { SLOW_BRAIN: "off" } };
    const split = splitSessions(parseLines([start, ...lines.slice(0, 3), start, ...lines.slice(3)].map((l) => JSON.stringify(l)).join("\n")));
    expect(split.map((s) => s.lines.length)).toEqual([3, lines.length - 3]);
    expect(split[0]!.switches).toEqual({ SLOW_BRAIN: "off" });
    const dir = mkdtempSync(join(tmpdir(), "spec-agreement-"));
    writeFileSync(join(dir, "both.jsonl"), [...lines, ...rerun].map((l) => JSON.stringify(l)).join("\n"));
    const sum = await agreementOf([dir], findRepoRoot());
    expect(sum.sessions).toBe(2);
    expect(sum.turns).toBe(2 * LINES.length);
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
