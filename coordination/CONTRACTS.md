# Contracts

Shared interfaces between components (`CLAUDE.md` §2.4). Every section has a **version**, a
**status** (`DRAFT` = proposal, `AGREED` = others may rely on it) and an **owner**.

To change a section: edit it, bump the version, list breaking changes under "Changelog",
and post `→ all` in `MESSAGES.md`.

---

## §1 Case schema

- **Version:** 0.2 · **Status:** DRAFT · **Owner:** CM (clemens)
- **Types (normative):** [`docs/vip-design/case-schema.v0.2.ts`](../docs/vip-design/case-schema.v0.2.ts) · **Example:** [`docs/vip-design/examples/angina-001.case.json`](../docs/vip-design/examples/angina-001.case.json) (type-checks)
- Format: JSON files, camelCase keys. Runtime validation library: OD-7 (recommendation: Zod, since the backend is TypeScript, D-CM1).
- Background and rationale: [`docs/vip-design/requirements.md`](../docs/vip-design/requirements.md), [`ideas-backlog.md`](../docs/vip-design/ideas-backlog.md), [`research-results.md`](../docs/vip-design/research-results.md).

**Structure.** One case file = shared medical truth + one or more personas, so a second persona (T-S5) doesn't copy the medical part.

```text
CaseFile
├── caseId, schemaVersion "0.2", review "unreviewed" | "reviewed"
├── medical                      [director]  shared by all personas
│   ├── scenario                 setting, task, doorNote, chiefComplaint, learningObjectives, specialty
│   ├── constraints              which personas fit (sex, ageRange)
│   ├── conditions[]             presenting / comorbidity / red_herring / symptom_only / hidden_primary
│   ├── facts[]                  truth, lay, vague, reveal, triggers, keywords, untruth, socrates, bannedTerms
│   ├── pertinentNegatives[]     symptoms the patient explicitly doesn't have
│   ├── exam[]                   region × manoeuvre → finding, reaction, painFact
│   ├── diagnostics              labs, ecg (PTB-XL), imaging (image bank)
│   └── differential[], referencePathRef     [system] debrief only
└── personas[]                   [speaker]
    ├── person                   name, age, sex, biography, tangentTopics, improvisationScope
    ├── personality              behaviour, rules (do/never/examplePhrases), voice (incl. allowedTags), turnTaking, ocean
    ├── opener, mood, innerMonologue, deflections
    ├── ice[]                    idea (= lay theory), concern, expectation, each with reveal/unlock
    ├── factOverrides            persona-specific lay/vague/reveal/untruth for a shared fact
    └── endTriggers[], never[]
```

**Levels.** Each block is typed `Mvp*` → `*` → `Full*`. `MvpCaseFile` is what the Sunday demo needs; `CaseFile` adds Big Five, turn-taking, pain details, imaging, differential; `FullCaseFile` (later) adds provenance, difficulty, bias test, multi-visit.

**Disclosure.** `reveal` uses the team vocabulary `spontaneous · open_question · specific_question · vague_then_full · rapport` (GMA speaking motivation 1 · 2 · 2 · 3 · 4). `triggers` refine it with typed expressions: `open_question`, `empathy_statement`, `summary`, `asks_medication_list`, `points_out_discrepancy`, `specific_question:<topic>`, `follow_up:<topic>`, `rapport>=<0..1>`, `exam:<X-id>`. Topics are a fixed list (`QuestionTopic` in the types).

**Untruths (scripted, intended).** `lie` {stated, caughtWhen, onCaught} · `honest_error` {stated, clarifiedWhen} · `contradiction` {statements, resolvedWhen}. Checker and debrief label them as intended, not as bugs.

**What the role-play model gets.** Never the case file. The Director builds a `SpeakerContext` per turn (persona, behaviour, rules, mood, released facts as wording only, released ICE, rapport). Truth, diagnosis, differential and unreleased facts are not in that type, so they can't leak.

**General rules live in the Speaker prompt template, not in each case:** lay language, short answers, closed world for medical content ("Not that I've noticed"), may improvise only non-medical details and keep them consistent, never the clinician role, never say it's an AI, no dialect or accent markers.

**Validation rules (any implementation must enforce):**
1. IDs unique across conditions, facts, ice, exam; prefixes `D-`, `F-`, `I-`, `X-`, `P-`.
2. `fact.condition`, `exam.painFact` and `factOverrides` keys point to existing IDs.
3. Exactly one condition with role `presenting` or `symptom_only`.
4. `reveal = "vague_then_full"` requires `vague`.
5. Each persona satisfies `medical.constraints` (sex, age range).
6. OCEAN T-scores 20–80; units 0–1.
7. Claude-drafted cases have `review: "unreviewed"`.

**Breaking changes from 0.1:** snake_case → camelCase · `id` → `caseId` · `door_note` → `medical.scenario.doorNote` · `patient` + `persona` → `personas[]` (`person`, `personality`) · `opening_line` → `persona.opener` · `facts[].importance` → `relevance` · `facts[].trigger` (free text) → `triggers` (typed) · `unknown_policy` → Speaker prompt template · `learning_objectives` → `medical.scenario.learningObjectives`. Kept: `review`, `truth`, `lay`, `vague`, `reveal` values, `keywords`, `pertinentNegatives`.

**Changelog:** 0.1 — first draft. 0.2 — medical/persona split, levels, typed triggers, scripted untruths, ICE, exam, diagnostics, SpeakerContext, validation rules (CM, T-S3).

---

## §2 Patient provider interface

- **Version:** 0.1 · **Status:** DRAFT · **Owner:** —
- Purpose: the UI talks to *any* patient implementation (keyword mock, text LLM, realtime voice) the same way.

| Direction | Name | Payload |
|---|---|---|
| call | `start(caseId)` | — |
| call | `sendText(text)` | student text (text mode, eval, fallback) |
| call | `interrupt()` / `stop()` | — |
| event | `student_transcript` | final text of what the student said |
| event | `patient_text_delta` | partial patient text (for subtitles, live keyword matching) |
| event | `patient_turn_end` | full patient text of the turn |
| event | `speech_started` / `speech_stopped` | student voice activity (interruptions, latency) |
| event | `error` | message |

**Changelog:** 0.1 — first draft.

---

## §3 Turn log line

- **Version:** 0.1 · **Status:** DRAFT · **Owner:** —
- One JSON object per conversation turn, one file per session (JSON Lines).

```json
{"session": "s_042", "case": "angina-downplayer", "provider": "mock", "version": "v1", "turn": 7,
 "student": "Do you smoke?", "patient": "Now and then.", "revealed": ["smoking:vague"],
 "latency_ms": 740, "tokens": {"in": 1830, "out": 96}, "events": []}
```

**Changelog:** 0.1 — first draft.

---

## §4 HTTP API

- **Status:** not defined yet — depends on OD-4.
