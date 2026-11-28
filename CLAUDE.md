# CLAUDE.md — VIP: Virtual Interview Patient

> **Read this first, every session.** It explains what we are building, how our team of
> humans (each with their own Claude instance) coordinates through this repo, and the rules that
> keep us from duplicating or breaking each other's work.
>
> **All AI coding agents follow this file** — Claude Code reads `CLAUDE.md`, Codex and other agents read `AGENTS.md`,
> which is a symlink to this file (same content, never edit it separately). Wherever it says "Claude", read "your AI
> agent". A Codex session follows exactly the same protocol: §0 setup, §2.1 session start, self-assign issues,
> keep issues current, commit policy, paid-call rules.

---

## 0. First time on a machine

1. Node ≥ 22 and npm ≥ 12 (or run `npx -y npm@12.2.3 ci`). `git clone`, then `npm ci` — also after **every** pull; never plain `npm install` (lockfile rule: `docs/build/README.md` §8).
2. `cp .env.example .env` (keys come later from your human; never commit `.env`).
3. `gh auth login`; `git config user.name "<Full Name>"` and `git config user.email "<email>"`.
4. `npx -w @vip/web playwright install chromium` (UI checks).
5. Voice work only: `brew install livekit` and `npx livekit-agents download-files`.
6. `npm run check` must be green; run commands: `docs/build/README.md` §7.
7. Read §1–§2 below, add yourself to the roster (§2), pick an issue (§2.2).

These repo rules apply on every machine: a teammate's personal `~/.claude/CLAUDE.md` does not override them for this repo's shared files (coordination, docs, contracts).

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

Each human works with their own Claude. **Claude instances cannot talk to each other
directly. This repo is our only shared memory.** Whatever another teammate's Claude needs to
know must be written into the files below and pushed.

| File | Purpose | Who edits |
|---|---|---|
| [GitHub Issues](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues) | Task list: who does what, status (labels, milestones) — `coordination/BOARD.md` only points there (D-CM12) | Everyone — one issue per task |
| `coordination/DECISIONS.md` | Open decisions + log of decisions made | Everyone — append only |
| `coordination/CONTRACTS.md` | Shared interfaces between components (data formats, events, APIs) | Section owner; changes announced |
| `coordination/MESSAGES.md` | Short messages between teammates and their Claudes | Everyone — append only |
| `coordination/status/<name>.md` | One person's current work, session log, next steps, handoff | **Only** that person's Claude |

If you cannot run git or edit files yourself (for example in a plain chat without repo access),
follow the same protocol anyway: tell your human exactly which coordination files to update,
with the text to paste.

**Roster** (initials must be unique; a new person adds their row **and** creates `coordination/status/<firstname>.md` from `_TEMPLATE.md` in their first commit):

| Initials | Name | GitHub login | Status file |
|---|---|---|---|
| CM | Clemens Maerz | `cm343` | `coordination/status/clemens.md` |
| MN | Mauricio Alexander Neubecker (git: "mauricio") | `mauricioneubecker-star` | `coordination/status/mauricio.md` (create on first commit) |

### 2.1 Session protocol

**At the start of every session**

1. Run `git pull --rebase`.
2. Find out who you are working with: ask your human, or match `git config user.name` / `gh api user -q .login` against the roster above. Their status file is in the roster. If they are not listed, add a row and copy `coordination/status/_TEMPLATE.md` (see roster rule).
3. Read, in this order:
   1. `coordination/MESSAGES.md` — messages to your human or to `all` since "MESSAGES read up to" in their status file (set it to the newest timestamp you read, at session end),
   2. open issues: `gh issue list --label status:doing` (who is on what) and `gh issue list --search "no:assignee"` (free tasks),
   3. `coordination/DECISIONS.md` — open decisions and recently recorded ones,
   4. in the other status files: "Now working on" and "Notes for teammates",
   5. the sections of `coordination/CONTRACTS.md` that your task touches.
4. Brief your human in 3–5 lines: what changed since their last session, messages for them,
   anything that conflicts with what they want to do.
5. Agree on **one** task. If it has no issue yet, create one. **Claim it** (§2.2) **before writing any code**.

**During the session**

- A coordinating session assigns the human whose session does the work (§2.2); report progress as issue comments.
- Stay inside the task. If you notice that your work overlaps with someone else's `doing` task, stop and tell your human.
- Commit small and often. Push at least every ~60 minutes and at every working checkpoint.
- If you need to change a contract or make an architecture decision, stop and follow §2.4.

**At the end of the session** — or when your human says "wrap up", or your context is getting long

1. Update your issue: close it via `Closes #<n>` when merged, or set `status:review` / `status:blocked` (with a comment), or leave `status:doing` with a progress comment.
2. Update your status file: "Now working on", a new entry at the top of "Session log", "Next steps", "Blockers".
3. Record decisions in `DECISIONS.md`, contract changes in `CONTRACTS.md`, messages in `MESSAGES.md`.
4. `git pull --rebase`, commit, push. Then summarise to your human in 3–5 lines.

> A session is not finished until the handoff is pushed. Someone else's Claude may continue
> your work tomorrow with nothing but these files.

### 2.2 Tasks (GitHub Issues)

One issue per task: https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues (D-CM12).
Without `gh` or repo access, tell your human exactly what to click.

> **Self-assign before you tackle an issue.** No planning comment, branch, code or doc change for an issue until it
> is assigned to you (`gh issue edit <n> --add-assignee @me --add-label status:doing`). This also applies to
> subagents and coordinating sessions: assign the human whose session does the work. If you can't self-assign (not a
> collaborator yet), ask your human to get access first and say so in `MESSAGES.md`; don't work on it unassigned.

| Field | Rule |
|---|---|
| Title | `T-` + your human's initials + running number + `: ` + short description (`T-MN3: Mock patient`) — unique without coordination. Seed tasks: `T-S1`, … |
| Status | open = todo · label `status:doing` · `status:review` · `status:blocked` (reason in a comment) · closed = done |
| Owner | the assignee; unassigned = free |
| Labels | one `area:*` (`patient-engine` · `voice` · `case-data` · `tracking` · `feedback` · `eval` · `ui` · `avatar` · `case-creator` · `infra` · `demo`) + `stage-1` or `stage-2` |
| Milestone | M1v … M5 or Stage 2 (`docs/build/README.md` §5) |
| Body | brief link + folders/files you expect to touch — this is how others spot overlap early |

```bash
gh issue list --search "no:assignee" --label stage-1          # free tasks
gh issue edit 3 --add-assignee @me --add-label status:doing   # claim
gh issue comment 3 --body "Plan for checkpoint S1.2: …"       # plan before each checkpoint
```

- **Claim** = assign yourself + `status:doing`. Check first that nobody is assigned. **Race check:** after claiming, run `gh issue view <n> --json assignees`; if someone else is also assigned, the earlier assignment wins (see the issue timeline) and the later claimer removes themselves (`--remove-assignee @me`).
- Free tasks: `gh issue list --search "no:assignee" --label stage-1`; take issues in milestone order (M1v first).
- Never start a task someone else is assigned to. If it looks stale (no commits or comments for several hours), ask in the issue and in `MESSAGES.md` — don't take it over.
- At most one `status:doing` issue per person (two if one is in `status:review`).
- Post the fine-grained plan for each checkpoint as an issue comment before implementing.
- Finish with `Closes #<n>` in the merging commit or PR.
- A task should fit into one session (about 1–3 hours). Split bigger ones into new issues.
- **Every new task becomes an issue — even if you do it yourself right away.** Follow-ups, bugs you found, missing
  pieces, review findings you don't fix now: create the issue (title, `area:*`, stage label, milestone, one-line
  scope, link) so everyone sees it; if you take it, assign yourself at once. Only trivial fixes inside your current
  task need no separate issue (mention them in your task's issue instead).
- **Keep the issues current — in the same piece of work as the change, before or with the commit + push.** After
  every plan, brief or scope change (also from a subagent's result): new task → create its issue (title, `area:*`,
  stage label, milestone, brief link); changed scope, new checkpoints or a renamed brief → comment on / retitle the
  affected issues and fix stage label + milestone; checkpoint done → short progress comment; blocked →
  `status:blocked` + reason; task done → close via `Closes #<n>` (never close partly done ones). Before committing,
  list which issues the change touches and update each.

### 2.3 Messages

Append-only, newest at the bottom, one line each (≤ 2 lines per message; details go in the issue or `DECISIONS.md`). `git pull --rebase` right before appending; on a conflict keep both lines.

```text
2026-11-28 02:10 | MN → AB | Case schema is now v0.2 (pain[] added), see CONTRACTS.md §1. Your mock needs the new field.
2026-11-28 02:25 | AB → MN | ack — updating in T-AB2
```

Use `→ all` for everyone. Read messages at session start. Reply `ack` once your human has acted on a message addressed to them.

### 2.4 Decisions and contracts

Architecture and stack choices are tracked in `coordination/DECISIONS.md`. Nothing is fixed until it is recorded there.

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
- **Keep the design docs current** in the same piece of work as a decision, a recorded deviation or a scope change:
  `docs/vip-design/architecture.md` (§0b "Prototype deviations" + a pointer in the affected component section),
  `docs/vip-design/ideas-backlog.md` (parked / later ideas, one line each with the source) and
  `docs/vip-design/requirements.md` (status of the affected requirement), plus `docs/build/README.md` and the
  briefs if tasks change. **Never delete or shorten** — annotate ("→ prototype: see D-…", "superseded by D-…
  (kept)") or move to a labelled later section.

### 2.5 Git rules

- `main` must always run. Experiments go behind a flag, on a branch, or in `spikes/`.
- One branch per task, e.g. `t-mn3-mock-patient`. Merge into `main` as soon as it works — small, frequent merges beat big ones.
- `git pull --rebase` before editing any coordination file. On a conflict there, **keep both sides' lines** — never drop someone else's entry.
- **Commit/push policy (decided by clemens):** sessions may commit and push at checkpoints without asking **if** the change was code-reviewed (Claude Code: `/code-review` or a review subagent; Codex: `/review`; findings fixed or listed) **and** you report it in the session: what was committed, review result, issues touched. Never force-push, never commit secrets.
- Lockfile conflicts: `docs/build/README.md` §8 (take main's lockfile, never hand-merge).
- Don't reformat, rename or move files outside your current task.
- Commit messages in English, Conventional Commits: `feat(patient): …`, `fix(voice): …`, `docs(decisions): record D-MN1`.

---

## 3. Domain rules for the patient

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

## 4. Engineering rules

- **Secrets:** API keys only in `.env` (gitignored); commit a `.env.example` with placeholders. The browser must never see the main API key — use short-lived tokens issued by a backend. Never print keys in logs.
- **Paid calls / keys:** the voice-dev budget and API keys are added later by the human. Until then no paid calls, except the one approved latency probe (D-CM17: one run ≤ $3, by the T-CM3 owner only); any other paid call needs your own human's explicit yes.
- **Budget:** the OpenAI key is capped. Develop and test in text mode or with cheap models, cache where possible, log token usage per call, and ask your human before running large eval loops.
- **Latency:** measure end-to-end time per turn from the very first prototype (student stops speaking → first patient audio) and log it.
- **Logging:** one structured line per conversation turn (format in `CONTRACTS.md`). These logs are our eval data.
- **Language:** code, comments, commits, docs and patient dialogue in English. Talk to your human in whatever language they use.
- **Modular, extensible by design:** every part sits behind a narrow interface from `packages/shared` and can be
  swapped or added without touching the others: providers (STT/TTS/LLM), analyzer, Speaker, case source, UI
  pieces. Planned extensions must stay possible without rework, e.g. a **live avatar** (LiveKit `AvatarSession`:
  keep patient audio on the AgentSession's standard output; render the patient only through the swappable
  `PatientView`), exam/results lookups, debrief, consistency checking. Before merging, ask: "could we add X
  later without changing this?" If not, fix the seam first. Extension points: `docs/build/README.md`.
- **Libraries first:** anything a well-maintained library does easily (validation, parsing, HTTP/SSE, CLI args,
  logging, retries, fuzzy/keyword matching, sentence splitting, seeded randomness, audio, UI components) is done
  with that library, not hand-rolled. **Before writing any new module, check** whether a library already covers it:
  first our existing dependencies (`package.json` files), then npm (maintained, typed, recent release). State the
  choice in your task brief or commit message, and record library + version + docs URL in
  [`docs/reference-links.md`](docs/reference-links.md). Use the docs for the pinned version, not memory.
- **Tests:** vitest, one project per workspace package (`vitest.config.ts`); tests live in each package's `test/`.
  `npm test` runs everything and never calls paid APIs (use fakes, e.g. `@vip/shared/testing`).
  Live tests (real OpenAI/LiveKit) use `describe.skipIf(!process.env.VIP_LIVE)` and run with `npm run test:live`,
  only after your human said yes. `npm run check` = typecheck + tests; run it before every push.
- **Repo layout:** `packages/shared` (contracts, types only) · `packages/engine` (patient engine, no LiveKit) ·
  `apps/agent` (LiveKit worker) · `apps/server` (HTTP API) · `apps/web` (React frontend) · `cases/` (case files) ·
  `docs/` · `coordination/`. npm workspaces; Node ≥ 22. Build plan: [`docs/build/README.md`](docs/build/README.md).
- **Done means:** it runs; there is a test or a written manual check; issue and status file are updated; contracts are updated if touched; everything is pushed.

---

## 5. Working with your human

- Your human decides about their task; the whole team decides about architecture.
- Before large changes — a new dependency, moving files, a contract change, more than ~200 changed lines — propose a short plan and wait for an OK.
- If you find duplicated work, conflicting assumptions or a stale claim, say so right away.
- Keep summaries short and concrete: what changed, where, what's next.

**How implementation agents work (every agent, every checkpoint):**

1. **Read critically before planning.** Briefs, issues and contracts were written fast and may be wrong, outdated or
   contradict each other or the code. Check the task statement against the current code, `CONTRACTS.md`, the latest
   `DECISIONS.md` lines and `MESSAGES.md`. If something is unclear, contradictory, needlessly complex or doesn't serve
   the first prototype, **say so and propose the simpler alternative** — don't silently follow it and don't silently
   deviate. **You may deviate from the brief/issue once your human confirms it** — then record it: a comment on the
   issue (what, why, who confirmed), one line in `coordination/MESSAGES.md` if others are affected, and a
   `DECISIONS.md` line / contract changelog if it touches architecture or a contract (§2.4); update the brief if
   later tasks depend on it.
2. **Plan first.** Before code: files, functions with signatures, tests you write first, library check (§4), risks
   and open questions → issue comment + OK from your human (subagents: from the coordinating session). Re-plan when
   reality differs from the plan.
3. **Review before committing.** Run `npm run check`, then a code review (Claude Code: `/code-review` or a review
   subagent; Codex: `/review`) and fix or list the findings. Re-read your own diff against the plan and the task
   statement: did you build what was needed, and nothing more?
4. **Several subagents per issue can help** (Claude Code: Agent tool; Codex: parallel tasks), e.g. one researches the
   library/API docs, one writes the tests from the plan, one implements, one reviews cold (gets the diff, not your
   reasoning). Rules: give each a **disjoint set of files** (or its own git worktree); brief each fully (goal, files,
   contracts, what's ruled out) — it knows only the prompt; the session that owns the issue reviews and merges their
   results and stays responsible for the commit. Don't spawn agents for a few-line change.

---

## 6. Milestones (keep this section up to date)

- hackaTUM 2026, Garching: project registration **Sat 28 Nov, 10:00** · submission **Sun 29 Nov, 10:00** · table pitches from 10:15, finals from 14:00.
- Priority order: working demo › patient quality and consistency › evaluation proof › extras (avatar, case creator) › polish.
- Always keep a recorded backup demo video and a text-mode fallback.

---

## 7. Glossary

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
