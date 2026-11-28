/**
 * Call bar of the voice layout, between the patient frame and the subtitles: the microphone toggle,
 * the agent-state pill (its own label and icon per state, readable without colour), the secondary
 * "Use text instead" action and, while the browser blocks audio playback, LiveKit's StartAudio
 * button. Display only: every action is a handler prop.
 */
import { lazy, Suspense } from "react";
import type { Room } from "livekit-client";
import type { Activity, MicState } from "../state/session.js";
import { Icon } from "./Icon.js";
import { callStateLabel, type CallState } from "./labels.js";

export type { MicState };

/** LiveKit's StartAudio button, loaded with the rest of the LiveKit code only for voice. */
export const StartAudio = lazy(() => import("@livekit/components-react").then((m) => ({ default: m.StartAudio })));

export interface CallBarProps {
  /** What the patient side is doing. */
  activity: Activity;
  mic: MicState;
  /** The call's LiveKit room: StartAudio shows "Click to enable audio" while playback is blocked. */
  room?: Room | undefined;
  /** Mute or unmute the microphone. */
  onToggleMic(): void;
  /** Leave the call for a text interview. */
  onUseText(): void;
  /** Disables the microphone toggle and "Use text instead" (while the call ends). */
  disabled?: boolean;
}

const MIC_LABELS: Record<MicState, string> = {
  on: "Mic on",
  off: "Mic off",
  pending: "Mic starting…",
  blocked: "Mic blocked",
};

const MIC_TITLES: Record<MicState, string | undefined> = {
  on: "Turn the microphone off",
  off: "Turn the microphone on",
  pending: undefined,
  blocked: "Ask for the microphone again",
};

/**
 * Map the session activity to the state the pill shows.
 * @param activity Session activity.
 * @returns The call state.
 */
function callState(activity: Activity): CallState {
  return activity === "streaming" ? "speaking" : activity;
}

/**
 * Render the call bar.
 * @param props See CallBarProps.
 * @returns The bar.
 */
export function CallBar({ activity, mic, room, onToggleMic, onUseText, disabled = false }: CallBarProps) {
  const state = callState(activity);
  return (
    <div className="call-bar">
      <div className="call-bar__row">
        <button
          type="button"
          className="call-bar__mic"
          data-mic={mic}
          disabled={disabled || mic === "pending"}
          onClick={onToggleMic}
          title={MIC_TITLES[mic]}
        >
          <Icon name={mic === "on" || mic === "pending" ? "mic" : "micOff"} />
          <span>{MIC_LABELS[mic]}</span>
        </button>
        <p className="call-state" role="status" data-activity={state}>
          <span className="call-state__icon" data-icon={state} aria-hidden="true">
            <Icon name={state} />
          </span>
          <span className="call-state__label">{callStateLabel(state)}</span>
        </p>
        <button
          type="button"
          className="btn btn--ghost call-bar__text"
          disabled={disabled}
          onClick={onUseText}
          title="Restarts the interview in text mode"
        >
          <Icon name="keyboard" />
          Use text instead
        </button>
      </div>
      {room && (
        <Suspense fallback={null}>
          <StartAudio room={room} label="Click to enable audio" className="btn btn--secondary call-bar__audio" />
        </Suspense>
      )}
      {mic === "blocked" && (
        <p className="call-bar__hint">
          Microphone blocked — allow it in the browser and click the mic, or use text instead.
        </p>
      )}
    </div>
  );
}
