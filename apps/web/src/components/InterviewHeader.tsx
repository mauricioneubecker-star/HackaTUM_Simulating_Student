/** Header row of the interview panel: patient icon, title, status line, End Session. */
import { Icon } from "./Icon.js";

export interface InterviewHeaderProps {
  /** Status text after the green dot, e.g. "In progress · History-taking". */
  status: string;
  onEnd(): void;
  /** Disables End Session (e.g. while ending). */
  endDisabled?: boolean;
}

/**
 * Render the interview header.
 * @param props See InterviewHeaderProps.
 * @returns The header content.
 */
export function InterviewHeader({ status, onEnd, endDisabled }: InterviewHeaderProps) {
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
      <button type="button" className="btn btn--end" onClick={onEnd} disabled={endDisabled}>
        End Session
      </button>
    </>
  );
}
