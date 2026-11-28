/**
 * Conversation as chat bubbles: student right, patient left with a small initials avatar, name and
 * time; newest at the bottom, scrolling inside its own area. The latest patient line is emphasised.
 */
import { useLayoutEffect, useRef } from "react";
import type { TranscriptLine } from "../state/session.js";
import { initials } from "./labels.js";

export interface TranscriptProps {
  lines: TranscriptLine[];
  patientName: string;
}

/**
 * Format a time stamp as HH:MM.
 * @param at Epoch ms.
 * @returns Local time, 24 h.
 */
function clock(at: number): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/**
 * Render the transcript and keep it scrolled to the newest line.
 * @param props See TranscriptProps.
 * @returns The transcript list.
 */
export function Transcript({ lines, patientName }: TranscriptProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const lastPatient = lines.findLastIndex((l) => l.role === "patient");
  const lastText = lines.at(-1)?.text;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lines.length, lastText]);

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
    </ol>
  );
}
