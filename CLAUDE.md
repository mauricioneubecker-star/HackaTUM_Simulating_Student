# CLAUDE.md — VIP: Virtual Interview Patient

> **Read this first, every session.** It explains what we are building, how our team of
> four humans and four Claude instances coordinates through this repo, and the rules that
> keep us from duplicating or breaking each other's work.

---

## 1. The project (fixed)

We are building **VIP – Virtual Interview Patient** for the Avelios challenge at hackaTUM 2026:
a virtual patient that medical students can **talk to** to practise history taking
(the structured doctor–patient interview, German: *Anamnese*).

**The patient must**

- have a believable medical background story (symptoms, past illnesses, medication, life story),
- have a distinct personality, with emotion in the voice,
- speak and understand **English**,
- hold a flowing conversation and **reveal facts only when the student asks the right question**, in lay language,
- stay consistent: no invented symptoms, no contradictions, even 15 minutes into the conversation.

**Judging:** naturalness (fast responses, stays in character) · medical consistency ·
personality (two patients with the same disease feel different) · a demo that works
(live at our table or recorded). Avelios wants *"a working patient, not a polished deck"*.

- **Nice to have:** structured patient-history extraction, feedback for the student,
  a case creator for teachers, an avatar / facial expressions.
- **Not needed:** login or user management, polished UI, coverage of every specialty, business plan.

Background (challenge details, research on existing tools, candidate technologies):
[`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md).

---

## 2. How we coordinate — the important part

Four humans each work with their own Claude. **Claude instances cannot talk to each other
directly. This repo is our only shared memory.** Whatever another teammate's Claude needs to
know must be written into the files below and pushed.

| File | Purpose | Who edits |
|---|---|---|
| `coordination/BOARD.md` | Task list: who does what, status | Everyone — one line per task |
| `coordination/DECISIONS.md` | Open decisions + log of decisions made | Everyone — append only |
| `coordination/CONTRACTS.md` | Shared interfaces between components (data formats, events, APIs) | Section owner; changes announced |
| `coordination/MESSAGES.md` | Short messages between teammates and their Claudes | Everyone — append only |
| `coordination/status/<name>.md` | One person's current work, session log, next steps, handoff | **Only** that person's Claude |

If you cannot run git or edit files yourself (for example in a plain chat without repo access),
follow the same protocol anyway: tell your human exactly which coordination files to update,
with the text to paste.

### 2.1 Session protocol

**At the start of every session**

1. Run `git pull --rebase`.
2. Find out who you are working with: `git config user.name`. Their status file is
   `coordination/status/<firstname>.md` (lowercase). If it does not exist, copy
   `coordination/status/_TEMPLATE.md`, and pick 2-letter initials that no other status file uses.
3. Read, in this order:
   1. `coordination/MESSAGES.md` — messages to your human or to `all` since their last session,
   2. `coordination/BOARD.md` — what is `doing`, and by whom,
   3. `coordination/DECISIONS.md` — open decisions and recently recorded ones,
   4. in the other status files: "Now working on" and "Notes for teammates",
   5. the sections of `coordination/CONTRACTS.md` that your task touches.
4. Brief your human in 3–5 lines: what changed since their last session, messages for them,
   anything that conflicts with what they want to do.
5. Agree on **one** task. If it is not on the board, add it. **Claim it** (§2.2), then commit
   and push the claim **before writing any code**.

**During the session**

- Stay inside the task. If you notice that your work overlaps with someone else's `doing` task, stop and tell your human.
- Commit small and often. Push at least every ~60 minutes and at every working checkpoint.
- If you need to change a contract or make an architecture decision, stop and follow §2.4.

**At the end of the session** — or when your human says "wrap up", or your context is getting long

1. Update your task line on the board (`done`, `review`, `blocked`, or still `doing` with a short note).
2. Update your status file: "Now working on", a new entry at the top of "Session log", "Next steps", "Blockers".
3. Record decisions in `DECISIONS.md`, contract changes in `CONTRACTS.md`, messages in `MESSAGES.md`.
4. `git pull --rebase`, commit, push. Then summarise to your human in 3–5 lines.

> A session is not finished until the handoff is pushed. Someone else's Claude may continue
> your work tomorrow with nothing but these files.

### 2.2 The board

One task per line, so git can merge parallel edits:

```text
T-MN3 | doing | @mauricio 2026-11-28 01:30 | Mock patient that answers from case-file keywords | area:patient-engine | files: spikes/mock-patient/
```

| Field | Rule |
|---|---|
| ID | `T-` + your human's initials + running number (`T-MN3`) — unique without coordination. Seed tasks: `T-S1`, `T-S2`, … |
| Status | `todo` · `doing` · `blocked` · `review` · `done` |
| Owner | `@firstname` + claim time, or `—` if free |
| Area | `patient-engine` · `voice` · `case-data` · `tracking` · `feedback` · `eval` · `ui` · `avatar` · `case-creator` · `infra` · `demo` |
| files | Folders/files you expect to touch — this is how others spot overlap early |

- Never start a task someone else has in `doing`. If it looks stale (no commits for several hours), ask in `MESSAGES.md` — don't take it over.
- At most one `doing` task per person (two if one is waiting in `review`).
- Only edit your own lines — except adding new `todo` tasks.
- A task should fit into one session (about 1–3 hours). Split bigger ones.

### 2.3 Messages

Append-only, newest at the bottom, one line each:

```text
2026-11-28 02:10 | MN → AB | Case schema is now v0.2 (pain[] added), see CONTRACTS.md §1. Your mock needs the new field.
2026-11-28 02:25 | AB → MN | ack — updating in T-AB2
```

Use `→ all` for everyone. Read messages at session start. Reply `ack` once your human has acted on a message addressed to them.

### 2.4 Decisions and contracts

**The architecture is not decided yet** (§3). Nothing is fixed until it is recorded.

- A **decision** is anything others will have to live with: frameworks, languages, repo layout,
  the voice pipeline, data formats, how disclosure works, new major dependencies.
- To propose one: add or extend an entry under *Open decisions* in `DECISIONS.md` (options,
  trade-offs, recommendation) and post `→ all` in `MESSAGES.md`.
  **Humans decide, not Claude.** Once decided, move it to the *Decision log* with date,
  decision, reason and who decided.
- A **contract** is an interface between components (case schema, provider events, HTTP
  endpoints, log format). Contracts live in `CONTRACTS.md` with a version, a status and an owner.
  To change one: update the section, bump the version, describe breaking changes, post `→ all`.
  Never silently change a contract that other code relies on.
- Prefer reversible choices. Agree on the contract first, then build behind it — that is what
  lets four people work in parallel.

### 2.5 Git rules

- `main` must always run. Experiments go behind a flag, on a branch, or in `spikes/`.
- One branch per task, e.g. `t-mn3-mock-patient`. Merge into `main` as soon as it works — small, frequent merges beat big ones.
- `git pull --rebase` before editing any coordination file. On a conflict there, **keep both sides' lines** — never drop someone else's entry.
- Don't reformat, rename or move files outside your current task.
- Commit messages in English, Conventional Commits: `feat(patient): …`, `fix(voice): …`, `chore(board): claim T-MN3`, `docs(decisions): record D-MN1`.

---

## 3. Architecture — open

No stack is fixed. The **logical components** below exist whatever we choose. Use these names
in tasks, folders and contracts so that we all talk about the same things.

| Component | Responsibility |
|---|---|
| **Case** | Single source of truth for one patient: facts, when and how each fact may be revealed, persona, pertinent negatives |
| **Patient engine** | Turns a case into patient behaviour: prompt building, disclosure logic, staying in role |
| **Voice I/O** | Speech in and out, turn-taking, interruptions, latency |
| **Tracker** | Detects which facts were revealed and how the student asked |
| **Feedback** | Report for the student after the conversation |
| **Eval** | Automated proof that the patient behaves correctly: simulated students, metrics |
| **UI** | Web app: case selection, conversation screen, transcript, optional avatar, report |
| **Case creator** | Tool for teachers to build new cases quickly |

**Candidates we have looked at — not decisions** (details in `docs/PROJECT_BRIEF.md` and the
open decisions in `coordination/DECISIONS.md`): OpenAI Realtime API (speech-to-speech over WebRTC;
Avelios provides a capped OpenAI key), a cascaded speech-to-text → LLM → text-to-speech pipeline,
a Python (FastAPI) or Node backend, a React web frontend, a 3D avatar with Three.js / TalkingHead.

**Until a decision is recorded**

- Don't introduce a framework or create top-level folders on your own — propose it (§2.4).
- Small, isolated spikes are welcome: put them in `spikes/<topic>/`, and write the result into your status file and the related open decision.
- Build against interfaces. Example: a `PatientProvider` interface lets a keyword-based mock, a text LLM and a realtime voice model be swapped without touching the UI. This also lets us build before every API key is available.

---

## 4. Domain rules for the patient

These hold whatever the architecture. Write tests and eval checks against them.

**The patient …**

- speaks lay language ("my chest feels tight", never "angina") in short answers (1–3 sentences),
- reveals facts only when asked; some first vaguely ("Now and then.") and fully on follow-up ("Twenty a day, for thirty years."),
- never invents symptoms — anything not in the case gets a lay answer like "Not that I've noticed",
- never contradicts earlier answers,
- never takes the clinician's role (no diagnosing, no questions about the student's symptoms, no treatment advice) and never says it is an AI,
- may be impatient, worried, dismissive or chatty if the persona says so — it is not always polite,
- copes with interruptions, pauses, thinking aloud and topic changes.

**Disclosure levels** used in our examples (to be refined in `CONTRACTS.md`):
`spontaneous` · `open_question` · `specific_question` · `vague_then_full` · `rapport` (only once trust is built).

**Known failure modes of existing AI patients** (from our research): volunteering too much,
contradictions, slipping into the doctor role, medical jargon, being too polite and cooperative,
stopping on pauses or background noise — and evaluation based only on user surveys.
Our edge is to measure these and reduce them.

**Medical content:** cases are written or reviewed by our teammate with medical background.
Claude may draft cases but must mark them `"review": "unreviewed"`. Never use real patient data.
This is a training tool, not medical advice.

---

## 5. Engineering rules

- **Secrets:** API keys only in `.env` (gitignored); commit a `.env.example` with placeholders. The browser must never see the main API key — use short-lived tokens issued by a backend. Never print keys in logs.
- **Budget:** the OpenAI key is capped. Develop and test in text mode or with cheap models, cache where possible, log token usage per call, and ask your human before running large eval loops.
- **Latency:** measure end-to-end time per turn from the very first prototype (student stops speaking → first patient audio) and log it.
- **Logging:** one structured line per conversation turn (format in `CONTRACTS.md`). These logs are our eval data.
- **Language:** code, comments, commits, docs and patient dialogue in English. Talk to your human in whatever language they use.
- **Done means:** it runs; there is a test or a written manual check; board and status file are updated; contracts are updated if touched; everything is pushed.

---

## 6. Working with your human

- Your human decides about their task; the whole team decides about architecture.
- Before large changes — a new dependency, moving files, a contract change, more than ~200 changed lines — propose a short plan and wait for an OK.
- If you find duplicated work, conflicting assumptions or a stale claim, say so right away.
- Keep summaries short and concrete: what changed, where, what's next.

---

## 7. Milestones (keep this section up to date)

- hackaTUM 2026, Garching: project registration **Sat 28 Nov, 10:00** · submission **Sun 29 Nov, 10:00** · table pitches from 10:15, finals from 14:00.
- Priority order: working demo › patient quality and consistency › evaluation proof › extras (avatar, case creator) › polish.
- Always keep a recorded backup demo video and a text-mode fallback.

---

## 8. Glossary

| Term | Meaning |
|---|---|
| History taking / Anamnese | The doctor's structured interview about symptoms and background |
| SP | Standardized or simulated patient — a trained actor playing a patient |
| OSCE | Practical exam with timed stations, often with SPs |
| Case | One patient scenario: facts + persona + disclosure rules |
| Fact | One piece of medical or personal information the patient knows |
| Pertinent negatives | Symptoms the patient explicitly does *not* have |
| Leak | A fact revealed without an appropriate question |
| Door note | Short task card the student sees before the encounter |
| Persona | Personality, speech style and emotional baseline of the patient |
