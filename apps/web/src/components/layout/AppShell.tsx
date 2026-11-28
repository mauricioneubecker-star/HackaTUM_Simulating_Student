/**
 * App shell of every screen: navy ground, sidebar (brand + navigation) and the content area.
 * Look-specific layout lives here and in layout.css only.
 */
import type { ReactNode } from "react";
import { Icon } from "../Icon.js";

export type View = "cases" | "interview" | "lab";

export interface AppShellProps {
  /** Navigation entry of the current screen. */
  active: View;
  /** Whether an interview runs (the "Interview" entry is disabled otherwise). */
  interviewEnabled: boolean;
  /** Show the tutor-only "Case lab" entry (server flag and tutor view, #142). */
  labEnabled?: boolean;
  /** Called when a navigation entry is chosen. */
  onNavigate?: (view: View) => void;
  children: ReactNode;
}

/**
 * Render the shell around one screen.
 * @param props See AppShellProps.
 * @returns The shell.
 */
export function AppShell({ active, interviewEnabled, labEnabled = false, onNavigate, children }: AppShellProps) {
  return (
    <div className="app-shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            LSD
          </span>
          <span className="brand__name">Learn Simulate Diagnose</span>
        </div>
        <ul className="nav">
          <li>
            <button
              type="button"
              className="nav__item"
              aria-current={active === "cases" ? "page" : undefined}
              onClick={() => onNavigate?.("cases")}
            >
              <Icon name="cases" />
              Cases
            </button>
          </li>
          <li>
            <button
              type="button"
              className="nav__item"
              aria-current={active === "interview" ? "page" : undefined}
              disabled={!interviewEnabled}
              onClick={() => onNavigate?.("interview")}
            >
              <Icon name="interview" />
              Interview
            </button>
          </li>
          {labEnabled && (
            <li>
              <button
                type="button"
                className="nav__item"
                aria-current={active === "lab" ? "page" : undefined}
                disabled={interviewEnabled}
                onClick={() => onNavigate?.("lab")}
              >
                <Icon name="lab" />
                Case lab
              </button>
            </li>
          )}
        </ul>
      </nav>
      <main className="app-shell__main">{children}</main>
    </div>
  );
}
