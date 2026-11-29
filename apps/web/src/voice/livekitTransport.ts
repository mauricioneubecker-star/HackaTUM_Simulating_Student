/**
 * VoiceTransport on plain livekit-client (no @beta React hooks): connects to the encounter room,
 * finds the patient agent, turns `lk.transcription` streams into subtitle segments and `vip.state`
 * messages into parsed events, and sends typed input (`lk.chat`) and control messages (`vip.control`).
 * Protocol: CONTRACTS §2 (packages/shared/src/protocol.ts); attribute names from @livekit/agents 1.11 constants.
 */
import { ParticipantEvent, Room, RoomEvent, type TextStreamHandler, type TextStreamInfo } from "livekit-client";
import { PARTICIPANT_ROLES, TOPICS } from "@vip/shared";
import type { VipControlMessage } from "@vip/shared";
import { createWarnOnce, EMOTION_LABELS, parseStateEvent, type WarnFn } from "../protocol/parse.js";
import { micCaptureOptions } from "./micCapture.js";
import type { AgentActivity, AvatarVideo, TranscriptSegment, VoiceTransport, VoiceTransportEvent } from "./transport.js";

/** The part of a livekit-client Room the transport uses; `dev/fakeRoom.ts` implements it for tests and replay. */
export type RoomLike = Pick<
  Room,
  | "connect"
  | "disconnect"
  | "on"
  | "off"
  | "startAudio"
  | "registerTextStreamHandler"
  | "localParticipant"
  | "remoteParticipants"
  | "canPlaybackAudio"
>;

/** How long an early "thinking" hint (student stopped speaking) waits for the agent's own reaction, ms. */
export const EARLY_THINKING_TIMEOUT_MS = 8000;

/** @livekit/agents attribute names (dist/constants.d.ts). */
const ATTR = {
  agentState: "lk.agent.state",
  segmentId: "lk.segment_id",
  transcriptionFinal: "lk.transcription_final",
} as const;

const AGENT_ACTIVITIES: readonly string[] = ["initializing", "idle", "listening", "thinking", "speaking"] satisfies AgentActivity[];

/**
 * Whether a participant is the patient agent: an agent that does not publish on behalf of another
 * one (an avatar worker joins as an agent too and carries `lk.publish_on_behalf`).
 * @param p Participant kind and attributes.
 * @returns True for the patient agent.
 */
export function isPatientAgent(p: { isAgent: boolean; attributes: Readonly<Record<string, string>> }): boolean {
  return p.isAgent && p.attributes[PARTICIPANT_ROLES.avatarAttribute] === undefined;
}

/** A video track as far as the avatar lookup needs it (livekit-client `RemoteVideoTrack`). */
export interface AttachableTrack {
  attach(element: HTMLMediaElement): HTMLMediaElement;
  detach(element: HTMLMediaElement): HTMLMediaElement;
}

/** A remote participant as far as the avatar lookup needs it (the dev fake room has no track publications). */
export interface AvatarCandidate {
  attributes: Readonly<Record<string, string>>;
  videoTrackPublications?: ReadonlyMap<string, { track?: AttachableTrack | undefined }>;
}

/**
 * Find the subscribed video track of the avatar worker that speaks for the patient agent (#93): a participant whose
 * `lk.publish_on_behalf` names the agent.
 * @param participants The room's remote participants.
 * @param agentIdentity The patient agent's identity.
 * @param exclude A track being unsubscribed: livekit-client emits `TrackUnsubscribed` while the publication still
 *   holds it (2.x `RemoteTrackPublication.setTrack`), so it must not count as present.
 * @returns The first subscribed video track of that avatar, or undefined.
 */
export function findAvatarVideoTrack(
  participants: Iterable<AvatarCandidate>,
  agentIdentity: string,
  exclude?: unknown,
): AttachableTrack | undefined {
  for (const p of participants) {
    if (p.attributes[PARTICIPANT_ROLES.avatarAttribute] !== agentIdentity) continue;
    for (const pub of p.videoTrackPublications?.values() ?? []) if (pub.track && pub.track !== exclude) return pub.track;
  }
  return undefined;
}

/**
 * Narrow a track to the view's `AvatarVideo`.
 * @param track The avatar's video track.
 * @returns attach / detach for a video element.
 */
function toAvatarVideo(track: AttachableTrack): AvatarVideo {
  return {
    attach: (el) => void track.attach(el),
    detach: (el) => void track.detach(el),
  };
}

/** #93 CP2: an Anam cue tag (`[label] `, any emotion label) the agent puts in front of a reply's transcript. */
const CUE_TAG = new RegExp(`\\[(?:${EMOTION_LABELS.join("|")})\\]\\s?`, "g");

/**
 * Remove avatar cue tags from subtitle text (the avatar reads them; the student never sees them).
 * @param text Transcript text so far.
 * @returns The text without cue tags.
 */
export function stripCueTags(text: string): string {
  return text.replace(CUE_TAG, "");
}

/**
 * Decoder for one `lk.transcription` stream (#93 CP2). With the avatar on, the agent sends JSON lines
 * (`{"text": "...", "start_time": ...}\n`, @livekit/agents `RoomOutputOptions.jsonFormat`); otherwise plain text
 * chunks. The format is decided by the first non-empty chunk; JSON lines are buffered until complete.
 * @returns `push(chunk)` → newly decoded text, `end()` → text of a last unterminated line.
 */
export function createTranscriptDecoder(): { push(chunk: string): string; end(): string } {
  let mode: "unknown" | "plain" | "json" = "unknown";
  let buf = "";
  /**
   * Text of one JSON line ("" for a blank or malformed line).
   * @param line One line.
   * @returns Its `text` field.
   */
  const textOf = (line: string): string => {
    if (!line.trim()) return "";
    try {
      const v = JSON.parse(line) as { text?: unknown };
      return typeof v.text === "string" ? v.text : "";
    } catch {
      return "";
    }
  };
  return {
    push(chunk) {
      if (mode === "unknown") {
        if (!chunk.trim()) return chunk;
        mode = chunk.trimStart().startsWith("{") ? "json" : "plain";
      }
      if (mode === "plain") return chunk;
      buf += chunk;
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      return lines.map(textOf).join("");
    },
    end() {
      const rest = mode === "json" ? textOf(buf) : "";
      buf = "";
      return rest;
    },
  };
}

/**
 * Build the subtitle segment for the text received so far on one `lk.transcription` stream.
 * Final when the stream says `lk.transcription_final: "true"`, or when a patient stream has closed
 * (agent speech is one delta stream per segment that keeps `"false"` in its header).
 * @param info Stream info (attributes carry segment id and finality).
 * @param senderIdentity Identity the stream was sent for; the local identity means the student spoke.
 * @param localIdentity Identity of the local participant.
 * @param text All text of this stream so far.
 * @param closed Whether the stream has ended.
 * @returns The segment.
 */
export function segmentFromStream(
  info: TextStreamInfo,
  senderIdentity: string,
  localIdentity: string,
  text: string,
  closed: boolean,
): TranscriptSegment {
  const role = senderIdentity === localIdentity ? "student" : "patient";
  const final = info.attributes?.[ATTR.transcriptionFinal] === "true" || (closed && role === "patient");
  return { id: info.attributes?.[ATTR.segmentId] || info.id, role, text, final };
}

/**
 * Create the LiveKit voice transport.
 * @param opts `createRoom` (default: a new livekit-client Room), `warn` for ignored messages (default: console, once per kind).
 * @returns A transport for one session.
 */
export function createLiveKitTransport(opts: { createRoom?: () => RoomLike; warn?: WarnFn } = {}): VoiceTransport {
  const createRoom = opts.createRoom ?? ((): RoomLike => new Room());
  const warn = opts.warn ?? createWarnOnce((key, detail) => console.warn(`[vip] voice: ${key}`, detail));
  const listeners = new Set<(e: VoiceTransportEvent) => void>();
  let room: RoomLike | undefined;
  let phase: "idle" | "connecting" | "connected" | "ended" = "idle";
  let reconnecting = false;
  let disconnectPromise: Promise<void> | undefined;
  let agentIdentity: string | undefined;
  let lastAgentState: AgentActivity | undefined;
  /** The avatar video track last reported (#93), so only changes are emitted. */
  let avatarTrack: AttachableTrack | undefined;
  let stateChain: Promise<void> = Promise.resolve();
  /** Latest stream per segment id: a newer stream for the same segment replaces the text. */
  const segmentStreams = new Map<string, string>();
  /**
   * Subtitle and state events that arrived while connecting: livekit-client replays buffered data
   * packets before `connect()` resolves, and listeners expect them after "connected" and the agent join.
   */
  let heldEvents: VoiceTransportEvent[] = [];

  /**
   * Deliver an event to every listener; nothing is delivered once the transport has ended, and
   * non-connection events are held while connecting. A throwing listener is reported and skipped.
   * @param e The event.
   */
  const emit = (e: VoiceTransportEvent): void => {
    if (phase === "ended") return;
    if (phase === "connecting" && e.type !== "connection") {
      heldEvents.push(e);
      return;
    }
    for (const l of [...listeners]) {
      try {
        l(e);
      } catch (err) {
        warn("listener_failed", String(err));
      }
    }
  };

  /** Timer that ends an early thinking hint the agent never confirmed. */
  let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
  /** Cancel the give-up timer. */
  const clearGiveUp = (): void => {
    if (giveUpTimer !== undefined) clearTimeout(giveUpTimer);
    giveUpTimer = undefined;
  };

  /**
   * Report the local participant's speaking flag (active-speaker detection) as a `student_speech` event; an "ended"
   * arms a timer that reports "gave_up" unless the agent state changes first.
   * @param speaking Whether the student is speaking now.
   */
  const onLocalSpeaking = (speaking: boolean): void => {
    clearGiveUp();
    emit({ type: "student_speech", state: speaking ? "started" : "ended" });
    if (!speaking) {
      giveUpTimer = setTimeout(() => {
        giveUpTimer = undefined;
        emit({ type: "student_speech", state: "gave_up" });
      }, EARLY_THINKING_TIMEOUT_MS);
    }
  };

  /**
   * Get the room, creating it on first use.
   * @returns The room.
   */
  const ensureRoom = (): RoomLike => (room ??= createRoom());

  /**
   * Report the agent's `lk.agent.state` if it is known and changed.
   * @param attrs The agent's attributes.
   */
  const reportAgentState = (attrs: Readonly<Record<string, string>>): void => {
    const value = attrs[ATTR.agentState];
    if (value === undefined || value === lastAgentState) return;
    if (!AGENT_ACTIVITIES.includes(value)) {
      warn(`unknown_agent_state:${value}`, value);
      return;
    }
    lastAgentState = value as AgentActivity;
    clearGiveUp();
    emit({ type: "agent_state", state: lastAgentState });
  };

  /**
   * Re-pick the patient agent among the remote participants (one with `lk.agent.state` preferred)
   * and report joins, leaves and its state. Skipped while reconnecting: livekit-client removes and
   * re-adds every participant during a full reconnect. A leave is confirmed one microtask later,
   * because Room.handleRestarting emits every `ParticipantDisconnected` first and `Reconnecting`
   * synchronously after them (livekit-client 2.25, esm.mjs:28497-28505).
   * @param confirmLeave True on the deferred re-check that may report the agent as gone.
   */
  const refreshAgent = (confirmLeave = false): void => {
    if (!room || reconnecting || phase !== "connected") return;
    const candidates = [...room.remoteParticipants.values()].filter(isPatientAgent);
    const agent = candidates.find((p) => p.attributes[ATTR.agentState] !== undefined) ?? candidates[0];
    if (!agent) {
      if (agentIdentity === undefined) return;
      if (!confirmLeave) {
        queueMicrotask(() => refreshAgent(true));
        return;
      }
      agentIdentity = undefined;
      lastAgentState = undefined;
      emit({ type: "agent", joined: false });
      refreshAvatar();
      return;
    }
    const before = agentIdentity;
    agentIdentity = agent.identity;
    if (before === undefined) emit({ type: "agent", joined: true });
    reportAgentState(agent.attributes);
    refreshAvatar();
  };

  /**
   * Re-find the avatar's video track (#93) and report it when it changed: joins, leaves, attribute changes and track
   * (un)subscriptions. Gone with the agent. Skipped while reconnecting, like refreshAgent.
   * @param exclude The track a `TrackUnsubscribed` event is about (still attached to its publication then).
   */
  const refreshAvatar = (exclude?: unknown): void => {
    if (!room || reconnecting || phase !== "connected") return;
    const track =
      agentIdentity === undefined
        ? undefined
        : findAvatarVideoTrack(room.remoteParticipants.values(), agentIdentity, exclude);
    if (track === avatarTrack) return;
    avatarTrack = track;
    emit({ type: "avatar_video", video: track ? toAvatarVideo(track) : null });
  };

  /**
   * Read one `lk.transcription` stream chunk by chunk and report its segment as it grows.
   * @param reader The stream reader.
   * @param sender Identity the stream was sent for.
   * @returns Resolves when the stream ended or was replaced.
   */
  const readTranscription = async (reader: Parameters<TextStreamHandler>[0], sender: string): Promise<void> => {
    const { info } = reader;
    const key = info.attributes?.[ATTR.segmentId] || info.id;
    segmentStreams.set(key, info.id);
    /**
     * Identity of the local participant, read per segment (it is known once the join response arrived).
     * @returns The identity, or "" before it is known.
     */
    const local = (): string => room?.localParticipant.identity ?? "";
    let raw = "";
    let sentFinal = false;
    const decoder = createTranscriptDecoder();
    try {
      for await (const chunk of reader) {
        if (segmentStreams.get(key) !== info.id) return;
        raw += decoder.push(chunk);
        const text = stripCueTags(raw);
        if (!text) continue;
        const segment = segmentFromStream(info, sender, local(), text, false);
        sentFinal = segment.final;
        emit({ type: "transcription", segment });
      }
    } catch (err) {
      warn("transcription_stream_failed", String(err));
    }
    if (segmentStreams.get(key) !== info.id) return;
    raw += decoder.end();
    const text = stripCueTags(raw);
    const segment = segmentFromStream(info, sender, local(), text, true);
    if (segment.final) segmentStreams.delete(key);
    // Closing only adds information when it makes the segment final.
    if (text && segment.final && !sentFinal) emit({ type: "transcription", segment });
  };

  /**
   * `lk.transcription` handler: read each stream in the background.
   * @param reader The stream reader.
   * @param participant The sender: `identity` is the participant the stream was sent for.
   */
  const onTranscription: TextStreamHandler = (reader, { identity }) => {
    void readTranscription(reader, identity);
  };

  /**
   * `vip.state` handler: each message starts reading at once, but events leave in arrival order
   * through one promise chain (the agent publishes without awaiting). Every link handles its own
   * errors so the chain never rejects.
   * @param reader The stream reader.
   */
  const onState: TextStreamHandler = (reader) => {
    const text = reader.readAll().catch((err: unknown) => {
      warn("state_read_failed", String(err));
      return undefined;
    });
    stateChain = stateChain
      .then(() => text)
      .then((t) => {
        if (t === undefined) return;
        const event = parseStateEvent(t, warn);
        if (event) emit({ type: "state", event });
      })
      .catch((err: unknown) => warn("state_chain_failed", String(err)));
  };

  /** Joins, leaves and attribute changes (agent state, avatar marker) all re-pick the agent. */
  const onParticipantChange = (): void => refreshAgent();
  /** A track was subscribed: the avatar's video may have come. */
  const onTrackSubscribed = (): void => refreshAvatar();
  /**
   * A track was unsubscribed: the avatar's video may have gone.
   * @param track The track being removed.
   */
  const onTrackUnsubscribed = (track: unknown): void => refreshAvatar(track);
  /** The room lost its connection and is trying to get it back. */
  const onReconnecting = (): void => {
    reconnecting = true;
    emit({ type: "connection", state: "reconnecting", byUser: false });
  };
  /** The room is back; the participants are re-read. */
  const onReconnected = (): void => {
    reconnecting = false;
    emit({ type: "connection", state: "connected", byUser: false });
    refreshAgent();
  };
  /** The room disconnected without `disconnect()` (server, network): report it once and stop. */
  const onDisconnected = (): void => {
    if (phase !== "connected") return;
    emit({ type: "connection", state: "disconnected", byUser: false });
    stop();
  };

  /** Stop listening to the room and end event delivery. */
  const stop = (): void => {
    phase = "ended";
    heldEvents = [];
    clearGiveUp();
    if (!room) return;
    room.localParticipant.off?.(ParticipantEvent.IsSpeakingChanged, onLocalSpeaking);
    room.off(RoomEvent.ParticipantConnected, onParticipantChange);
    room.off(RoomEvent.ParticipantDisconnected, onParticipantChange);
    room.off(RoomEvent.ParticipantAttributesChanged, onParticipantChange);
    room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
    room.off(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
    room.off(RoomEvent.Reconnecting, onReconnecting);
    room.off(RoomEvent.Reconnected, onReconnected);
    room.off(RoomEvent.Disconnected, onDisconnected);
  };

  /**
   * The room, if connected.
   * @returns The connected room.
   * @throws If the transport is not connected.
   */
  const connectedRoom = (): RoomLike => {
    if (phase !== "connected" || !room) throw new Error("voice transport is not connected");
    return room;
  };

  return {
    get audioRoom() {
      return room instanceof Room ? room : undefined;
    },

    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    unlockAudio() {
      if (phase === "ended") return;
      ensureRoom()
        .startAudio()
        .catch((err: unknown) => warn("audio_unlock_failed", String(err)));
    },

    async connect(creds, signal) {
      if (phase !== "idle") throw new Error("voice transport can connect only once");
      if (signal.aborted) {
        phase = "ended";
        throw signal.reason;
      }
      const r = ensureRoom();
      phase = "connecting";
      // livekit-client drops a text stream whose topic has no handler when its header arrives.
      r.registerTextStreamHandler(TOPICS.transcription, onTranscription);
      r.registerTextStreamHandler(TOPICS.state, onState);
      r.on(RoomEvent.ParticipantConnected, onParticipantChange);
      r.on(RoomEvent.ParticipantDisconnected, onParticipantChange);
      r.on(RoomEvent.ParticipantAttributesChanged, onParticipantChange);
      r.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
      r.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
      r.on(RoomEvent.Reconnecting, onReconnecting);
      r.on(RoomEvent.Reconnected, onReconnected);
      r.on(RoomEvent.Disconnected, onDisconnected);
      r.localParticipant.on?.(ParticipantEvent.IsSpeakingChanged, onLocalSpeaking);
      emit({ type: "connection", state: "connecting", byUser: false });
      const onAbort = (): void => void r.disconnect().catch(() => undefined);
      signal.addEventListener("abort", onAbort);
      try {
        await r.connect(creds.livekitUrl, creds.token);
        if (signal.aborted) throw signal.reason;
        if (phase !== "connecting") throw new Error("voice transport was disconnected while connecting");
      } catch (err) {
        stop();
        if (!disconnectPromise) await r.disconnect().catch(() => undefined);
        throw signal.aborted ? signal.reason : err;
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
      phase = "connected";
      emit({ type: "connection", state: "connected", byUser: false });
      refreshAgent();
      const held = heldEvents;
      heldEvents = [];
      for (const e of held) emit(e);
    },

    async setMicrophone(enabled) {
      const r = connectedRoom();
      try {
        // #98: echo cancellation, noise suppression, auto gain (+ voice isolation where supported) on the mic track.
        await r.localParticipant.setMicrophoneEnabled(enabled, enabled ? micCaptureOptions() : undefined);
        emit({ type: "mic", enabled });
      } catch (err) {
        emit({ type: "mic", enabled: !enabled, error: err instanceof Error ? err.message : String(err) });
      }
    },

    async sendText(text) {
      await connectedRoom().localParticipant.sendText(text, { topic: TOPICS.chat });
    },

    async sendControl(msg: VipControlMessage) {
      await connectedRoom().localParticipant.sendText(JSON.stringify(msg), { topic: TOPICS.control });
    },

    disconnect() {
      disconnectPromise ??= (async () => {
        const announced = phase === "connecting" || phase === "connected";
        if (announced) emit({ type: "connection", state: "disconnected", byUser: true });
        stop();
        await room?.disconnect();
      })();
      return disconnectPromise;
    },
  };
}
