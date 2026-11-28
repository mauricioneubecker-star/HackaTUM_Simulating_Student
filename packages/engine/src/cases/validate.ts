/**
 * Case validation (T-CM2 S1.1a): Zod shape check (`schema.ts`) plus the semantic rules of CONTRACTS §1
 * (rules 1-6 and 8, lint warnings W1-W4 and two extra warnings), R9 (body felt length; no persona rewords `lay` of a
 * fact with a body), R10 (at most one imaging entry per (modality, region), where no region is one slot; #132) and
 * R11 (order indications: a region only on xray / mri and required there, no duplicate (method, region), every
 * `must` imaging indication has a case entry for its region, every `must` labs / ecg indication has a result; #132)
 * and R12 (an imaging entry's `imageBankId` exists in the image bank, has the entry's modality and region, and the
 * entry's report / impression are the ones written from that image; #133), R13 (learning objectives, #140: unique
 * ids, evidence ids resolve, no red-herring fact, history / communication objectives need evidence) and warning W7 (a
 * key fact no structured objective cites). Pure, never throws.
 *
 * Rule ids: `shape` (Zod), `R1`..`R6`, `R8` (+ `R8-reveal`), `R9`, `R10`, `R11`, `R12`, `R13`, warnings `W1`..`W7`.
 * Rule 7 (Claude-drafted cases are "unreviewed") is a process rule, not checkable from the file; it is covered
 * by `packages/shared/test/cases.test.ts` (no draft may claim "reviewed" without a reviewer).
 */
import { BODY_FELT_MAX_CHARS, EMOTION_TAGS } from "@vip/shared";
import type { LearningObjective, MvpCaseFile, MvpFact, MvpPersona, Trigger, Untruth } from "@vip/shared";
import { imageBankEntry } from "../diagnostics/imageBank.js";
import { caseSchema } from "./schema.js";

/** One validation finding: where, which rule, what. */
export interface CaseIssue {
  /** Rule id, e.g. "R4", "W1", "shape". */
  rule: string;
  /** Dotted path with array indices, e.g. `medical.facts[2].vague`. */
  path: string;
  message: string;
}

/** Result of `validateCase`. Warnings are reported in both branches; only errors make a case invalid. */
export type ValidateResult =
  | { ok: true; caseFile: MvpCaseFile; warnings: CaseIssue[] }
  | { ok: false; errors: CaseIssue[]; warnings: CaseIssue[] };

/** Fact as a persona sees it: base fact with that persona's `factOverrides` applied (each field replaces). */
type EffectiveFact = Pick<MvpFact, "relevance" | "vague" | "reveal" | "triggers" | "untruth" | "keywords">;

/**
 * Format an issue as one line (used for `FileCaseRepository` error `issues`).
 * @param i Issue.
 * @returns `path: rule: message`.
 */
export function formatIssue(i: CaseIssue): string {
  return `${i.path}: ${i.rule}: ${i.message}`;
}

/**
 * Join a Zod issue path into the dotted form used everywhere else.
 * @param path Zod path segments.
 * @returns e.g. `medical.facts[2].vague`.
 */
function dotted(path: ReadonlyArray<PropertyKey>): string {
  return path.reduce<string>((acc, seg) => (typeof seg === "number" ? `${acc}[${seg}]` : acc ? `${acc}.${String(seg)}` : String(seg)), "");
}

/**
 * Trigger lists of an untruth (the ones that resolve it).
 * @param u Untruth.
 * @returns Its resolving triggers.
 */
function untruthTriggers(u: Untruth): Trigger[] {
  return u.kind === "lie" ? u.caughtWhen : u.kind === "honest_error" ? u.clarifiedWhen : u.resolvedWhen;
}

/**
 * Topic triggers (`specific_question:` / `follow_up:`) of a trigger list.
 * @param ts Triggers.
 * @returns Those that name a topic.
 */
function topicTriggers(ts: readonly Trigger[] | undefined): Trigger[] {
  return (ts ?? []).filter((t) => t.startsWith("specific_question:") || t.startsWith("follow_up:"));
}

/**
 * Teaching point per D-CM18: key relevance, an untruth, or a `rapport>=x` trigger (after overrides).
 * @param f Effective fact.
 * @returns True for a teaching point.
 */
function isTeaching(f: EffectiveFact): boolean {
  return f.relevance === "key" || f.untruth !== undefined || (f.triggers ?? []).some((t) => t.startsWith("rapport>="));
}

/**
 * Apply a persona's override to a base fact.
 * @param base Base fact.
 * @param persona Persona.
 * @returns Effective fact for that persona.
 */
function effective(base: MvpFact, persona: MvpPersona): EffectiveFact {
  const o = persona.factOverrides?.[base.id];
  return {
    relevance: base.relevance,
    keywords: base.keywords,
    vague: o?.vague ?? base.vague,
    reveal: o?.reveal ?? base.reveal,
    triggers: o?.triggers ?? base.triggers,
    untruth: o?.untruth ?? base.untruth,
  };
}

/**
 * Escape text for use inside a RegExp.
 * @param s Text.
 * @returns Escaped text.
 */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Run the semantic rules on a shape-valid case.
 * @param c Case that passed the Zod shape check.
 * @returns Errors and warnings.
 */
function semanticIssues(c: MvpCaseFile): { errors: CaseIssue[]; warnings: CaseIssue[] } {
  const errors: CaseIssue[] = [];
  const warnings: CaseIssue[] = [];
  /**
   * Add an issue unless an identical one exists (persona-independent findings repeat per persona).
   * @param list Target list.
   * @param issue Issue.
   */
  const add = (list: CaseIssue[], issue: CaseIssue): void => {
    if (!list.some((x) => x.rule === issue.rule && x.path === issue.path && x.message === issue.message)) list.push(issue);
  };
  /**
   * Record an error.
   * @param rule Rule id.
   * @param path Location.
   * @param message Text.
   */
  const err = (rule: string, path: string, message: string): void => add(errors, { rule, path, message });
  /**
   * Record a warning.
   * @param rule Rule id.
   * @param path Location.
   * @param message Text.
   */
  const warn = (rule: string, path: string, message: string): void => add(warnings, { rule, path, message });
  const m = c.medical;

  // R1: ids unique across conditions, facts, exam; ICE per persona; persona ids unique.
  const seen = new Map<string, string>();
  /**
   * Register an id, reporting R1 if seen before.
   * @param id Id.
   * @param path Where it is defined.
   */
  const claim = (id: string, path: string): void => {
    const first = seen.get(id);
    if (first) err("R1", path, `duplicate id "${id}" (first at ${first})`);
    else seen.set(id, path);
  };
  m.conditions.forEach((x, i) => claim(x.id, `medical.conditions[${i}].id`));
  m.facts.forEach((x, i) => claim(x.id, `medical.facts[${i}].id`));
  m.exam.forEach((x, i) => claim(x.id, `medical.exam[${i}].id`));
  const personaIds = new Map<string, number>();
  c.personas.forEach((p, pi) => {
    if (personaIds.has(p.id)) err("R1", `personas[${pi}].id`, `duplicate persona id "${p.id}"`);
    personaIds.set(p.id, pi);
    const ice = new Set<string>();
    p.ice.forEach((x, i) => {
      if (ice.has(x.id)) err("R1", `personas[${pi}].ice[${i}].id`, `duplicate ICE id "${x.id}" in this persona`);
      ice.add(x.id);
    });
  });

  // R2: references resolve.
  const factIds = new Set(m.facts.map((f) => f.id));
  const conditionIds = new Set(m.conditions.map((x) => x.id));
  const examIds = new Set(m.exam.map((x) => x.id));
  /**
   * R2: `exam:` triggers must name an existing exam finding.
   * @param ts Triggers.
   * @param path Path of the list.
   */
  const checkExamTriggers = (ts: readonly Trigger[] | undefined, path: string): void => {
    (ts ?? []).forEach((t, i) => {
      if (t.startsWith("exam:") && !examIds.has(t.slice(5) as `X-${string}`)) err("R2", `${path}[${i}]`, `trigger "${t}" names no exam finding`);
    });
  };
  m.facts.forEach((f, i) => {
    const cond = (f as { condition?: unknown }).condition;
    if (cond !== undefined && !conditionIds.has(cond as `D-${string}`)) err("R2", `medical.facts[${i}].condition`, `"${String(cond)}" is not a condition id`);
    checkExamTriggers(f.triggers, `medical.facts[${i}].triggers`);
    if (f.untruth) checkExamTriggers(untruthTriggers(f.untruth), `medical.facts[${i}].untruth`);
  });
  m.exam.forEach((x, i) => {
    const pf = (x as { painFact?: unknown }).painFact;
    if (pf !== undefined && !factIds.has(pf as `F-${string}`)) err("R2", `medical.exam[${i}].painFact`, `"${String(pf)}" is not a fact id`);
  });
  c.personas.forEach((p, pi) => {
    for (const [key, o] of Object.entries(p.factOverrides ?? {})) {
      const base = `personas[${pi}].factOverrides.${key}`;
      if (!factIds.has(key as `F-${string}`)) err("R2", base, `override key "${key}" is not a fact id`);
      checkExamTriggers(o?.triggers, `${base}.triggers`);
      if (o?.untruth) checkExamTriggers(untruthTriggers(o.untruth), `${base}.untruth`);
    }
    p.ice.forEach((x, i) => checkExamTriggers(x.unlock, `personas[${pi}].ice[${i}].unlock`));
    p.endTriggers.forEach((x, i) => checkExamTriggers([x.if], `personas[${pi}].endTriggers[${i}].if`));
  });

  // R3: exactly one presenting / symptom_only condition.
  const presenting = m.conditions.filter((x) => x.role === "presenting" || x.role === "symptom_only");
  if (presenting.length !== 1) err("R3", "medical.conditions", `exactly one condition with role presenting or symptom_only required, found ${presenting.length}`);

  // R4: vague_then_full needs vague (base fact, and each persona after overrides).
  m.facts.forEach((f, i) => {
    if (f.reveal === "vague_then_full" && !f.vague) err("R4", `medical.facts[${i}].vague`, `${f.id}: vague_then_full needs vague`);
  });
  c.personas.forEach((p, pi) => {
    for (const [key, o] of Object.entries(p.factOverrides ?? {})) {
      const base = m.facts.find((f) => f.id === key);
      if (!base || !o) continue;
      const e = effective(base, p);
      if (e.reveal === "vague_then_full" && !e.vague && (o.reveal !== undefined || o.vague !== undefined)) {
        err("R4", `personas[${pi}].factOverrides.${key}`, `${key}: vague_then_full needs vague (after override)`);
      }
    }
  });

  // R5: personas satisfy medical.constraints. R6: OCEAN T-scores 20-80 (Level 2, if present); units are in the shape check.
  c.personas.forEach((p, pi) => {
    const k = m.constraints;
    if (k?.sex && !k.sex.includes(p.person.sex)) err("R5", `personas[${pi}].person.sex`, `${p.person.sex} not in constraints.sex [${k.sex.join(", ")}]`);
    if (k?.ageRange && (p.person.age < k.ageRange[0] || p.person.age > k.ageRange[1])) {
      err("R5", `personas[${pi}].person.age`, `${p.person.age} outside constraints.ageRange [${k.ageRange.join(", ")}]`);
    }
    const ocean = (p.personality as { ocean?: Record<string, unknown> }).ocean;
    for (const [dim, v] of Object.entries(ocean ?? {})) {
      if (typeof v !== "number" || v < 20 || v > 80) err("R6", `personas[${pi}].personality.ocean.${dim}`, `OCEAN T-score must be a number in 20-80, got ${String(v)}`);
    }
  });

  // R8: teaching points need reveal; if it is not spontaneous / open_question they need a topic trigger. W2/W4 for the rest.
  const baseDone = new Set<string>();
  c.personas.forEach((p) => {
    const policy = p.personality.behaviour.disclosurePolicy;
    m.facts.forEach((f, i) => {
      const e = effective(f, p);
      // Persona-independent findings are reported once; overridden facts are checked and named per persona.
      const overridden = p.factOverrides?.[f.id] !== undefined;
      const where = `medical.facts[${i}]` + (overridden ? ` (persona ${p.id})` : "");
      const who = overridden ? ` [persona ${p.id}]` : "";
      if (!overridden) {
        if (baseDone.has(`${f.id}|${policy}`)) return;
        baseDone.add(`${f.id}|${policy}`);
      }
      const hasTopic = topicTriggers(e.triggers).length > 0;
      if (isTeaching(e)) {
        if (!e.reveal) err("R8-reveal", where, `${f.id}: teaching point (D-CM18) needs reveal${who}`);
        else if (e.reveal !== "spontaneous" && e.reveal !== "open_question" && !hasTopic) {
          err("R8", where, `${f.id}: teaching point with reveal ${e.reveal} needs a specific_question:<t> or follow_up:<t> trigger, else it can never be released${who}`);
        }
        return;
      }
      const reveal = e.reveal ?? (policy === "open" ? "open_question" : "specific_question");
      if (reveal === "open_question" && !hasTopic) warn("W2", where, `${f.id}: open_question fact without topic triggers is reachable only through open questions${who}`);
      else if (reveal !== "spontaneous" && reveal !== "open_question" && !hasTopic) warn("W4", where, `${f.id}: non-teaching fact needing a question has no topic trigger, reachable only via the brain${who}`);
    });
  });

  // R9: body.felt (the student-visible wording on the body figure) is at most BODY_FELT_MAX_CHARS characters
  // (CONTRACTS §1 0.2.7); the region enum is part of the shape check. `body` cannot be overridden per persona, so a
  // persona that rewords `lay` of such a fact would put base wording on the figure that this persona never said.
  m.facts.forEach((f, i) => {
    const felt = f.body?.felt;
    if (felt !== undefined && [...felt].length > BODY_FELT_MAX_CHARS) {
      err("R9", `medical.facts[${i}].body.felt`, `${f.id}: felt has ${[...felt].length} characters, at most ${BODY_FELT_MAX_CHARS} allowed`);
    }
  });
  c.personas.forEach((p, pi) => {
    for (const [key, o] of Object.entries(p.factOverrides ?? {})) {
      if (o?.lay === undefined || !m.facts.some((f) => f.id === key && f.body)) continue;
      err("R9", `personas[${pi}].factOverrides.${key}.lay`, `${key}: a persona may not override lay of a fact that has a body point`);
    }
  });

  // R10: at most one imaging entry per (modality, region), where "no region" is one slot of its own (CONTRACTS §1
  // 0.3.0, D-CM50; per region since 0.3.3, #132): an order is a lookup by modality and region, so a second entry for
  // the same slot could never be shown. The modality and region enums themselves are part of the shape check.
  const seenImaging = new Set<string>();
  (m.diagnostics.imaging ?? []).forEach((img, i) => {
    const slot = `${img.modality}:${img.region ?? ""}`;
    if (seenImaging.has(slot)) {
      const where = img.region ? `${img.modality} of region ${img.region}` : `${img.modality} without a region`;
      err("R10", `medical.diagnostics.imaging[${i}].modality`, `second imaging entry for ${where}, at most one per modality and region`);
    }
    seenImaging.add(slot);
  });

  // R11: order indications (CONTRACTS §1 0.3.3, #132). A region belongs to xray / mri only and is required there
  // (an imaging order is rated per region); no (method, region) twice; a `must` imaging indication needs the case's
  // own entry for that region, because the region-less catch-all is a generic report that would not show the finding.
  const seenIndications = new Set<string>();
  (m.diagnostics.indications ?? []).forEach((ind, i) => {
    const path = `medical.diagnostics.indications[${i}]`;
    const imaging = ind.method === "xray" || ind.method === "mri";
    if (!imaging && ind.region !== undefined) err("R11", `${path}.region`, `${ind.method} has no region, remove it`);
    if (imaging && ind.region === undefined) err("R11", `${path}.region`, `${ind.method} indication needs a region`);
    const key = `${ind.method}:${imaging ? (ind.region ?? "") : ""}`;
    if (seenIndications.has(key)) err("R11", path, `second indication for ${ind.method}${imaging && ind.region ? ` ${ind.region}` : ""}`);
    seenIndications.add(key);
    if (imaging && ind.region !== undefined && ind.level === "must" && !seenImaging.has(`${ind.method}:${ind.region}`)) {
      err("R11", path, `must indication ${ind.method} ${ind.region} has no imaging entry with that region (the region-less entry does not count)`);
    }
    // A `must` order the case cannot answer would be logged as must and shown as "not available".
    if (ind.level === "must" && ((ind.method === "ecg" && !m.diagnostics.ecg) || (ind.method === "labs" && m.diagnostics.labs.length === 0))) {
      err("R11", path, `must indication ${ind.method} has no ${ind.method} result in the case`);
    }
  });

  // R12: an imaging entry's `imageBankId` (CONTRACTS §1 0.3.4, #133) must name an image of the bank with the same
  // modality and region as the entry, so no result can show an image of another body part or method. An entry
  // without a region cannot carry an image: it answers every region. The entry's report / impression must be the bank
  // entry's (written from the image), so no case can show a normal film next to a report of a finding or the reverse.
  (m.diagnostics.imaging ?? []).forEach((img, i) => {
    if (img.imageBankId === undefined) return;
    const path = `medical.diagnostics.imaging[${i}].imageBankId`;
    const bank = imageBankEntry(img.imageBankId);
    if (!bank) {
      err("R12", path, `imageBankId ${img.imageBankId} is not in the image bank`);
    } else if (bank.modality !== img.modality || bank.region !== img.region) {
      err("R12", path, `image ${bank.id} is ${bank.modality} of region ${bank.region}, the entry is ${img.modality} ${img.region ? `of region ${img.region}` : "without a region"}`);
    } else if (img.report !== bank.report || img.impression !== bank.impression) {
      err("R12", path, `report / impression differ from the report written from image ${bank.id} (copy both from the image bank entry, or drop imageBankId)`);
    }
  });

  // R13 (#140): learning objectives. Plain strings take the generated ids obj-<n> (1-based), so a structured id may
  // not reuse one of those. W7: a key fact that no structured objective cites (only when the case has any).
  const objectives = m.scenario.learningObjectives ?? [];
  const objectiveIds = new Set<string>();
  const factById = new Map(m.facts.map((f) => [f.id as string, f]));
  const iceIds = new Set(c.personas.flatMap((p) => p.ice.map((i) => i.id as string)));
  const negatives = new Set(m.pertinentNegatives);
  const cited = new Set<string>();
  objectives.forEach((o, i) => {
    const path = `medical.scenario.learningObjectives[${i}]`;
    const oid = typeof o === "string" ? `obj-${i + 1}` : o.id;
    if (objectiveIds.has(oid)) err("R13", typeof o === "string" ? path : `${path}.id`, `objective id ${oid} is used twice`);
    objectiveIds.add(oid);
    if (typeof o === "string") return;
    const ev: LearningObjective["evidence"] = o.evidence;
    (ev.facts ?? []).forEach((fid, k) => {
      const f = factById.get(fid);
      if (!f) err("R13", `${path}.evidence.facts[${k}]`, `${fid} is not a fact of the case`);
      else if (f.relevance === "red_herring") err("R13", `${path}.evidence.facts[${k}]`, `${fid} is a red herring; an objective must not cite it`);
      cited.add(fid);
    });
    (ev.ice ?? []).forEach((iid, k) => {
      if (!iceIds.has(iid)) err("R13", `${path}.evidence.ice[${k}]`, `${iid} is not an ICE item of any persona`);
    });
    (ev.negatives ?? []).forEach((n, k) => {
      if (!negatives.has(n)) err("R13", `${path}.evidence.negatives[${k}]`, `"${n}" is not an exact pertinentNegatives entry`);
    });
    const count = (ev.facts?.length ?? 0) + (ev.ice?.length ?? 0) + (ev.negatives?.length ?? 0) + (ev.comm?.length ?? 0);
    if (count === 0 && o.kind !== "reasoning") err("R13", `${path}.evidence`, `a ${o.kind} objective needs at least one evidence id`);
  });
  if (objectives.some((o) => typeof o !== "string")) {
    m.facts.forEach((f, i) => {
      if (f.relevance === "key" && !cited.has(f.id)) warn("W7", `medical.facts[${i}]`, `key fact ${f.id} is cited by no learning objective`);
    });
  }

  // W1: persona text mentions a keyword of a non-spontaneous fact (leak risk).
  c.personas.forEach((p, pi) => {
    const texts: [string, string][] = [
      [`personas[${pi}].opener`, p.opener],
      [`personas[${pi}].mood`, p.mood],
      ...(p.innerMonologue ? [[`personas[${pi}].innerMonologue`, p.innerMonologue] as [string, string]] : []),
      ...p.personality.rules.do.map((t, i): [string, string] => [`personas[${pi}].personality.rules.do[${i}]`, t]),
      ...p.personality.rules.never.map((t, i): [string, string] => [`personas[${pi}].personality.rules.never[${i}]`, t]),
      ...(p.personality.rules.examplePhrases ?? []).map((t, i): [string, string] => [`personas[${pi}].personality.rules.examplePhrases[${i}]`, t]),
    ];
    for (const f of m.facts) {
      if (effective(f, p).reveal === "spontaneous") continue;
      for (const kw of f.keywords ?? []) {
        const re = new RegExp(`\\b${escapeRe(kw)}\\b`, "i");
        for (const [path, text] of texts) if (re.test(text)) warn("W1", path, `mentions keyword "${kw}" of non-spontaneous fact ${f.id} (leak risk)`);
      }
    }
  });

  // W3: allowedTags outside EMOTION_TAGS.
  const known: ReadonlySet<string> = new Set(EMOTION_TAGS);
  c.personas.forEach((p, pi) => {
    p.personality.voice.allowedTags.forEach((t, i) => {
      if (!known.has(t)) warn("W3", `personas[${pi}].personality.voice.allowedTags[${i}]`, `"${t}" is not in EMOTION_TAGS`);
    });
  });

  // W5/W6: an untruth that can never be resolved (D-CM19: rapport>=x only gates, never fires alone).
  /**
   * W5/W6: warn about an untruth that can never be resolved.
   * @param u Untruth or undefined.
   * @param path Location.
   */
  const checkUntruth = (u: Untruth | undefined, path: string): void => {
    if (!u) return;
    const ts = untruthTriggers(u);
    if (ts.length === 0) warn("W5", path, "untruth has no resolving trigger, it can never be corrected");
    else if (ts.every((t) => t.startsWith("rapport>="))) warn("W6", path, "untruth is resolved only by rapport>=x triggers, which gate but never fire alone (D-CM19)");
  };
  m.facts.forEach((f, i) => checkUntruth(f.untruth, `medical.facts[${i}].untruth`));
  c.personas.forEach((p, pi) => {
    for (const [key, o] of Object.entries(p.factOverrides ?? {})) checkUntruth(o?.untruth, `personas[${pi}].factOverrides.${key}.untruth`);
  });

  return { errors, warnings };
}

/**
 * Validate a parsed case file: Zod shape first (rule id `shape`), then the semantic rules.
 * Unknown keys (Level-2/3 fields) are kept in `caseFile`. Never throws.
 * @param raw Parsed JSON of a `*.case.json` file.
 * @returns `ok: true` with the parsed case (a fresh copy, not frozen) and warnings, or `ok: false` with errors.
 */
export function validateCase(raw: unknown): ValidateResult {
  const parsed = caseSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i): CaseIssue => ({ rule: "shape", path: dotted(i.path) || "(root)", message: i.message }));
    return { ok: false, errors, warnings: [] };
  }
  const caseFile = parsed.data as unknown as MvpCaseFile;
  const { errors, warnings } = semanticIssues(caseFile);
  return errors.length > 0 ? { ok: false, errors, warnings } : { ok: true, caseFile, warnings };
}
