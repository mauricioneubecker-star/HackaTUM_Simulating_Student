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
  CaseFactoryCachedCombo,
  CaseFactoryConstraint,
  CaseFactoryDisease,
  CaseFactoryExplainResponse,
  CaseFactoryGenerateResponse,
  CaseFactoryPersonaRow,
  CaseSummary,
  PersonaId,
  ScriptedStudent,
} from "@vip/shared";
import { ApiRequestError, type CaseLabApi } from "../api/client.js";
import { PersonalityDesigner } from "./PersonalityDesigner.js";
import { ScriptedStudentPanel } from "./ScriptedStudentPanel.js";

/** Extras of a Case lab start (#205): the scripted student carried into the session and the session mode (default text). */
export interface LabPlayOptions {
  script?: ScriptedStudent;
  mode?: "text" | "voice";
}

export interface CaseLabProps {
  lab: CaseLabApi;
  /** Start a normal text session with the generated case (same path as the picker's Start). */
  /** `asStudent`: play with the tutor view off (#168). `summary` is undefined for an authored case (the picker's list has it). */
  onPlay(caseId: string, personaId: PersonaId, summary: CaseSummary | undefined, asStudent: boolean, options?: LabPlayOptions): void;
  /** The server offers voice sessions: the scripted student panel can start one (teleprompter). */
  voiceAvailable?: boolean;
}

/** Row choice value of "seeded random". */
const RANDOM = "random";

/** Traffic-light class of a constraint status (the score card's tokens). */
const STATUS_CLASS = { pass: "score--good", warn: "score--mid", reject: "score--bad" } as const;
const STATUS_WORD = { pass: "PASS", warn: "WARN", reject: "REJECT" } as const;

/** Short human titles of the known constraint ids. */
const CHECK_TITLES: Record<string, string> = {
  "C-adult-minimum": "Adult (18+)",
  "C-male-below-threshold": "Age score (men ≤ 54)",
  "C-male-at-or-above-threshold": "Age score (men ≥ 55)",
  "C-female-below-threshold": "Age score (women ≤ 64)",
  "C-female-at-or-above-threshold": "Age score (women ≥ 65)",
  "timeline.smoking.start": "Smoking start",
  "timeline.smoking.packyears": "Pack-years",
  "timeline.hypertension": "Hypertension onset",
};

/**
 * Short human title of a constraint id; unknown ids are prettified.
 * @param id Constraint id.
 * @returns Title.
 */
export function checkTitle(id: string): string {
  const known = CHECK_TITLES[id];
  if (known) return known;
  const words = id.replace(/^[A-Za-z]-/, "").replace(/[-_.]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id;
}

/**
 * One-line summary of a constraint message: the bracketed reason, or the reason with its verdict after the last arrow.
 * @param message Full explain line.
 * @returns A short line.
 */
export function checkSummary(message: string): string {
  const bracket = /\[([^\]]+)\]/.exec(message);
  if (bracket?.[1]) return bracket[1];
  const arrow = message.lastIndexOf("→");
  if (arrow < 0) return message.length > 100 ? `${message.slice(0, 97)}...` : message;
  const verdict = message.slice(arrow + 1).trim();
  const head = message.slice(0, arrow).trim();
  if (verdict.length > 12) return verdict;
  const reason = (head.split(", ").pop() ?? head).replace(/\s*\((hard|soft|warn)\)\s*$/, "");
  return `${reason} → ${verdict}`;
}

/**
 * Readable text of a failed lab request.
 * @param error What the call rejected with.
 * @returns One sentence.
 */
function messageOf(error: unknown): string {
  if (error instanceof ApiRequestError) {
    const detail = (error.details as { message?: unknown } | undefined)?.message;
    if (typeof detail === "string") return detail;
    const known: Record<string, string> = {
      live_disabled: "Live generation is off on this server.",
      not_in_replay_cache: "This combination is not cached; pick one marked ready.",
      budget_exceeded: "The live spend cap is reached.",
      generation_failed: "Generation failed.",
      rejected_by_constraints: "The checks rejected this combination.",
      upstream_unavailable: "The model provider could not be reached; try again.",
      unknown_disease: "Unknown disease.",
      unknown_case: "That generated case no longer exists.",
      invalid_body: "Invalid choice (check row and seed).",
    };
    return (error.code ? known[error.code] : undefined) ?? error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * One check row: status chip, short title, one-line summary and the full text behind a toggle.
 * @param props.c The constraint.
 * @returns The row.
 */
function CheckRow({ c }: { c: CaseFactoryConstraint }) {
  return (
    <li className={`lab__check ${STATUS_CLASS[c.status]}`}>
      <details className="lab__check-details">
        <summary className="lab__check-line">
          <span className="lab__badge">{STATUS_WORD[c.status]}</span>
          <strong className="lab__check-title">{checkTitle(c.id)}</strong>
          <span className="lab__check-sum">{checkSummary(c.message)}</span>
        </summary>
        <p className="lab__check-text">
          <code>{c.id}</code> {c.message}
          {c.suggestion ? <em> Fix: {c.suggestion}</em> : null}
        </p>
      </details>
    </li>
  );
}

/**
 * The explain panel: a summary line and one compact row per constraint.
 * @param props.result Explain answer.
 * @returns The panel.
 */
function ExplainPanel({ result }: { result: CaseFactoryExplainResponse }) {
  const count = (status: CaseFactoryConstraint["status"]): number => result.constraints.filter((c) => c.status === status).length;
  return (
    <section className="lab__panel" aria-label="Constraint checks">
      <h3 className="lab__h">
        {result.constraints.length} checks: {count("pass")} pass · {count("warn")} warn · {count("reject")} reject → {result.accepted ? "possible" : "rejected"}
      </h3>
      {/* Only what needs attention is open: warnings and rejections; the passed checks fold away. */}
      {result.constraints.some((c) => c.status !== "pass") ? (
        <ul className="lab__checks">
          {result.constraints
            .filter((c) => c.status !== "pass")
            .map((c) => (
              <CheckRow key={c.id} c={c} />
            ))}
        </ul>
      ) : (
        <p className="lab__allpass">All checks passed.</p>
      )}
      {count("pass") > 0 ? (
        <details className="lab__passed">
          <summary>Show the {count("pass")} passed checks</summary>
          <ul className="lab__checks">
            {result.constraints
              .filter((c) => c.status === "pass")
              .map((c) => (
                <CheckRow key={c.id} c={c} />
              ))}
          </ul>
        </details>
      ) : null}
      {!result.enriched && <p className="lab__note">Checks that need the persona enrichment (job tenure, children, household) are not cached for this combination.</p>}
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
 * @param props.onPlay Play click (`asStudent` = tutor view off).
 * @param props.playing Whether the play request runs.
 * @returns The result block.
 */
function Result({ result, onPlay, playing }: { result: CaseFactoryGenerateResponse; onPlay: (asStudent: boolean) => void; playing: boolean }) {
  const { card } = result;
  return (
    <section className="lab__panel" aria-label="Generated case">
      <article className="lab__card" aria-label="Case card">
        <header className="lab__card-head">
          <h3 className="lab__h">{card.personaName}</h3>
          <span className="lab__review">{card.review === "reviewed" ? "reviewed" : "unreviewed"}</span>
        </header>
        <p className="lab__meta">
          {card.age} years, {card.sex}
          {card.occupation ? `, ${card.occupation}` : ""} · {result.caseId}
        </p>
        <p className="lab__opener">"{card.opener}"</p>
        <ul className="lab__list lab__ice">
          {card.ice.map((i) => (
            <li key={i.type}>
              <strong>{i.type}:</strong> {i.text}
            </li>
          ))}
        </ul>
        <p className="lab__lie">
          <strong>Lie:</strong> {card.lie ? `says "${card.lie.stated}" (caught by ${card.lie.caughtWhen.join(", ")})` : "none"}
        </p>
        <button type="button" className="btn btn--primary lab__play" disabled={playing} onClick={() => onPlay(false)}>
          Play this case
        </button>{" "}
        <button type="button" className="btn btn--secondary lab__play" disabled={playing} onClick={() => onPlay(true)}>
          Play as student
        </button>
      </article>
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
    </section>
  );
}

const STEPS = ["Choose", "Check", "Generate", "Play"] as const;

/**
 * The Case lab page.
 * @param props See CaseLabProps.
 * @returns The page.
 */
export function CaseLab({ lab, onPlay, voiceAvailable = false }: CaseLabProps) {
  const [diseases, setDiseases] = useState<CaseFactoryDisease[]>([]);
  const [rows, setRows] = useState<CaseFactoryPersonaRow[]>([]);
  const [combos, setCombos] = useState<CaseFactoryCachedCombo[]>([]);
  /** The server allows paid live generation (D-CM97): a combination that is not cached then generates live. */
  const [live, setLive] = useState(false);
  const [disease, setDisease] = useState("");
  const [row, setRow] = useState<string>("0");
  const [seed, setSeed] = useState("7");
  const [explained, setExplained] = useState<CaseFactoryExplainResponse | null>(null);
  const [result, setResult] = useState<CaseFactoryGenerateResponse | null>(null);
  const [busy, setBusy] = useState<"generate" | "play" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  // Generate has its own counter: a change of the choices cancels it (and clears busy) instead of stranding "Generating".
  const genRequest = useRef(0);

  const seedNumber = /^\d+$/.test(seed.trim()) ? Number(seed) : null;
  const rowNumber = row === RANDOM ? (explained?.row ?? null) : Number(row);
  const isCached = seedNumber !== null && rowNumber !== null && combos.some((c) => c.disease === disease && c.row === rowNumber && c.seed === seedNumber);
  const cachedRows = new Set(combos.filter((c) => c.disease === disease && c.seed === seedNumber).map((c) => c.row));
  const diseaseLabel = (id: string): string => id.split("-")[0] ?? id;

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([lab.getDiseases(controller.signal), lab.getPersonas(controller.signal), lab.getCached(controller.signal)])
      .then(([d, p, c]) => {
        setDiseases(d.diseases);
        setRows(p.rows);
        setCombos(c.combos);
        setLive(c.live === true);
        const first = c.combos[0];
        if (first) {
          // Open on something that works: the first cached combination.
          setDisease(first.disease);
          setRow(String(first.row));
          setSeed(String(first.seed));
        } else {
          setDisease((current) => current || d.diseases[0]?.id || "");
        }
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
    ++genRequest.current;
    setBusy((b) => (b === "generate" ? null : b));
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
   * Set the form to a cached combination.
   * @param c The combination.
   * @returns Nothing.
   */
  function pick(c: CaseFactoryCachedCombo): void {
    setDisease(c.disease);
    setRow(String(c.row));
    setSeed(String(c.seed));
  }

  /**
   * Run the replay generation.
   * @returns Nothing.
   */
  function generate(): void {
    if (!disease || seedNumber === null) return;
    const mine = ++genRequest.current;
    setBusy("generate");
    setError(null);
    lab
      .generate({ disease, row: row === RANDOM ? null : Number(row), seed: seedNumber, mode: isCached || !live ? "replay" : "live" })
      .then((r) => mine === genRequest.current && setResult(r))
      .catch((e: unknown) => mine === genRequest.current && setError(messageOf(e)))
      .finally(() => mine === genRequest.current && setBusy(null));
  }

  /**
   * Make the generated case startable and start a text session with it.
   * @param asStudent Start with the tutor view off (student mode).
   * @returns Nothing.
   */
  function play(asStudent: boolean): void {
    if (!result) return;
    setBusy("play");
    lab
      .play(result.caseId)
      .then(async (p) => {
        const personaId = p.personaIds[0];
        if (!personaId) {
          setError("The generated case has no patient.");
          return;
        }
        // The scripted student rides along in the tutor view only (#205); a missing script never blocks the start.
        const script = asStudent ? undefined : await lab.getScript(p.caseId, personaId).catch(() => undefined);
        if (script) onPlay(p.caseId, personaId, p.summary, asStudent, { script });
        else onPlay(p.caseId, personaId, p.summary, asStudent);
      })
      .catch((e: unknown) => setError(messageOf(e)))
      .finally(() => setBusy(null));
  }

  const step = result ? 4 : explained?.accepted && isCached ? 3 : explained ? 2 : 1;
  const rowLabel = (r: CaseFactoryPersonaRow): string => `Row ${r.index} · ${r.age} ${r.sex === "male" ? "m" : "f"} · ${r.occupation}, ${r.place}${cachedRows.has(r.index) ? " ✓ ready" : ""}`;
  const orderedRows = [...rows].sort((a, b) => Number(cachedRows.has(b.index)) - Number(cachedRows.has(a.index)) || a.index - b.index);

  return (
    <section className="panel lab" aria-labelledby="lab-title">
      <h2 className="panel__title" id="lab-title">
        Case lab
      </h2>
      <p className="panel__lead">Build a case from a disease module and a dataset persona. Replay is free and uses the committed cache; generated cases stay unreviewed.</p>
      <ol className="lab__steps-bar" aria-label="Steps">
        {STEPS.map((name, i) => (
          <li key={name} className="lab__stepi" aria-current={step === i + 1 ? "step" : undefined} data-done={step > i + 1 || undefined}>
            <span className="lab__stepn">{i + 1}</span> {name}
          </li>
        ))}
      </ol>
      {error && (
        <p className="lab__error" role="alert">
          {error}
        </p>
      )}
      <div className="lab__cols">
        <div className="lab__left">
          {combos.length > 0 && (
            <div className="lab__ready" aria-label="Ready to generate">
              <span className="lab__ready-h">Ready to generate:</span>
              {combos.map((c) => (
                <button
                  key={c.caseId}
                  type="button"
                  className="lab__chip"
                  aria-pressed={c.disease === disease && String(c.row) === row && String(c.seed) === seed.trim()}
                  onClick={() => pick(c)}
                >
                  {diseaseLabel(c.disease)} × row {c.row} (seed {c.seed})
                </button>
              ))}
            </div>
          )}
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
                {orderedRows.map((r) => (
                  <option key={r.index} value={String(r.index)}>
                    {rowLabel(r)}
                  </option>
                ))}
                <option value={RANDOM}>Seeded random (the seed picks)</option>
              </select>
            </label>
            <label className="lab__field lab__field--seed">
              <span>Seed</span>
              <input inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} aria-invalid={seedNumber === null || undefined} />
            </label>
          </div>
          {explained && <ExplainPanel result={explained} />}
          <div className="lab__actions">
            <button type="button" className="btn btn--secondary" disabled={!explained?.accepted || (!isCached && !live) || busy !== null || seedNumber === null} onClick={generate}>
              {busy === "generate" ? (isCached || !live ? "Generating …" : "Generating live, this takes a while …") : isCached || !live ? "Generate (replay, free)" : "Generate (live, paid)"}
            </button>
            {explained && !isCached && !live && <span className="lab__hint">Not in the replay cache — pick a ready combination.</span>}
          </div>
        </div>
        <div className="lab__right">
          {result ? <Result result={result} onPlay={play} playing={busy === "play"} /> : <p className="lab__empty">Generate to see the case.</p>}
        </div>
      </div>
      <ScriptedStudentPanel lab={lab} generatedCaseId={result?.caseId ?? null} voiceAvailable={voiceAvailable} onPlay={onPlay} />
      <PersonalityDesigner lab={lab} onPlay={onPlay} />
    </section>
  );
}
