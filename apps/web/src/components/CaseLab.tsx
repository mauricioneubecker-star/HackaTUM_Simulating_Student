/**
 * Case lab (#142, D-MN5): tutor-only page to assemble a case from a disease module and a dataset persona. Steps: pick
 * disease, persona row (or seeded random) and seed; the free explain panel shows every constraint (pass / warn / reject);
 * "Generate (replay, free)" runs the pipeline from the committed cache and shows its steps and the result card; "Play"
 * starts a normal text session with the generated case. Shown only when the server runs with CASE_FACTORY=1 and tutor
 * view is on (App.tsx); the generated case's content is never part of this bundle, it arrives from the server.
 */
import { useEffect, useRef, useState } from "react";
import type {
  CaseFactoryAuditRound,
  CaseFactoryDisease,
  CaseFactoryExplainResponse,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonaRow,
  CaseSummary,
  PersonaId,
} from "@vip/shared";
import { ApiRequestError, type CaseLabApi } from "../api/client.js";

export interface CaseLabProps {
  lab: CaseLabApi;
  /** Start a normal text session with the generated case (same path as the picker's Start). */
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary): void;
}

/** Row choice value of "seeded random". */
const RANDOM = "random";

/** Traffic-light class of a constraint status (the score card's tokens). */
const STATUS_CLASS = { pass: "score--good", warn: "score--mid", reject: "score--bad" } as const;
const STATUS_WORD = { pass: "pass", warn: "warn", reject: "reject" } as const;

/**
 * Readable text of a failed lab request.
 * @param error What the call rejected with.
 * @returns One sentence.
 */
function messageOf(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const detail = (error.details as { message?: unknown } | undefined)?.message;
    if (typeof detail === "string") return detail;
    if (error.code === "live_disabled") return "Live generation is off on this server.";
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * The explain panel: one coloured line per constraint.
 * @param props.result Explain answer.
 * @returns The panel.
 */
function ExplainPanel({ result }: { result: CaseFactoryExplainResponse }) {
  return (
    <section className="lab__panel" aria-label="Constraint checks">
      <h3 className="lab__h">
        Checks for row {result.row}: {result.accepted ? "possible" : "rejected"}
      </h3>
      <ul className="lab__checks">
        {result.constraints.map((c) => (
          <li key={c.id} className={`lab__check ${STATUS_CLASS[c.status]}`}>
            <span className="lab__badge">{STATUS_WORD[c.status]}</span>
            <span className="lab__check-text">
              <strong>{c.id}</strong> {c.message}
              {c.suggestion ? <em> Fix: {c.suggestion}</em> : null}
            </span>
          </li>
        ))}
      </ul>
      {!result.enriched && (
        <p className="lab__note">Checks that need the persona enrichment (job tenure, children, household) are not cached for this combination.</p>
      )}
    </section>
  );
}

/**
 * One audit round with its findings and the verdict on the previous round's findings.
 * @param props.round The round.
 * @returns The round block.
 */
function AuditRound({ round }: { round: CaseFactoryAuditRound }) {
  return (
    <li className="lab__round">
      <p>
        <strong>Round {round.round}</strong> ({round.model}): {round.findings.length === 0 ? "no findings" : `${round.findings.length} finding(s)`}
      </p>
      {round.previous.length > 0 && (
        <ul className="lab__list">
          {round.previous.map((p) => (
            <li key={p.id}>
              Earlier finding {p.id}: <strong>{p.status === "fixed" ? "fixed" : "not fixed"}</strong>
              {p.note ? `, ${p.note}` : ""}
            </li>
          ))}
        </ul>
      )}
      {round.findings.length > 0 && (
        <ul className="lab__list">
          {round.findings.map((f) => (
            <li key={f.id} className={f.severity === "error" ? "lab__f--error" : "lab__f--warn"}>
              <strong>{f.severity}</strong>
              {f.demoted ? <span className="lab__demoted"> (demoted from {f.originalSeverity}: {f.demoted})</span> : null} [{f.area}] {f.message}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * Pipeline steps (collapsed) and the result card.
 * @param props.result Generate answer.
 * @param props.onPlay Play click.
 * @param props.playing Whether the play request runs.
 * @returns The result block.
 */
function Result({ result, onPlay, playing }: { result: CaseFactoryGenerateResponse; onPlay: () => void; playing: boolean }) {
  const { card } = result;
  return (
    <section className="lab__panel" aria-label="Generated case">
      <details className="lab__steps">
        <summary>Pipeline steps</summary>
        <ol className="lab__list">
          <li>
            <strong>Persona enrichment</strong>: {card.personaName}, {card.age}, {card.sex}
            {card.occupation ? `, ${card.occupation}` : ""}. Checks after enrichment: {result.explain.accepted ? "passed" : "rejected"}.
          </li>
          <li>
            <strong>Binding draft</strong>: opener, mood, ICE and at most one scripted lie, drafted by the model; numbers come from code.
          </li>
          <li>
            <strong>Audit rounds</strong> ({result.auditRounds.length}):
            <ul className="lab__list">
              {result.auditRounds.map((r) => (
                <AuditRound key={r.round} round={r} />
              ))}
            </ul>
          </li>
          <li>
            <strong>Result</strong>: case {result.caseId}
            {result.warnings.length > 0 ? `, ${result.warnings.length} warning(s)` : ", no warnings"}.
          </li>
        </ol>
        {result.warnings.length > 0 && (
          <ul className="lab__list lab__warnings">
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
      </details>
      <article className="lab__card" aria-label="Case card">
        <header className="lab__card-head">
          <h3 className="lab__h">{card.personaName}</h3>
          <span className="lab__review">{card.review === "reviewed" ? "reviewed" : "unreviewed"}</span>
        </header>
        <p className="lab__meta">
          {card.age} years, {card.sex}
          {card.occupation ? `, ${card.occupation}` : ""} · {result.caseId}
        </p>
        <p>
          <strong>Opener:</strong> "{card.opener}"
        </p>
        <ul className="lab__list">
          {card.ice.map((i) => (
            <li key={i.type}>
              <strong>{i.type}:</strong> {i.text}
            </li>
          ))}
        </ul>
        <p>
          <strong>Lie:</strong> {card.lie ? `says "${card.lie.stated}" (caught by ${card.lie.caughtWhen.join(", ")})` : "none"}
        </p>
        <button type="button" className="btn btn--primary" disabled={playing} onClick={onPlay}>
          Play
        </button>
      </article>
    </section>
  );
}

/**
 * The Case lab page.
 * @param props See CaseLabProps.
 * @returns The page.
 */
export function CaseLab({ lab, onPlay }: CaseLabProps) {
  const [diseases, setDiseases] = useState<CaseFactoryDisease[]>([]);
  const [rows, setRows] = useState<CaseFactoryPersonaRow[]>([]);
  const [disease, setDisease] = useState("");
  const [row, setRow] = useState<string>("0");
  const [seed, setSeed] = useState("7");
  const [explained, setExplained] = useState<CaseFactoryExplainResponse | null>(null);
  const [result, setResult] = useState<CaseFactoryGenerateResponse | null>(null);
  const [busy, setBusy] = useState<"generate" | "play" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const seedNumber = /^\d+$/.test(seed.trim()) ? Number(seed) : null;

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([lab.getDiseases(controller.signal), lab.getPersonas(controller.signal)])
      .then(([d, p]) => {
        setDiseases(d.diseases);
        setRows(p.rows);
        setDisease((current) => current || d.diseases[0]?.id || "");
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, [lab]);

  // The explain panel is free: it follows every change of the choices.
  useEffect(() => {
    if (!disease || seedNumber === null) {
      setExplained(null);
      return;
    }
    const mine = ++request.current;
    setResult(null);
    setError(null);
    lab
      .explain({ disease, row: row === RANDOM ? null : Number(row), seed: seedNumber })
      .then((r) => mine === request.current && setExplained(r))
      .catch((e: unknown) => {
        if (mine !== request.current) return;
        setExplained(null);
        setError(messageOf(e));
      });
  }, [lab, disease, row, seedNumber]);

  /**
   * Run the replay generation.
   * @returns Nothing.
   */
  function generate(): void {
    if (!disease || seedNumber === null) return;
    const mine = ++request.current;
    setBusy("generate");
    setError(null);
    lab
      .generate({ disease, row: row === RANDOM ? null : Number(row), seed: seedNumber, mode: "replay" })
      .then((r) => mine === request.current && setResult(r))
      .catch((e: unknown) => mine === request.current && setError(messageOf(e)))
      .finally(() => mine === request.current && setBusy(null));
  }

  /**
   * Make the generated case startable and start a text session with it.
   * @returns Nothing.
   */
  function play(): void {
    if (!result) return;
    setBusy("play");
    lab
      .play(result.caseId)
      .then((p) => {
        const personaId = p.personaIds[0];
        if (personaId) onPlay(p.caseId, personaId, p.summary);
        else setError("The generated case has no patient.");
      })
      .catch((e: unknown) => setError(messageOf(e)))
      .finally(() => setBusy(null));
  }

  return (
    <section className="panel lab" aria-labelledby="lab-title">
      <h2 className="panel__title" id="lab-title">
        Case lab
      </h2>
      <p className="panel__lead">Build a case from a disease module and a dataset persona. Replay is free and uses the committed cache; generated cases stay unreviewed.</p>
      <div className="lab__form">
        <label className="lab__field">
          <span>Disease</span>
          <select value={disease} onChange={(e) => setDisease(e.target.value)}>
            {diseases.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <label className="lab__field">
          <span>Persona row</span>
          <select value={row} onChange={(e) => setRow(e.target.value)}>
            <option value={RANDOM}>Seeded random (the seed picks)</option>
            {rows.map((r) => (
              <option key={r.index} value={String(r.index)}>
                {`Row ${r.index}: ${r.age}, ${r.sex}, ${r.occupation}, ${r.place}`}
              </option>
            ))}
          </select>
        </label>
        <label className="lab__field lab__field--seed">
          <span>Seed</span>
          <input inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} aria-invalid={seedNumber === null || undefined} />
        </label>
      </div>
      {error && (
        <p className="lab__error" role="alert">
          {error}
        </p>
      )}
      {explained && <ExplainPanel result={explained} />}
      <div className="lab__actions">
        <button type="button" className="btn btn--secondary" disabled={!explained?.accepted || busy !== null || seedNumber === null} onClick={generate}>
          {busy === "generate" ? "Generating …" : "Generate (replay, free)"}
        </button>
      </div>
      {result && <Result result={result} onPlay={play} playing={busy === "play"} />}
    </section>
  );
}
