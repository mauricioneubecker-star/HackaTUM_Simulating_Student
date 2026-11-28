/**
 * End-screen score card (#119, D-MN4): two separate numbers (medical history, communication), what was missed and
 * the evidence. Fetched at runtime from GET /api/sessions/:id/score; polls while the turn log is still being written
 * (voice agent). Plain wording, no praise.
 */
import { useEffect, useState } from "react";
import type { ApiClient } from "../api/client.js";
import type { CommunicationItem, ScoreCard, ScoreEvidence, ScoreItem } from "@vip/shared";

/** Poll interval and tries while the server answers `pending`. */
const POLL_MS = 1000;
const MAX_TRIES = 20; // the server waits for the session end line, or up to 8 s of log quiet (voice)

type Load = { state: "loading" } | { state: "card"; card: ScoreCard } | { state: "unavailable" };

export interface ScoreCardPanelProps {
  api: Pick<ApiClient, "getScore">;
  sessionId: string;
  /** Test override of the poll interval. */
  pollMs?: number;
  /** Test override of the number of tries. */
  maxTries?: number;
}

/** Traffic-light level of a 0–100 score or of 0–2 points (good ≥ 70 % of the maximum, mid ≥ 40 %). */
type Level = "good" | "mid" | "bad" | "na";

/**
 * @param value Score or points, null when not applicable.
 * @param max Maximum (100 or 2).
 * @returns The level.
 */
function levelOf(value: number | null | undefined, max: number): Level {
  if (value === null || value === undefined) return "na";
  const r = value / max;
  return r >= 0.7 ? "good" : r >= 0.4 ? "mid" : "bad";
}

/**
 * @param e One evidence quote.
 * @returns "turn N: you: "…" → patient: "…", note".
 */
function evidenceText(e: ScoreEvidence): string {
  const parts = [`turn ${e.turn}:`];
  if (e.student) parts.push(`you: "${e.student}"`);
  if (e.student && e.patient) parts.push("→");
  if (e.patient) parts.push(`patient: "${e.patient}"`);
  return parts.join(" ") + (e.note ? `, ${e.note}` : "");
}

/**
 * @param props.label Tile label.
 * @param props.score 0–100 or null.
 * @returns A score tile with a coloured value and bar.
 */
function ScoreTile({ label, score }: { label: string; score: number | null }) {
  const level = levelOf(score, 100);
  return (
    <div className={`score__big score--${level}`}>
      <span className="score__label">{label}</span>
      <span className="score__value">{score === null ? "n/a" : `${score}/100`}</span>
      <span className="score__bar" aria-hidden="true">
        <span className="score__bar-fill" style={{ width: `${score ?? 0}%` }} />
      </span>
    </div>
  );
}

/**
 * @param props.item A checklist item.
 * @returns Its row.
 */
function MissedItem({ item }: { item: ScoreItem }) {
  return (
    <li className="score__row score--bad">
      <span className="score__dot" aria-hidden="true" />
      <span>
        {item.label}
        {item.kind === "key_fact" ? <span className="score__key"> key fact</span> : null}
        {item.hint ? <span className="score__hint"> {item.hint}</span> : null}
      </span>
    </li>
  );
}

/**
 * @param props.item A communication item.
 * @returns Its row: coloured points, label, tip; quotes to expand.
 */
function CommItem({ item }: { item: CommunicationItem }) {
  const level = levelOf(item.points, item.max);
  return (
    <li className={`score__comm score--${level}`}>
      <span className="score__pill">{item.points === null ? "n/a" : `${item.points}/${item.max}`}</span>
      <div className="score__comm-body">
        <strong>{item.label}</strong>
        {item.tip ? <div className="score__tip">{item.tip}</div> : null}
        {item.evidence.length > 0 ? (
          <details className="score__more">
            <summary>Quotes ({item.evidence.length})</summary>
            <ul className="score__quotes">
              {item.evidence.map((e, i) => (
                <li key={i}>{evidenceText(e)}</li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </li>
  );
}

/**
 * @param props See ScoreCardPanelProps.
 * @returns The score card, a loading line, or "Score not available".
 */
export function ScoreCardPanel({ api, sessionId, pollMs = POLL_MS, maxTries = MAX_TRIES }: ScoreCardPanelProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const attempt = (): void => {
      tries += 1;
      api.getScore(sessionId, abort.signal).then(
        (res) => {
          if (abort.signal.aborted) return;
          if ("card" in res) setLoad({ state: "card", card: res.card });
          else if (tries < maxTries) timer = setTimeout(attempt, pollMs);
          else setLoad({ state: "unavailable" });
        },
        () => {
          if (!abort.signal.aborted) setLoad({ state: "unavailable" });
        },
      );
    };
    attempt();
    return () => {
      abort.abort();
      if (timer) clearTimeout(timer);
    };
  }, [api, sessionId, pollMs, maxTries]);

  if (load.state === "loading") return <p className="score score--status">Loading score…</p>;
  if (load.state === "unavailable") return <p className="score score--status">Score not available</p>;
  const { card } = load;
  const med = card.medical;
  const comm = card.communication;
  const missedKey = med?.missed.filter((i) => i.kind === "key_fact") ?? [];
  const missedOther = med?.missed.filter((i) => i.kind !== "key_fact") ?? [];
  return (
    <section className="score" aria-label="Score card">
      {!card.enough ? <p className="score__msg">{card.message ?? "Not enough conversation to score."}</p> : null}
      <div className="score__numbers">
        <ScoreTile label="Medical history" score={med ? med.score : null} />
        <ScoreTile label="Communication" score={comm ? comm.score : null} />
      </div>
      {card.rapportEnd !== undefined ? (
        <p className="score__rapport">
          How the patient felt about you (not scored): {Math.round(card.rapportEnd * 100)}%
        </p>
      ) : null}
      <p className="score__note">{card.note}</p>
      {comm ? (
        <div className="score__block">
          <h2 className="score__h">Communication</h2>
          <ul className="score__list">
            {comm.items.map((i) => (
              <CommItem key={i.id} item={i} />
            ))}
          </ul>
        </div>
      ) : null}
      {med ? (
        <div className="score__block">
          <h2 className="score__h">Medical history</h2>
          {med.lieCaught ? (
            <p className="score__row score--good">
              <span className="score__dot" aria-hidden="true" />
              {med.lieCaught}
            </p>
          ) : null}
          {missedKey.length > 0 ? (
            <>
              <h3 className="score__h3">Missed key facts ({missedKey.length})</h3>
              <ul className="score__list">
                {missedKey.map((i) => (
                  <MissedItem key={i.id} item={i} />
                ))}
              </ul>
            </>
          ) : (
            <p className="score__row score--good">
              <span className="score__dot" aria-hidden="true" />
              All key facts covered.
            </p>
          )}
          {missedOther.length > 0 ? (
            <details className="score__more">
              <summary>Also missed ({missedOther.length})</summary>
              <ul className="score__list">
                {missedOther.map((i) => (
                  <MissedItem key={i.id} item={i} />
                ))}
              </ul>
            </details>
          ) : null}
          {med.covered.length > 0 ? (
            <details className="score__more">
              <summary>Covered ({med.covered.length})</summary>
              <ul className="score__list">
                {med.covered.map((i) => (
                  <li key={i.id} className="score__row score--good">
                    <span className="score__dot" aria-hidden="true" />
                    <span>
                      {i.label}
                      {i.turn !== undefined ? ` (turn ${i.turn})` : ""}
                      {i.studentQuote ? <span className="score__hint"> you: "{i.studentQuote}"</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
