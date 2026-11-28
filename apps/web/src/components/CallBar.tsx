/**
 * Call bar of the voice layout, between the patient frame and the subtitles: the microphone toggle,
 * the agent-state pill (its own label and icon per state, readable without colour) and the
 * secondary "Use text instead" action. Display only: every action is a handler prop.
 */
import type { Activity } from "../state/session.js";
import { Icon } from "./Icon.js";
import { callStateLabel, type CallState } from "./labels.js";

/** Microphone: on, off (muted), pending (starting) or blocked (permission denied). */
export type MicState = "on" | "off" | "pending" | "blocked";

export interface CallBarProps {
  /** What the patient side is doing. */
  activity: Activity;
  mic: MicState;
  /** Mute or unmute the microphone. */
  onToggleMic(): void;
  /** Leave the call for a text interview. */
  onUseText(): void;
}

const MIC_LABELS: Record<MicState, string> = {
  on: "Mic on",
  off: "Mic off",
  pending: "Mic starting…",
  blocked: "Mic blocked",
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
export function CallBar({ activity, mic, onToggleMic, onUseText }: CallBarProps) {
  const state = callState(activity);
  return (
    <div className="call-bar">
      <div className="call-bar__row">
        <button
          type="button"
          className="call-bar__mic"
          data-mic={mic}
          disabled={mic === "pending" || mic === "blocked"}
          onClick={onToggleMic}
          title={mic === "on" ? "Turn the microphone off" : mic === "off" ? "Turn the microphone on" : undefined}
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
          onClick={onUseText}
          title="Restarts the interview in text mode"
        >
          <Icon name="keyboard" />
          Use text instead
        </button>
      </div>
      {mic === "blocked" && (
        <p className="call-bar__hint">Microphone blocked — allow it in the browser, or type below.</p>
      )}
    </div>
  );
}
