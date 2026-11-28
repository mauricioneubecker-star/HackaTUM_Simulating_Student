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
 * @param props.item A checklist item.
 * @returns Its list entry.
 */
function MissedItem({ item }: { item: ScoreItem }) {
  return (
    <li className="score__item">
      {item.label}
      {item.kind === "key_fact" ? <span className="score__key"> key fact</span> : null}
      {item.hint ? <div className="score__hint">{item.hint}</div> : null}
    </li>
  );
}

/**
 * @param props.item A communication item.
 * @returns Its block.
 */
function CommItem({ item }: { item: CommunicationItem }) {
  return (
    <li className="score__item">
      <strong>{item.label}</strong> {item.points === null ? "n/a" : `${item.points}/${item.max}`}
      {item.evidence.length > 0 ? (
        <ul className="score__quotes">
          {item.evidence.map((e, i) => (
            <li key={i}>{evidenceText(e)}</li>
          ))}
        </ul>
      ) : null}
      {item.tip ? <div className="score__hint">{item.tip}</div> : null}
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
  return (
    <section className="score" aria-label="Score card">
      {!card.enough ? <p className="score__msg">{card.message ?? "Not enough conversation to score."}</p> : null}
      <div className="score__numbers">
        <div className="score__big">
          <span className="score__label">Medical history</span>
          <span className="score__value">{med ? `${med.score}/100` : "n/a"}</span>
        </div>
        <div className="score__big">
          <span className="score__label">Communication</span>
          <span className="score__value">{comm && comm.score !== null ? `${comm.score}/100` : "n/a"}</span>
        </div>
      </div>
      {card.rapportEnd !== undefined ? (
        <p className="score__rapport">
          How the patient felt about you (not scored): {Math.round(card.rapportEnd * 100)}%
        </p>
      ) : null}
      <p className="score__note">{card.note}</p>
      {med ? (
        <div className="score__block">
          <h2 className="score__h">Medical history</h2>
          {med.lieCaught ? <p>{med.lieCaught}</p> : null}
          {med.missed.some((i) => i.kind === "key_fact") ? (
            <>
              <h3 className="score__h3">Missed key facts</h3>
              <ul className="score__list">
                {med.missed
                  .filter((i) => i.kind === "key_fact")
                  .map((i) => (
                    <MissedItem key={i.id} item={i} />
                  ))}
              </ul>
            </>
          ) : null}
          {med.missed.some((i) => i.kind !== "key_fact") ? (
            <details>
              <summary>Also missed ({med.missed.filter((i) => i.kind !== "key_fact").length})</summary>
              <ul className="score__list">
                {med.missed
                  .filter((i) => i.kind !== "key_fact")
                  .map((i) => (
                    <MissedItem key={i.id} item={i} />
                  ))}
              </ul>
            </details>
          ) : null}
          {med.covered.length > 0 ? (
            <details>
              <summary>Covered ({med.covered.length})</summary>
              <ul className="score__list">
                {med.covered.map((i) => (
                  <li key={i.id} className="score__item">
                    {i.label}
                    {i.turn !== undefined ? ` (turn ${i.turn})` : ""}
                    {i.studentQuote || i.patientQuote ? (
                      <div className="score__hint">
                        {i.studentQuote ? `you: "${i.studentQuote}"` : ""}
                        {i.studentQuote && i.patientQuote ? " → " : ""}
                        {i.patientQuote ? `patient: "${i.patientQuote}"` : ""}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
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
    </section>
  );
}
