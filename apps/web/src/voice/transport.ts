/**
 * The voice transport seam (T-CM5 S1.7): what the session controller codes against in voice mode.
 * The only implementation is `livekitTransport.ts` (plain livekit-client); tests and the dev replay
 * drive it with the scripted room of `dev/fakeRoom.ts`.
 */
import type { Room } from "livekit-client";
import type { VipControlMessage, VipStateEvent } from "@vip/shared";

/** Agent state as published in the agent participant's `lk.agent.state` attribute (@livekit/agents AgentState). */
export type AgentActivity = "initializing" | "idle" | "listening" | "thinking" | "speaking";

/** One live subtitle segment from `lk.transcription`. `text` is the full text so far, not a delta. */
export interface TranscriptSegment {
  /** `lk.segment_id` of the stream (falls back to the stream id). */
  id: string;
  /** "student" when the stream was sent on behalf of the local participant, else "patient". */
  role: "student" | "patient";
  text: string;
  /** True once the segment will not change any more. */
  final: boolean;
}

/**
 * The live avatar's video (#93): the avatar worker's camera track (livekit-client `RemoteVideoTrack`), narrowed to what
 * `PatientView` needs. Its audio is a separate track and plays through `<RoomAudioRenderer>` like the agent's.
 */
export interface AvatarVideo {
  /** Render the track into a video element. */
  attach(element: HTMLVideoElement): void;
  /** Stop rendering into the element. */
  detach(element: HTMLVideoElement): void;
}

/** Everything a transport reports to its listeners. */
export type VoiceTransportEvent =
  | {
      type: "connection";
      state: "connecting" | "connected" | "reconnecting" | "disconnected";
      /** True when `disconnect()` caused the state (only meaningful for "disconnected"). */
      byUser: boolean;
    }
  /** The patient agent joined (true) or left (false) the room. */
  | { type: "agent"; joined: boolean }
  | { type: "agent_state"; state: AgentActivity }
  | { type: "transcription"; segment: TranscriptSegment }
  /**
   * The student's own speech activity, the earliest client-visible end-of-speech signal (LiveKit active-speaker
   * detection on the local mic, T-CM109): "started" / "ended", or "gave_up" when the agent did not react to an end
   * within the transport's timeout (so a thinking hint never sticks).
   */
  | { type: "student_speech"; state: "started" | "ended" | "gave_up" }
  /** One `vip.state` message, already parsed and validated. */
  | { type: "state"; event: VipStateEvent }
  /** Result of `setMicrophone`; `error` is set when the browser or LiveKit refused. */
  | { type: "mic"; enabled: boolean; error?: string }
  /** The avatar's video appeared, changed or went away (null): CONTRACTS §2 `PARTICIPANT_ROLES.avatarAttribute`. */
  | { type: "avatar_video"; video: AvatarVideo | null };

/** A voice connection to one encounter room. One transport serves one session. */
export interface VoiceTransport {
  /** The real LiveKit Room for `<RoomAudioRenderer>` / `<StartAudio>`; undefined for a fake room. */
  readonly audioRoom: Room | undefined;
  /**
   * Subscribe to transport events.
   * @param listener Called for every event, in order.
   * @returns Unsubscribe function.
   */
  on(listener: (e: VoiceTransportEvent) => void): () => void;
  /** Unlock audio playback; call synchronously inside the user's Start click (browser autoplay rules). */
  unlockAudio(): void;
  /**
   * Connect to the room. Both incoming topics are registered before the room connects.
   * Rejects when the connection fails or `signal` aborts; the transport is then cleaned up and unusable.
   * @param creds LiveKit URL and participant token from `POST /api/sessions`.
   * @param signal Aborts the connection attempt.
   * @returns Resolves once connected.
   */
  connect(creds: { livekitUrl: string; token: string }, signal: AbortSignal): Promise<void>;
  /**
   * Switch the microphone on or off. Never rejects for a browser refusal: the outcome arrives as a `mic` event.
   * @param enabled Desired state.
   * @returns Resolves when the switch has been attempted.
   */
  setMicrophone(enabled: boolean): Promise<void>;
  /**
   * Send typed student input on `lk.chat`.
   * @param text The student's message.
   * @returns Resolves when sent.
   */
  sendText(text: string): Promise<void>;
  /**
   * Send a control message on `vip.control`.
   * @param msg The message.
   * @returns Resolves when sent.
   */
  sendControl(msg: VipControlMessage): Promise<void>;
  /**
   * Leave the room. Idempotent: every call returns the same promise.
   * @returns Resolves when the room is disconnected.
   */
  disconnect(): Promise<void>;
}

/** Creates a fresh transport per voice session. */
export type VoiceTransportFactory = () => VoiceTransport;
