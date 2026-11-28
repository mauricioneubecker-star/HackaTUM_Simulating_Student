/** Error panel with Retry (and optionally Back, and "Continue in text mode" after a voice error). */
import { Icon } from "./Icon.js";

export interface ErrorViewProps {
  message: string;
  onRetry(): void;
  onBack?: () => void;
  /** Offered after a voice error: leave voice and run the same interview in text. */
  onTextMode?: (() => void) | undefined;
}

/**
 * Show an error that stops the current screen.
 * @param props See ErrorViewProps.
 * @returns The panel.
 */
export function ErrorView({ message, onRetry, onBack, onTextMode }: ErrorViewProps) {
  return (
    <section className="panel panel--center error-view">
      <div className="error-view__box" role="alert">
        <Icon name="alert" className="error-view__icon" />
        <div>
          <h1 className="error-view__title">Something went wrong</h1>
          <p className="error-view__message">{message}</p>
        </div>
      </div>
      <div className="error-view__actions">
        {onBack && (
          <button type="button" className="btn btn--secondary" onClick={onBack}>
            Back
          </button>
        )}
        <button type="button" className={onTextMode ? "btn btn--secondary" : "btn btn--primary"} onClick={onRetry}>
          <Icon name="restart" />
          Retry
        </button>
        {onTextMode && (
          <button type="button" className="btn btn--primary" onClick={onTextMode} title="Restarts the interview in text mode">
            <Icon name="keyboard" />
            Continue in text mode
          </button>
        )}
      </div>
    </section>
  );
}
