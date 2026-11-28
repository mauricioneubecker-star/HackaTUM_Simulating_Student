/** Error panel with Retry (and optionally Back). */
import { Icon } from "./Icon.js";

export interface ErrorViewProps {
  message: string;
  onRetry(): void;
  onBack?: () => void;
}

/**
 * Show an error that stops the current screen.
 * @param props See ErrorViewProps.
 * @returns The panel.
 */
export function ErrorView({ message, onRetry, onBack }: ErrorViewProps) {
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
        <button type="button" className="btn btn--primary" onClick={onRetry}>
          <Icon name="restart" />
          Retry
        </button>
      </div>
    </section>
  );
}
