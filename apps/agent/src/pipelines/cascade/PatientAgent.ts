/**
 * PatientAgent (brief §4.3): the cascade hook mapping. The engine is called ONLY in `llmNode` (typed `lk.chat`
 * input never reaches `onUserTurnCompleted`); audio goes only through the session's standard audio output.
 *
 * Engine calls (review #3):
 *   - `llmNode` returns its text stream at once; the engine call (`encounter.open/turn`) runs inside the stream, so
 *     LiveKit's `cancel()` (it cancels the node's stream on interruption) aborts it through the AbortController.
 *   - Engine calls run one at a time (promise chain). A new `llmNode` aborts the previous engine call if it has not
 *     returned yet (running or still queued) and waits for it to settle before calling the Encounter again.
 *   - A reply nobody will hear is committed at once as interrupted with empty heard text (event `reply_aborted`,
 *     re-review #3), so the next turn does not wait for the Encounter's pending-commit rule (`commit_missing`, up
 *     to pendingCommitWaitMs + 150 ms): a reply that comes back after its abort (committed before the chain settles),
 *     a reply cancelled before any of its text was forwarded (LiveKit adds no assistant item for it), and a reply
 *     whose audio stream was cancelled before its first TTS frame (`ttsNode`; nothing played, so again no item, #3).
 *   - Aborts are never errors (#3): an aborted engine call, reply text or TTS request ends its stream quietly (an
 *     AbortError the engine raised for another reason is logged first); TTS / STT instances drop abort-type `error`
 *     events at the provider seam (`providers/quietAborts.ts`); the session's `error` handler skips them as a
 *     fallback (`pipelines/sessionErrors.ts`, `abort.ts`).
 *   - A user message counts as handled only once its engine call returned a reply that was not aborted. Messages
 *     whose call never reached the engine are sent along with the next turn (see `pickEngineCall`).
 *   - The opener is attempted once (`opened` is set before `encounter.open`), so an aborted or failed opener never
 *     emits a second `session_started`.
 *   - A failed engine call (not an abort) ends the reply stream empty: silently if the encounter has ended, else with
 *     a log line and a recoverable `error` state event (re-review #3).
 *
 * Latency: one `LatencyTracker` per reply (`ReplyLatencies`, keyed by replyId); t0 comes from the user message's
 * `metrics.stoppedSpeakingAt` (spoken) or the `llmNode` call time (typed); `ttsFirstAudio` is measured in `ttsNode`.
 */
import { tts as lkTts, toStream, voice } from "@livekit/agents";
import type { llm, metrics, stt } from "@livekit/agents";
import { ReadableStream } from "node:stream/web";
import type { AudioFrame } from "@livekit/rtc-node";
import type { Encounter, EncounterReply, FillerLog, PersonaProfile, QuestionTopic, VipStateEvent } from "@vip/shared";
import { isAbortError } from "../../abort.js";
import { segmentAudio } from "./segmentAudio.js";
import { cueTagFor, stripCueTags, withCueTag } from "../../avatar/cue.js";
import { filterJunkTranscripts, type JunkReason } from "../../sttJunkFilter.js";
import { LatencyTracker, ReplyLatencies } from "../../latency.js";
import type { TtsAdapter } from "../../providers/index.js";
import { pickEngineCall, takeAwaitingReply, type AwaitingReply, type ChatItemLike, type EngineCall } from "./pickEngineCall.js";
import { FILLER_LEAD_IN_GRACE_MS, framesStream, type FillerBank, type FillerCategory, type FillerMode } from "./fillers.js";
import { readZone } from "@vip/engine";
import { chooseFiller, FILLER_SLOW_MS_DEFAULT, type FillerCaseInfo } from "./fillerChoice.js";

/** Constructor options of {@link PatientAgent}. */
export interface PatientAgentOptions {
  encounter: Encounter;
  profile: PersonaProfile;
  tts: TtsAdapter;
  /**
   * #75 step 4: synthesize per sentence (`reply.segments` + `TtsAdapter.forSegment`) instead of one TTS stream per
   * reply. Default false until a live listen check confirms it (env `TTS_PER_SENTENCE=1`, cascade pipeline).
   */
  perSentenceTts?: boolean;
  /**
   * #93 CP2: put the reply's emotion as an Anam Director Notes cue (`[label] `) in front of its transcript. Off by
   * default; the cascade turns it on with `enableAvatarCues()` only when the Anam avatar joined.
   */
  avatarCues?: boolean;
  /** Logger for non-fatal problems (default console.warn). */
  log?: (line: string) => void;
  /**
   * Called for `error` events of per-reply TTS instances that are not the session TTS (LiveKit forwards only the
   * session TTS's events to the session). Default: log only.
   */
  onTtsError?: (error: TtsErrorEvent) => void;
  /**
   * Called for every `metrics_collected` (TTSMetrics) of per-reply / per-sentence TTS instances that are not the
   * session TTS (LiveKit forwards only the session TTS's metrics to `session.on(MetricsCollected)`), so the usage
   * recording (#72) sees them (#153). Default: none.
   */
  onTtsMetrics?: (m: metrics.TTSMetrics) => void;
  /** Sends one `vip.state` event (used for a recoverable `error` when an engine call fails). Default: none. */
  publish?: (e: VipStateEvent) => void;
  /** Wall clock in epoch ms (default Date.now; injectable for tests). */
  now?: () => number;
  /**
   * #98: drop junk final transcripts (`");`, "Uh", non-Latin noise) in `sttNode` before they become a user turn
   * (`sttJunkFilter.ts`; env `STT_JUNK_FILTER`, default on). Typed `lk.chat` never passes `sttNode`.
   */
  sttJunkFilter?: boolean;
  /** #85: thinking sounds played right after the student's turn (fillers.ts); absent = none. */
  fillers?: FillerBank;
  /** #202: how the thinking sound is played (fillers.ts `FillerMode`); default "early". `setFillerMode` changes it later. */
  fillerMode?: FillerMode;
  /** #202: lead-in grace in ms (default FILLER_LEAD_IN_GRACE_MS; tests shorten it). */
  fillerLeadInGraceMs?: number;
  /** #213: the persona's lie topics and lie-tell opt-in (fillerChoice.ts `lieTopicsOf`); default: no lie. */
  fillerCase?: FillerCaseInfo;
  /** #213: end-of-turn wait (ms) from which a filler always plays (default FILLER_SLOW_MS_DEFAULT; env `FILLER_SLOW_MS`). */
  fillerSlowMs?: number;
  /** Active STT prompt (`STT_PROMPT`, opt-in); transcripts echoing it are dropped as `stt_dropped:prompt_echo` (#98). */
  sttPrompt?: string;
}

/** A TTS `error` event (`TTSError` in tts/tts.d.ts; read through the exported `TTSCallbacks`). */
export type TtsErrorEvent = Parameters<lkTts.TTSCallbacks["error"]>[0];

/** How many texts of replies committed as unspoken are remembered (only the latest few can still get a late item). */
const MAX_UNSPOKEN_TEXTS = 8;
/** Max `stt_dropped:*` events carried to the next commit (a long noise burst must not bloat one log line). */
const MAX_STT_EVENTS = 10;

/**
 * Consume a reply's text to its end, ignoring it (lets the engine's `done` resolve for a reply nobody speaks).
 * @param text Reply text deltas.
 * @returns Resolves when drained (never rejects).
 */
async function drain(text: AsyncIterable<string>): Promise<void> {
  try {
    for await (const _ of text) {
      /* discard */
    }
  } catch {
    /* an aborted or failed stream is fine here */
  }
}

/** A filler chosen for a turn (#213), before or while it plays. */
interface PlannedFiller {
  category: FillerCategory;
  reason: string;
  /** The student's transcript it was chosen for (matches the engine call's text). */
  text: string;
  /** Epoch ms when the student stopped speaking. */
  t0: number;
  /** Lead-in mode: already put in front of the reply audio. */
  played?: boolean;
}

/** The patient: LiveKit agent whose "LLM" is the engine behind the Encounter. */
export class PatientAgent extends voice.Agent {
  private readonly opts: PatientAgentOptions;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private opened = false;
  private handledId: string | undefined;
  /** Ids of user messages whose engine call reached the engine (`encounter.turn` called with a live signal). */
  private readonly reached = new Set<string>();
  private current: EncounterReply | undefined;
  private readonly awaiting: AwaitingReply[] = [];
  /** Generated texts of the latest replies committed as unspoken (newest last; see `takeAwaitingReply`). */
  private readonly unspokenTexts: string[] = [];
  private readonly latency = new ReplyLatencies();
  /** Tail of the engine-call chain (resolves when the last engine call settled). */
  private chain: Promise<void> = Promise.resolve();
  /** The newest `llmNode` call: its controller and whether its engine call has settled. */
  private lastCall: { abort: AbortController; settled: boolean } | undefined;
  /** Reply whose audio was requested last (receives `agent_state_changed` speaking). */
  private speakingReplyId: string | undefined;
  /** The student started a turn while the patient was speaking (see {@link noteUserTurnStarted}). */
  private bargedIn = false;
  private readonly watchedTts = new WeakSet<object>();
  /** `stt_dropped:<reason>` events not yet written; they go with the next commit's turn log line (#98). */
  private sttEvents: string[] = [];
  /** #213: the filler chosen for the turn just completed, until `llmNode` matches it to its engine call. */
  private plannedFiller: PlannedFiller | undefined;
  /** #213: the filler of the turn being answered (lead-in mode plays it in `ttsNode`). */
  private activeFiller: PlannedFiller | undefined;
  /** #213: the filler that played, until the next commit writes it to the turn log line. */
  private playedFiller: FillerLog | undefined;
  /** #213: topics of the previous student turn (an elliptic follow-up keeps its topic). */
  private prevTopics: QuestionTopic[] = [];
  /** D-CM105: fillers chosen on the turns right before the current one, in a row (cap MAX_FILLER_STREAK). */
  private fillerStreak = 0;

  /**
   * @param opts Encounter, persona profile, TTS adapter, optional logger / TTS error sink / clock.
   */
  constructor(opts: PatientAgentOptions) {
    super({ instructions: "The patient's words come from the engine; this prompt is never sent to an LLM." });
    this.opts = opts;
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? ((l) => console.warn(`[vip] ${l}`));
    if (opts.avatarCues) this.avatarCues = true;
    if (opts.fillerMode) this.fillerMode = opts.fillerMode;
  }

  /**
   * A student turn starts (voice: `user_state_changed` to speaking; typed: the `lk.chat` text input callback, called
   * before LiveKit interrupts the patient). `studentInterrupted` of the next engine turn is true if any start of this
   * turn happened while the patient was speaking. This replaces reading the copied chat context, which for typed
   * barge-in does not yet hold the cut-off assistant message. Reset when `llmNode` consumes it, when a reply turns
   * out to be fully heard (assistant item not interrupted) and on `agent_false_interruption`.
   * @param agentSpeaking `session.agentState === "speaking"` at that moment.
   * @returns Nothing.
   */
  noteUserTurnStarted(agentSpeaking: boolean): void {
    this.bargedIn ||= agentSpeaking;
  }

  /**
   * LiveKit decided an interruption was false (the patient resumes); the student did not cut it off.
   * @returns Nothing.
   */
  noteFalseInterruption(): void {
    this.bargedIn = false;
  }

  /**
   * The patient started speaking (`agent_state_changed` to speaking): `firstAudio` mark of the reply being voiced.
   * @param at Epoch ms (`ev.createdAt`).
   * @returns Nothing.
   */
  noteAgentSpeaking(at: number): void {
    this.latency.get(this.speakingReplyId)?.onAgentSpeaking(at);
  }

  /**
   * Fallback TTS time-to-first-byte from the session TTS's metrics (used only if `ttsNode` saw no frame).
   * @param ttfbMs `TTSMetrics.ttfbMs`.
   * @returns Nothing.
   */
  noteTtsMetrics(ttfbMs: number): void {
    if (ttfbMs >= 0) this.latency.get(this.speakingReplyId)?.onTtsMetrics(ttfbMs);
  }

  /** #202: current filler mode ("early" = say() before the reply, "lead-in" = prepended inside `ttsNode`, "off"). */
  private fillerMode: FillerMode = "early";

  /**
   * #202: switch the filler mode (the cascade sets it once it knows whether the avatar joined).
   * @param mode The new mode.
   * @returns Nothing.
   */
  setFillerMode(mode: FillerMode): void {
    this.fillerMode = mode;
  }

  /**
   * #85 reaction first: LiveKit calls this before it generates the reply, so a thinking sound said here plays first
   * and the reply queues right behind it. `addToChatCtx: false`: no assistant item, so the commit / heard-text logic
   * never sees it. With the avatar the sound's audio goes to Anam like a reply's (lip sync) and `transcriptionNode`
   * tags it with the last reply's emotion: the face keeps its mood. Typed input never reaches this hook.
   * @returns Resolves at once (the sound plays in the background).
   */
  override async onUserTurnCompleted(_chatCtx: llm.ChatContext, newMessage: llm.ChatMessage): Promise<void> {
    const bank = this.opts.fillers;
    if (!bank || this.fillerMode === "off") return;
    const m = newMessage.metrics;
    const text = newMessage.textContent ?? "";
    const t0 = m?.stoppedSpeakingAt !== undefined ? Math.round(m.stoppedSpeakingAt * 1000) : this.now();
    const endpointingMs = m?.endOfTurnDelay !== undefined ? m.endOfTurnDelay * 1000 : undefined;
    // D-CM105: stirred = against the persona's own baseline (engine readZone), not an absolute intensity.
    const dims = this.current?.affect;
    const baseline = this.opts.profile.baselineAffect;
    const zone = dims && baseline ? readZone(dims, baseline).zone : undefined;
    const choice = chooseFiller(
      {
        transcript: text,
        ...(zone ? { zone } : {}),
        streak: this.fillerStreak,
        ...(endpointingMs !== undefined ? { endpointingMs } : {}),
        previousTopics: this.prevTopics,
      },
      this.opts.fillerCase ?? { lieTopics: new Set(), lieTell: false },
      this.opts.fillerSlowMs ?? FILLER_SLOW_MS_DEFAULT,
    );
    if (choice.topics.length > 0) this.prevTopics = choice.topics;
    const category = choice.category;
    if (!category || (choice.gated && !bank.passesGate())) {
      this.fillerStreak = 0;
      return;
    }
    this.fillerStreak += 1;
    if (this.fillerMode === "lead-in") {
      this.plannedFiller = { category, reason: choice.reason, text, t0 };
      return;
    }
    const clip = bank.next(category);
    if (!clip) return;
    try {
      this.session.say(clip.text, { audio: framesStream(clip.frames), allowInterruptions: true, addToChatCtx: false });
      this.notePlayedFiller({ category, phrase: clip.text, reason: choice.reason, startMs: Math.max(0, this.now() - t0) });
    } catch (err) {
      this.log(`filler not played: ${String(err)}`);
    }
  }

  /**
   * Remember a played filler for the next commit's log line (`reaction_filler` event + `filler` field, #213).
   * @param f What played, why and when.
   * @returns Nothing.
   */
  private notePlayedFiller(f: FillerLog): void {
    this.playedFiller = f;
    if (this.sttEvents.length < MAX_STT_EVENTS) this.sttEvents.push("reaction_filler");
  }

  /**
   * Start the conversation: `generateReply()` makes `llmNode` open the encounter. The opener can't be interrupted, and
   * whatever the microphone picked up while the patient introduced themselves is dropped when it ends (Mauricio,
   * 2026-11-29: "lock the mic while the character introduces itself"), so a half-heard greeting or room noise does not
   * become the student's first turn.
   * @returns Resolves when the request was queued.
   */
  override async onEnter(): Promise<void> {
    const opener = this.session.generateReply({ allowInterruptions: false });
    opener.addDoneCallback(() => {
      try {
        this.session.clearUserTurn();
      } catch (err) {
        this.log(`opener: clearUserTurn failed: ${String(err)}`); // session already closing: nothing to drop
      }
    });
  }

  /**
   * LiveKit's default STT node, with junk final transcripts dropped when `sttJunkFilter` is on (#98). A dropped final
   * never reaches LiveKit's audio recognition: no user turn, no interruption and no engine call follow from it.
   * @param audio Student audio frames.
   * @param modelSettings LiveKit model settings.
   * @returns Speech events (filtered), or null when there is no STT.
   */
  override async sttNode(
    audio: ReadableStream<AudioFrame> | AsyncIterable<AudioFrame>,
    modelSettings: voice.ModelSettings,
  ): Promise<ReadableStream<stt.SpeechEvent | string> | null> {
    const events = await voice.Agent.default.sttNode(this, audio, modelSettings);
    if (!events || this.opts.sttJunkFilter === false) return events;
    return filterJunkTranscripts(events, (reason, text) => this.noteSttDropped(reason, text), this.opts.sttPrompt);
  }

  /**
   * Record a dropped transcript: an agent log line now, and `stt_dropped:<reason>` on the next turn log line.
   * @param reason Why it was dropped.
   * @param text The transcript.
   * @returns Nothing.
   */
  noteSttDropped(reason: JunkReason, text: string): void {
    this.log(`stt_dropped:${reason} ${JSON.stringify(text.slice(0, 80))}`);
    if (this.sttEvents.length < MAX_STT_EVENTS) this.sttEvents.push(`stt_dropped:${reason}`);
  }

  /**
   * Take the pending `stt_dropped:*` events for a commit.
   * @returns The events (empty when none); the pending list is cleared.
   */
  private takeSttEvents(): string[] {
    const events = this.sttEvents;
    this.sttEvents = [];
    return events;
  }

  /**
   * Return the reply text stream at once; the engine call runs inside it (cancel aborts it, see file header).
   * @param chatCtx Chat context; its last user message is the student's input (spoken or typed).
   * @returns Text stream, or null when there is nothing new to answer or the encounter has ended.
   */
  override async llmNode(chatCtx: llm.ChatContext): Promise<ReadableStream<string> | null> {
    if (this.opts.encounter.ended) return null;
    const items: readonly ChatItemLike[] = chatCtx.items;
    const first = pickEngineCall(items, this.handledId, this.opened);
    if (first.kind === "none") return null;
    // #213: the filler chosen at `onUserTurnCompleted` belongs to this call only if it was chosen for the same text
    // (typed input never reaches that hook, so a typed turn gets none).
    const planned = this.plannedFiller;
    this.plannedFiller = undefined;
    this.activeFiller = planned && first.kind === "turn" && planned.text.trim() !== "" && first.text.trim().endsWith(planned.text.trim()) ? planned : undefined;

    const enteredAt = this.now();
    const abort = new AbortController();
    // Abort the previous engine call if it has not returned yet (running, or still queued behind another one).
    if (this.lastCall && !this.lastCall.settled) this.lastCall.abort.abort();
    const self = { abort, settled: false };
    this.lastCall = self;
    const prev = this.chain;
    let settle!: () => void;
    this.chain = new Promise<void>((r) => (settle = r));
    const entry: AwaitingReply = { replyId: "", text: "" };

    const engineCall = async (): Promise<EncounterReply | undefined> => {
      const encounter = this.opts.encounter;
      /** This call consumed a typed barge-in flag; restored if the call produces no reply (re-review #3). */
      let tookBargeIn = false;
      try {
        await prev;
        if (abort.signal.aborted || encounter.ended) return undefined;
        const call = pickEngineCall(items, this.handledId, this.opened, this.reached);
        if (call.kind === "none") return undefined;
        const tracker = this.trackerFor(call, enteredAt);
        const turnOpts = { signal: abort.signal, t0: tracker.t0Value ?? enteredAt };
        let reply: EncounterReply;
        if (call.kind === "open") {
          // Attempted once: an aborted or failed opener is not retried (no second session_started, re-review #3).
          this.opened = true;
          reply = await encounter.open(turnOpts);
        } else {
          tookBargeIn = this.bargedIn;
          const studentInterrupted = this.bargedIn || call.studentInterrupted;
          this.bargedIn = false;
          for (const id of call.itemIds) this.reached.add(id);
          reply = await encounter.turn(call.text, { ...turnOpts, studentInterrupted });
        }
        if (abort.signal.aborted) {
          // Not spoken: commit it now so the next turn does not wait for the pending-commit rule.
          if (tookBargeIn) this.bargedIn = true;
          this.commitUnspoken(reply);
          void drain(reply.text);
          return undefined;
        }
        if (call.kind === "turn") this.handledId = call.itemId;
        entry.replyId = reply.replyId;
        this.latency.set(reply.replyId, tracker);
        this.awaiting.push(entry);
        this.current = reply;
        return reply;
      } catch (e) {
        if (tookBargeIn) this.bargedIn = true;
        if (abort.signal.aborted || encounter.ended) return undefined;
        this.log(`engine call failed: ${e instanceof Error ? e.message : String(e)}`);
        this.opts.publish?.({ type: "error", message: "The patient could not answer just now.", recoverable: true });
        return undefined;
      } finally {
        self.settled = true;
        settle();
      }
    };
    return replyStream(engineCall, abort, entry, (reply) => this.commitUnspoken(reply), this.log);
  }

  /**
   * Commit a reply nobody will hear (aborted after the engine returned it, or cancelled before any of its text was
   * forwarded, so LiveKit adds no assistant item): interrupted, empty heard text, event `reply_aborted`. The
   * Encounter marks the commit as started synchronously, so the next turn does not wait for its pending-commit rule.
   * @param reply The unspoken reply.
   * @returns Nothing (a failed commit is logged).
   */
  private commitUnspoken(reply: EncounterReply): void {
    const at = this.awaiting.findIndex((r) => r.replyId === reply.replyId);
    if (at >= 0) {
      const [entry] = this.awaiting.splice(at, 1);
      if (entry?.text) {
        this.unspokenTexts.push(entry.text);
        if (this.unspokenTexts.length > MAX_UNSPOKEN_TEXTS) this.unspokenTexts.shift();
      }
    }
    this.latency.discard(reply.replyId);
    this.opts.encounter
      .commit(reply.replyId, { heardText: "", interrupted: true }, { events: ["reply_aborted", ...this.takeSttEvents()] })
      .catch((e: unknown) => this.log(`commit of unspoken reply failed: ${e instanceof Error ? e.message : String(e)}`));
  }

  /**
   * TTS with this reply's voice, instructions and speed (provider adapter builds the TTS instance). Records the
   * reply's `ttsRequest` and `ttsFirstAudio` marks and routes errors of the per-reply TTS. With `perSentenceTts`, `reply.segments` and
   * an adapter that has `forSegment` (#75 step 4) every sentence is synthesized by its own request with its own
   * instructions (prefetched, frames in sentence order, see `segmentAudio.ts`); otherwise one TTS stream per reply.
   * @param text Reply text stream.
   * @returns Audio frames, or null if there is no current reply.
   */
  override async ttsNode(text: ReadableStream<string> | AsyncIterable<string>): Promise<ReadableStream<AudioFrame> | null> {
    // Reads the shared `current` instead of a per-call binding (the text stream LiveKit passes is a transformed copy
    // of the llmNode stream, so it cannot be mapped back). Safe in LiveKit 1.11: ttsNode is called when the first
    // text delta of the generation arrives (`startSegment`), i.e. after this generation's engine call set `current`.
    // A newer reply can only replace it once a newer llmNode ran, which means this generation was interrupted and
    // its audio is discarded anyway.
    const reply = this.current;
    if (!reply) return null;
    const input = text instanceof ReadableStream ? text : toStream(text);
    const tracker = this.latency.get(reply.replyId);
    tracker?.onTtsRequest(this.now());
    this.speakingReplyId = reply.replyId;
    const voiceProfile = this.opts.profile.voice;
    const { forSegment } = this.opts.tts;
    const connOptions = this.session.connOptions.ttsConnOptions;
    /** Where the audio comes from: per-sentence requests (#75 step 4) or one TTS stream per reply (fallback). */
    let source: { frames: AsyncIterable<AudioFrame>; close(): void; failure(): Error | undefined; dropInput(): Promise<void> };
    if (this.opts.perSentenceTts && reply.segments && forSegment) {
      // Each sentence is synthesized with its own instructions; LiveKit's text input is not used for synthesis, so it is
      // drained. The transcript comes from the timed transcripts segmentAudio puts on each sentence's first frame (#92).
      const reader = input.getReader();
      void (async () => {
        try {
          while (!(await reader.read()).done) {
            /* discard */
          }
        } catch {
          /* cancelled or failed: nothing to do */
        }
      })();
      const audio = segmentAudio(reply.segments, (seg, signal) => {
        const t = forSegment.call(this.opts.tts, { tts: reply.tts }, seg.instructions ?? reply.tts.instructions, voiceProfile);
        this.watchTts(t);
        return t.synthesize(seg.text, connOptions, signal);
      });
      source = { frames: audio.frames, close: () => audio.close(), failure: () => undefined, dropInput: () => reader.cancel("tts node cleanup").catch(() => {}) };
    } else {
      const adapter = this.opts.tts.forReply({ tts: reply.tts }, voiceProfile);
      this.watchTts(adapter);
      const stream = adapter.stream({ connOptions });
      stream.updateInputStream(input);
      async function* chunks(): AsyncGenerator<AudioFrame> {
        for await (const chunk of stream) {
          if (chunk === lkTts.SynthesizeStream.END_OF_STREAM) break;
          yield chunk.frame;
        }
      }
      source = {
        frames: chunks(),
        close: () => stream.close(),
        failure: () => stream.error ?? undefined,
        dropInput: () => input.cancel("tts node cleanup").catch(() => {}),
      };
    }
    const now = this.now;
    let closed = false;
    let frames = 0;
    const cleanup = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      source.close();
      await source.dropInput();
    };
    /**
     * Cancelled (interruption) before any audio frame existed: nothing was heard and LiveKit adds no assistant item
     * (no forwarded text), so commit the reply as unspoken now instead of leaving it to the next turn's
     * pending-commit wait (`commit_missing`, #3).
     * Not only interruptions cancel it: LiveKit 1.11 also cancels the audio when the TTS stream stalls with no frame
     * for its read-idle timeout (`performTTSInference`, `DEFAULT_TTS_READ_IDLE_TIMEOUT_MS` = 10 s). Such a stalled
     * reply is committed the same way (`reply_aborted`, interrupted, heard ""): nothing was heard either, though the
     * student did not cut it off. A late assistant item for an unspoken reply is not committed again (see
     * `onAssistantItem`).
     * @returns Resolves when the stream is cleaned up.
     */
    const cancelled = async (): Promise<void> => {
      if (!closed && frames === 0 && this.awaiting.some((r) => r.replyId === reply.replyId)) this.commitUnspoken(reply);
      await cleanup();
    };
    // #202 lead-in: if no real frame exists after the grace, the filler goes first in this same stream (one continuous
    // speech, no gap). Filler frames carry no timed transcript, so the filler text never reaches the transcript or chat
    // context, and they are not counted in `frames` / `ttsFirstAudio` (those stay about the real reply audio; a reply
    // cancelled during the filler is committed as unspoken, as nothing of it was heard).
    const leadIn = this.fillerMode === "lead-in" ? this.opts.fillers : undefined;
    const planned = this.fillerMode === "lead-in" ? this.activeFiller : undefined;
    const graceMs = this.opts.fillerLeadInGraceMs ?? FILLER_LEAD_IN_GRACE_MS;
    const noteFiller = (clip: { text: string; category: FillerCategory }, p: PlannedFiller): void => {
      p.played = true;
      this.notePlayedFiller({ category: clip.category, phrase: clip.text, reason: p.reason, startMs: Math.max(0, this.now() - p.t0) });
    };
    return new ReadableStream<AudioFrame>({
      async start(controller) {
        try {
          const it = source.frames[Symbol.asyncIterator]();
          let next = it.next();
          if (leadIn && planned && !planned.played) {
            const GRACE = Symbol("grace");
            let timer: ReturnType<typeof setTimeout> | undefined;
            const first = await Promise.race([next, new Promise<typeof GRACE>((r) => (timer = setTimeout(() => r(GRACE), graceMs)))]);
            clearTimeout(timer);
            if (first === GRACE && !closed) {
              const clip = leadIn.next(planned.category);
              if (clip) {
                noteFiller(clip, planned);
                for (const f of clip.frames) {
                  if (closed) break;
                  controller.enqueue(f);
                }
              }
            }
          }
          for (;;) {
            const r = await next;
            if (r.done || closed) break;
            frames++;
            tracker?.onTtsFirstAudio(now());
            controller.enqueue(r.value);
            next = it.next();
          }
          // An aborted request (interruption, cancel) ends the audio quietly; only a real failure errors the stream.
          const failure = source.failure();
          if (failure && !closed && !isAbortError(failure)) throw failure;
          controller.close();
        } catch (e) {
          if (!closed && !isAbortError(e)) controller.error(e);
          else {
            try {
              controller.close();
            } catch {
              /* already closed or cancelled */
            }
          }
        } finally {
          await cleanup();
        }
      },
      cancel: cancelled,
    });
  }

  /** #93 CP2: whether replies carry an Anam cue tag in their transcript (see `enableAvatarCues`). */
  private avatarCues = false;

  /** #93 CP2: turn on the Anam cue tags (the cascade calls this once the avatar joined, before `session.start`). */
  enableAvatarCues(): void {
    this.avatarCues = true;
  }

  /**
   * #93 CP2: with avatar cues on, the reply's emotion goes in front of its transcript as `[label] ` (cue.ts); the TTS
   * input never sees it. Off: LiveKit's default node, unchanged. Called per segment after `ttsNode` of the same
   * generation started, so `current` is this generation's reply (same reasoning as in `ttsNode`). Both TTS paths come
   * through here: the aligned timed transcripts of the per-reply stream and those `segmentAudio` puts on each sentence.
   * @param text Transcript chunks (aligned timed strings or the reply text).
   * @param modelSettings LiveKit model settings.
   * @returns The transcript stream, with the cue tag first when a cue applies.
   */
  override async transcriptionNode(
    text: ReadableStream<string | voice.TimedString> | AsyncIterable<string | voice.TimedString>,
    modelSettings: voice.ModelSettings,
  ): Promise<ReadableStream<string | voice.TimedString> | null> {
    const out = await voice.Agent.default.transcriptionNode(this, text, modelSettings);
    if (!this.avatarCues || !out) return out;
    const reply = this.current;
    const tag = cueTagFor(reply?.emotion);
    return withCueTag(out, tag, () => this.log(`avatar cue ${tag.trim()} for turn ${reply?.turn ?? "?"}`));
  }

  /**
   * Commit what the student heard for the reply this assistant item belongs to.
   * @param item The assistant message of `conversation_item_added`.
   * @returns Resolves when the Encounter has committed (never rejects).
   */
  async onAssistantItem(item: { textContent?: string | undefined; interrupted: boolean }): Promise<void> {
    if (!item.interrupted) this.bargedIn = false;
    // #93 CP2: the chat item text comes from the transcription node, so it carries the avatar cue tag; never commit it.
    const raw = item.textContent ?? "";
    const heardText = this.avatarCues ? stripCueTags(raw) : raw;
    // A barge-in while only the paced tag had played: without the tag LiveKit would have added no item at all (empty
    // synchronized transcript), so behave the same (no commit here, no `commit_match_fallback` in the eval data).
    if (this.avatarCues && item.interrupted && raw.trim() && !heardText.trim()) {
      this.log("assistant item held only the avatar cue (barge-in at the very start); treated as no item");
      return;
    }
    const taken = takeAwaitingReply(this.awaiting, heardText, this.unspokenTexts);
    if (!taken) {
      this.log(`assistant item without a waiting reply (heard ${heardText.length} chars); not committed`);
      return;
    }
    for (const d of taken.dropped) this.latency.discard(d.replyId);
    if (taken.fallback) this.log(`assistant item matched no reply text; committing newest reply ${taken.reply.replyId}`);
    const latency = this.latency.take(taken.reply.replyId);
    const events = [...(taken.fallback ? ["commit_match_fallback"] : []), ...this.takeSttEvents()];
    const filler = this.playedFiller;
    this.playedFiller = undefined;
    try {
      await this.opts.encounter.commit(
        taken.reply.replyId,
        { heardText, interrupted: item.interrupted },
        { latency, ...(events.length > 0 ? { events } : {}), ...(filler ? { filler } : {}) },
      );
    } catch (e) {
      this.log(`commit failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * Build the latency tracker of a new turn: t0 from the user message metrics (spoken) or the `llmNode` entry time
   * (typed / opener).
   * @param call The engine call about to be made.
   * @param enteredAt Epoch ms when `llmNode` was called.
   * @returns The tracker with t0 (and eou / transcriptFinal when LiveKit measured them).
   */
  private trackerFor(call: Exclude<EngineCall, { kind: "none" }>, enteredAt: number): LatencyTracker {
    const t = new LatencyTracker();
    const m = call.kind === "turn" ? call.metrics : undefined;
    if (m?.stoppedSpeakingAt !== undefined) {
      const t0 = Math.round(m.stoppedSpeakingAt * 1000);
      t.setT0(t0);
      if (m.endOfTurnDelay !== undefined) t.onEou(m.endOfTurnDelay * 1000);
      if (m.transcriptionDelay !== undefined) t.onFinalTranscript(t0 + m.transcriptionDelay * 1000);
    } else {
      t.setT0(enteredAt);
    }
    return t;
  }

  /**
   * Subscribe once to a per-reply TTS instance's `error` events. The session TTS is skipped: LiveKit already
   * forwards its events to the session (`error`, `metrics_collected`).
   * @param t TTS instance from the adapter.
   * @returns Nothing.
   */
  private watchTts(t: lkTts.TTS): void {
    if (this.watchedTts.has(t) || t === this.sessionTts()) return;
    this.watchedTts.add(t);
    t.on("error", (e) => {
      if (isAbortError(e.error)) return; // an interrupted reply's request, not an error (#3)
      this.log(`tts error (recoverable=${e.recoverable}): ${e.error?.message ?? String(e.error)}`);
      this.opts.onTtsError?.(e);
    });
    // Not the session TTS (skipped above), so its metrics never reach the session handler: route them here (#153).
    // A StreamAdapter forwards its wrapped TTS's metrics, so subscribing to the instance we got is enough (no double).
    t.on("metrics_collected", (m) => this.opts.onTtsMetrics?.(m));
  }

  /**
   * The session's own TTS, if the agent is running in a session.
   * @returns `session.tts` or undefined.
   */
  private sessionTts(): lkTts.TTS | undefined {
    try {
      return this.session.tts;
    } catch {
      return undefined;
    }
  }
}

/**
 * The reply text stream of one `llmNode` call. The engine call starts in `start`; `pull` waits for it, then reads
 * the reply's text. `cancel` (LiveKit cancels the node's stream on interruption and after it finished) aborts the
 * engine call or the reply stream unless it already ended, and never waits for the source. A reply cancelled before
 * any of its text was forwarded goes to `onUnspoken` (re-review #3).
 * @param engineCall Runs the engine call; resolves to the reply, or undefined when there is nothing to say.
 * @param abort Controller tied to the engine call's signal.
 * @param entry Accumulates the generated text (used to match the assistant item to its reply).
 * @param onUnspoken Called once for a reply cancelled before any text was forwarded (no assistant item follows).
 * @param log Logger for non-fatal problems.
 * @returns The text stream.
 */
function replyStream(
  engineCall: () => Promise<EncounterReply | undefined>,
  abort: AbortController,
  entry: AwaitingReply,
  onUnspoken: (reply: EncounterReply) => void,
  log: (line: string) => void,
): ReadableStream<string> {
  let pending!: Promise<EncounterReply | undefined>;
  let reply: EncounterReply | undefined;
  let it: AsyncIterator<string> | undefined;
  let finished = false;
  let cancelled = false;
  return new ReadableStream<string>({
    start() {
      pending = engineCall();
      pending.catch(() => {}); // surfaced by pull
    },
    async pull(controller) {
      try {
        if (!it) {
          reply = await pending;
          if (cancelled) return; // cancel() handles the reply
          if (!reply) {
            finished = true;
            controller.close();
            return;
          }
          it = reply.text[Symbol.asyncIterator]();
        }
        const r = await it.next();
        if (cancelled) return;
        if (r.done) {
          finished = true;
          controller.close();
        } else {
          entry.text += r.value;
          controller.enqueue(r.value);
        }
      } catch (e) {
        finished = true;
        if (cancelled) return;
        // Our own abort (a newer llmNode) ends the text quietly (#3). An AbortError with any other reason (the
        // engine released the reply, e.g. on commit or encounter end) is unexpected: logged, then closed. Any other
        // failure errors the stream.
        if (abort.signal.aborted) controller.close();
        else if (isAbortError(e)) {
          log(`reply text aborted by the engine: ${e instanceof Error ? e.message : String(e)}`);
          controller.close();
        } else controller.error(e);
      }
    },
    cancel() {
      cancelled = true;
      const unfinished = !finished;
      if (unfinished) abort.abort();
      if (it) {
        if (unfinished && reply && !entry.text) onUnspoken(reply);
        void Promise.resolve(it.return?.()).catch(() => {});
        return;
      }
      // Text never read: once the engine call settles, a reply it returned is unspoken (an aborted call resolves to
      // undefined; engineCall commits a late reply itself).
      void pending.then(
        (r) => {
          if (!r) return;
          if (unfinished) onUnspoken(r);
          void drain(r.text);
        },
        () => {},
      );
    },
  });
}
