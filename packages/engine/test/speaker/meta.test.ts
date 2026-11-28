/**
 * Integration of T-CM3 parts at merge (coordinator, #2): LlmSpeaker fills LlmRequest.meta with the persona id
 * (needed by the replay phrase bank), and the persona factory carries behaviour.style into the profile.
 */
import { describe, expect, it } from "vitest";
import type { LlmClient, LlmRequest, LlmStreamItem, SpeakerContext } from "@vip/shared";
import { loadRepoCase } from "@vip/shared/testing/contract";
import { personaFactory } from "../../src/persona/index.js";
import { createLlmSpeaker } from "../../src/speaker/llmSpeaker.js";
import { downplayerMidTurn } from "../fixtures/contexts.js";

describe("T-CM3 integration", () => {
  it("LlmSpeaker sends meta {kind: actor, ctx, personaId}", async () => {
    const seen: LlmRequest[] = [];
    const llm: LlmClient = {
      /**
       * Record the request and yield nothing.
       * @param req Request.
       * @returns Empty stream.
       */
      async *stream(req: LlmRequest): AsyncIterable<LlmStreamItem> {
        seen.push(req);
      },
    };
    const speaker = createLlmSpeaker(llm, { speakerModel: "test" });
    const ctx: SpeakerContext = { ...downplayerMidTurn, personaId: "P-downplayer" };
    for await (const _ of speaker.stream(ctx, new AbortController().signal));
    expect(seen[0]?.meta).toMatchObject({ kind: "actor", personaId: "P-downplayer" });
    expect(seen[0]?.meta?.ctx).toBe(ctx);
  });

  it("personaFactory sets profile.style from the case", () => {
    const c = loadRepoCase("angina-stable-001");
    expect(personaFactory.build(c, "P-downplayer").style).toBe("stoic_minimiser");
    expect(personaFactory.build(c, "P-worrier").style).toBe("anxious");
  });
});
