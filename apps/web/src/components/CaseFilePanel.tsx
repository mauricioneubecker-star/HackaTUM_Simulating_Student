/**
 * Tutor view only (T-CM38, #67): the case file as the patient plays it (persona-effective facts, ICE, persona
 * card, pertinent negatives, door note, and since #140 the learning objectives with their linked ids), collapsible
 * like DebugPanel. Pure render of `case_debug`; each fact's live
 * stage chip comes from the latest `turn_debug` snapshot. Never rendered in student mode (the reducer drops
 * `case_debug` there). Loaded lazily (CaseFilePanelLazy) because it names hidden data fields; the leak check
 * allows that word only in this chunk.
 */
import type { CaseDebug, CaseDebugFact, CaseDebugObjective } from "@vip/shared";
import type { TurnDebugEvent } from "../state/session.js";

/**
 * Render a list of triggers, or nothing.
 * @param props.label Field label.
 * @param props.items Trigger strings.
 * @returns A line, or null when empty.
 */
function Line({ label, items }: { label: string; items: readonly string[] | undefined }) {
  if (!items || items.length === 0) return null;
  return (
    <p className="casefile__line">
      <span className="casefile__label">{label}</span> {items.join(", ")}
    </p>
  );
}

/**
 * One fact card.
 * @param props.fact The fact.
 * @param props.stage Live stage from the latest snapshot ("hidden" before any).
 * @returns The list item.
 */
function FactItem({ fact, stage }: { fact: CaseDebugFact; stage: string }) {
  return (
    <li className="casefile__item">
      <p className="casefile__head">
        <span className="revealed__id">{fact.id}</span>
        <span className="chip chip--tutor">{fact.category}</span>
        <span className="chip chip--tutor">{fact.relevance}</span>
        <span className="chip chip--tutor" data-testid={`stage-${fact.id}`}>
          {stage}
        </span>
      </p>
      <p className="casefile__line">
        <span className="casefile__label">Reveal</span> {fact.reveal ?? "not set"}
      </p>
      <Line label="Triggers" items={fact.triggers} />
      <p className="casefile__line">
        <span className="casefile__label">Lay</span> “{fact.lay}”
      </p>
      {fact.vague && (
        <p className="casefile__line">
          <span className="casefile__label">Vague</span> “{fact.vague}”
        </p>
      )}
      <p className="casefile__line">
        <span className="casefile__label">Truth</span> {fact.truth}
      </p>
      {fact.untruth && (
        <p className="casefile__line">
          <span className="casefile__label">Untruth ({fact.untruth.kind})</span> “{fact.untruth.stated}” resolved by{" "}
          {fact.untruth.resolveTriggers.join(", ")}
        </p>
      )}
      {fact.body && (
        <p className="casefile__line">
          <span className="casefile__label">Body</span> {fact.body.region}: {fact.body.felt}
        </p>
      )}
    </li>
  );
}

/**
 * #140: one learning objective with its linked ids (facts with their truth, so the tutor can check the mapping).
 * @param props.objective The objective.
 * @param props.facts The case's facts, to name each linked fact.
 * @returns The list item.
 */
function ObjectiveRow({ objective, facts }: { objective: CaseDebugObjective; facts: readonly CaseDebugFact[] }) {
  const ev = objective.evidence;
  const factIds = ev.facts ?? [];
  return (
    <li className="casefile__item" data-testid={`objective-${objective.id}`}>
      <p className="casefile__head">
        <span className="revealed__id">{objective.id}</span>
        <span className="chip chip--tutor">{objective.kind}</span>
      </p>
      <p className="casefile__line">{objective.text}</p>
      {factIds.length > 0 && (
        <ul className="casefile__plain">
          {factIds.map((id) => (
            <li key={id}>
              <span className="revealed__id">{id}</span> {facts.find((f) => f.id === id)?.truth ?? ""}
            </li>
          ))}
        </ul>
      )}
      <Line label="ICE" items={ev.ice} />
      <Line label="Negatives" items={ev.negatives} />
      <Line label="Communication" items={ev.comm} />
      {factIds.length + (ev.ice?.length ?? 0) + (ev.negatives?.length ?? 0) + (ev.comm?.length ?? 0) === 0 && (
        <p className="casefile__line">Not auto-scored (no linked ids).</p>
      )}
    </li>
  );
}

/**
 * Render the tutor case file.
 * @param props.caseDebug The `case_debug` payload, or null while it has not arrived.
 * @param props.events The session's `turn_debug` events, oldest first (the last one gives the stages).
 * @returns The collapsible panel.
 */
export function CaseFilePanel({ caseDebug, events }: { caseDebug: CaseDebug | null; events: TurnDebugEvent[] }) {
  const snapshot = events.length > 0 ? events[events.length - 1]!.snapshot : undefined;
  return (
    <details className="debug-panel casefile">
      <summary className="debug-panel__summary">Case file ({caseDebug ? caseDebug.facts.length : 0} facts)</summary>
      {!caseDebug ? (
        <p className="debug-panel__empty">No case data yet.</p>
      ) : (
        <div className="casefile__body">
          <p className="casefile__line">
            <span className="casefile__label">Door note</span> {caseDebug.doorNote}
          </p>
          <p className="casefile__line">
            <span className="casefile__label">Chief complaint</span> {caseDebug.chiefComplaint}
          </p>
          {caseDebug.objectives && caseDebug.objectives.length > 0 && (
            <>
              <h4 className="casefile__title">Learning objectives</h4>
              <ul className="casefile__list">
                {caseDebug.objectives.map((o) => (
                  <ObjectiveRow key={o.id} objective={o} facts={caseDebug.facts} />
                ))}
              </ul>
            </>
          )}
          <h4 className="casefile__title">Persona</h4>
          <p className="casefile__line">
            {caseDebug.persona.name}, {caseDebug.persona.age}, {caseDebug.persona.sex} ({caseDebug.persona.personaId})
          </p>
          <p className="casefile__line">{caseDebug.persona.biography}</p>
          <p className="casefile__line">
            <span className="casefile__label">Behaviour</span> {caseDebug.persona.style}, {caseDebug.persona.verbosity},{" "}
            {caseDebug.persona.disclosurePolicy}, rapport start {caseDebug.persona.rapportStart}
          </p>
          <p className="casefile__line">
            <span className="casefile__label">Mood</span> {caseDebug.persona.mood}
          </p>
          <p className="casefile__line">
            <span className="casefile__label">Opener</span> “{caseDebug.persona.opener}”
          </p>
          <h4 className="casefile__title">Facts</h4>
          <ul className="casefile__list">
            {caseDebug.facts.map((fact) => (
              <FactItem key={fact.id} fact={fact} stage={snapshot?.facts[fact.id]?.stage ?? "hidden"} />
            ))}
          </ul>
          <h4 className="casefile__title">ICE</h4>
          <ul className="casefile__list">
            {caseDebug.ice.map((item) => (
              <li key={item.id} className="casefile__item">
                <p className="casefile__head">
                  <span className="revealed__id">{item.id}</span>
                  <span className="chip chip--tutor">{item.type}</span>
                  <span className="chip chip--tutor" data-testid={`ice-${item.id}`}>
                    {snapshot?.ice[item.id]?.released ? "released" : "not released"}
                  </span>
                </p>
                <p className="casefile__line">“{item.text}”</p>
                <p className="casefile__line">
                  <span className="casefile__label">Reveal</span> {item.reveal}
                </p>
                <Line label="Unlock" items={item.unlock} />
              </li>
            ))}
          </ul>
          <h4 className="casefile__title">Pertinent negatives</h4>
          {caseDebug.pertinentNegatives.length === 0 ? (
            <p className="debug-panel__empty">None.</p>
          ) : (
            <ul className="casefile__plain">
              {caseDebug.pertinentNegatives.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}

export default CaseFilePanel;
