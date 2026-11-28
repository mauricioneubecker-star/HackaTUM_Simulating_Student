# T-CM6 — Demo runbook + integration

> Self-contained brief. Read first: `CLAUDE.md` (§6 milestones: ~~always keep a backup video and~~ a text fallback; backup video not needed for now, D-CM36),
> [`docs/build/README.md`](README.md) (§2–§4, §5 milestones, §6 env vars, §7 commands, §8 lockfile rule),
> `packages/shared/src/{encounter,protocol,turnlog}.ts`, `coordination/CONTRACTS.md` §2, §3, §5, the other briefs'
> acceptance criteria. Branch: `t-cm6-demo` · Issue: [#5](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/5) (`T-CM6`) · Area: `demo` · Owner: CM (or whoever claims it).

## 1. Goal

First, the **Encounter** (S1.0): the transport-free session layer that agent (T-CM4), server (T-CM5) and CLI (T-CM2)
share, so session orchestration exists once instead of three times. Then make the demo **start on one laptop with one
command** and survive a noisy hall: install script, complete `.env.example`, `npm run demo`, warm-up, a headset +
push-to-talk / mic-mute fallback, a rehearsed runbook with an early demo script, a backup video, and the cross-task *(not needed for now, D-CM36, kept)*
integration checks for M4 and M5. Apart from the Encounter this task writes little product code; it finds and
reports integration gaps early (MESSAGES `→ owner`).

## 2. Ownership

| Owns | Must not touch |
|---|---|
| `packages/engine/src/encounter/` (`createEncounter`, `buildTurnLogLine`) · `packages/engine/test/encounter/` | all other `packages/**` and `apps/**` source (report gaps to the owners) |
| Touchpoint: `packages/engine/src/index.ts` (T-CM2 owns; add the two export lines, announce `→ T-CM2`) | `packages/shared/src` — additive changes allowed (D-CM9); breaking: ask CM first |
| `scripts/` (install + demo helpers; `check-npm.mjs` preinstall guard exists) | dependencies — `concurrently` 10.0.7 is installed; nothing else in Stage 1 |
| root `package.json` **scripts** (`demo`, `setup`; `preinstall` exists) | |
| `.env.example` (all vars of README §6; others post theirs `→ CM`) | `.env` (never committed) |
| `docs/build/RUNBOOK.md` (demo runbook) | |
| T-S12 backup video (with its owner) | | *(not needed for now, D-CM36, kept)*

## 3. Behaviour spec

### 3.0 Encounter (`packages/engine/src/encounter/`, S1.0 — first, ≤ 1–1.5 h)

Contract: `packages/shared/src/encounter.ts` (`Encounter`, `EncounterOptions`, `EncounterReply`, `EncounterEvent`,
`CreateEncounter`, `DEFAULT_PENDING_COMMIT_WAIT_MS`; CONTRACTS §5 0.1.2). Build and test it against
`fakeEngineFactory` only (no LiveKit, no Fastify, no network). Exports from `@vip/engine`: `createEncounter`,
`buildTurnLogLine` (moved here from T-CM2: the Encounter is the one place that writes turn lines; type
`BuildTurnLogLine` in `turnlog.ts`).

- **Events:** `open()` emits `state(session_started)` (persona name + door note from `caseFile`) then
  `state(patient_emotion {turn, emotion, intensity, at})` before it resolves; `turn()` emits `patient_emotion`.
  `commit()` emits `state(turn_debug)` (only if debug), writes the `TurnLogLine` via `logger`, emits
  `turn_logged`, then `state(session_ended {reason:"end_trigger"})` if the reply carried `plan.end`.
- **Debug / leak rule (single place):** effective debug = `debug && allowDebug`; `set_debug` changes it only if
  `allowDebug`; `turn_debug` and `snapshot` (in `session_ended`) only when debug is on. `EncounterReply` exposes no
  plan or fact ids. Only `kind: "state"` events are client-safe.
- **Latency bookkeeping (extended by per-hop tracking, README §9; CONTRACTS §2 0.3.3):** the Encounter is the **one assembler** of `TurnLatency`: it records `brainStart` (turn() entry) and `firstSentenceReady` / `replyEnd` / first delta by wrapping `reply.text`, shifts `ReplyResult.timings.marks` (ms since `respond()`) onto t0, merges the transport's `extra.latency` (`marks.eou`, `transcriptFinal`, `ttsRequest`, `ttsFirstAudio`, `firstAudio`), derives every hop field from the marks (a hop whose marks are missing stays absent), and writes the result into the `TurnLogLine` (`pipeline` from `EncounterOptions` / dispatch metadata). Original rules still hold: t0 = `opts.t0` or call time; `analyzeMs`/`planMs`/`llmFirstTokenMs` from `ReplyResult.timings`;
  first text delta time recorded by wrapping `reply.text`; `firstAudioMs` = `extra.latency.firstAudioMs` (voice) or
  t0 → first delta (text/CLI); `sttMs`/`ttsFirstAudioMs` from `extra.latency`.
- **Pending commit rule:** `turn()` while a reply is uncommitted → wait ≤ `pendingCommitWaitMs` (default 300) for its
  commit; if missing, commit it as `{heardText: "", interrupted: true}` + event `commit_missing` (never as fully
  heard). A later commit for that reply → empty result + event `late_commit`.
- **Control:** `end_session` → `end("user")`; `end(reason)` emits `session_ended` once (idempotent); after that,
  `turn()` rejects. `close()` closes the logger.
- **Tests** (`test/encounter/encounter.test.ts`, fake engine + in-memory `TurnLogger` + injected `now`): event order
  equals `FIXTURE_TEXT_OPEN_TURN` / `FIXTURE_TEXT_STUDENT_TURN` (state events); no `turn_debug` / `snapshot` with
  debug false, or with `allowDebug` false even after `set_debug`; one log line per commit with `latency.firstAudioMs`;
  end trigger ("Thank you, that's all") → `session_ended {reason:"end_trigger"}` after commit; pending commit rule
  (no commit within the wait → cut-off fact stays `hidden`, event `commit_missing`; late commit ignored);
  `buildTurnLogLine` output validates against a Zod mirror of `TurnLogLine`.

### 3.1 Install (`scripts/install.sh`, `npm run setup`)

Idempotent, prints what it does, never prints secrets:

1. Check Node ≥ 22 (`node -v`), npm present; warn if Node < 22.13 (jsdom 29 for web tests).
2. `brew install livekit` if `livekit-server` is missing (macOS; Linux: `curl -sSL https://get.livekit.io | bash` — verify on the LiveKit docs first).
3. `npm ci` (not `npm install`, README §8; the root `preinstall` guard `scripts/check-npm.mjs` refuses a plain
   `npm install` with npm < 12).
4. Turn-detector / VAD model files: `npx livekit-agents download-files` run from `apps/agent` (check the exact
   invocation against `@livekit/agents` 1.11 docs; the `cli.runApp download-files` subcommand is deprecated).
5. `cp .env.example .env` if `.env` is missing, then remind to fill `OPENAI_API_KEY`.

### 3.2 `.env.example`

Every variable of README §6 with a placeholder or the local default (`LIVEKIT_URL=ws://localhost:7880`,
`LIVEKIT_API_KEY=devkey`, `LIVEKIT_API_SECRET=secret`, `ENGINE=fake`, `SPEAKER=template`, `PORT=8787`,
`WEB_ORIGIN=http://localhost:5173`, `CASES_DIR=cases`, `VIP_LOG_DIR=logs` (relative = to the repo root),
`ALLOW_DEBUG=false` (set `true` locally for development; decide in the runbook whether the demo laptop enables it
for the "behind the scenes" moment), models). One comment line per var.

### 3.3 One-laptop start (`npm run demo`)

Root script with `concurrently` (installed, docs in `docs/reference-links.md`):

```bash
concurrently -n lk,server,agent,web -c auto --kill-others-on-fail \
  "livekit-server --dev" "npm run dev -w @vip/server" "npm run dev -w @vip/agent" "npm run dev -w @vip/web"
```

Check whether the agent worker retries until `livekit-server` is up; if not, delay it (`sh -c 'sleep 2 && …'`) or use a
small wait loop in `scripts/`. `ENGINE` / `SPEAKER` come from `.env`; document `ENGINE=real SPEAKER=llm npm run demo`.

### 3.4 Warm-up and hall noise

- **Warm-up** (runbook step, ~2 min before judges arrive): `curl localhost:8787/api/health`; one short voice session per
  persona (loads VAD/turn-detector models, opens OpenAI STT/TTS connections, primes the Speaker prompt cache); end it.
- **Hall noise:** a headset with a close mic; agree with T-CM5 on a mic-mute toggle (Stage 1) and, if cheap, push-to-talk
  (hold Space = unmute); with T-CM4, a demo profile with higher `interruption.minDuration` so background talk doesn't cut
  the patient off. **Fallback order:** voice → voice with mute/PTT → text mode (no LiveKit) → backup video. *(not needed for now, D-CM36, kept)*

### 3.5 Runbook (`docs/build/RUNBOOK.md`)

Setup, start, warm-up, the 3-minute demo script (which case, which personas back to back, which questions show
vague → full, the caught lie and the closing line; debug toggle for the "behind the scenes" moment, needs
`ALLOW_DEBUG=true`), known failure modes with the fix for each (incl. "Cannot find native binding" →
`git checkout origin/main -- package-lock.json && npm ci`), fallback order, how to show turn logs / `firstAudioMs`.

**Demo script first (S1.1b):** the section "Demo script" lists every student question of the demo, in order, with the
expected topics / acts (e.g. "Do you smoke?" → `[smoking]`, closed_question) and the fact stage it should produce.
T-CM2 copies these questions (plus STT-style variants) into its analyzer table test — the biggest demo risk is the
rule analyzer missing a topic in live STT text. Changing a question later = post `→ T-CM2` in MESSAGES.

## 4. Plan

> **Before each checkpoint: fine-grained planning step** (README §8): files, commands, checks, risks → written down
> and OK'd by your human (subagents: by the coordinating session), then implement.

### Stage 1 (first functional prototype) — each step ≤ 1 h with its own ✔ (S1.0: ≤ 1.5 h)

0. **S1.0 Encounter** (1–1.5 h, **first**, before T-CM4 S1.3 / T-CM5 S1.2 need it; target Sat ~06:00): 3.0.
   ✔ encounter tests green against the fake engine; `npm run check` green; MESSAGES `→ all`: "createEncounter on main".
1. **S1.1 Install + env** (1 h): `scripts/install.sh`, `npm run setup`, `.env.example`. ✔ fresh clone → `npm run setup`
   → `livekit-server --dev` starts; `npm run check` green.
1b. **S1.1b Demo script questions** (0.25 h, before T-CM2 S1.2, target Sat ~07:00): the "Demo script" section of
   `RUNBOOK.md` (3.5). ✔ MESSAGES `→ T-CM2`: "demo script questions in RUNBOOK.md".
2. **S1.2 Runbook draft** (0.5 h): sections of 3.5 with placeholders. ✔ reviewed by one teammate.
3. **S1.3 `npm run demo`** (1 h, once server, agent and web have a `dev` script): 3.3. ✔ one command, all four
   processes up, picker reachable at :5173, Ctrl-C stops everything.
4. **S1.4 M4 integration check** (1 h, Sat ~17:00): voice + real engine end to end, `SPEAKER=template` then `llm` (after
   the human's yes); 10 turns per persona; turn logs have `firstAudioMs`; `lk.chat` typed input works; student mode shows
   no debug data. ✔ checklist in the status file; gaps posted `→ owner`.
5. **S1.5 Rehearsal + warm-up + noise** (D-CM21: rehearsal and the backup run can go fully offline with `LLM_MODE=replay`; STT/TTS stay live in voice mode) (1 h): run the demo script twice with a headset in a noisy room; tune with T-CM4/T-CM5.
   ✔ two clean runs back to back.
6. **S1.6 Backup video (T-S12)** (1 h, before Sun ~06:00): screen + audio recording of the demo script, both personas. *(not needed for now, D-CM36, kept)*
   ✔ video file shared with the team; link in MESSAGES. **→ M5**

### Latency tracking (README §9, added 2026-11-28; early, in parallel to S1.0 / S1.1b)

0b. **S1.0b Encounter latency assembly** (1 h, right after S1.0, before T-CM4 S1.2 needs it for M1v): marks + hop fields +
   `pipeline` in `TurnLogLine` as in 3.0; `encounter.test.ts` gets cases with the injected `now` (text: engine hops + first
   delta; voice: transport marks merged; missing mark -> hop absent; `marks` all >= 0 and monotone). ✔ tests green
   against the fake engine; one log line per turn carries `latency.marks` + hops; `npm run check` green. Planning step first (README §8).
1c. **S1.1c `npm run latency` + baseline doc** (1 h, before M1v, target Sat ~07:30): `scripts/latency.ts` (+ `scripts/latency.test.ts`
   on a fixture JSONL): reads `logs/**/*.jsonl`, p50/p95/max/n per hop and `firstAudioMs` / `totalMs`, "unaccounted", grouped
   by `pipeline`, `director.source`, `personaId`, `models`; `--by`, `--csv`; skips and counts lines without `latency`;
   `docs/build/latency-baseline.md` template (exists, adjust to the output). ✔ tool prints a table for a 10-line fixture and
   for the real log of a fake-engine text run; baseline run R1 pasted into the doc; `npm run check` green; MESSAGES `→ all`:
   "npm run latency on main". Planning step first (README §8).
4b. **S1.4b Per-hop baselines** (part of S1.4 / M4): run the baseline protocol (README §9: R1-R5, R6 with T-CM10) and fill
   `docs/build/latency-baseline.md`. ✔ at least R2 (M1v) and R3/R4 (M4) rows filled; `DIRECTOR=llm` row after the brain
   probe; summary in the status file. **D-CM17:** targets for the rows are p50 `firstAudioMs` <= 2.0 s (`rules`) / <= 2.5 s (`llm`); the one approved probe (T-CM3 S1.7, <= $3) adds its script under `scripts/latency-probe/` (announced touchpoint in `scripts/`, which you own) and its results as run P1.

### Stage 2 (after the demo works)

- One slide with measured latency (p50 `firstAudioMs`) and, if T-CM7/T-CM8 ran, their numbers.
- Q&A sheet (privacy D-CM7, medical review status, what is scripted vs. generated).

## 5. Acceptance criteria (Stage 1)

- Fresh clone → `npm run setup` → `npm run demo` works on the demo laptop without manual steps beyond filling `.env`.
- Runbook rehearsed twice; fallback order tested (voice → mute/PTT → text → video).
- M4 and M5 checklists done and posted; backup video exists. *(not needed for now, D-CM36, kept)*

## 6. Risks

- Hall Wi-Fi: everything runs locally except OpenAI; have a phone hotspot ready; text mode with `ENGINE=fake` +
  `SPEAKER=template` works fully offline as the last live fallback.
- Browser mic permissions and autoplay: use Chrome, click Start, test before judges arrive.
- Model files and `brew` downloads take time: run S1.1 early, not on Sunday morning.

## 7. When done — post in `coordination/MESSAGES.md`

`YYYY-MM-DD HH:MM | <XX> → all | T-CM6 done: createEncounter (S1.0); npm run setup / npm run demo; runbook docs/build/RUNBOOK.md; M4/M5 checks <result>; backup video <link>. *(not needed for now, D-CM36, kept)* Known gaps: …`
