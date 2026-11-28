# Contracts

Shared interfaces between components (`CLAUDE.md` §2.4). Every section has a **version**, a
**status** (`DRAFT` = proposal, `AGREED` = others may rely on it) and an **owner**.

To change a section: edit it, bump the version, list breaking changes under "Changelog",
and post `→ all` in `MESSAGES.md`.

---

## §1 Case schema

- **Version:** 0.1 · **Status:** DRAFT · **Owner:** —
- Format (JSON vs. YAML, validation) depends on OD-7. Field names below are a starting point.

```json
{
  "id": "angina-downplayer",
  "review": "unreviewed",
  "door_note": "58-year-old man, chest discomfort. Take a focused history. 8 minutes.",
  "patient": { "name": "Frank Miller", "age": 58, "occupation": "truck driver at a depot", "lives_with": "wife" },
  "persona": {
    "traits": ["downplays everything", "dry humour"],
    "speech": "short sentences, deflects with jokes, never uses medical terms",
    "baseline_mood": "calm, slightly annoyed to be here"
  },
  "opening_line": "Honestly, it's probably nothing. My wife made me come.",
  "facts": [
    {
      "id": "smoking",
      "category": "risk.smoking",
      "importance": "high",
      "truth": "20 cigarettes/day for 30 years",
      "reveal": "vague_then_full",
      "trigger": "full answer only if asked how much or how long",
      "vague": "Now and then.",
      "lay": "Twenty a day, for thirty years.",
      "keywords": ["smoke", "cigarette", "tobacco"]
    }
  ],
  "pertinent_negatives": ["no fever", "no cough", "no leg swelling"],
  "unknown_policy": "Anything not listed: answer like a layperson ('Not that I've noticed'). Never invent new symptoms.",
  "learning_objectives": ["pain history", "cardiovascular risk factors", "medication adherence"]
}
```

| Field | Meaning |
|---|---|
| `review` | `unreviewed` until our medical teammate approves the case |
| `facts[].reveal` | `spontaneous` · `open_question` · `specific_question` · `vague_then_full` · `rapport` |
| `facts[].truth` | Clinical truth — never spoken as is |
| `facts[].lay` / `vague` | What the patient actually says |
| `facts[].category` | Grouping for tracker, feedback and eval |
| `facts[].keywords` | For mock patients and fast keyword matching |
| `pertinent_negatives` | Symptoms the patient explicitly does not have |

Possible extensions once OD-6 is decided: `appearance` (avatar, voice), `pain[]` (body region, intensity, radiation, gesture), `difficulty`.

**Changelog:** 0.1 — first draft.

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
