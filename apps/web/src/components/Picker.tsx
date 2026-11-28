/**
 * Case and persona picker (brief §5). Cases are labelled "Case n" because the case id names the
 * diagnosis; the case id and the persona style are shown only in tutor view.
 */
import { useState } from "react";
import type { CaseSummary, HealthResponse, PersonaId } from "@vip/shared";
import { isDebugAllowed } from "../state/session.js";
import { Icon } from "./Icon.js";
import { ageSexLabel, settingLabel } from "./labels.js";

export interface PickerProps {
  cases: CaseSummary[];
  health: HealthResponse | null;
  /** Effective tutor view (toggle on and allowed by the server). */
  debug: boolean;
  onDebugChange(on: boolean): void;
  /** Start an interview; without it Start stays disabled and a coming-soon note is shown. */
  onStart?: ((caseId: string, personaId: PersonaId) => void) | undefined;
}

interface Choice {
  caseId: string;
  personaId: PersonaId;
}

/**
 * Render the picker.
 * @param props See PickerProps.
 * @returns The picker panel.
 */
export function Picker({ cases, health, debug, onDebugChange, onStart }: PickerProps) {
  const first = cases[0]?.personas[0];
  const [choice, setChoice] = useState<Choice | null>(
    first ? { caseId: cases[0]!.caseId, personaId: first.personaId } : null,
  );
  const chosenIndex = cases.findIndex((c) => c.caseId === choice?.caseId);
  const chosenPersona = cases[chosenIndex]?.personas.find((p) => p.personaId === choice?.personaId);

  return (
    <section className="panel picker" aria-labelledby="picker-title">
      <header className="picker__head">
        <div>
          <h1 id="picker-title" className="panel__title">
            Choose a patient
          </h1>
          <p className="panel__lead">Pick a case and a patient, read the door note, then start the interview.</p>
        </div>
        {isDebugAllowed(health) && (
          <label className="switch">
            <input
              type="checkbox"
              className="switch__input"
              checked={debug}
              onChange={(e) => onDebugChange(e.target.checked)}
            />
            <span className="switch__track" aria-hidden="true" />
            <span className="switch__label">Tutor view</span>
          </label>
        )}
      </header>

      <div className="picker__cases">
        {cases.map((c, index) => (
          <fieldset key={c.caseId} className="case-card" data-selected={index === chosenIndex || undefined}>
            <legend className="case-card__title">Case {index + 1}</legend>
            <div className="case-card__chips">
              <span className="chip chip--setting">{settingLabel(c.setting)}</span>
              {c.review === "unreviewed" && <span className="chip chip--review">unreviewed</span>}
              {debug && <span className="chip chip--tutor">{c.caseId}</span>}
            </div>
            <p className="case-card__eyebrow">Door note</p>
            <p className="case-card__door">{c.doorNote}</p>
            <div className="case-card__personas">
              {c.personas.map((p) => {
                const checked = choice?.caseId === c.caseId && choice.personaId === p.personaId;
                return (
                  <label key={p.personaId} className="persona" data-checked={checked || undefined}>
                    <input
                      type="radio"
                      name="persona"
                      className="persona__input"
                      checked={checked}
                      onChange={() => setChoice({ caseId: c.caseId, personaId: p.personaId })}
                      aria-label={`${p.name}, ${p.age}, ${p.sex}`}
                    />
                    <span className="persona__text">
                      <span className="persona__name">{p.name}</span>
                      <span className="persona__meta">{ageSexLabel(p.age, p.sex)}</span>
                    </span>
                    {debug && <span className="chip chip--tutor persona__style">{p.style}</span>}
                    <Icon name="check" className="persona__check" />
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <footer className="picker__foot">
        <p className="picker__choice" aria-live="polite">
          {chosenPersona ? (
            <>
              <strong>{chosenPersona.name}</strong> · Case {chosenIndex + 1}
            </>
          ) : (
            "No patient chosen"
          )}
        </p>
        {!onStart && <p className="picker__note">Interview coming soon</p>}
        <button
          type="button"
          className="btn btn--primary btn--large"
          disabled={!choice || !onStart}
          onClick={() => choice && onStart?.(choice.caseId, choice.personaId)}
        >
          Start interview
          <Icon name="arrow" />
        </button>
      </footer>
    </section>
  );
}
