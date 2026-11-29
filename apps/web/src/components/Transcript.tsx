/**
 * Conversation as chat bubbles: student right, patient left with a small initials avatar, name and
 * time; newest at the bottom, scrolling inside its own area. The latest patient line is emphasised.
 * In voice mode these are the live subtitles: the list stays scrolled to its end when lines change
 * and when the area itself shrinks (a hint or notice appears, the window gets smaller), so the
 * newest line is never cut off at the bottom.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { TranscriptLine } from "../state/session.js";
import { initials } from "./labels.js";

export interface TranscriptProps {
  lines: TranscriptLine[];
  patientName: string;
  /** Show subtle typing dots as the newest patient row: the reply is on its way (T-CM109). */
  thinking?: boolean;
}

/**
 * Format a time stamp as HH:MM.
 * @param at Epoch ms.
 * @returns Local time, 24 h.
 */
function clock(at: number): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** Distance from the end (px) within which the list counts as scrolled to the newest line. */
const STICK_PX = 8;

/**
 * Render the transcript and keep it scrolled to the newest line.
 * @param props See TranscriptProps.
 * @returns The transcript list.
 */
export function Transcript({ lines, patientName, thinking = false }: TranscriptProps) {
  const listRef = useRef<HTMLOListElement>(null);
  /** Whether the list was at its end before the last resize (false while the reader scrolled up). */
  const stickRef = useRef(true);
  const lastPatient = lines.findLastIndex((l) => l.role === "patient");

  // Every change of the lines (a new line, a subtitle updated in place) shows the newest line.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
    stickRef.current = true;
  }, [lines, thinking]);

  // A smaller area keeps its end in view unless the reader scrolled up.
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    /** Remember whether the reader is at the end. */
    const onScroll = (): void => {
      stickRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= STICK_PX;
    };
    const observer = new ResizeObserver(() => {
      if (stickRef.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    list.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <ol className="transcript" ref={listRef} aria-label="Conversation" aria-live="polite">
      {lines.map((line, index) => {
        const who = line.role === "student" ? "You" : patientName;
        const current = index === lastPatient;
        return (
          <li key={line.id} className={`bubble-row bubble-row--${line.role}`}>
            {line.role === "patient" && (
              <span className="bubble-row__avatar" aria-hidden="true">
                {initials(patientName)}
              </span>
            )}
            <div
              className={`bubble bubble--${line.role}${current ? " bubble--current" : ""}`}
              data-final={line.final ? "true" : "false"}
            >
              <p className="bubble__meta">
                <span className="bubble__who">{who}</span>
                {line.at !== undefined && <time dateTime={new Date(line.at).toISOString()}>{clock(line.at)}</time>}
              </p>
              <p className="bubble__text">{line.text}</p>
            </div>
          </li>
        );
      })}
      {thinking && (
        <li className="bubble-row bubble-row--patient bubble-row--typing" aria-hidden="true" data-testid="typing">
          <span className="bubble-row__avatar">{initials(patientName)}</span>
          <div className="bubble bubble--typing">
            <span className="typing-dots">
              <span />
              <span />
              <span />
            </span>
          </div>
        </li>
      )}
    </ol>
  );
}
