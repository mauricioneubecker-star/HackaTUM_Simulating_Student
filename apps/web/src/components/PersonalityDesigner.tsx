/**
 * Personality designer of the Case lab (#203): pick an authored case and persona, then shape the personality with a
 * preset chip, five OCEAN sliders and the behaviour selects. The server writes a one-persona variant case and the page
 * starts it like any generated case. Free: no model call is involved.
 */
import { useEffect, useState } from "react";
import type {
  CaseFactoryBehaviour,
  CaseFactoryOcean,
  CaseFactoryPresetInfo,
  CaseFactoryPresetName,
  CaseFactoryVariantBase,
  CaseFactoryVariantBasesResponse,
  CaseFactoryVariantRequest,
  CaseSummary,
  PersonaId,
} from "@vip/shared";
import { labErrorMessage, type CaseLabApi } from "../api/client.js";
import type { LabPlayOptions } from "./CaseLab.js";

export interface PersonalityDesignerProps {
  lab: CaseLabApi;
  /** Same start path as the generate flow; `asStudent` plays with the tutor view off. */
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions): void;
  /**
   * Picker widget mode (#208): adjust this one persona of this case (authored or generated); the base and persona
   * pickers are hidden. A generated case is not in the variant bases, so its sliders start neutral.
   */
  target?: { caseId: string; personaId: PersonaId };
}

type Dim = keyof CaseFactoryOcean;

/** Slider labels and the hint at each end (what a low or high score feels like). */
const DIMS: { dim: Dim; label: string; low: string; high: string }[] = [
  { dim: "O", label: "Openness", low: "prefers the familiar", high: "curious" },
  { dim: "C", label: "Conscientiousness", low: "vague about details", high: "precise" },
  { dim: "E", label: "Extraversion", low: "reserved", high: "talkative" },
  { dim: "A", label: "Agreeableness", low: "pushes back", high: "goes along" },
  { dim: "N", label: "Neuroticism", low: "composed", high: "worries easily" },
];

/**
 * Same threshold and wording as the engine's `ocean.ts` (|T - 50| >= 12, strongest first, at most three). Duplicated
 * here because `@vip/engine` pulls Node modules that must not enter the browser bundle; keep the two in step.
 */
const SALIENCE = 12;
const TRAIT_LINES: Record<Dim, { high: string; low: string }> = {
  N: { high: "you worry easily and ask for reassurance", low: "you stay outwardly composed and rarely voice a fear" },
  E: { high: "you chat readily and add little asides", low: "short answers, you don't volunteer small talk" },
  A: { high: "you are polite and tend to go along with the doctor", low: "you push back on advice and doubt what you are told" },
  C: { high: "you are precise about times and amounts", low: "you are vague about times and amounts" },
  O: { high: "you are curious and ask how things work", low: "you prefer plain, familiar explanations and are wary of new ideas" },
};

/**
 * Trait lines the speaker will get for an OCEAN profile.
 * @param ocean Scores.
 * @returns Up to three lines, strongest first.
 */
export function salientLines(ocean: CaseFactoryOcean): string[] {
  return (["N", "E", "A", "C", "O"] as const)
    .map((dim) => ({ dev: ocean[dim] - 50, text: TRAIT_LINES[dim][ocean[dim] >= 50 ? "high" : "low"] }))
    .filter((x) => Math.abs(x.dev) >= SALIENCE)
    .sort((a, b) => Math.abs(b.dev) - Math.abs(a.dev))
    .slice(0, 3)
    .map((x) => x.text);
}

const NEUTRAL_OCEAN: CaseFactoryOcean = { O: 50, C: 50, E: 50, A: 50, N: 50 };

/**
 * The designer panel.
 * @param props See PersonalityDesignerProps.
 * @returns The panel.
 */
export function PersonalityDesigner({ lab, onPlay, target }: PersonalityDesignerProps) {
  const [bases, setBases] = useState<CaseFactoryVariantBase[]>([]);
  const [presets, setPresets] = useState<Record<CaseFactoryPresetName, CaseFactoryPresetInfo> | null>(null);
  const [options, setOptions] = useState<CaseFactoryVariantBasesResponse["options"]>({ style: [], verbosity: [], disclosurePolicy: [] });
  const [caseId, setCaseId] = useState("");
  const [personaId, setPersonaId] = useState<PersonaId | "">("");
  const [preset, setPreset] = useState<CaseFactoryPresetName | null>(null);
  const [ocean, setOcean] = useState<CaseFactoryOcean>(NEUTRAL_OCEAN);
  const [behaviour, setBehaviour] = useState<CaseFactoryBehaviour>({ style: "neutral", verbosity: "average", disclosurePolicy: "open", rapportStart: 0.5 });
  const [busy, setBusy] = useState(false);
  /** A generated target's personality is still being fetched; the controls must not be used (or sent) before it is in. */
  const [loadingTarget, setLoadingTarget] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const base = bases.find((b) => b.caseId === caseId);
  const persona = base?.personas.find((p) => p.personaId === personaId);

  /**
   * Reset the controls to a persona's authored personality.
   * @param p The persona.
   * @returns Nothing.
   */
  function load(p: CaseFactoryVariantBase["personas"][number] | undefined): void {
    setPersonaId(p?.personaId ?? "");
    setPreset(null);
    if (p) {
      setOcean(p.personality.ocean ?? NEUTRAL_OCEAN);
      setBehaviour(p.personality.behaviour);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    lab
      .getVariantBases(controller.signal)
      .then((r) => {
        setBases(r.bases);
        setPresets(r.presets);
        setOptions(r.options);
        const first = r.bases[0];
        if (target) {
          setCaseId(target.caseId);
          const known = r.bases.find((b) => b.caseId === target.caseId)?.personas.find((p) => p.personaId === target.personaId);
          if (known) load(known);
          else {
            // A generated case is not among the variant bases: load its real personality (finding 5, #219). Until it is here the
            // buttons stay disabled, so the neutral defaults can never overwrite the real personality.
            setPersonaId(target.personaId);
            setLoadingTarget(true);
            lab
              .play(target.caseId)
              .then((play) => {
                const view = play.personalities?.[target.personaId];
                if (!view) throw new Error("This patient's personality could not be loaded.");
                setOcean(view.ocean ?? NEUTRAL_OCEAN);
                setBehaviour(view.behaviour);
                setLoadingTarget(false);
              })
              .catch((e: unknown) => {
                if (!controller.signal.aborted) setError(labErrorMessage(e));
              });
          }
        } else if (first) {
          setCaseId(first.caseId);
          load(first.personas[0]);
        }
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(labErrorMessage(e));
      });
    return () => controller.abort();
  }, [lab, target?.caseId, target?.personaId]);

  /**
   * Apply a preset chip: its behaviour and scores fill the controls.
   * @param name Preset name.
   * @returns Nothing.
   */
  function applyPreset(name: CaseFactoryPresetName): void {
    const info = presets?.[name];
    if (!info) return;
    setPreset(name);
    setOcean({ ...info.ocean });
    setBehaviour({ ...info.behaviour });
  }

  /**
   * Create the variant and start it.
   * @param asStudent Start with the tutor view off.
   * @returns Nothing.
   */
  function createAndPlay(asStudent: boolean): void {
    if (!caseId || personaId === "") return;
    // An untouched preset is sent by name (so the case records it); any edit sends the explicit values.
    const req: CaseFactoryVariantRequest = preset ? { caseId, personaId, preset } : { caseId, personaId, ocean, behaviour };
    setBusy(true);
    setError(null);
    lab
      .createVariant(req)
      .then(async (v) => {
        const first = v.personaIds[0];
        if (!first) {
          setError("The variant has no patient.");
          return;
        }
        // The scripted student rides along in the tutor view only (#205); a missing script never blocks the start.
        const script = asStudent ? undefined : await lab.getScript?.(v.caseId, first).catch(() => undefined);
        if (script) onPlay(v.caseId, first, v.summary, asStudent, { script });
        else onPlay(v.caseId, first, v.summary, asStudent);
      })
      .catch((e: unknown) => setError(labErrorMessage(e)))
      .finally(() => setBusy(false));
  }

  const lines = salientLines(ocean);

  return (
    <section className="lab__panel lab__design" aria-label="Personality designer">
      <h3 className="lab__h">Personality designer</h3>
      <p className="lab__note">Take an authored patient and change only the personality. Facts, history and answers stay the same. Free.</p>
      {error && (
        <p className="lab__error" role="alert">
          {error}
        </p>
      )}
      {!target && (
      <div className="lab__design-pick">
        <label className="lab__field">
          <span>Base case</span>
          <select
            value={caseId}
            onChange={(e) => {
              setCaseId(e.target.value);
              load(bases.find((b) => b.caseId === e.target.value)?.personas[0]);
            }}
          >
            {bases.map((b) => (
              <option key={b.caseId} value={b.caseId}>
                {b.caseId}
              </option>
            ))}
          </select>
        </label>
        <label className="lab__field">
          <span>Persona</span>
          <select value={personaId} onChange={(e) => load(base?.personas.find((p) => p.personaId === e.target.value))}>
            {base?.personas.map((p) => (
              <option key={p.personaId} value={p.personaId}>
                {p.name}, {p.age} {p.sex === "male" ? "m" : "f"}
              </option>
            ))}
          </select>
        </label>
      </div>
      )}
      <div className="lab__ready" aria-label="Presets">
        <span className="lab__ready-h">Presets:</span>
        {persona && (
          <button type="button" className="lab__chip" aria-pressed={false} onClick={() => load(persona)}>
            As authored
          </button>
        )}
        {presets &&
          (Object.keys(presets) as CaseFactoryPresetName[]).map((name) => (
            <button key={name} type="button" className="lab__chip" aria-pressed={preset === name} title={presets[name].hint} onClick={() => applyPreset(name)}>
              {presets[name].label}
            </button>
          ))}
      </div>
      <div className="lab__sliders">
        {DIMS.map(({ dim, label, low, high }) => (
          <label key={dim} className="lab__slider">
            <span className="lab__slider-head">
              <span>{label}</span>
              <output>{ocean[dim]}</output>
            </span>
            <input
              type="range"
              min={20}
              max={80}
              step={1}
              value={ocean[dim]}
              aria-label={label}
              onChange={(e) => {
                setPreset(null);
                setOcean({ ...ocean, [dim]: Number(e.target.value) });
              }}
            />
            <span className="lab__slider-ends">
              <span>{low}</span>
              <span>{high}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="lab__design-pick lab__design-pick--3">
        <label className="lab__field">
          <span>Style</span>
          <select
            value={behaviour.style}
            onChange={(e) => {
              setPreset(null);
              setBehaviour({ ...behaviour, style: e.target.value as CaseFactoryBehaviour["style"] });
            }}
          >
            {options.style.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="lab__field">
          <span>Verbosity</span>
          <select
            value={behaviour.verbosity}
            onChange={(e) => {
              setPreset(null);
              setBehaviour({ ...behaviour, verbosity: e.target.value as CaseFactoryBehaviour["verbosity"] });
            }}
          >
            {options.verbosity.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="lab__field">
          <span>Disclosure</span>
          <select
            value={behaviour.disclosurePolicy}
            onChange={(e) => {
              setPreset(null);
              setBehaviour({ ...behaviour, disclosurePolicy: e.target.value as CaseFactoryBehaviour["disclosurePolicy"] });
            }}
          >
            {options.disclosurePolicy.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="lab__slider">
        <span className="lab__slider-head">
          <span>Rapport at the start</span>
          <output>{behaviour.rapportStart.toFixed(2)}</output>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={behaviour.rapportStart}
          aria-label="Rapport at the start"
          onChange={(e) => {
            setPreset(null);
            setBehaviour({ ...behaviour, rapportStart: Number(e.target.value) });
          }}
        />
        <span className="lab__slider-ends">
          <span>distrusts the student</span>
          <span>trusts from the start</span>
        </span>
      </label>
      <div className="lab__preview" aria-label="What changes">
        <strong>What the patient will show</strong>
        {lines.length > 0 ? (
          <ul className="lab__list">
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : (
          <p className="lab__note">No trait stands out (all scores within 12 of 50); the style and disclosure settings carry the personality.</p>
        )}
      </div>
      <div className="lab__actions">
        <button type="button" className="btn btn--primary" disabled={busy || loadingTarget || (!persona && !target)} onClick={() => createAndPlay(false)}>
          {busy ? "Creating …" : "Create & play"}
        </button>
        <button type="button" className="btn btn--secondary" disabled={busy || loadingTarget || (!persona && !target)} onClick={() => createAndPlay(true)}>
          Play as student
        </button>
      </div>
    </section>
  );
}
