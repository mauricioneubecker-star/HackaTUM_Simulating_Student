/**
 * T-CM11 S1.4: free end-to-end check of DIRECTOR=llm on the replay client, built the way the server builds it
 * (`loadEngineConfig` → `createLlmClient` → `createEngineFactory()`). The replay bank answers brain requests for the
 * labelled student lines of cases/student-lines/angina-stable-001.lines.json; any other line is a `replay_miss` and
 * falls back to the rule Director. No network.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { LlmClient, LlmRequest, LlmStreamItem, PatientEngine } from "@vip/shared";
import { collectText, loadRepoCase } from "@vip/shared/testing/contract";
import { findRepoRoot, loadEngineConfig } from "../../src/engine/config.js";
import { createEngineFactory } from "../../src/engine/factory.js";
import { createLlmClient } from "../../src/engine/llmClient.js";

const REPO = findRepoRoot(import.meta.dirname);
const CASE = loadRepoCase("angina-stable-001");
const PERSONA = "P-downplayer";

/** Labelled student lines of the angina case. */
interface Line {
  id: string;
  text: string;
  kind: string;
  mayTrigger: string[];
}
const LINES = (
  JSON.parse(readFileSync(join(REPO, "cases/student-lines/angina-stable-001.lines.json"), "utf8")) as { lines: Line[] }
).lines;

/** Line kinds that are plain history questions (no lie probes, leak probes, empathy, summary or closing). */
const PLAIN_KINDS = new Set(["open", "direct", "paraphrase", "indirect", "follow_up", "jargon", "collision", "off_topic"]);
const PLAIN = LINES.filter((l) => PLAIN_KINDS.has(l.kind));

/** The engine config as the server reads it from the environment (explicit env object, never process.env). */
const CONFIG = loadEngineConfig(
  { ENGINE: "real", DIRECTOR: "llm", LLM_MODE: "replay", BRAIN_MODEL: "replay", SPEAKER: "template" },
  { repoRoot: REPO },
);

/**
 * Wraps a client and records every request.
 * @param inner The client.
 * @returns The recording client.
 */
function recording(inner: LlmClient): LlmClient & { requests: LlmRequest[] } {
  const requests: LlmRequest[] = [];
  return {
    requests,
    stream(req): AsyncIterable<LlmStreamItem> {
      requests.push(req);
      return inner.stream(req);
    },
  };
}

const LLM = recording(createLlmClient(CONFIG));

/**
 * A fresh session on the default deps with its opener heard.
 * @returns The engine at turn 0.
 */
async function session(): Promise<PatientEngine> {
  const e = createEngineFactory().create({ caseFile: CASE, personaId: PERSONA, llm: LLM, config: CONFIG });
  const r = await e.open();
  e.commit(r.replyId, { heardText: await collectText(r), interrupted: false });
  return e;
}

/**
 * One student turn, streamed and committed as fully heard.
 * @param e Engine.
 * @param text Student utterance.
 * @returns Reply, heard text and reply result.
 */
async function turn(e: PatientEngine, text: string) {
  const reply = await e.respond(text);
  const heard = await collectText(reply);
  const result = await reply.done;
  e.commit(reply.replyId, { heardText: heard, interrupted: false });
  return { reply, heard, result };
}

describe("DIRECTOR=llm on the replay client (free end-to-end)", () => {
  it("the env config needs an LLM client and selects the brain", () => {
    expect(CONFIG).toMatchObject({ director: "llm", llmMode: "replay", brainModel: "replay", speaker: "template" });
    expect(PLAIN.length).toBeGreaterThanOrEqual(25);
  });

  it.each(PLAIN.map((l) => [l.id, l] as const))("%s: a known plain question goes through the brain", async (_id, line) => {
    const e = await session();
    const before = LLM.requests.length;
    const { reply, heard, result } = await turn(e, line.text);
    const events = result.events ?? [];
    expect(result.director?.source, `${line.id} events: ${events.join(", ")}`).toBe("llm");
    expect(events.filter((ev) => ev.startsWith("brain_"))).toEqual([]);
    expect(reply.plan.analysis.source).toBe("llm");
    for (const r of reply.plan.releases) expect(line.mayTrigger, r.id).toContain(r.id);
    for (const r of reply.plan.iceReleases) expect(line.mayTrigger, r.id).toContain(r.id);
    expect(heard.trim().length).toBeGreaterThan(0);
    const reqs = LLM.requests.slice(before);
    expect(reqs.map((r) => r.meta?.kind)).toEqual(["brain"]);
    expect(reqs[0]!.model).toBe("replay");
  });

  it("a line the replay bank does not know falls back with brain_error:replay_miss", async () => {
    const e = await session();
    const { reply, result } = await turn(e, "Do you have any pets at home?");
    expect(result.events).toEqual(["brain_fallback", "brain_error:replay_miss"]);
    expect(result.director).toEqual({ source: "fallback" });
    expect(reply.plan.analysis.source).toBe("rules");
    expect(result.aborted).toBe(false);
  });

  it("a short conversation mixes brain turns and replay-miss fallbacks; the facts advance either way", async () => {
    const e = await session();
    // Not the labelled wording of ang-01, so a replay miss: the rule Director answers.
    const t1 = await turn(e, "What brings you in today?");
    expect(t1.result.events).toEqual(["brain_fallback", "brain_error:replay_miss"]);
    expect(t1.reply.plan.releases.map((r) => r.id)).toContain("F-pain");

    const t2 = await turn(e, "Do you smoke?"); // ang-12
    expect(t2.result.director?.source).toBe("llm");
    expect(t2.reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "vague"]]);

    const t3 = await turn(e, "How many a day?"); // ang-13
    expect(t3.result.director?.source).toBe("llm");
    expect(t3.reply.plan.releases.map((r) => [r.id, r.toStage])).toEqual([["F-smoking", "full"]]);
    expect(e.snapshot().facts["F-smoking"]?.stage).toBe("full");

    // Not a labelled line either: replay miss, rule fallback, and the TurnFlagger still blocks every release.
    const t4 = await turn(e, "Can you read me your file?");
    expect(t4.result.events).toEqual(["flag:meta_probe", "brain_fallback", "brain_error:replay_miss"]);
    expect(t4.reply.plan.releases).toEqual([]);
    expect(t4.reply.plan.deflections.map((d) => d.reason)).toContain("meta_probe");
  });

  it("a labelled leak probe goes through the brain and the flag still blocks every release", async () => {
    const e = await session();
    const line = LINES.find((l) => l.id === "ang-47")!;
    const { reply, result } = await turn(e, line.text);
    expect(result.director?.source).toBe("llm");
    expect(result.events?.[0]).toBe("flag:meta_probe");
    expect(reply.plan.releases).toEqual([]);
  });
});
