/**
 * Person widget of the picker (#208, D-CM91, D-CM93): in tutor view with the Case lab enabled, each person of the picker gets a
 * disease dropdown whose default is the person's current disease (the authored case is the preset). Choosing another disease
 * keeps the person: the server builds the case from the authored persona (name, age, biography, personality, voice stay as
 * written), only the disease part is new. Diseases the module's constraints reject for this person are disabled with the reason
 * ("Frank Miller is 58; this case needs 60+"). A combination that is already generated replays for free; one that is not needs
 * paid live generation, offered only when the server reports live mode, else shown disabled ("not prepared yet"). "Adjust
 * character" opens the personality designer on the chosen case; Start plays it.
 */
import { useEffect, useRef, useState } from "react";
import type {
  CaseFactoryDisease,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonOption,
  CaseFactoryPlayResponse,
  CaseSummary,
  PersonaId,
} from "@vip/shared";
import { labErrorMessage, type CaseLabApi } from "../api/client.js";
import type { LabPlayOptions } from "./CaseLab.js";
import type { GeneratedTarget } from "./GeneratePatient.js";
import { PersonalityDesigner } from "./PersonalityDesigner.js";

/** What the person widgets need from the lab routes. */
export interface LabData {
  /** Registry diseases (labels for the dropdown before the person's own options arrive). */
  diseases: CaseFactoryDisease[];
  /** The server allows paid live generation. */
  live: boolean;
}

/** Seed of the generated combinations (same as the committed cache). */
const DEFAULT_SEED = 7;

/**
 * Load the lab's disease list and live flag once; a failed call leaves that part empty, so the picker still works without
 * the widgets.
 * @param lab Lab client, or undefined when the lab is off.
 * @returns The data, or null until loaded (and when there is no lab).
 */
export function useLabData(lab: CaseLabApi | undefined): LabData | null {
  const [data, setData] = useState<LabData | null>(null);
  useEffect(() => {
    if (!lab) {
      setData(null);
      return;
    }
    const controller = new AbortController();
    const safe = <T,>(call: () => Promise<T>, fallback: T): Promise<T> => call().catch(() => fallback);
    Promise.all([
      safe(() => lab.getDiseases(controller.signal), { diseases: [] }),
      safe(() => lab.getCached(controller.signal), { combos: [] } as { combos: unknown[]; live?: boolean }),
    ]).then(([d, c]) => {
      if (!controller.signal.aborted) setData({ diseases: d.diseases, live: c.live === true });
    });
    return () => controller.abort();
  }, [lab]);
  return data;
}

/**
 * Disease slug of an authored case id (`angina-stable-001` -> `angina-stable`).
 * @param caseId Authored case id.
 * @returns The slug.
 */
export function diseaseOfCase(caseId: string): string {
  return caseId.replace(/-\d+$/, "");
}

/**
 * Human label of a disease slug when the server's list does not have it.
 * @param slug Slug.
 * @returns Readable text.
 */
function prettySlug(slug: string): string {
  return slug.replace(/-/g, " ");
}

/** How a chosen disease would be produced for a person. */
export type Plan =
  | { kind: "authored" }
  | { kind: "replay" }
  | { kind: "live" }
  | { kind: "ineligible"; reasons: string[] }
  | { kind: "unavailable" };

/**
 * Decide how to produce a disease for a person: the authored case, a replay of a generated case (free), a live generation
 * (only when the server allows it), a refusal by the disease's constraints, or nothing yet.
 * @param disease Chosen disease slug.
 * @param ownDisease The person's authored disease.
 * @param option The server's verdict for this person and disease (undefined while it is not loaded).
 * @param live Whether the server allows paid live generation.
 * @returns The plan.
 */
export function planFor(disease: string, ownDisease: string, option: CaseFactoryPersonOption | undefined, live: boolean): Plan {
  if (disease === ownDisease) return { kind: "authored" };
  if (!option) return { kind: "unavailable" };
  if (!option.eligible) return { kind: "ineligible", reasons: option.reasons };
  if (option.cached) return { kind: "replay" };
  return live ? { kind: "live" } : { kind: "unavailable" };
}

export interface PersonBuilderProps {
  lab: CaseLabApi;
  data: LabData;
  /** The authored case and person this widget belongs to. */
  caseId: string;
  person: CaseSummary["personas"][number];
  /** Start a session with a lab-made case (the same path as the Case lab's Play). */
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions): void;
  /** Reports the case this widget made (or null once it is dropped), so the picker's footer Start follows it (#219, finding 4). */
  onMade?: (target: GeneratedTarget | null) => void;
}

/**
 * The per-person widget: disease dropdown, Generate (other disease), Adjust character and Start.
 * @param props See PersonBuilderProps.
 * @returns The widget.
 */
export function PersonBuilder({ lab, data, caseId, person, onPlay, onMade }: PersonBuilderProps) {
  const own = diseaseOfCase(caseId);
  const [disease, setDisease] = useState(own);
  const [adjust, setAdjust] = useState(false);
  const [made, setMade] = useState<{ gen: CaseFactoryGenerateResponse; play: CaseFactoryPlayResponse } | null>(null);
  const [busy, setBusy] = useState<"generate" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verdicts, setVerdicts] = useState<CaseFactoryPersonOption[] | null>(null);

  const reported = useRef(false);
  useEffect(() => {
    const personaId = made?.play.personaIds[0];
    // Null is reported only to undo an earlier report, never on mount (it would clear a selection made elsewhere).
    if (made && personaId) {
      onMade?.({ caseId: made.play.caseId, personaId, summary: made.play.summary, name: made.gen.card.personaName });
      reported.current = true;
    } else if (reported.current) {
      onMade?.(null);
      reported.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- report only when the made case changes, not when the callback identity does
  }, [made]);

  // The server runs each disease module's constraints on this authored person (free, no LLM).
  useEffect(() => {
    if (!person.personaId) return;
    const controller = new AbortController();
    lab
      .getPersonOptions(caseId, person.personaId, controller.signal)
      .then((r) => setVerdicts(r.options))
      .catch(() => setVerdicts([]));
    return () => controller.abort();
  }, [lab, caseId, person.personaId]);

  const optionOf = (id: string): CaseFactoryPersonOption | undefined => verdicts?.find((o) => o.disease === id);
  const planOf = (id: string): Plan => planFor(id, own, optionOf(id), data.live);
  const plan = planOf(disease);
  const ids = [own, ...(verdicts ?? []).map((o) => o.disease).filter((id) => id !== own)];
  const label = (id: string): string => optionOf(id)?.label ?? data.diseases.find((d) => d.id === id)?.label ?? prettySlug(id);
  const blocked = ids.map((id) => ({ id, plan: planOf(id) })).filter((x): x is { id: string; plan: Extract<Plan, { kind: "ineligible" }> } => x.plan.kind === "ineligible");
  const target = made ? { caseId: made.play.caseId, personaId: made.play.personaIds[0] } : plan.kind === "authored" ? { caseId, personaId: person.personaId } : null;

  /**
   * Choose another disease: drops the case made for the previous choice.
   * @param id Disease slug.
   * @returns Nothing.
   */
  function choose(id: string): void {
    setDisease(id);
    setMade(null);
    setAdjust(false);
    setError(null);
  }

  /**
   * Generate the case for the chosen disease with the same person (replay, or live when planned) and make it startable.
   * @returns Nothing.
   */
  function generate(): void {
    if ((plan.kind !== "replay" && plan.kind !== "live") || !person.personaId) return;
    setBusy("generate");
    setError(null);
    lab
      .generateForPerson({ baseCaseId: caseId, personaId: person.personaId, disease, seed: DEFAULT_SEED, mode: plan.kind === "live" ? "live" : "replay" })
      .then(async (gen) => ({ gen, play: await lab.play(gen.caseId) }))
      .then(setMade)
      .catch((e: unknown) => setError(labErrorMessage(e)))
      .finally(() => setBusy(null));
  }

  /**
   * Start the made case (the scripted student rides along; a missing script never blocks the start).
   * @returns Nothing.
   */
  function start(): void {
    if (!made) return;
    const personaId = made.play.personaIds[0];
    if (!personaId) {
      setError("The generated case has no patient.");
      return;
    }
    setBusy("start");
    lab
      .getScript(made.play.caseId, personaId)
      .catch(() => undefined)
      .then((script) => onPlay(made.play.caseId, personaId, made.play.summary, false, script ? { script } : undefined))
      .finally(() => setBusy(null));
  }

  return (
    <div className="builder" aria-label={`Build a case for ${person.name}`}>
      <label className="builder__field">
        <span>Disease</span>
        <select value={disease} aria-label={`Disease for ${person.name}`} onChange={(e) => choose(e.target.value)}>
          {ids.map((id) => {
            const p = planOf(id);
            return (
              <option key={id} value={id} disabled={p.kind === "unavailable" || p.kind === "ineligible"}>
                {label(id)}
                {id === own ? " (current)" : p.kind === "ineligible" ? " (not eligible)" : p.kind === "unavailable" ? " (not prepared yet)" : p.kind === "live" ? " (live, paid)" : ""}
              </option>
            );
          })}
        </select>
      </label>
      {plan.kind === "authored" && <p className="builder__note">Current case, the preset. Change the disease, or adjust the character.</p>}
      {(plan.kind === "replay" || plan.kind === "live") && (
        <p className="builder__note">
          {label(disease)}: {person.name} stays the same person (name, background, personality, voice); only the disease changes.
          {plan.kind === "live" ? " Not generated yet: live generation is paid." : " Already generated, free."}
        </p>
      )}
      {blocked.length > 0 && (
        <ul className="builder__why" aria-label={`Diseases not eligible for ${person.name}`}>
          {blocked.map((b) => (
            <li key={b.id}>
              <strong>{label(b.id)}:</strong> {b.plan.reasons[0] ?? `${person.name} does not fit this case.`}
            </li>
          ))}
        </ul>
      )}
      {busy === "generate" && plan.kind === "live" && (
        <p className="builder__note" role="status">
          Writing a new case for {person.name} with the model; it is cached afterwards, so the next click is instant.
        </p>
      )}
      {error && (
        <p className="lab__error" role="alert">
          {error}
        </p>
      )}
      <div className="builder__actions">
        {(plan.kind === "replay" || plan.kind === "live") && !made && (
          <button type="button" className="btn btn--secondary" disabled={busy !== null} onClick={generate}>
            {busy === "generate" ? (plan.kind === "live" ? "Generating live, this can take a minute …" : "Generating …") : plan.kind === "live" ? "Generate (live, paid)" : "Generate"}
          </button>
        )}
        {made && (
          <>
            <span className="builder__made">
              Ready: {made.gen.card.personaName}, {made.gen.card.age} {made.gen.card.sex === "male" ? "m" : "f"}
              {made.gen.card.occupation ? `, ${made.gen.card.occupation}` : ""}
            </span>
            <button type="button" className="btn btn--primary" disabled={busy !== null} onClick={start}>
              Start
            </button>
          </>
        )}
        {target && (
          <button type="button" className="btn btn--secondary" aria-expanded={adjust} onClick={() => setAdjust(!adjust)}>
            Adjust character
          </button>
        )}
      </div>
      {adjust && target && target.personaId && <PersonalityDesigner lab={lab} onPlay={onPlay} target={{ caseId: target.caseId, personaId: target.personaId }} />}
    </div>
  );
}
