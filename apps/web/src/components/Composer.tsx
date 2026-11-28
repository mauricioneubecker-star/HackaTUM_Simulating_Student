/**
 * Text input with a send button; clears after a message was accepted. The primary variant is the
 * main input of a text interview; the fallback variant is the compact "type instead" line under the
 * call bar of a voice interview.
 */
import { useState, type FormEvent } from "react";
import { Icon } from "./Icon.js";

export interface ComposerProps {
  /** True while the patient answers (a turn is in flight). */
  disabled: boolean;
  /** Send the text; returns false if it was not accepted (the input then keeps it). */
  onSend(text: string): boolean;
  /** "primary" (default, text mode) or "fallback" (compact, voice mode). */
  variant?: "primary" | "fallback";
}

const PLACEHOLDERS = { primary: "Type your question …", fallback: "Type instead…" } as const;

/**
 * Render the composer.
 * @param props See ComposerProps.
 * @returns The form.
 */
export function Composer({ disabled, onSend, variant = "primary" }: ComposerProps) {
  const [text, setText] = useState("");
  const trimmed = text.trim();

  /**
   * Send the typed text.
   * @param event Form submit event.
   * @returns Nothing.
   */
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (disabled || !trimmed) return;
    if (onSend(trimmed)) setText("");
  }

  return (
    <form className={`composer composer--${variant}`} data-variant={variant} onSubmit={submit}>
      <input
        className="composer__input"
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={PLACEHOLDERS[variant]}
        aria-label="Message to the patient"
        autoComplete="off"
      />
      <button type="submit" className="composer__send" disabled={disabled || !trimmed} aria-label="Send">
        <Icon name="send" />
      </button>
    </form>
  );
}
