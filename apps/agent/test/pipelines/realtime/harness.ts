/**
 * Test harness of pipeline A (T-CM10): a stub Encounter over the fake engine with `externalSpeaker: true`. It passes
 * `speakerPrompt` through (the shared `EncounterReply` type and the engine's `createEncounter` do not carry it yet, see
 * the T-CM10 report) and records commits. No network, no LiveKit.
 */
import type { CommitResult, EncounterCommitExtra, EncounterReply, PatientEngine, SpokenReport } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { loadRepoCase } from "@vip/shared/testing/contract";
import type { AssistantItemLike, EncounterPort, SpeechHandleLike } from "../../../src/pipelines/realtime/TurnController.js";

/** One recorded commit. */
export interface CommitRecord {
  replyId: string;
  spoken: SpokenReport;
  extra: EncounterCommitExtra;
}

/** One recorded engine call. */
export interface CallRecord {
  kind: "open" | "turn";
  text?: string;
  t0?: number;
  studentInterrupted?: boolean;
  signal?: AbortSignal;
}

/**
 * Build a stub Encounter over a fresh fake engine (`externalSpeaker: true`, angina case, P-downplayer).
 * @param opts `hold`: returns a promise every engine call waits for (to test abort / queueing); `dropPrompt`: strip the speakerPrompt.
 * @returns The encounter port, the engine, and what was recorded.
 */
export function stubEncounter(opts: { hold?: () => Promise<void> | undefined; dropPrompt?: boolean } = {}) {
  const caseFile = loadRepoCase("angina-stable-001");
  const engine: PatientEngine = fakeEngineFactory.create({
    caseFile,
    personaId: "P-downplayer",
    llm: { stream: async function* () {} },
    config: { speakerModel: "none", externalSpeaker: true },
    sessionId: "rt",
  });
  const calls: CallRecord[] = [];
  const commits: CommitRecord[] = [];
  let ended = false;
  /**
   * Wrap an engine reply as the Encounter's view plus the prompt.
   * @param r The engine reply.
   * @returns The reply with `speakerPrompt`.
   */
  const view = (r: Awaited<ReturnType<PatientEngine["open"]>>): EncounterReply => ({
    replyId: r.replyId,
    turn: r.turn,
    emotion: { label: r.plan.affect.label, intensity: r.plan.affect.intensity },
    tts: r.tts,
    text: r.text,
    ending: r.plan.end !== undefined,
    done: r.done.then((d) => ({ clean: d.clean, aborted: d.aborted })),
    ...(r.speakerPrompt && !opts.dropPrompt ? { speakerPrompt: r.speakerPrompt } : {}),
  });
  const encounter: EncounterPort = {
    get ended() {
      return ended;
    },
    async open(o) {
      calls.push({ kind: "open", ...(o?.t0 !== undefined ? { t0: o.t0 } : {}), ...(o?.signal ? { signal: o.signal } : {}) });
      await opts.hold?.();
      return view(await engine.open(o?.signal));
    },
    async turn(text, o) {
      calls.push({
        kind: "turn",
        text,
        ...(o?.t0 !== undefined ? { t0: o.t0 } : {}),
        ...(o?.studentInterrupted !== undefined ? { studentInterrupted: o.studentInterrupted } : {}),
        ...(o?.signal ? { signal: o.signal } : {}),
      });
      await opts.hold?.();
      return view(await engine.respond(text, o?.signal ? { signal: o.signal } : undefined));
    },
    async commit(replyId, spoken, extra = {}): Promise<CommitResult> {
      commits.push({ replyId, spoken, extra });
      return engine.commit(replyId, spoken);
    },
  };
  return {
    encounter,
    engine,
    calls,
    commits,
    /** @returns Nothing; marks the encounter as ended. */
    end: (): void => {
      ended = true;
    },
  };
}

/** @returns A promise that resolves on the next macrotask (lets pending microtasks and 15 ms word timers settle). */
export const tick = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A fake LiveKit `SpeechHandle`: finish it with the chat items the speech produced (and optionally an error). */
export class FakeHandle implements SpeechHandleLike {
  private items: AssistantItemLike[] = [];
  private err: unknown;
  private readonly cbs: Array<(sh: SpeechHandleLike) => void> = [];

  /**
   * @param cb Done callback.
   * @returns Nothing.
   */
  addDoneCallback(cb: (sh: SpeechHandleLike) => void): void {
    this.cbs.push(cb);
  }

  /** @returns The chat items set by `finish`. */
  get chatItems(): readonly AssistantItemLike[] {
    return this.items;
  }

  /** @returns The error set by `finish`. */
  exception(): unknown {
    return this.err;
  }

  /**
   * Add a chat item after the handle was done (LiveKit's `_itemAdded` still pushes it).
   * @param item The item.
   * @returns Nothing.
   */
  addItem(item: AssistantItemLike): void {
    this.items = [...this.items, item];
  }

  /**
   * End the speech.
   * @param items Chat items it produced (none: barge-in before any audio, or a failure).
   * @param err Error it ended with.
   * @returns Nothing.
   */
  finish(items: AssistantItemLike[] = [], err?: unknown): void {
    this.items = items;
    this.err = err;
    for (const cb of this.cbs) cb(this);
  }
}

/**
 * An assistant chat item.
 * @param textContent Heard text.
 * @param interrupted Whether it was cut off.
 * @returns The item.
 */
export const assistantItem = (textContent: string, interrupted = false): AssistantItemLike => ({
  type: "message",
  role: "assistant",
  textContent,
  interrupted,
});
