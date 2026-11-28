/** Header row of the interview panel: patient icon, title, status line, End Session. */
import { Icon } from "./Icon.js";

export interface InterviewHeaderProps {
  /** Status text after the green dot, e.g. "In progress · History-taking". */
  status: string;
  onEnd(): void;
  /** Disables End Session (e.g. while ending). */
  endDisabled?: boolean;
  /** Tutor view switch (#129); shown only when `onDebugChange` is set (server allows debug, session running). */
  debug?: boolean;
  onDebugChange?: (on: boolean) => void;
}

/**
 * Render the interview header.
 * @param props See InterviewHeaderProps.
 * @returns The header content.
 */
export function InterviewHeader({ status, onEnd, endDisabled, debug, onDebugChange }: InterviewHeaderProps) {
  return (
    <>
      <span className="interview-head__icon" aria-hidden="true">
        <Icon name="user" />
      </span>
      <div className="interview-head__text">
        <h1 className="interview-head__title">Patient Interview</h1>
        <p className="interview-head__status">
          <span className="status-dot" aria-hidden="true" />
          {status}
        </p>
      </div>
      {onDebugChange && (
        <label className="switch">
          <input
            type="checkbox"
            className="switch__input"
            checked={debug === true}
            onChange={(e) => onDebugChange(e.target.checked)}
          />
          <span className="switch__track" aria-hidden="true" />
          <span className="switch__label">Tutor view</span>
        </label>
      )}
      <button type="button" className="btn btn--end" onClick={onEnd} disabled={endDisabled}>
        End Session
      </button>
    </>
  );
}
