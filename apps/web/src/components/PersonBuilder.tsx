/**
 * Person widget of the picker (#208, D-CM91): in tutor view with the Case lab enabled, each person of the picker gets a
 * disease dropdown whose default is the person's current disease (the authored case is the preset). Choosing another
 * disease generates a case from the committed replay cache (free); a combination that is not cached needs paid live
 * generation, offered only when the server reports live mode, else shown disabled ("not prepared yet"). "Adjust
 * character" opens the personality designer on the chosen case; Start plays it. The factory builds cases from dataset
 * persona rows, not from the authored people, so a changed disease maps the person to the nearest dataset row (age,
 * sex): see `nearestRow`. That mapping lives only in `nearestRow`, so it can be swapped.
 */
import { useEffect, useState } from "react";
import type {
  CaseFactoryCachedCombo,
  CaseFactoryDisease,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonaRow,
  CaseFactoryPlayResponse,
  CaseSummary,
  PersonaId,
  Sex,
} from "@vip/shared";
import { ApiRequestError, type CaseLabApi } from "../api/client.js";
import type { LabPlayOptions } from "./CaseLab.js";
import { PersonalityDesigner } from "./PersonalityDesigner.js";

/** What the person widgets need from the lab routes. */
export interface LabData {
  diseases: CaseFactoryDisease[];
  rows: CaseFactoryPersonaRow[];
  combos: CaseFactoryCachedCombo[];
  /** The server allows paid live generation. */
  live: boolean;
}

/** Seed of the live-generated combinations (same as the committed cache). */
const DEFAULT_SEED = 7;

/**
 * Load the lab's disease list, dataset rows and cached combinations once; a failed call leaves that part empty, so the
 * picker still works without the widgets.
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
    const safe = <T,>(call: (() => Promise<T>) | undefined, fallback: T): Promise<T> => (call ? call().catch(() => fallback) : Promise.resolve(fallback));
    Promise.all([
      safe(() => lab.getDiseases(controller.signal), { diseases: [] }),
      safe(() => lab.getPersonas(controller.signal), { rows: [] }),
      safe(() => lab.getCached(controller.signal), { combos: [] } as { combos: CaseFactoryCachedCombo[]; live?: boolean }),
    ]).then(([d, p, c]) => {
      if (!controller.signal.aborted) setData({ diseases: d.diseases, rows: p.rows, combos: c.combos, live: c.live === true });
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

/**
 * The dataset row nearest to a person: same sex first, then the smallest age gap, then the lowest index.
 * @param person Age and sex of the authored person.
 * @param rows Dataset rows.
 * @param allowed Row indexes to choose from (undefined = all).
 * @returns The row, or undefined when none is allowed.
 */
export function nearestRow(person: { age: number; sex: Sex }, rows: CaseFactoryPersonaRow[], allowed?: ReadonlySet<number>): CaseFactoryPersonaRow | undefined {
  const pool = allowed ? rows.filter((r) => allowed.has(r.index)) : rows;
  return [...pool].sort(
    (a, b) =>
      Number(a.sex !== person.sex) - Number(b.sex !== person.sex) ||
      Math.abs(a.age - person.age) - Math.abs(b.age - person.age) ||
      a.index - b.index,
  )[0];
}

/** How a chosen disease would be produced for a person. */
export type Plan =
  | { kind: "authored" }
  | { kind: "replay"; row: CaseFactoryPersonaRow; seed: number }
  | { kind: "live"; row: CaseFactoryPersonaRow; seed: number }
  | { kind: "unavailable" };

/**
 * Decide how to produce a disease for a person: the authored case, a cached replay combination with the nearest row, a
 * live generation (only when the server allows it) or nothing.
 * @param disease Chosen disease slug.
 * @param ownDisease The person's authored disease.
 * @param person Age and sex of the person.
 * @param data Lab data.
 * @returns The plan.
 */
export function planFor(disease: string, ownDisease: string, person: { age: number; sex: Sex }, data: LabData): Plan {
  if (disease === ownDisease) return { kind: "authored" };
  const mine = data.combos.filter((c) => c.disease === disease);
  const cachedRow = nearestRow(person, data.rows, new Set(mine.map((c) => c.row)));
  if (cachedRow) {
    const seed = mine.find((c) => c.row === cachedRow.index)?.seed ?? DEFAULT_SEED;
    return { kind: "replay", row: cachedRow, seed };
  }
  const row = data.live ? nearestRow(person, data.rows) : undefined;
  return row ? { kind: "live", row, seed: DEFAULT_SEED } : { kind: "unavailable" };
}

/**
 * Readable text of a failed lab request.
 * @param e What the call rejected with.
 * @returns One sentence.
 */
function messageOf(e: unknown): string {
  if (e instanceof ApiRequestError) {
    const detail = (e.details as { message?: unknown } | undefined)?.message;
    if (typeof detail === "string") return detail;
    if (e.code === "live_disabled") return "Live generation is off on this server.";
    if (e.code === "not_in_replay_cache") return "Not prepared yet.";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export interface PersonBuilderProps {
  lab: CaseLabApi;
  data: LabData;
  /** The authored case and person this widget belongs to. */
  caseId: string;
  person: CaseSummary["personas"][number];
  /** Start a session with a lab-made case (the same path as the Case lab's Play). */
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions): void;
}

/**
 * The per-person widget: disease dropdown, Generate (other disease), Adjust character and Start.
 * @param props See PersonBuilderProps.
 * @returns The widget.
 */
export function PersonBuilder({ lab, data, caseId, person, onPlay }: PersonBuilderProps) {
  const own = diseaseOfCase(caseId);
  const [disease, setDisease] = useState(own);
  const [adjust, setAdjust] = useState(false);
  const [made, setMade] = useState<{ gen: CaseFactoryGenerateResponse; play: CaseFactoryPlayResponse } | null>(null);
  const [busy, setBusy] = useState<"generate" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const plan = planFor(disease, own, person, data);
  const options = data.diseases.some((d) => d.id === own) ? data.diseases : [{ id: own, label: prettySlug(own) }, ...data.diseases];
  const label = (id: string): string => options.find((d) => d.id === id)?.label ?? prettySlug(id);
  const planOf = (id: string): Plan => planFor(id, own, person, data);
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
   * Generate the case for the chosen disease (replay, or live when planned) and make it startable.
   * @returns Nothing.
   */
  function generate(): void {
    if (plan.kind !== "replay" && plan.kind !== "live") return;
    setBusy("generate");
    setError(null);
    lab
      .generate({ disease, row: plan.row.index, seed: plan.seed, mode: plan.kind === "live" ? "live" : "replay" })
      .then(async (gen) => ({ gen, play: await lab.play(gen.caseId) }))
      .then(setMade)
      .catch((e: unknown) => setError(messageOf(e)))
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
          {options.map((d) => {
            const p = planOf(d.id);
            return (
              <option key={d.id} value={d.id} disabled={p.kind === "unavailable"}>
                {d.label}
                {d.id === own ? " (current)" : p.kind === "unavailable" ? " (not prepared yet)" : p.kind === "live" ? " (live, paid)" : ""}
              </option>
            );
          })}
        </select>
      </label>
      {plan.kind === "authored" && <p className="builder__note">Current case, the preset. Change the disease, or adjust the character.</p>}
      {(plan.kind === "replay" || plan.kind === "live") && (
        <p className="builder__note">
          {label(disease)}: new patient from the dataset, {plan.row.age} {plan.row.sex === "male" ? "m" : "f"}, {plan.row.occupation} (nearest to {person.name}).
          {plan.kind === "live" ? " Not cached: live generation is paid." : " Cached, free."}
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
            {busy === "generate" ? "Generating …" : plan.kind === "live" ? "Generate (live, paid)" : "Generate"}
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
