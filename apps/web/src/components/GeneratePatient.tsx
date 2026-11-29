/**
 * "Generate patient" panel (#219, D-CM91): one recipe (disease, person, personality, seed; each drawn or pinned), a live preview
 * of what the draw produced (person, OCEAN radar, salient lines, checks, availability), and generation through the existing
 * blocking lab routes. A draw is free. A paid generation needs a SECOND explicit click that shows the estimate and the remaining
 * budget; there is no "don't ask again". The result card hides the spoilers (opener, ICE, the scripted lie) behind a disclosure.
 */
import { useCallback, useEffect, useState } from "react";
import type {
  CaseFactoryAvailability,
  CaseFactoryCatalogResponse,
  CaseFactoryDrawResponse,
  CaseFactoryGenerateResponse,
  CaseFactoryPlayResponse,
  CaseSummary,
  PersonaId,
} from "@vip/shared";
import { labErrorMessage, type CaseLabApi } from "../api/client.js";
import { useRecipe } from "../state/useRecipe.js";
import type { LabPlayOptions } from "./CaseLab.js";
import { LookPortrait } from "./LookPortrait.js";
import { OceanRadar } from "./OceanRadar.js";
import { RecipeForm } from "./RecipeForm.js";

/** A generated patient the picker can start: what the result card, the "Recently generated" list and the person widget all report. */
export interface GeneratedTarget {
  caseId: string;
  personaId: PersonaId;
  summary: CaseSummary | undefined;
  /** Display name for the footer. */
  name: string;
}

export interface GeneratePatientProps {
  lab: CaseLabApi;
  /** Start a session with the generated case (`asStudent`: tutor view off). */
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions): void;
  /** Called after a case was written, so the picker can follow it (footer Start) and refresh its "Recently generated" list. */
  onGenerated?: (target: GeneratedTarget) => void;
  /** Debounce of the draws in ms (tests pass 0). */
  debounceMs?: number;
}

/** What a finished generation gives the result card. */
interface Made {
  gen: CaseFactoryGenerateResponse;
  play: CaseFactoryPlayResponse;
  /** The draw the case was generated from (its personality is the case's). */
  from: CaseFactoryDrawResponse;
}

/** Badge text and tone per availability. */
const BADGE: Record<CaseFactoryAvailability, { tone: "ok" | "warn" | "bad"; text: (d: CaseFactoryDrawResponse, c: CaseFactoryCatalogResponse) => string }> = {
  cached: { tone: "ok", text: () => "Free replay: already prepared" },
  live: { tone: "warn", text: (d, c) => `Live, paid: about ${usd(d.estimateUsd)} (${usd(c.budget.remainingUsd)} left)` },
  live_disabled: { tone: "bad", text: () => "Not prepared, and live generation is off on this server" },
  rejected: { tone: "bad", text: () => "Rejected: this person does not fit the disease" },
  budget_exceeded: { tone: "bad", text: (d, c) => `Over budget: about ${usd(d.estimateUsd)} needed, ${usd(c.budget.remainingUsd)} left` },
};

/**
 * Dollar amount for the screen.
 * @param n USD (undefined shows a dash).
 * @returns e.g. "$0.02".
 */
function usd(n: number | undefined): string {
  return n === undefined ? "$?" : `$${n.toFixed(2)}`;
}

/**
 * One-line description of a drawn person.
 * @param d Draw.
 * @returns e.g. "Frank Miller, 58, male" or "73-year-old man, Rentner".
 */
function personLine(d: CaseFactoryDrawResponse): string {
  const p = d.person;
  const sex = p.sex === "male" ? "male" : "female";
  return p.name ? `${p.name}, ${p.age}, ${sex}${p.occupation ? `, ${p.occupation}` : ""}` : `${p.age}-year-old ${sex}${p.occupation ? `, ${p.occupation}` : ""}${p.place ? ` (${p.place})` : ""}`;
}

/**
 * The panel.
 * @param props See GeneratePatientProps.
 * @returns The panel.
 */
export function GeneratePatient({ lab, onPlay, onGenerated, debounceMs }: GeneratePatientProps) {
  const [catalog, setCatalog] = useState<CaseFactoryCatalogResponse | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const recipe = useRecipe(lab, debounceMs === undefined ? {} : { debounceMs });
  const { drawn } = recipe;
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Made | null>(null);

  const loadCatalog = useCallback((signal?: AbortSignal) => {
    lab
      .getCatalog(signal)
      .then((c) => {
        setCatalog(c);
        setCatalogError(null);
      })
      .catch((e: unknown) => {
        if (!signal?.aborted) setCatalogError(labErrorMessage(e));
      });
  }, [lab]);

  useEffect(() => {
    const controller = new AbortController();
    loadCatalog(controller.signal);
    return () => controller.abort();
  }, [loadCatalog]);

  // A changed recipe cancels a pending paid confirmation: the estimate shown belongs to the old one.
  const code = drawn?.recipe.code;
  useEffect(() => {
    setConfirming(false);
    setError(null);
  }, [code, recipe.status === "drawing"]);

  if (catalogError) return <p className="lab__error" role="alert">{catalogError}</p>;
  if (!catalog) return <p className="gen__note" role="status">Loading the recipe options …</p>;

  const current = recipe.status === "ready" && drawn ? drawn : null;
  const live = current?.availability === "live";
  const canGenerate = current !== null && (current.availability === "cached" || live) && !busy;

  /**
   * Generate the drawn recipe through the existing blocking routes: a kept person via generate-for-person, a dataset person via generate
   * (with the personality pin). Paid only when `live` was confirmed.
   * @param d The draw to generate.
   * @param mode Replay (free) or live (paid, confirmed).
   * @returns Nothing.
   */
  function run(d: CaseFactoryDrawResponse, mode: "replay" | "live"): void {
    setBusy(true);
    setError(null);
    const r = d.recipe;
    const call =
      r.person.kind === "keep"
        ? lab.generateForPerson({ baseCaseId: r.person.caseId, personaId: r.person.personaId, disease: r.disease, seed: r.seed, mode })
        : lab.generate({ disease: r.disease, row: r.person.row, seed: r.seed, mode, ...(r.personality.kind !== "drawn" ? { personality: r.personality } : {}) });
    call
      .then(async (gen) => ({ gen, play: await lab.play(gen.caseId), from: d }))
      .then((m) => {
        setMade(m);
        setConfirming(false);
        const personaId = m.play.personaIds[0];
        if (personaId) onGenerated?.({ caseId: m.play.caseId, personaId, summary: m.play.summary, name: m.gen.card.personaName });
        loadCatalog();
      })
      .catch((e: unknown) => setError(labErrorMessage(e)))
      .finally(() => setBusy(false));
  }

  /**
   * Start the made case.
   * @param asStudent Play with the tutor view off.
   * @returns Nothing.
   */
  function start(asStudent: boolean): void {
    const personaId = made?.play.personaIds[0];
    if (!made || !personaId) {
      setError("The generated case has no patient.");
      return;
    }
    onPlay(made.play.caseId, personaId, made.play.summary, asStudent);
  }

  const rejects = current?.explain.constraints.filter((c) => c.status === "reject") ?? [];
  const warns = current?.explain.constraints.filter((c) => c.status === "warn") ?? [];

  return (
    <section className="gen" aria-label="Generate patient">
      <div className="gen__cols">
        <div className="gen__recipe">
          <h2 className="gen__h">Recipe</h2>
          <RecipeForm catalog={catalog} recipe={recipe} />
        </div>

        <div className="gen__preview" aria-live="polite">
          <h2 className="gen__h">Preview</h2>
          {recipe.status === "error" && <p className="lab__error" role="alert">{recipe.error}</p>}
          {!drawn && recipe.status !== "error" && <p className="gen__note">Drawing …</p>}
          {drawn && (
            <div className="gen__drawn" data-stale={recipe.status === "drawing" || undefined}>
              <div className="gen__who">
                <LookPortrait look={drawn.appearance} name={drawn.person.name} size={72} />
                <p className="gen__person">{personLine(drawn)}</p>
              </div>
              {drawn.attempts.length > 0 && (
                <p className="gen__note">
                  {drawn.attempts.length === 1 ? "1 person did not fit this disease and was skipped" : `${drawn.attempts.length} people did not fit this disease and were skipped`}.
                </p>
              )}
              {drawn.personality.ocean && <OceanRadar ocean={drawn.personality.ocean} size={280} />}
              <ul className="gen__salient" aria-label="How this patient comes across">
                {drawn.personality.salient.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <p className="gen__checks">
                Checks: {drawn.explain.constraints.filter((c) => c.status === "pass").length} pass, {warns.length} warn, {rejects.length} reject
                {rejects[0] ? `: ${rejects[0].message}` : ""}
              </p>
              <p className={`gen__badge gen__badge--${BADGE[drawn.availability].tone}`} role="status" data-availability={drawn.availability}>
                {BADGE[drawn.availability].text(drawn, catalog)}
              </p>
            </div>
          )}

          {error && <p className="lab__error" role="alert">{error}</p>}
          <div className="gen__actions">
            {!confirming && (
              <button type="button" className="btn btn--primary" disabled={!canGenerate} onClick={() => (live ? setConfirming(true) : current && run(current, "replay"))}>
                {busy ? "Generating …" : live ? "Generate (live, paid) …" : "Generate"}
              </button>
            )}
          </div>
          {confirming && current && (
            <div className="gen__confirm" role="group" aria-label="Confirm paid generation">
              <p>
                This calls the model once and costs about <strong>{usd(current.estimateUsd)}</strong>. Budget left on this server: <strong>{usd(catalog.budget.remainingUsd)}</strong> of {usd(catalog.budget.capUsd)}.
              </p>
              <button type="button" className="btn btn--primary" disabled={busy} onClick={() => run(current, "live")}>
                {busy ? "Generating live, this can take a minute …" : `Confirm and pay about ${usd(current.estimateUsd)}`}
              </button>
              <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {made && <ResultCard made={made} onStart={start} />}
    </section>
  );
}

/**
 * Result card of a generated case: who, source badges, review chip, audit status, run kind, spoilers behind a disclosure, start buttons.
 * @param props.made The finished generation.
 * @param props.onStart Start the interview (`true` = as a student).
 * @returns The card.
 */
function ResultCard({ made, onStart }: { made: Made; onStart: (asStudent: boolean) => void }) {
  const { gen, from } = made;
  const card = gen.card;
  const rounds = gen.auditRounds;
  const open = rounds.at(-1)?.findings.filter((f) => f.severity === "error").length ?? 0;
  const source = from.recipe.person.kind === "keep" ? `Kept person: ${card.personaName}` : `Dataset row ${from.recipe.person.row}`;
  const personality = from.recipe.personality.kind === "drawn" ? "Personality drawn" : "Personality pinned";
  return (
    <article className="gen__result" aria-label="Generated patient">
      <div className="gen__who">
        <LookPortrait look={from.appearance} name={card.personaName} size={72} />
        <div>
          <h2 className="gen__h">{card.personaName}</h2>
          <p>
            {card.age}, {card.sex}
            {card.occupation ? `, ${card.occupation}` : ""}
          </p>
        </div>
      </div>
      <div className="gen__chips">
        <span className="chip">{source}</span>
        <span className="chip">{personality}</span>
        <span className="chip chip--review">unreviewed, AI-audited</span>
        <span className="chip">{rounds.length === 0 ? "audit: none recorded" : open === 0 ? `audit: ${rounds.length} round${rounds.length === 1 ? "" : "s"}, no open findings` : `audit: ${open} open finding${open === 1 ? "" : "s"}`}</span>
        <span className="chip">{gen.mode === "live" ? "made live (paid)" : "free replay"}</span>
      </div>
      {from.personality.ocean && <OceanRadar ocean={from.personality.ocean} size={150} />}
      <details className="gen__spoilers">
        <summary>Show opener, ICE and the lie (spoilers)</summary>
        <p>
          <strong>Opener:</strong> {card.opener}
        </p>
        <ul>
          {card.ice.map((i) => (
            <li key={i.type}>
              <strong>{i.type}:</strong> {i.text}
            </li>
          ))}
        </ul>
        {card.lie ? (
          <p>
            <strong>Lie:</strong> {card.lie.stated}
          </p>
        ) : (
          <p>No scripted lie in this case.</p>
        )}
      </details>
      <div className="gen__actions">
        <button type="button" className="btn btn--primary" onClick={() => onStart(false)}>
          Start interview
        </button>
        <button type="button" className="btn btn--secondary" onClick={() => onStart(true)}>
          Start as student
        </button>
      </div>
    </article>
  );
}
