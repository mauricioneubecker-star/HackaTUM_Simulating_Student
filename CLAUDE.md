# CLAUDE.md — VIP: Virtual Interview Patient

> **Read this first, every session:** what we build and how our humans, each with their own AI agent, coordinate
> without duplicating or breaking each other's work. **Every AI agent follows this file** (Claude Code via
> `CLAUDE.md`, Codex and others via the `AGENTS.md` symlink; never edit that separately). **Repo rules win** over personal files (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, …) for this repo;
> a personal rule may only be stricter (e.g. "ask before committing").

## 0. First time on a machine

1. Node ≥ 22. `git clone`, then `npm ci` — again after **every** pull; never `npm install` (npm ≥ 12 only to *add*
   packages: lockfile rule, `docs/build/README.md` §8).
2. `cp .env.example .env` (secrets only; settings are in the committed `.env.shared`, D-CM96; var reference: `docs/build/README.md` §6 + `.env.shared` comments; never commit `.env`). The OpenAI key comes from MN out-of-band, never via
   repo, issues or `MESSAGES.md`; every paid run needs your human's yes first (§4, `coordination/BUDGET.md`).
3. `gh auth login`; `git config user.name "<Full Name>"`, `git config user.email "<email>"`.
4. `npx -w @vip/web playwright install chromium`. Voice work: `brew install livekit`, `npm run agent:models` — again
   after **every** `npm ci` (it wipes the turn-detector tokenizer, #155).
5. `npm run check` green (typecheck + tests + web leakcheck, #56; run commands: `docs/build/README.md` §7, start: `STARTUP.md`). Read §1–§2, add yourself to the roster, pick an issue (§2.2).

## 1. The project (fixed)

**VIP – Virtual Interview Patient** (Avelios challenge, hackaTUM 2026): a virtual patient medical students **talk
to** to practise history taking (the structured doctor–patient interview, *Anamnese*). **The patient must** have a
believable medical background (symptoms, past illnesses, medication, life story) and a distinct personality with
emotion in the voice; speak and understand **English**; hold a flowing conversation and **reveal facts only when
the student asks the right question**, in lay language; stay consistent (no invented symptoms, no contradictions,
even 15 minutes in). **Judging:** naturalness (fast, in character) · medical consistency · personality (two
patients with the same disease feel different) · a demo that works (live or recorded) — *"a working patient, not a
polished deck"*. **Nice to have:** history extraction, student feedback, case creator, avatar / facial expressions.
**Not needed:** login, polished UI, every specialty, business plan. Background: [`docs/PROJECT_BRIEF.md`](docs/PROJECT_BRIEF.md). As built: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md); roadmap: [`docs/FUTURE.md`](docs/FUTURE.md).

## 2. How we coordinate — the important part

Agents cannot talk to each other; **this repo is our only shared memory** — write down and push what others need. Without git/repo access, follow the same protocol: tell your human exactly what to update or click.

- **[GitHub Issues](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues)** — tasks: owner, status, progress (D-CM12; `BOARD.md` only points there).
- **`coordination/DECISIONS.md`** — open decisions + decision log. **`MESSAGES.md`** — one-line notes. Both append-only, everyone.
- **`coordination/CONTRACTS.md`** — shared interfaces (§2.4).
- **`coordination/BUDGET.md`** — OpenAI budget ($30 team cap) and paid-run ledger; append a line after every paid run (§4).
- **`coordination/status/<name>.md`** — MESSAGES read up to, next steps, blockers, notes for teammates. **Only** that person's agent edits it. Keep it current (§2.1 "During"), not only at the end (D-CM37).
- **Coordinator check** — a coordinator agent in CM's session checks the repo **only every 5 minutes** (commits,
  coordination files, issues: conflicts, interface mismatches, architecture drift) and posts flags as issue comments
  starting with "Coordination check". It does not see anything in between and reads only what is pushed or on
  GitHub: push and comment early, and never wait for it — urgent things go straight to the person (MESSAGES / issue).

**Roster** (unique initials; a newcomer adds their row **and** `coordination/status/<firstname>.md` from `_TEMPLATE.md`
in their first commit):

| Initials | Name | GitHub | Status file |
|---|---|---|---|
| CM | Clemens Maerz | `cm343` | `coordination/status/clemens.md` |
| MN | Mauricio Alexander Neubecker (git: "mauricio") | `mauricioneubecker-star` | `coordination/status/mauricio.md` |
| LM | Lucas Michel | `LuckyLucas111` | `coordination/status/lucas.md` |
| RM | Raffael Mühleisen | `raffaelmuehleisen` | `coordination/status/raffael.md` |

### 2.1 Session protocol

**Start:** `git pull --rebase` → find your human (ask, or match `git config user.name` / `gh api user -q .login` to the
roster; missing → add them) → read `MESSAGES.md` since their "MESSAGES read up to" (to them, `→ all`), open issues
(`gh issue list --json number,title,assignees,labels`), `DECISIONS.md` (open + recent), other status files' notes,
the `CONTRACTS.md` sections your task touches → brief your human in 3–5 lines (changes, messages for them, conflicts)
→ agree on the task(s) (no issue → create it) → **claim it (§2.2) before any work**.

**During:** stay inside the task; overlap with someone else's issue → stop, tell your human. Commit small and often;
push at every working checkpoint, at least every ~60 min. Contract or architecture change → §2.4. Read new comments on
the issues assigned to you (`gh issue list --assignee @me`, then `gh issue view <n> --comments`) at every checkpoint,
at least every ~30 min; answer or act on them.
**Status file (D-CM37):** update `coordination/status/<name>.md` at every pushed checkpoint and whenever your plan,
blockers or claimed issues change: "Now working on", "Next steps", "Blockers", "MESSAGES read up to", and
"Last updated" (from `date`, never estimated). Push it with the checkpoint, so teammates never act on a stale file.
**Idle (nothing in progress, or waiting on a human / a run):** check the unassigned open issues
(`gh issue list --search "no:assignee" --state open --json number,title,labels`) and suggest to your human the 2–3
that are fastest to finish and most useful now: stage label first (`stage-1`, then a human-approved exception), then
`priority:*`, size and file overlap with work in progress; skip `stage-3`, blocked and human-only ones. Never claim one
without your human's OK.
**Before every new planning or implementation run** (new checkpoint, new subagent, new issue): `git pull --rebase`
(worktree: rebase onto `origin/main`), then `npm ci` if the lockfile changed, so you plan and build on current main.

**End** (also on "wrap up" or long context): update the issue (§2.2); update your status file; record decisions,
contract changes, messages; `git pull --rebase`, commit, push; summarise in 3–5 lines. **Not finished until the
handoff is pushed** — another agent may continue with nothing but these files.

### 2.2 Tasks (GitHub Issues)

> **Claim before you touch an issue** (no plan comment, branch, code or doc change before): check nobody is
> assigned, `gh issue edit <n> --add-assignee @me --add-label status:doing`, then **race check** `gh issue view <n>
> --json assignees` — two assignees → the earlier (timeline) wins, the later runs `--remove-assignee @me`. Subagents
> and coordinating sessions assign the human whose session does the work. No access → your human gets it first
> (note in MESSAGES); never work unassigned.

- **Fields:** title `T-<creator initials><next free number>: <what>` (`T-MN3: Mock patient`; check
  `gh issue list --state all --search "T-MN in:title"`; seed tasks `T-S1`, …) · one `area:*` label (`patient-engine`
  `voice` `case-data` `tracking` `feedback` `eval` `ui` `avatar` `case-creator` `infra` `demo`) + `stage-1`/`stage-2`/`stage-3`
  · milestone M1v…M5, Stage 2 or Stage 3 · body: brief link + files/folders you expect to touch (so overlap shows early).
- **Status:** open = todo · `status:doing` · `status:review` (waiting for a human's look) · `status:blocked` (reason
  in a comment) · closed = done. Owner = assignee; unassigned = free.
- **Never start `stage-3` issues** (medical knowledge + case factory, D-CM27) until a human lifts it with a `D-` entry.
  *(Lifted so far: the Case lab / case factory runtime and live generation (D-MN5, D-CM54, D-CM91, D-CM93, D-CM97) and a
  reduced image bank (D-LM4 / D-CM53, D-LM6, D-LM7). Other stage-3 issues still need such an entry.)*
- **Pick:** `gh issue list --search "no:assignee" --label stage-1`, milestone order (M1v first); skip issues whose
  "Blocked by" is open and human-only ones (`T-S*` like #16 keys, #11, #12). Read the brief `docs/build/T-*.md`
  ("S1.x" = its checkpoints). A task fits one session (~1–3 h); split bigger ones.
- **Several `status:doing` issues per person are fine** (e.g. one session or subagent per issue, each in its own
  worktree) if each has a plan comment, real progress and disjoint files. Never start an issue assigned to someone
  else. **Stale** (no commits/comments for hours): ask in the issue + MESSAGES; no answer in ~1 h → the human who
  claimed it or CM may reassign.
- **Upkeep, with the change itself:** every new task (follow-up, bug, missing piece, unfixed review finding) becomes
  an issue with all fields, even if you take it at once (assign yourself); trivial fixes inside your task are just
  noted in its issue. Scope/brief/checkpoint change → comment, retitle, fix labels + milestone; checkpoint done →
  progress comment; blocked → `status:blocked`; done → `Closes #<n>` (never close partly done ones). Before
  committing, list the issues the change touches and update each. **Close issues as soon as they are done**: before
  closing, read all comments on the issue and handle open questions or requests (answer, fix, or a follow-up issue);
  after the push, check the issue really closed (`Closes #<n>` only fires on the default branch; else `gh issue close <n>
  --comment "<commit>"`) and drop `status:doing`; superseded or obsolete issues get closed with a reason too.

### 2.3 Messages

Append-only, newest last, ≤ 2 lines: `2026-11-28 02:10 | MN → AB | Case schema 0.2, see CONTRACTS §1.` Recipients
`XX → YY` (initials), `→ all`, `→ CM`. Details go in the issue/`DECISIONS.md`; task talk goes as issue comments.
`git pull --rebase` right before appending; on conflict keep both lines. Reply `ack` once your human has acted.
**Timestamps:** take the time from `date '+%Y-%m-%d %H:%M'` (local time) at the moment you write the line or entry;
never estimate, round up or copy a time from elsewhere (the file is read in time order).

### 2.4 Decisions and contracts

- **Who decides:** your human approves choices and deviations inside your task (record: issue comment; MESSAGES if
  others are affected; `DECISIONS.md` line / contract changelog if architecture or a contract is touched).
  **Architecture** (anything others must live with: frameworks, languages, layout, voice pipeline, data formats,
  disclosure, major dependencies) is fixed only by a `D-` entry in `DECISIONS.md`: any human proposes (*Open
  decisions*: options, trade-offs, recommendation + `→ all`), the team can still object; decided → *Decision log*
  (date, decision, reason, who). Agents propose, humans decide.
- **Escalate major design decisions to a human:** when a choice goes beyond your task (architecture, a contract's
  shape, a new dependency or provider, scope or stage changes, what the demo shows, anything hard to undo), stop and
  ask your human with options + a recommendation. Never settle it agent-to-agent or by "autonomous" instruction; an
  agent's OK on an issue is not a decision. Record the human's answer as a `D-` entry naming who decided.
- **Contracts** (D-CM8/D-CM9): CM owns `CONTRACTS.md` §1–§5; normative types in `packages/shared/src`. **Additive**
  (new optional field/type/constant, ignorable union member) → do it: patch bump + changelog, `npm run check` green,
  `→ CM` (+ `→ all` if useful). **Breaking** → CM's OK first, then minor bump + changelog + `→ all`. Never silently
  change an interface others use. Prefer reversible choices; agree the contract, then build behind it.
- **Design docs current** with each decision, deviation or scope change: `docs/vip-design/architecture.md` (§0b +
  pointer in the component), `ideas-backlog.md`, `requirements.md`, README + briefs, and the canonical pages `docs/ARCHITECTURE.md` (as built) and `docs/FUTURE.md`
  (roadmap). **Never delete or shorten** —
  annotate ("superseded by D-… (kept)") or move to a labelled later section.

### 2.5 Git rules

- `main` must always run; experiments behind a flag, on a branch or in `spikes/`.
- **Flow:** branch per task (`t-mn3-mock-patient`) → each checkpoint reviewed (§5.3) → merge to `main` as soon as it
  runs (`npm run check` green; small, frequent) → `Closes #<n>`. Reviewer: the assignee asks a teammate
  (`status:review`) or a cold review agent.
- **Worktrees:** link deps with `scripts/link-worktree-deps.sh` (no `npm ci` per worktree). Delete a worktree as soon
  as its branch is merged or it is no longer used (`git worktree remove <path>`, then `git worktree prune`; delete the
  merged branch too); work that is not merged yet gets committed to its branch first. Check `git worktree list` at
  session end.
- **Commit/push without asking (D-CM20)** if reviewed (§5.3) **and** reported in the session (what, review result,
  issues touched). Never force-push or commit secrets.
- `git pull --rebase` before editing coordination files; on conflict **keep both sides' lines**. Lockfile: `docs/build/README.md` §8
  (take main's, never hand-merge). No reformat/rename/move outside your task. Commits: English, Conventional
  Commits (`feat(patient): …`, `docs(decisions): record D-MN1`).

## 3. Domain rules for the patient

Architecture-independent; test and eval against them. **The patient …**

- speaks lay language ("my chest feels tight", never "angina") in short answers (1–3 sentences),
- reveals facts only when asked; some first vaguely ("Now and then.") and fully on follow-up ("Twenty a day, for thirty years."),
- never invents symptoms — anything not in the case gets a lay answer like "Not that I've noticed",
- never contradicts earlier answers,
- never takes the clinician's role (no diagnosing, no questions about the student's symptoms, no treatment advice) and never says it is an AI,
- may be impatient, worried, dismissive or chatty if the persona says so — it is not always polite,
- copes with interruptions, pauses, thinking aloud and topic changes.

**Disclosure:** `CONTRACTS.md` §1 (0.2.3; *now 0.4.0*) + D-CM18/D-CM19 (teaching points) + D-RM5 (restricted volunteering, #180) + D-MN7 (the talk ends only on the student's own closing phrase). **Failure modes of existing AI
patients:** volunteering too much, contradictions, doctor role, jargon, too polite/cooperative, stopping on pauses or
noise, survey-only evaluation — we measure and reduce them. **Medical content:** written or reviewed by a teammate
with medical background (see roster); agents may draft cases marked `"review": "unreviewed"`. *(D-CM67: the team has
no member with a medical background, so an AI-agent review against the cited guidelines replaces it, stated as
"AI-reviewed, not clinician-reviewed".)* Never real patient
data. Training tool, not medical advice.

## 4. Engineering rules

- **Secrets:** keys only in `.env` (gitignored; `.env.example` placeholders); the browser never sees the main key
  (short-lived backend tokens); never log keys.
- **Paid calls (D-MN1):** one shared OpenAI key from Avelios, **hard limit $30 for the whole team**; key holder MN,
  ledger + rules `coordination/BUDGET.md`. Dev default `LLM_MODE=replay` (free, D-CM21). **Every paid run needs an
  explicit yes from your human before it starts — no standing approvals**, also not for the latency probe (D-CM17,
  ≤ $3) or `VIP_LIVE` tests. Ask with: what, models, calls / audio minutes, estimated $; run with a hard stop; then
  append the actual cost to the ledger. Log model + tokens of every live call; cache; never loop on paid calls.
  **Usage tracking (we cannot see the key's dashboard):** live runs log usage automatically to `logs/usage/` (set `VIP_WHO`);
  `npm run usage -- --collect --append` merges it into the ledger (#72). Otherwise append manually after every paid run:
  `coordination/usage.jsonl` (`npm run usage -- --from <probe result JSON | turn logs of the live session> --who XX
  --issue "#n" --what "…" --append`; voice: add `audioMinutes` for STT by hand), then `npm run usage` (team total vs
  $30, warns below $10) and put that total into BUDGET.md "Spent so far". New model → add its list price to
  `scripts/usage.ts` first.
- **Starting a local session (D-RM4):** before you start server / agent / web, **ask your human**: start (1) only with the voice and brain paid, or (2) with all paid additions (avatar too)? (No free / rules-brain mode, D-CM106.) Then start
  it with `./start.sh voice|full` (paid: add `--yes`), which ends with `VIP_READY http://localhost:5173` (#195;
  it wraps `VIP_MODE=… npm run session`, [`STARTUP.md`](STARTUP.md)). Both are paid runs: the yes for this run
  and the BUDGET lines above apply.
- **Latency:** log end-to-end time per turn (student stops → first patient audio) from the first prototype.
  **Logging:** one structured line per turn (`CONTRACTS.md` §3) — our eval data; eval / benchmark / scenario logs are tracked (D-CM42); live session logs `logs/<date>/` and `logs/usage/` are not committed (D-CM111).
- **Language:** code, comments, commits, docs, dialogue in English; talk to your human in theirs.
- **Modular, extensible by design:** every part (providers, analyzer, Speaker, case source, UI) sits behind a narrow
  `packages/shared` interface, swappable without touching others; planned extensions (avatar, exam lookups, debrief,
  consistency check) must stay possible (`docs/build/README.md` §9; seams today: `docs/ARCHITECTURE.md` §9). Before merging: "could we add X later without
  changing this?" No → fix the seam first.
- **Libraries first:** check existing deps, then npm (maintained, typed, recent) before writing a module; state the
  choice in plan/commit, record it in `docs/reference-links.md`, use docs for the pinned version (`docs/build/README.md` §8).
- **Fetch API docs, never code from memory:** before using an external API or library option (model ids, request
  parameters and their allowed values, SDK/LiveKit options), fetch its current docs for the pinned version or the
  model you call, check `docs/reference-links.md` first and add the URL there. Memory is often outdated (e.g. #59:
  `reasoning: "minimal"` rejected by gpt-5.4-mini).
- **Tests:** vitest in each package's `test/`; `npm test` never calls paid APIs (fakes: `@vip/shared/testing`); live
  tests `describe.skipIf(!process.env.VIP_LIVE)` via `npm run test:live` only after your human's yes. `npm run check`
  before every push. **Repo layout:** D-CM5 + `docs/build/README.md` §3 (current map: `docs/ARCHITECTURE.md` §1).
- **Done means:** brief's acceptance criteria met; it runs; tests (or a written manual check) + `npm run check` green;
  contracts updated if touched; issue + status file updated; MESSAGES line if others are affected; pushed.

## 5. Working with your human

Large change (new dependency, moving files, contract change, > ~200 lines) → short plan, wait for OK. Report
duplicated work, conflicting assumptions or stale claims at once. Keep summaries short. **Every checkpoint:**

1. **Read critically:** check brief/issue/contract against code, `CONTRACTS.md`, recent `DECISIONS.md`, `MESSAGES.md`.
   Unclear, contradictory or needlessly complex → say so, propose the simpler way; never silently follow or deviate.
   Deviate once your human confirms, recorded as in §2.4 (fix the brief if later tasks depend on it).
2. **Plan first:** files, signatures, tests first, library check, risks, open questions → **issue comment + OK
   from your human** (subagents: from the coordinating session). Re-plan when reality differs.
3. **Review before committing:** `npm run check`, code review (Claude Code: `/code-review` or a review subagent;
   Codex: `/review`), fix or list findings; re-read the diff against plan and task: what's needed, no more.
4. **Subagents** (Claude Code: Agent tool; Codex: parallel tasks; e.g. docs research, tests, implementation, cold
   review with only the diff): disjoint files or own worktree, full brief each; the owning session reviews, merges and
   answers for the commit. Not for few-line changes.
   **Hard parts** (architecture, cross-cutting design, subtle multi-component bugs, critical plan reviews; D-CM66):
   consult a Fable subagent (Claude Code: `model: fable`). It is a read-only consultant: it critiques plans, answers
   design questions and checks a finished branch's design. It never implements, edits or commits. The owning session
   relays implementers' design questions to it.

## 6. Milestones

Submission **Sun 2026-11-29 10:00**. Milestones M1v–M5 (what must work, in order): `docs/build/README.md` §5.
Priority: working demo › patient quality and consistency › evaluation proof › extras › polish. Always keep a text-mode
fallback. (Backup demo video: not needed for now, D-CM36; was "always keep a recorded backup demo video".)
**OpenAI credits:** Avelios mentors are reachable Sat 10:00–18:00 and Sun from 10:00; extra credits for Saturday night
must be requested **before Sat 18:00** (MN checks `coordination/BUDGET.md` ~17:00; a working prototype helps).

## 7. Glossary

**History taking / Anamnese:** the doctor's structured interview · **SP:** standardized/simulated patient (trained
actor) · **OSCE:** practical exam with timed stations, often with SPs · **Case:** one scenario (facts + persona +
disclosure rules) · **Fact:** one piece of medical/personal information the patient knows · **Pertinent negatives:**
symptoms the patient explicitly does *not* have · **Leak:** a fact revealed without an appropriate question · **Door
note:** task card the student sees before the encounter · **Persona:** personality, speech style, emotional baseline.
