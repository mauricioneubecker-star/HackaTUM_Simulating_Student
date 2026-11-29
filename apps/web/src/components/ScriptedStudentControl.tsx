/**
 * Scripted student control of a running interview (#205), tutor view only. Text session: one click sends the next
 * scripted line as the student's message. Voice session: a teleprompter that shows the next line to read aloud; nothing
 * is sent automatically. The script comes from the server (`SessionInfo.script`), never from this bundle.
 */
import { useState } from "react";
import type { ScriptedStudent } from "@vip/shared";

export interface ScriptedStudentControlProps {
  script: ScriptedStudent;
  /** "text": the button sends the line; "voice": teleprompter, the button only advances. */
  mode: "text" | "voice";
  /** True while the line cannot be sent (patient answering, session not active). */
  disabled: boolean;
  /** Send the text; returns false when it was not accepted. */
  onSend(text: string): boolean;
}

/**
 * Render the control.
 * @param props See ScriptedStudentControlProps.
 * @returns The control.
 */
export function ScriptedStudentControl({ script, mode, disabled, onSend }: ScriptedStudentControlProps) {
  const [index, setIndex] = useState(0);
  const total = script.lines.length;
  const line = script.lines[index];

  if (!line) {
    return (
      <div className="scripted" aria-label="Scripted student">
        <p className="scripted__done">Scripted student: script finished ({total}/{total}).</p>
      </div>
    );
  }

  /**
   * Text: send the line and advance when accepted. Voice: advance after the line was read.
   * @returns Nothing.
   */
  function next(): void {
    if (!line) return;
    if (mode === "text") {
      if (onSend(line.text)) setIndex((i) => i + 1);
    } else {
      setIndex((i) => i + 1);
    }
  }

  return (
    <div className="scripted" aria-label="Scripted student">
      <p className="scripted__line">
        <span className="scripted__chip">{line.purpose}</span> {mode === "voice" ? "Read aloud: " : "Next: "}
        <q>{line.text}</q>
      </p>
      <button type="button" className="btn btn--secondary scripted__next" disabled={mode === "text" && disabled} onClick={next}>
        {mode === "text" ? `Scripted student: next line (${index + 1}/${total})` : `Read aloud, then next line (${index + 1}/${total})`}
      </button>
    </div>
  );
}
