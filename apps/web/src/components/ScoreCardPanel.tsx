/**
 * End-screen score card (#119, D-MN4): two separate numbers (medical history, communication), since #196 also the
 * tests ordered (points, deduction for tests that are not indicated) and the efficiency line, what was missed and
 * the evidence. Fetched at runtime from GET /api/sessions/:id/score; polls while the turn log is still being written
 * (voice agent). Plain wording, no praise. Since #140 the card's learning objectives (status, why a linked item was
 * missed, quotes) show when the card has them; without `objectives` the card looks as before. End screen only, so the
 * student never sees the objectives during the encounter.
 */
import { useEffect, useState } from "react";
import type { ApiClient } from "../api/client.js";
import type { CommunicationItem, ObjectiveResult, OrderScoreItem, ScoreCard, ScoreEvidence, ScoreItem } from "@vip/shared";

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

/** Tone of a feedback label pill: something done well (or neutral) vs. something to fix. */
type TagTone = "good" | "mid" | "bad";

/**
 * Evidence labels that point at a mistake (engine debrief/score.ts, question_style and emotional_cues); every other label
 * is shown in the neutral tone. Keep in sync with the engine's notes (a renamed note turns neutral, not wrong).
 */
const NEGATIVE_NOTES: ReadonlySet<string> = new Set(["missed cue", "several questions at once"]);

/** Communication items whose evidence labels are all mistakes (lay_language: the label is the jargon word). */
const NEGATIVE_ITEMS: ReadonlySet<string> = new Set(["lay_language"]);

/** The same items by their label, as objective evidence names them ("Lay language: dyspnoea", engine objectives.ts). */
const NEGATIVE_ITEM_LABELS: ReadonlySet<string> = new Set(["Lay language"]);

/**
 * @param note An evidence label, plain ("missed cue") or prefixed with its communication item ("Question style: several
 *   questions at once").
 * @returns Whether it points at a mistake.
 */
function isNegativeNote(note: string): boolean {
  const cut = note.indexOf(": ");
  if (cut < 0) return NEGATIVE_NOTES.has(note);
  return NEGATIVE_ITEM_LABELS.has(note.slice(0, cut)) || NEGATIVE_NOTES.has(note.slice(cut + 2));
}

/**
 * A feedback label as a bold, coloured pill, so the student sees at a glance what the quote shows.
 * @param props.text The label.
 * @param props.tone Its tone.
 * @returns The pill.
 */
function Tag({ text, tone }: { text: string; tone: TagTone }) {
  return <span className={`score__tag score__tag--${tone}`}>{text}</span>;
}

/**
 * One evidence quote: its label as a pill first, then "turn N: you: "…" → patient: "…"".
 * @param props.e The quote.
 * @param props.negative The whole item counts as a mistake (every label red).
 * @returns The quote's content.
 */
function Evidence({ e, negative = false }: { e: ScoreEvidence; negative?: boolean }) {
  const parts = [`turn ${e.turn}:`];
  if (e.student) parts.push(`you: "${e.student}"`);
  if (e.student && e.patient) parts.push("→");
  if (e.patient) parts.push(`patient: "${e.patient}"`);
  return (
    <>
      {e.note ? (
        <>
          <Tag text={e.note} tone={negative || isNegativeNote(e.note) ? "bad" : "good"} />{" "}
        </>
      ) : null}
      {parts.join(" ")}
    </>
  );
}

/** Checklist order: key facts first, then the other facts, the caught lie, ICE, pertinent negatives. */
const KIND_ORDER: Readonly<Record<string, number>> = { key_fact: 0, fact: 1, lie_caught: 2, ice: 3, pertinent_negative: 4 };

/** Words and level per communication rating (#119: a verdict, not a number). */
const RATING: Readonly<Record<string, { text: string; level: Level }>> = {
  solid: { text: "Solid", level: "good" },
  mixed: { text: "Mixed", level: "mid" },
  needs_work: { text: "Needs work", level: "bad" },
};

/**
 * #214 F5: the efficiency tile is context, not a verdict: neutral colour, the facts instead of a rating word
 * ("Efficient" next to a red history tile contradicted it).
 * @param e The card's efficiency block.
 * @returns "9 items in 12 turns", with the time when it is a minute or more.
 */
function efficiencyFacts(e: NonNullable<ScoreCard["efficiency"]>): string {
  const time = e.minutes !== undefined && e.minutes >= 1 ? ` (about ${Math.round(e.minutes)} min)` : "";
  return `${e.itemsFound} item${e.itemsFound === 1 ? "" : "s"} in ${e.turns} turn${e.turns === 1 ? "" : "s"}${time}`;
}

/** #214 F3: miss reasons shown per objective before "+n more". */
const MAX_REASONS = 2;

/**
 * @param text An objective text.
 * @returns It with a capital first letter.
 */
function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * #214 F2: whether the case has an untruth for this persona and whether the student caught it, read from the checklist
 * (a covered item noted "lie caught at turn N", a `lie_caught` item, or a missed item whose note says the untruth held).
 * @param items The checklist.
 * @returns `{caught, turn}`, `{caught: false}` when there is a lie that was not caught, null without a detectable lie.
 */
function lieOutcome(items: readonly ScoreItem[]): { caught: true; turn: number | undefined } | { caught: false } | null {
  const caught = items.find((i) => i.status === "covered" && i.note?.startsWith("lie caught"));
  if (caught) return { caught: true, turn: caught.turn ?? Number(/turn (\d+)/.exec(caught.note ?? "")?.[1]) };
  const open = items.some((i) => i.status === "missed" && (i.kind === "lie_caught" || i.note?.includes("untruth held")));
  return open ? { caught: false } : null;
}

/** #196: how the case rates an ordered test, in plain words. */
const ORDER_LEVEL: Readonly<Record<OrderScoreItem["level"], { text: string; level: Level }>> = {
  must: { text: "essential", level: "good" },
  plausible: { text: "reasonable", level: "mid" },
  not_relevant: { text: "not indicated", level: "bad" },
};

/**
 * #196: one ordered test.
 * @param props.item The test with its rating and points.
 * @returns Its row: mark, name, rating, points, turn.
 */
function OrderRow({ item }: { item: OrderScoreItem }) {
  const l = ORDER_LEVEL[item.level];
  return (
    <li className={`score__check score--${l.level}`}>
      <span className="score__mark" aria-label={l.text}>
        {item.level === "not_relevant" ? "✗" : "✓"}
      </span>
      <span>
        {item.label} <span className="score__hint">— {l.text}, {item.points > 0 ? `+${item.points}` : item.points} (turn {item.turn})</span>
      </span>
    </li>
  );
}

/** Symbol per communication item level. */
const MARK: Readonly<Record<Level, string>> = { good: "✓", mid: "~", bad: "✗", na: "–" };

/**
 * @param props.item A checklist item (covered or missed).
 * @returns Its row: ✓ / ✗, label, turn or hint.
 */
function CheckItem({ item }: { item: ScoreItem }) {
  const ok = item.status === "covered";
  return (
    <li className={`score__check score--${ok ? "good" : "bad"}`}>
      <span className="score__mark" aria-label={ok ? "covered" : "missed"}>
        {ok ? "✓" : "✗"}
      </span>
      <span>
        {item.label}
        {item.kind === "key_fact" ? <span className="score__key"> key fact</span> : null}
        {ok && item.turn !== undefined ? <span className="score__hint"> (turn {item.turn})</span> : null}
        {item.note ? <span className="score__hint"> — {item.note}</span> : null}
        {!ok && item.hint ? <span className="score__hint"> {item.hint}</span> : null}
      </span>
    </li>
  );
}

/**
 * @param props.item A communication item.
 * @returns Its row: ✓ / ~ / ✗, label, tip; quotes to expand.
 */
function CommItem({ item }: { item: CommunicationItem }) {
  const level = levelOf(item.points, item.max);
  return (
    <li className={`score__comm score--${level}`}>
      <span className="score__mark" aria-label={level}>
        {MARK[level]}
      </span>
      <div className="score__comm-body">
        <strong>{item.label}</strong>
        {item.points === null ? <span className="score__hint"> (did not come up)</span> : null}
        {item.tip ? <div className="score__tip">{item.tip}</div> : null}
        {item.evidence.length > 0 ? (
          <details className="score__more">
            <summary>Quotes ({item.evidence.length})</summary>
            <ul className="score__quotes">
              {item.evidence.map((e, i) => (
                <li key={i}>
                  <Evidence e={e} negative={NEGATIVE_ITEMS.has(item.id)} />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </li>
  );
}

/** #140: level, mark and words per objective status. */
const OBJECTIVE_STATUS: Readonly<Record<ObjectiveResult["status"], { level: Level; text: string }>> = {
  met: { level: "good", text: "met" },
  partly: { level: "mid", text: "partly met" },
  missed: { level: "bad", text: "missed" },
  not_assessable: { level: "na", text: "not checked automatically" },
};

/** #140: words per miss reason (CM's Q1: say why a linked item was missed). */
const MISS_REASON: Readonly<Record<NonNullable<ObjectiveResult["reasons"]>[number]["reason"], string>> = {
  asked_not_released: "asked, not released",
  lie_not_caught: "lie not caught",
  not_asked: "not asked",
};

/**
 * @param r One miss reason.
 * @returns Its list row.
 */
function reasonRow(r: NonNullable<ObjectiveResult["reasons"]>[number]) {
  return (
    <li key={r.itemId}>
      <Tag text={MISS_REASON[r.reason]} tone="bad" /> {r.label}
      {r.detail ? `. ${r.detail}` : ""}
    </li>
  );
}

/**
 * #140: one learning objective with its status, the reason per missed item and the quotes.
 * @param props.objective The objective result.
 * @returns Its row.
 */
function ObjectiveItem({ objective }: { objective: ObjectiveResult }) {
  const st = OBJECTIVE_STATUS[objective.status];
  return (
    <li className={`score__comm score--${st.level}`} data-testid={`objective-${objective.id}`}>
      <span className="score__mark" aria-label={st.text}>
        {MARK[st.level]}
      </span>
      <div className="score__comm-body">
        <strong>{capitalise(objective.text)}</strong>
        <span className="score__hint"> {st.text}</span>
        {objective.reasons && objective.reasons.length > 0 ? (
          <>
            <ul className="score__quotes">{objective.reasons.slice(0, MAX_REASONS).map(reasonRow)}</ul>
            {objective.reasons.length > MAX_REASONS ? (
              <details className="score__more">
                <summary>+{objective.reasons.length - MAX_REASONS} more</summary>
                <ul className="score__quotes">{objective.reasons.slice(MAX_REASONS).map(reasonRow)}</ul>
              </details>
            ) : null}
          </>
        ) : null}
        {objective.evidence.length > 0 ? (
          <details className="score__more">
            <summary>Quotes ({objective.evidence.length})</summary>
            <ul className="score__quotes">
              {objective.evidence.map((e, i) => (
                <li key={i}>
                  <Evidence e={e} />
                </li>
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

  if (load.state === "loading") {
    // MN: after the call a visible spinner, so the student sees that the evaluation is running.
    return (
      <div className="score score--loading" role="status" aria-live="polite">
        <span className="score__spinner" aria-hidden="true" />
        <div>
          <p className="score__loading-title">Evaluating your interview…</p>
          <p className="score__loading-sub">Checking the history items and how you talked with the patient.</p>
        </div>
      </div>
    );
  }
  if (load.state === "unavailable") return <p className="score score--status">Score not available</p>;
  const { card } = load;
  const med = card.medical;
  const comm = card.communication;
  const checklist = med ? [...med.covered, ...med.missed].sort((x, y) => (KIND_ORDER[x.kind] ?? 9) - (KIND_ORDER[y.kind] ?? 9)) : [];
  const keys = checklist.filter((i) => i.kind === "key_fact");
  const done = checklist.filter((i) => i.status === "covered").length;
  const keysDone = keys.filter((i) => i.status === "covered").length;
  const lie = med ? lieOutcome(checklist) : null;
  const headRatio = keys.length > 0 ? keysDone / keys.length : done / (checklist.length || 1);
  const rating = comm?.rating ? RATING[comm.rating] : undefined;
  return (
    <section className="score" aria-label="Score card">
      <div className="score__numbers">
        <div className={`score__big score--${med ? levelOf(headRatio, 1) : "na"}`}>
          <span className="score__label">History taking</span>
          <span className="score__value">
            {!med ? "–" : keys.length > 0 ? `${keysDone} of ${keys.length} key facts` : `${done} of ${checklist.length} items`}
          </span>
          {med ? (
            <>
              <span className="score__bar" aria-hidden="true">
                <span className="score__bar-fill" style={{ width: `${Math.round(headRatio * 100)}%` }} />
              </span>
              {keys.length > 0 ? <span className="score__sub">{done} of {checklist.length} checklist items</span> : null}
            </>
          ) : null}
        </div>
        <div className={`score__big score--${rating?.level ?? "na"}`}>
          <span className="score__label">Communication</span>
          <span className="score__value">{rating?.text ?? "Too short to rate"}</span>
          <span className="score__sub">{comm?.summary ?? card.message ?? ""}</span>
        </div>
      </div>
      {lie ? (
        <p className="score__lie" data-testid="lie-pill">
          <Tag
            text={lie.caught ? (Number.isFinite(lie.turn) ? `Untruth caught at turn ${lie.turn}` : "Untruth caught") : "Untruth not caught"}
            tone={lie.caught ? "good" : "mid"}
          />
        </p>
      ) : null}
      {card.orders || card.efficiency ? (
        <div className="score__numbers score__numbers--second">
          {card.orders ? (
            <div className={`score__big score--${levelOf(card.orders.points, card.orders.max || 1)}`}>
              <span className="score__label">Tests ordered</span>
              <span className="score__value">
                {card.orders.points} of {card.orders.max} points
              </span>
              <span className="score__sub">{card.orders.summary}</span>
            </div>
          ) : null}
          {card.efficiency ? (
            <div className="score__big score--na">
              <span className="score__label">Efficiency (not scored)</span>
              <span className="score__value">{efficiencyFacts(card.efficiency)}</span>
              {card.efficiency.repeatedQuestions > 0 ? (
                <span className="score__sub">{card.efficiency.repeatedQuestions} repeated question{card.efficiency.repeatedQuestions === 1 ? "" : "s"}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      <p className="score__note">
        {card.rapportEnd !== undefined ? `How the patient felt about you (not scored): ${Math.round(card.rapportEnd * 100)}%. ` : ""}
        {card.note}
      </p>
      {card.objectives && card.objectives.length > 0 ? (
        <div className="score__block" aria-label="Learning objectives">
          <h3 className="score__h">Learning objectives</h3>
          <ul className="score__list">
            {card.objectives.map((o) => (
              <ObjectiveItem key={o.id} objective={o} />
            ))}
          </ul>
        </div>
      ) : null}
      {comm ? (
        <details className="score__more">
          <summary>Communication details</summary>
          <ul className="score__list">
            {comm.items.map((i) => (
              <CommItem key={i.id} item={i} />
            ))}
          </ul>
        </details>
      ) : null}
      {card.orders && (card.orders.ordered.length > 0 || card.orders.missingEssential.length > 0) ? (
        <details className="score__more">
          <summary>Tests ({card.orders.ordered.length} ordered)</summary>
          <ul className="score__checklist">
            {card.orders.ordered.map((o) => (
              <OrderRow key={`${o.method}:${o.region ?? ""}`} item={o} />
            ))}
            {card.orders.missingEssential.map((label) => (
              <li key={`missing:${label}`} className="score__check score--bad">
                <span className="score__mark" aria-label="not ordered">
                  ✗
                </span>
                <span>
                  {label} <span className="score__hint">— essential, not ordered</span>
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {med ? (
        <details className="score__more">
          <summary>
            History checklist ({done} of {checklist.length})
          </summary>
          <ul className="score__checklist">
            {checklist.map((i) => (
              <CheckItem key={i.id} item={i} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
