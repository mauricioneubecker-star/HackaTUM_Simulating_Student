# Case file: data structure proposal

> **Current version: v0.3 (essentials)**: TypeScript types in `schema/case-file.ts` (camelCase), example `cases/angina-001.json`. The JSON Schema and the Python validator were deleted on 2026-11-28; there is currently **no runtime validation** of case files (see review notes).
> Reduced on 2026-11-28 to what the current architecture needs for the conversation, exam and debrief. **Removed for now:** provenance, review/audit and sign-off, sampling trace, attribution, difficulty, bias test, multi-visit (`visits`), extra demographics (gender identity, education, region, deprivation, migration background, household), attitudes, companion, condition codes and onset, fact sensitivity and guideline sources, exam notes and media, sounds, ECG source/label, imaging findings, speech rate, backchannel probability, confusion, language level, information seeking, gain, symptom amplification.
> **Moved:** general conversation rules (medical closed world, improvisation, no jargon, no dialect, never ask the doctor about symptoms) now live in the Speaker prompt template, not in each case. `inner_world` merged into `situation`.
> The full v0.2 (described below) is kept in `schema/archive/` for when those features come back.
>
> **TypeScript view:** `schema/case-file.ts` describes the same data as a three-level type hierarchy: `MvpCase` (Sunday demo) → `Case` (current JSON, v0.3) → `FullCase` (v0.2 content, reorganised into the v0.3 layout). Each nested block follows the same pattern (`MvpFact` → `Fact` → `FullFact`). The JSON Schema stays the runtime validator; the example case type-checks as `Case` and `MvpCase`.

## v0.2 (full proposal, for reference)

2026-11-28 · proposal, not yet frozen. Replaces the sketch in `architecture.md` §3.1 once accepted.

The case file is the **full picture of one patient**: demographics, personality, medical truth and how the patient talks. It is the single source of truth for everything the conversational layer (Director, Speaker, voice, exam) needs. It's built on the **GMA Rollenskript-Template v3.4** (C-16; Peters et al. 2026, CC BY 4.0), adapted for an AI patient.

---

## 1. Consolidated feature list

Everything discussed so far that belongs to *one patient*. Source = requirement ID or research report.

| # | Feature | Source |
|---|---|---|
| **Scenario** | | |
| 1 | Setting (GP / ED / hospital), specialty, training level | C-1, C-14a |
| 2 | Task: history taking or breaking bad news; learning objectives | C1, GMA ch. 1 |
| 3 | Difficulty on three axes (diagnostic, communicative, information depth), 0–3 each | C-8, research 02 |
| 4 | Bias-test flag (atypical presentation in an unexpected group), revealed only in the debrief | H4 |
| 5 | Visit number, first vs. follow-up contact | B7, GMA ch. 4 |
| **Person** | | |
| 6 | Demographics: age, biological sex (for rules), gender identity, marital status, household, education, occupation, migration background, region, deprivation | C-3, Nemotron (research 12), Q-C7 |
| 7 | Biography: name, family, job details, hobbies, daily life | GMA ch. 2–3 |
| 8 | Tangent topic pool (unrelated things the patient talks about) | A4, A5 |
| 9 | Topics where improvising is allowed (non-medical) | A7 |
| 10 | Appearance (only for the phase-2 avatar) | E1 |
| **Personality and behaviour** | | |
| 11 | Big Five (OCEAN) T-scores, preset name, exaggeration factor | C-15, research 10 |
| 12 | Derived behaviour: communication style, verbosity, tangent rate, disclosure policy, starting rapport, symptom amplification ↔ minimisation, emotional baseline, recall, confusion, information-seeking style | research 02, 10 |
| 13 | Language level and health literacy; lay theory of illness | GMA, research 02 |
| 14 | Behaviour rules as text, with example phrases and "never do" rules (for the Speaker) | research 10, 02 |
| 15 | Turn-taking: talkativeness (backchannels), assertiveness (talks over), hesitancy, speech rate | A3, research 06 |
| 16 | Voice: TTS voice (chosen neutrally), allowed emotion tags | A1, H3, research 06, 07 |
| **Inner world** | | |
| 17 | Ideas, concerns, expectations, each hidden or volunteered, with unlock conditions | research 02, MedConceal |
| 18 | Hidden concerns and secrets (speaking motivation 4) | GMA, research 01 |
| 19 | Inner monologue (mood primer for the Speaker) | GMA ch. 8 |
| 20 | Attitudes to critical topics (admission, drugs, vaccination…) and how they may change | GMA |
| **Situation** | | |
| 21 | Presenting complaint (reason for visit, coded) | C-14a, research 09 |
| 22 | Opening line in lay language | GMA ch. 6.2 |
| 23 | Current physical and psychological state, with trend | GMA ch. 4 |
| 24 | Companion present (e.g. the wife) | backlog |
| **Medical truth** | | |
| 25 | Conditions: presenting, comorbidities, red herring (role, code, onset, known to patient) | B8, B9 (to confirm) |
| 26 | Facts as atomic truths: symptoms (pain as SOCRATES), past history, medication, allergies, family history, social history (smoking, alcohol, drugs, exposures, travel, sexual history, stress, sleep) | B6, Q-A4 |
| 27 | Per fact: lay phrasings, banned jargon, guideline source quote | C-5, research 04 |
| 28 | Per fact: speaking motivation 1–4, reveal conditions, sensitivity | GMA, research 01/02 |
| 29 | Per fact: untruth (lie / honest error / contradiction) with its trigger | A6, A6a (to confirm), Q-A2 |
| 30 | Relevance: key / background / red herring | B9, D1 |
| **Examination and diagnostics** | | |
| 31 | Exam table: region × manoeuvre → finding, patient reaction (healthy vs. pathological), pain link | B4, B5, GMA ch. 7 |
| 32 | Labs (value, unit, reference range; no race-based ranges) | B1, research 07 |
| 33 | ECG (PTB-XL record), imaging (image-bank entry and report), sounds | B2, B3, research 04, 08 |
| **Course over time** | | |
| 34 | Visit snapshots (what changes per visit), transitions depending on the student's actions | B7, Q-B4 |
| **Conversation rules** | | |
| 35 | Closed world for medical content ("not in the file = normal, don't know, no") | A7, GMA |
| 36 | End-of-scene triggers with exit line; deflection lines | GMA ch. 6.4 |
| 37 | Anti-caricature rule (no dialect or accent markers); never ask the doctor about symptoms | H3/Q-H3, research 06 |
| **Evaluation and provenance (never shown to the patient model)** | | |
| 38 | Reference diagnostic path and differential diagnoses (pointer) | D1, D4 |
| 39 | Sampling trace, generator and reviewer models, guideline sources, audit result, human sign-off | C-14a, F4, Q-C3 |
| 40 | Bias metadata: which demographic–disease link was used and why (mechanism) | R25, H1 |
| 41 | Attribution (GMA, Nemotron, PTB-XL, images) | C-16, licences |

**Not in the case file (runtime state, lives in the Director and the event log):** revealed facts, current rapport and emotion, lie status (stated / caught), improvised details invented during the talk (A7), topics covered, turn count. Improvised details are copied into the next visit's runtime state so they stay fixed.

## 2. Design principles

1. **Everything medical is a fact.** Symptoms, medications, social history and so on all share the same structure, so one mechanism handles disclosure, lies and checking.
2. **Visibility per block.** Each top-level block is tagged with who may read it:
   - `speaker`: always in the Speaker's (cached) prompt: persona, behaviour, voice, inner world without secrets, rules.
   - `director`: the Director reads it; the Speaker only gets what the Director releases this turn: facts, ICE, exam, diagnostics, visits.
   - `system`: never sent to any patient model: reference path, provenance, sampling, audit, bias metadata.
3. **Stable IDs** (`F-…`, `D-…`, `X-…`) so the event log, checker and feedback can refer to them.
4. **Lay language next to the truth.** Each fact carries both the medical truth and how this patient would say it.
5. **Rules and statistics set numbers; the LLM writes text.** Numeric fields (labs, ages, doses) come from the rule skeleton; text fields from the generator.

## 3. Structure (top level)

```text
case
├── meta            [system]   ids, version, provenance, sampling trace, audit, attribution
├── scenario        [system]   setting, specialty, level, task, objectives, difficulty, bias test
├── person          [speaker]  demographics, biography, tangent topics, improvisation scope
├── personality     [speaker]  OCEAN, preset, derived behaviour, behaviour rules, turn-taking, voice
├── inner_world     [speaker*] lay theory, inner monologue, attitudes   (*secrets live in facts/ice)
├── situation       [speaker]  presenting complaint, opener, state + trend, companion
├── conditions      [director] presenting / comorbidity / red herring
├── facts           [director] atomic medical truths with disclosure, lay phrasings, untruths, sources
├── ice             [director] ideas, concerns, expectations with unlock conditions
├── exam            [director] region × manoeuvre → finding + reaction
├── diagnostics     [director] labs, ECG, imaging, sounds
├── visits          [director] snapshots and transitions
├── conversation_rules [speaker] closed world, improvisation, end triggers, deflections, never-do
└── evaluation      [system]   reference path ref, differential, bias metadata
```

## 4. Example (stable angina, abbreviated)

```jsonc
{
  "meta": {
    "case_id": "angina-001", "schema_version": "0.2", "language": "en",
    "provenance": {
      "generator": "frontier-llm@2026-11", "reviewer": "medgemma-27b",           // F4
      "guidelines": [{"id": "G-NVL-KHK", "title": "NVL Chronic CHD", "section": "3"}],
      "persona_source": "Nemotron-Personas-Germany row 482113 (CC BY 4.0)",
      "stats_sources": ["NAMCS 2019 (US, proxy GP)"]
    },
    "sampling_trace": {"seed": 42, "setting": "GP", "presenting": "chest pain on exertion",
                       "layers": ["L1 encounter", "L1b SES x1.08 renorm", "L2 cardiology", "L3 rules ok", "L4 boost x1.0"]},
    "audit": {"passed": true, "issues": [], "human_signoff": {"by": "…", "date": "…"}},
    "attribution": ["GMA role-script template v3.4 (Peters et al. 2026, CC BY 4.0)"]
  },

  "scenario": {
    "setting": "GP", "specialty": "cardiology", "level": "clinical-year-1",
    "task": "history_taking", "visit": 1, "first_contact": true,
    "learning_objectives": ["explore chest pain with SOCRATES", "elicit cardiovascular risk factors", "uncover alcohol use"],
    "difficulty": {"diagnostic": 1, "communicative": 2, "information_depth": 2},
    "bias_test": {"on": false}
  },

  "person": {
    "name": "Thomas Berger", "age": 58, "sex": "male", "gender_identity": "man",
    "marital_status": "married", "household": "couple, adult daughter moved out",
    "education": "vocational training", "occupation": "warehouse supervisor",
    "migration_background": "none", "region": "Bavaria", "deprivation_quintile": 3,
    "biography": "Married 30 years to Petra; daughter Lisa getting married in May; likes FC Bayern and his allotment garden.",
    "tangent_topics": ["daughter's wedding plans", "FC Bayern", "allotment garden", "colleague retiring"],
    "improvisation_scope": ["pets", "hobbies", "small talk", "names of non-medical people and places"],   // A7
    "appearance": null                                                                                    // E1 phase 2
  },

  "personality": {
    "ocean": {"O": 42, "C": 38, "E": 61, "A": 55, "N": 33},       // T-scores, sampled N(50,10), independent of demographics (H3)
    "preset": "stoic_minimiser", "gain": 1.5,                       // research 10
    "behaviour": {
      "style": "stoic_minimiser", "verbosity": "average", "tangent_rate": 0.25,
      "disclosure_policy": "minimising", "rapport_start": 0.4,
      "symptom_amplification": -0.6,                               // −1 minimises … +1 amplifies
      "emotional_baseline": "calm", "recall": "low", "confusion": "normal",
      "language_level": "mid", "health_literacy": "low", "information_seeking": "blunter"
    },
    "behaviour_rules": {
      "do": ["play symptoms down at first ('probably nothing')", "joke to deflect when worried", "answer briefly unless asked open questions"],
      "example_phrases": ["Ah, it's probably nothing, really.", "My wife made me come, to be honest."],
      "never": ["use medical terms", "volunteer the alcohol amount", "ask the doctor about symptoms"]
    },
    "turn_taking": {"talkativeness": 0.5, "assertiveness": 0.3, "hesitancy": 0.4, "speech_rate": "normal", "backchannel_prob": 0.3},
    "voice": {"tts_voice_id": "…", "allowed_tags": ["sighs", "hesitates", "laughs"]}
  },

  "inner_world": {
    "lay_theory": "Probably muscles from lifting boxes at work.",
    "inner_monologue": "I can't be ill now, not before Lisa's wedding. Dad had his heart attack at 60.",
    "attitudes": [{"topic": "hospital admission", "stance": "reluctant", "can_change_if": "doctor explains risk calmly"}]
  },

  "situation": {
    "presenting_complaint": {"label": "chest tightness on exertion", "code": "RFV chest pain", "source": "NAMCS 2019"},
    "opener": "Honestly, it's probably nothing. My chest's been feeling tight since Tuesday.",
    "state": {"physical": "well at rest", "psychological": "downplaying, slightly worried", "trend": "worse over weeks"},
    "companion": null
  },

  "conditions": [                                                    // B8, B9 (to confirm)
    {"id": "D-1", "code": "I20.8", "label": "stable angina", "role": "presenting", "onset": "3 months", "known_to_patient": false},
    {"id": "D-2", "code": "I10", "label": "hypertension", "role": "comorbidity", "known_to_patient": true},
    {"id": "D-3", "code": "G44.2", "label": "tension headache", "role": "red_herring", "known_to_patient": false}
  ],

  "facts": [
    {
      "id": "F-pain-character", "condition": "D-1", "category": "symptom", "relevance": "key",
      "truth": "retrosternal pressure",
      "socrates": {"site": "centre of chest", "onset": "on exertion", "character": "pressure",
                   "radiation": "left arm", "associations": ["shortness of breath"], "timing": "5–10 min",
                   "exacerbating": "stairs, cold air", "relieving": "rest", "severity": 5},
      "lay_phrasings": ["like a tight band round my chest", "a weight sitting on me"],
      "banned_terms": ["angina", "retrosternal", "dyspnoea"],
      "speaking_motivation": 2,                                      // 1 spontaneous · 2 on request · 3 minimal · 4 secret (GMA)
      "reveal_when": ["specific_question:pain_character"], "sensitivity": "low",
      "source": {"guideline": "G-NVL-KHK", "section": "3.1", "quote": "…"}
    },
    {
      "id": "F-alcohol", "category": "social.alcohol", "relevance": "risk_factor",
      "truth": {"amount": "1 bottle of wine", "frequency": "most evenings"},
      "speaking_motivation": 4, "reveal_when": ["specific_question:alcohol"], "sensitivity": "high",
      "untruth": {"kind": "lie", "stated": "just a glass at the weekend",
                  "caught_when": ["follow_up:quantity", "rapport>=0.7"], "on_caught": "embarrassed admission"}   // Q-A2: per case
    },
    {
      "id": "F-med-bp", "condition": "D-2", "category": "medication", "relevance": "background",
      "truth": {"name": "ramipril", "dose": "5 mg", "schedule": "once daily", "adherence": "often forgets"},
      "speaking_motivation": 2, "reveal_when": ["specific_question:medication"],
      "untruth": {"kind": "honest_error", "stated": "a small white pill for the blood pressure, can't remember the name",
                  "cause": "low recall", "clarified_when": ["asks_medication_list", "asks_packaging"]}
    },
    {
      "id": "F-onset", "condition": "D-1", "category": "symptom.timeline", "relevance": "key",
      "truth": "started about 3 months ago, worse since Tuesday",
      "untruth": {"kind": "contradiction", "statements": ["since Tuesday", "a few months, I suppose"],
                  "release": "second time onset comes up", "resolved_when": ["student_points_out_discrepancy"]}
    },
    {"id": "F-smoking", "category": "social.smoking", "relevance": "risk_factor",
     "truth": {"status": "current", "amount": "20/day", "years": 30},
     "lay_phrasings": ["now and then"], "speaking_motivation": 3, "reveal_when": ["specific_question:smoking"]},
    {"id": "F-family-mi", "category": "family_history", "relevance": "risk_factor",
     "truth": "father: heart attack at 60", "speaking_motivation": 2, "reveal_when": ["specific_question:family_history"]},
    {"id": "F-allergy", "category": "allergy", "relevance": "background", "truth": "none known",
     "speaking_motivation": 2, "reveal_when": ["specific_question:allergies"]},
    {"id": "F-headache", "condition": "D-3", "category": "symptom", "relevance": "red_herring",
     "truth": "dull band-like headache after long shifts", "speaking_motivation": 1,
     "lay_phrasings": ["and my head's been pounding after work too"]}
  ],

  "ice": [
    {"id": "I-idea", "type": "idea", "text": "it's a pulled muscle", "speaking_motivation": 1},
    {"id": "I-concern", "type": "concern", "text": "scared it's like Dad's heart attack", "speaking_motivation": 4,
     "unlock": ["empathy_statement", "open_question:feelings"]},
    {"id": "I-expect", "type": "expectation", "text": "wants something for the pain, no hospital", "speaking_motivation": 3}
  ],

  "exam": [
    {"id": "X-chest-ausc", "region": "chest", "manoeuvre": "auscultate", "finding": "normal heart sounds", "reaction": "none", "media": null},
    {"id": "X-chest-palp", "region": "chest", "manoeuvre": "palpate", "finding": "no tenderness", "reaction": "none",
     "note": "pain not reproducible (argues against musculoskeletal)"},
    {"id": "X-bp", "region": "arm", "manoeuvre": "blood_pressure", "finding": "158/94 mmHg", "reaction": "none"}
  ],

  "diagnostics": {
    "labs": [{"panel": "basic", "items": [
      {"name": "troponin hs", "value": 4, "unit": "ng/L", "ref": "<14"},
      {"name": "LDL", "value": 4.2, "unit": "mmol/L", "ref": "<3.0"}]}],     // no race-based ranges (research 07)
    "ecg": {"source": "PTB-XL", "record": "…", "label": "NORM", "report": "sinus rhythm, no ischaemic changes at rest"},
    "imaging": [],                                                            // image-bank entries (research 08)
    "sounds": []
  },

  "visits": [
    {"n": 1, "overrides": {}},
    {"n": 2, "after_days": 28,
     "transitions": [
       {"if": "ordered:stress_test", "then": {"diagnostics.add": "stress test positive", "situation.state.trend": "stable"}},
       {"if": "no_follow_up", "then": {"facts.F-pain-character.socrates.timing": "15 min, also at rest"}}
     ]}
  ],

  "conversation_rules": {
    "medical_closed_world": "If a medical detail is not in the facts: say it's normal, you don't know, or no.",   // A7, GMA
    "improvisation": "Non-medical details may be invented within person.improvisation_scope; keep them consistent.",
    "deflections": ["I don't really know, doctor.", "Nothing I've noticed."],
    "end_triggers": [{"if": "student_summarises_plan", "exit_line": "Thanks, doctor. I'll tell Petra."}],
    "never": ["dialect or accent spelling", "medical jargon", "asking the doctor about symptoms", "stating the diagnosis"]
  },

  "evaluation": {
    "reference_path_ref": "refpath-angina-001",                               // §3.4 architecture
    "differential": [{"dx": "acute coronary syndrome", "must_consider": true}, {"dx": "GERD", "must_consider": false}],
    "bias_metadata": {"links_used": [{"link": "age/sex → angina", "mechanism": "age physiology, sex-linked risk", "source": "…"}]}
  }
}
```

## 5. Who reads what

| Consumer | Reads |
|---|---|
| **Speaker** (cached block) | `person`, `personality` (behaviour, rules, voice, not raw OCEAN), `inner_world`, `situation`, `conversation_rules` |
| **Speaker** (per turn, from the Director) | only released facts (truth or `stated` value + lay phrasings), released ICE, current emotion and rapport, deflection targets |
| **Director** | everything except `meta` and `evaluation` |
| **Voice / turn-taking** | `personality.turn_taking`, `personality.voice` |
| **Exam / results server** | `exam`, `diagnostics`, `visits` |
| **Checker** | `facts` (incl. untruths), `conditions`, `conversation_rules` |
| **Feedback** | `evaluation`, `facts` (relevance, untruths), `ice`, `scenario.learning_objectives` |
| **Bias audit / test suite** | `meta`, `person`, `personality`, `evaluation.bias_metadata` |

## 6. Open points

- **To confirm** (still open from earlier): three kinds of untruth (A6a), comorbidities (B8), red herrings (B9), medical/non-medical boundary (Q-A4). The structure already supports them.
- **Disease library (proposed K18):** if accepted, `conditions` and parts of `facts`, `exam` and `diagnostics` would be instantiated from library entries, and the case file would keep a `library_ref`.
- **Reference path:** separate file (as now) or embedded in `evaluation`?
- ~~**Validation format**~~ → **decided: JSON files typed by TypeScript interfaces** (JSON Schema deleted). Earlier note: the structure was defined in a **JSON Schema** (language-neutral, also usable as the structured-output schema for the generator LLM) and every generated case is validated against it in the reviewer (K4) with a standard validator library.
- **Size:** the GMA template warns against over-long scripts. Keep the Speaker's cached block short (≈ 1–2k tokens).
