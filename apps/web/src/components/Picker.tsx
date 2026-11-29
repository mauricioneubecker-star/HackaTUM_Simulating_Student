/**
 * Case and persona picker (brief §5). Cases are labelled "Case n" because the case id names the
 * diagnosis; the case id and the persona style are shown only in tutor view. When the voice UI is
 * enabled it also offers the interview mode (Voice / Text, see state/mode.ts); the tutor view adds
 * the voice pipeline choice (brief §5).
 */
import { useCallback, useEffect, useState } from "react";
import type { CaseFactoryRecentCase, CaseSummary, HealthResponse, PersonaId, SessionMode, VoicePipeline } from "@vip/shared";
import type { VoiceOffer } from "../state/mode.js";
import { isDebugAllowed } from "../state/session.js";
import { Icon, type IconName } from "./Icon.js";
import { personaPortrait } from "../personaPortrait.js";
import { ageSexLabel, pipelineLabel, settingLabel } from "./labels.js";
import { labErrorMessage, type CaseLabApi } from "../api/client.js";
import type { LabPlayOptions } from "./CaseLab.js";
import { LookPortrait } from "./LookPortrait.js";
import { GeneratePatient, type GeneratedTarget } from "./GeneratePatient.js";
import { PersonBuilder, useLabData } from "./PersonBuilder.js";

export interface PickerProps {
  cases: CaseSummary[];
  health: HealthResponse | null;
  /** Effective tutor view (toggle on and allowed by the server). */
  debug: boolean;
  onDebugChange(on: boolean): void;
  /** Chosen interview mode (used when the mode choice is shown). */
  mode?: SessionMode;
  onModeChange?: (mode: SessionMode) => void;
  /** How voice is offered; default "hidden" (no mode choice, text as before). */
  voiceOffer?: VoiceOffer;
  /** Voice pipeline (tutor view, voice mode); null = the server's default. */
  pipeline?: VoicePipeline | null;
  onPipelineChange?: (pipeline: VoicePipeline | null) => void;
  /** Start an interview; without it Start stays disabled and a coming-soon note is shown. */
  onStart?: ((caseId: string, personaId: PersonaId) => void) | undefined;
  /**
   * Case lab client (#208, D-CM91), given only in tutor view with the server's `caseFactory` flag: each person gets a
   * disease dropdown, character adjustment and Generate. Without it the picker is unchanged.
   */
  lab?: CaseLabApi | undefined;
  /** Start a session with a case the person widget made (generated or personality variant). */
  onLabPlay?: ((caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions) => void) | undefined;
}

const MODES: { mode: SessionMode; label: string; icon: IconName }[] = [
  { mode: "voice", label: "Voice", icon: "mic" },
  { mode: "text", label: "Text", icon: "keyboard" },
];

/**
 * The Voice / Text choice, or the hint that only text is available.
 * @param props.offer How voice is offered.
 * @param props.mode Chosen mode.
 * @param props.onChange Reports a new choice.
 * @returns The control, the hint line, or null when the voice UI is off.
 */
function ModeChoice({
  offer,
  mode,
  onChange,
}: {
  offer: VoiceOffer;
  mode: SessionMode;
  onChange?: ((mode: SessionMode) => void) | undefined;
}) {
  if (offer === "hidden") return null;
  if (offer === "unavailable") {
    return <p className="picker__note">Voice is not available on this server, so the interview runs in text.</p>;
  }
  return (
    <fieldset className="mode-choice">
      <legend className="mode-choice__legend">Talk by</legend>
      {MODES.map((m) => (
        <label key={m.mode} className="mode-choice__option" data-checked={mode === m.mode || undefined}>
          <input
            type="radio"
            name="mode"
            className="mode-choice__input"
            checked={mode === m.mode}
            onChange={() => onChange?.(m.mode)}
            aria-label={m.label}
          />
          <Icon name={m.icon} />
          <span aria-hidden="true">{m.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

const PIPELINES: { value: VoicePipeline | ""; label: string; title: string }[] = [
  { value: "", label: pipelineLabel(null), title: "The server's VOICE_PIPELINE setting" },
  { value: "cascade", label: pipelineLabel("cascade"), title: "Speech to text, engine, text to speech" },
  {
    value: "realtime",
    label: pipelineLabel("realtime"),
    title: "Realtime speech to speech; the engine still decides what may be said",
  },
];

/**
 * The voice pipeline select of the tutor view.
 * @param props.pipeline Chosen pipeline, null for the server's default.
 * @param props.onChange Reports a new choice.
 * @returns The labelled select.
 */
function PipelineChoice({
  pipeline,
  onChange,
}: {
  pipeline: VoicePipeline | null;
  onChange?: ((pipeline: VoicePipeline | null) => void) | undefined;
}) {
  return (
    <label className="pipeline-choice">
      <span className="pipeline-choice__label">Voice pipeline</span>
      <select
        className="pipeline-choice__select"
        value={pipeline ?? ""}
        onChange={(e) => onChange?.(e.target.value === "" ? null : (e.target.value as VoicePipeline))}
      >
        {PIPELINES.map((p) => (
          <option key={p.value} value={p.value} title={p.title}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Round portrait of a persona in the picker; initials when it has none or the image fails.
 * @param props.personaId Persona id.
 * @param props.name Persona name (alt text, initials).
 * @returns The avatar.
 */
function PersonaAvatar({ personaId, name }: { personaId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const src = personaPortrait(personaId);
  return src && !failed ? (
    <img className="persona__avatar" src={src} alt={name} width={52} height={52} loading="lazy" draggable={false} onError={() => setFailed(true)} />
  ) : (
    <span className="persona__avatar persona__avatar--initials" aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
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
export function Picker({
  cases,
  health,
  debug,
  onDebugChange,
  mode = "text",
  onModeChange,
  voiceOffer = "hidden",
  pipeline = null,
  onPipelineChange,
  onStart,
  lab,
  onLabPlay,
}: PickerProps) {
  const labData = useLabData(lab);
  const first = cases[0]?.personas[0];
  const [choice, setChoice] = useState<Choice | null>(
    first ? { caseId: cases[0]!.caseId, personaId: first.personaId } : null,
  );
  const chosenIndex = cases.findIndex((c) => c.caseId === choice?.caseId);
  const chosenPersona = cases[chosenIndex]?.personas.find((p) => p.personaId === choice?.personaId);
  const labOn = Boolean(lab && onLabPlay);
  // #219: the "Generate patient" tile opens the panel; `picked` is a generated patient (just made, or chosen from "Recently
  // generated") and then the footer Start follows it instead of the authored radio choice.
  const [generating, setGenerating] = useState(false);
  const [picked, setPicked] = useState<GeneratedTarget | null>(null);
  /** Where `picked` came from: the person widget's own result keeps its strip and radio, the others replace the authored choice. */
  const [pickedBy, setPickedBy] = useState<"builder" | "other">("other");
  const [recent, setRecent] = useState<CaseFactoryRecentCase[]>([]);
  const [recentError, setRecentError] = useState<string | null>(null);

  const loadRecent = useCallback(() => {
    if (!lab?.getCatalog) return;
    lab
      .getCatalog()
      .then((c) => setRecent(c.recent))
      .catch(() => setRecent([]));
  }, [lab]);
  useEffect(loadRecent, [loadRecent]);

  /**
   * Choose a patient from "Recently generated": ask the server for its persona and summary, then make it the selection.
   * @param r The recent case.
   * @returns Nothing.
   */
  function pickRecent(r: CaseFactoryRecentCase): void {
    if (!lab) return;
    setRecentError(null);
    lab
      .play(r.caseId)
      .then((play) => {
        const personaId = play.personaIds[0];
        if (!personaId) throw new Error("The generated case has no patient.");
        setPicked({ caseId: r.caseId, personaId, summary: play.summary, name: r.personaName });
        setPickedBy("other");
        setGenerating(false);
      })
      .catch((e: unknown) => setRecentError(labErrorMessage(e)));
  }

  /** The person widget shows under each persona (tutor view, case factory on); the picker then scrolls (#211). */
  const authoredSelected = !generating && (!picked || pickedBy === "builder");
  const builder = Boolean(lab && labData && onLabPlay && chosenPersona && choice && authoredSelected);
  const scrolls = builder || (labOn && generating);
  const startLabel = picked ? `${picked.name} · generated` : null;
  const canStart = picked ? Boolean(onLabPlay) : Boolean(choice && onStart) && !generating;
  const startSelection = (): void => {
    if (picked) onLabPlay?.(picked.caseId, picked.personaId, picked.summary, false);
    else if (choice) onStart?.(choice.caseId, choice.personaId);
  };

  return (
    <section className={`panel picker${scrolls ? " picker--builder" : ""}`} aria-labelledby="picker-title">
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
        {labOn && (
          <button type="button" className="case-card case-card--generate" data-selected={generating || undefined} aria-pressed={generating} onClick={() => setGenerating(!generating)}>
            <span className="case-card__title">Generate patient</span>
            <span className="chip chip--tutor">Tutor</span>
            <span className="case-card__door">Draw a person and a personality, check the preview, then generate a new case.</span>
          </button>
        )}
        {cases.map((c, index) => (
          <fieldset key={c.caseId} className="case-card" data-selected={index === chosenIndex || undefined}>
            {/* The legend names the group for screen readers; a legend sits on the fieldset border in a flex
                fieldset (float is ignored there), so the visible title is a normal element inside the card. */}
            <legend className="visually-hidden">Case {index + 1}</legend>
            <p className="case-card__title" aria-hidden="true">
              Case {index + 1}
            </p>
            <div className="case-card__chips">
              <span className="chip chip--setting">{settingLabel(c.setting)}</span>
              {c.review === "unreviewed" && <span className="chip chip--review">unreviewed</span>}
              {debug && <span className="chip chip--tutor">{c.caseId}</span>}
            </div>
            <p className="case-card__eyebrow">Door note</p>
            <p className="case-card__door">{c.doorNote}</p>
            <div className="case-card__personas">
              {c.personas.map((p) => {
                const checked = authoredSelected && choice?.caseId === c.caseId && choice.personaId === p.personaId;
                return (
                  <label key={p.personaId} className="persona" data-checked={checked || undefined}>
                    <input
                      type="radio"
                      name="persona"
                      className="persona__input"
                      checked={checked}
                      onChange={() => {
                        setChoice({ caseId: c.caseId, personaId: p.personaId });
                        setPicked(null);
                        setGenerating(false);
                      }}
                      aria-label={`${p.name}, ${p.age}, ${p.sex}`}
                    />
                    <PersonaAvatar personaId={p.personaId} name={p.name} />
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

      {lab && onLabPlay && generating && (
        <section className="picker__generate" aria-label="Tutor: generate a patient">
          <GeneratePatient
            lab={lab}
            onPlay={onLabPlay}
            onGenerated={(t) => {
              setPicked(t);
              setPickedBy("other");
              loadRecent();
            }}
          />
        </section>
      )}

      {labOn && recent.length > 0 && (
        <section className="picker__recent" aria-label="Recently generated">
          <p className="picker__builder-title">Recently generated</p>
          <ul className="picker__recent-list">
            {recent.slice(0, 6).map((r) => (
              <li key={r.caseId}>
                <button type="button" className="btn btn--secondary" aria-pressed={picked?.caseId === r.caseId} onClick={() => pickRecent(r)}>
                  <LookPortrait look={r.appearance} name={r.personaName} size={28} />
                  <span>
                    {r.personaName}, {r.age} {r.sex === "male" ? "m" : "f"}
                    {r.disease ? ` · ${r.disease}` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {recentError && <p className="lab__error" role="alert">{recentError}</p>}
        </section>
      )}

      {/* #208 builder, one at a time (MN, 2026-11-29): only for the chosen person, in one strip under the cases, so the
          photo tiles keep their space in tutor view. Keyed by the choice: switching person resets it. */}
      {lab && labData && onLabPlay && chosenPersona && choice && authoredSelected && (
        <section className="picker__builder" aria-label="Tutor: build from the chosen patient">
          <p className="picker__builder-title">
            <span className="chip chip--tutor">Tutor</span> Build from <strong>{chosenPersona.name}</strong>
          </p>
          <PersonBuilder key={`${choice.caseId}/${choice.personaId}`} lab={lab} data={labData} caseId={choice.caseId} person={chosenPersona} onPlay={onLabPlay} onMade={(t) => {
              setPicked(t);
              setPickedBy("builder");
            }} />
        </section>
      )}

      <footer className="picker__foot">
        <p className="picker__choice" aria-live="polite">
          {startLabel ? (
            <strong>{startLabel}</strong>
          ) : generating ? (
            "Generate a patient first"
          ) : chosenPersona ? (
            <>
              <strong>{chosenPersona.name}</strong> · Case {chosenIndex + 1}
            </>
          ) : (
            "No patient chosen"
          )}
        </p>
        {!onStart && <p className="picker__note">Interview coming soon</p>}
        <ModeChoice offer={voiceOffer} mode={mode} onChange={onModeChange} />
        {debug && voiceOffer === "available" && mode === "voice" && (
          <PipelineChoice pipeline={pipeline} onChange={onPipelineChange} />
        )}
        <button
          type="button"
          className="btn btn--primary btn--large"
          disabled={!canStart}
          onClick={startSelection}
        >
          Start interview
          <Icon name="arrow" />
        </button>
      </footer>
    </section>
  );
}
