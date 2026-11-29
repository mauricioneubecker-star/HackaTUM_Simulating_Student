/**
 * Experimental full-screen video-call look of the voice encounter (`?look=call`, #141). The patient
 * (SVG face or avatar video) fills the screen on a dark ground; overlays: name, status and call
 * timer on top, live captions over the lower edge, a floating round-button control bar (mic,
 * conversation, info, End). Conversation and info open as slide-over drawers; Escape closes one.
 * Display only: every action is a handler prop, state is the same as the classic layout's.
 */
import { Suspense, useEffect, useState, type ReactNode } from "react";
import type { Room } from "livekit-client";
import type { Activity, MicState, TranscriptLine } from "../../state/session.js";
import { Icon } from "../Icon.js";
import { StartAudio } from "../CallBar.js";
import { Transcript } from "../Transcript.js";

export interface CallLookProps {
  patientName: string;
  /** Status text of the interview ("Connecting …", "In progress · …", "Reconnecting …"). */
  status: string;
  /** The call is active: the timer runs from the first time this is true. */
  active: boolean;
  activity: Activity;
  mic: MicState;
  room?: Room | undefined;
  lines: TranscriptLine[];
  /** PatientView. */
  patient: ReactNode;
  /** Info drawer content (door note, body, orders, tutor block). */
  side: ReactNode;
  /** Typed fallback (composer and notice), shown in the conversation drawer. */
  composer: ReactNode;
  onToggleMic(): void;
  onUseText(): void;
  onEnd(): void;
  /** Disables mic, "use text" and End (while the call ends). */
  disabled?: boolean;
}

type Drawer = "conversation" | "info" | null;

/**
 * Format elapsed seconds as mm:ss.
 * @param seconds Elapsed seconds.
 * @returns Text such as "03:07".
 */
export function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

const MIC_LABEL: Record<MicState, string> = {
  on: "Mute microphone",
  off: "Unmute microphone",
  pending: "Microphone starting",
  blocked: "Microphone blocked, click to ask again",
};

/**
 * Seconds since the call first became active.
 * @param active Whether the call is active.
 * @returns Elapsed seconds (0 before).
 */
function useCallTimer(active: boolean): number {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (active && startedAt === null) {
      const t = Date.now();
      setStartedAt(t);
      setNow(t);
    }
  }, [active, startedAt]);
  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000));
}

/**
 * A round control with a small visible label (shown on wide screens only, CSS); the button keeps its aria-label.
 * @param props Visible label and the button.
 * @returns The wrapped control.
 */
function Ctl({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="call-look__ctl">
      {children}
      <span className="call-look__label" aria-hidden="true">
        {label}
      </span>
    </div>
  );
}

/**
 * Render the call look.
 * @param props See CallLookProps.
 * @returns The full-screen call.
 */
export function CallLook(props: CallLookProps) {
  const { patientName, status, active, activity, mic, room, lines, patient, side, composer, onToggleMic, onUseText, onEnd, disabled = false } = props;
  const [drawer, setDrawer] = useState<Drawer>(null);
  const seconds = useCallTimer(active);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawer(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  const lastPatient = lines.findLast((l) => l.role === "patient");
  const lastLine = lines[lines.length - 1];
  const interim = lastLine && lastLine.role === "student" && !lastLine.final ? lastLine : undefined;
  const toggle = (d: Exclude<Drawer, null>) => setDrawer((cur) => (cur === d ? null : d));

  return (
    <div className="call-look" data-activity={activity} data-drawer={drawer ?? undefined}>
      <div className="call-look__stage">{patient}</div>

      <header className="call-look__top">
        <div>
          <h1 className="call-look__name">{patientName}</h1>
          <p className="call-look__status" role="status">
            {status}
          </p>
        </div>
        <p className="call-look__timer" aria-label="Call duration">
          {formatTimer(seconds)}
        </p>
      </header>

      <div className="call-look__captions" aria-live="polite" data-testid="call-captions">
        {lastPatient && (
          <p key={lastPatient.id} className="call-look__caption call-look__caption--patient">
            {lastPatient.text}
          </p>
        )}
        {interim && (
          <p key={interim.id} className="call-look__caption call-look__caption--student">
            {interim.text}
          </p>
        )}
      </div>

      {room && (
        <div className="call-look__audio">
          <Suspense fallback={null}>
            <StartAudio room={room} label="Click to enable audio" className="call-look__audio-btn" />
          </Suspense>
        </div>
      )}

      <nav className="call-look__controls" aria-label="Call controls">
        <Ctl label={mic === "off" || mic === "blocked" ? "Unmute" : "Mute"}>
          <button
            type="button"
            className="call-look__btn"
            data-mic={mic}
            aria-label={MIC_LABEL[mic]}
            title={MIC_LABEL[mic]}
            aria-pressed={mic === "off" || mic === "blocked"}
            disabled={disabled || mic === "pending"}
            onClick={onToggleMic}
          >
            <Icon name={mic === "on" || mic === "pending" ? "mic" : "micOff"} />
          </button>
        </Ctl>
        <Ctl label="Chat">
          <button
            type="button"
            className="call-look__btn"
            aria-label="Conversation"
            title="Conversation"
            aria-expanded={drawer === "conversation"}
            aria-controls="call-drawer-conversation"
            onClick={() => toggle("conversation")}
          >
            <Icon name="interview" />
          </button>
        </Ctl>
        <Ctl label="Info">
          <button
            type="button"
            className="call-look__btn"
            aria-label="Info"
            title="Patient information"
            aria-expanded={drawer === "info"}
            aria-controls="call-drawer-info"
            onClick={() => toggle("info")}
          >
            <Icon name="info" />
          </button>
        </Ctl>
        <Ctl label="End">
          <button type="button" className="call-look__btn call-look__btn--end" aria-label="End" title="End the call" disabled={disabled} onClick={onEnd}>
            <Icon name="phoneEnd" />
          </button>
        </Ctl>
      </nav>
      {mic === "blocked" && <p className="call-look__hint">Microphone blocked: allow it in the browser and click the mic, or use text.</p>}

      {/* Hidden, not removed: subtitles keep arriving and are there when a drawer opens. */}
      <aside
        id="call-drawer-conversation"
        className="call-look__drawer call-look__drawer--right"
        role="dialog"
        aria-label="Conversation"
        hidden={drawer !== "conversation"}
      >
        <div className="call-look__drawer-head">
          <h2>Conversation</h2>
          <button type="button" className="call-look__close" aria-label="Close conversation" onClick={() => setDrawer(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="call-look__drawer-body call-look__drawer-body--chat">
          <Transcript lines={lines} patientName={patientName} thinking={active && activity === "thinking"} />
        </div>
        <div className="call-look__drawer-foot">
          {composer}
          <button type="button" className="call-look__text-btn" disabled={disabled} onClick={onUseText} title="Restarts the interview in text mode">
            <Icon name="keyboard" />
            Use text instead
          </button>
        </div>
      </aside>

      <aside
        id="call-drawer-info"
        className="call-look__drawer call-look__drawer--left"
        role="dialog"
        aria-label="Patient information"
        hidden={drawer !== "info"}
      >
        <div className="call-look__drawer-head">
          <h2>Info</h2>
          <button type="button" className="call-look__close" aria-label="Close info" onClick={() => setDrawer(null)}>
            <Icon name="close" />
          </button>
        </div>
        <div className="call-look__drawer-body">{side}</div>
      </aside>
    </div>
  );
}
