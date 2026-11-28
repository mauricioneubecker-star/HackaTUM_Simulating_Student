# Raffael account-switch handoff

Snapshot: **2026-11-28 16:41 Europe/Berlin**, main **`bff249a`**. Prepared for Raffael's next Codex/chat account under [#73](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/73). GitHub and coordination files change quickly: refresh them before acting. This document preserves context; [CLAUDE.md](../../CLAUDE.md), current issues and human decisions remain authoritative.

**Publication update (main `7443ee8`):** CM's #71 stage/deflection fix branch has now reached main; do not keep waiting for its merge based on the earlier snapshot below. #71 was still open at verification, and post-fix validation belongs to CM (#71/#70). Read its latest results before assuming completion. The final handoff lives beside RM status, with the requested filename preserved.

## Read this first

- Human: **Raffael Mühleisen**, initials **RM**, GitHub **`raffaelmuehleisen`**. Changing the chat account does not change the project identity. Confirm `gh api user -q .login` and git identity before any mutation; do not accidentally claim work for another teammate.
- Repo: `/home/raffael/Documents/TUM/7_Semester/HackaTUM/HackaTUM_Simulating_Student`; remote `mauricioneubecker-star/HackaTUM_Simulating_Student`. Our status file is [coordination/status/raffael.md](raffael.md), edited only by RM's agent.
- **Read CLAUDE.md each session and give it to every subagent. Never create CODEX.md or edit AGENTS.md independently** (AGENTS.md is the CLAUDE.md symlink).
- **No Stage 3.** Stage 2 is parked by D-CM34/D-CM35. #63 was a specific research-only exception (D-CM41), and is finished; it does not authorise avatar implementation or resuming #7.
- User's current scope is this handoff. Previously: finish assigned work, report blockers, then stop. **After publishing this handoff, stop; do not pick a new issue automatically.** A future instruction may explicitly resume work.
- User permits reviewed commits/pushes without another confirmation (D-CM20). Large design/provider/contract/scope decisions still belong to humans. Prefer lean work; do not recreate the old agent fleet merely to restore context.
- **No paid run is authorised for the next session.** RM's sessions performed **$0 of project API calls**. Codex/chat/subagent account billing is not visible to us; do not confuse that with project API spend.

## Completed RM work — do not redo or reopen without a new finding

| Issue | Result / reference | Important limit |
|---|---|---|
| [#63](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/63) | **Closed**, avatar background research, [PR #68](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/pull/68), main `e9d03b7`; report commit `56b2900`. [Report 18](../../docs/vip-design/research/18-live-avatar-options.md), dated correction in research 06, index and source links. [#10 pointer](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/10#issuecomment-7240971270) posted. | Research only; no provider adoption, code, dependency, signup, trial or paid call. |
| [#53](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/53) | **Closed**, D-CM38 social-history boundary, [PR #60](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/pull/60), main `2e71464`; feature `901d1e6`, brain touchpoint `c1fe5a5`. | Free rules/template tests establish mechanics, not live compliance. Stage-3 classifier #54 was not started. |
| [#29](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/29) | **Closed**, behaviour anchors (PR #42, isolation follow-up PR #51). Verified core factory wiring and CM medical-review sign-off (#9), then fresh default-wired ten-student-turn conversations for both angina personas. | Zero LLM calls; authored differences demonstrated, not a live personality score. Case-review metadata follow-ups are recorded on #9; we did not change clinical content. |
| [#20](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/20) | **Closed**, offline CI, [PR #28](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/pull/28). | Runs free checks and web leakcheck; does not validate live voice. |
| [#39](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/39) | **Closed**, decision-document reconciliation (PR #43, Zod-status follow-up PR #48 / `111a26d`). | Future M4 recheck #40 is not assigned to RM. |

### #53 details worth preserving

Brain and both actor renderers keep nine medical social-history topics case-only; absent topics get lay unknown/negative replies. Harmless non-medical improvisation must stay consistent and imply no symptoms/risks. `social_history_topic:<topic>` monitor events are **literal mention notes**, including supported and negated mentions, not invention verdicts. They are deduplicated and follow existing event kinds.

An owner-approved narrow `brainGuard` change ignores those notes alongside the old out-of-role exception; all other leak checks remain. Do not turn mention notes into a veto again. CONTRACTS §3 was additively bumped to **0.2.10** for this work; later work may bump it further. Six case-silent probes were appended, preserving prior IDs; counts then were angina51/pneumonia47/t2dm46. Missing pre-existing ang47/48 generator rows were restored. No classifier, clinical fact or dependency change.

### #63 decision-relevant findings

Read report 18 for the full dated source audit, cost tables and protocol. Anam is the **conditional first short compatibility candidate**, only after applicable testing/benchmark terms are resolved. Own-TTS native JS 1.11.0 worker and fictional image support were checked; Free sessions are three minutes, while listed plans for a full 15-minute encounter are much more expensive. No option proved all eight emotions or our live latency target.

Exact published JS **1.11.0** artifacts were inspected: Anam/Tavus/LemonSlice use the required `DataStreamAudioOutput`; LiveAvatar exists in JS despite Python-only guides but uses `QueueAudioOutput`, a literal P9 mismatch. Simli has no verified native JS plugin and needs a custom TS adapter. Tavus supports app-selected expressions, but its labels/intensity do not match our eight states exactly. Benchmark restrictions, retention/training and EU guarantees matter; no vendor trial is authorised. **Cached audio can measure media overhead only, not live STT→Director→Actor→TTS F8/P11 compliance.**

## RM's two remaining blocked issues

### #32 — Stage 1 voice robustness, waiting for structured live evidence

[Issue #32](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/32), assigned RM, `status:blocked`. The endpointing floor and coherent persona override are implemented (PR #41); the probe specification is [docs/build/voice-robustness-probes.md](../../docs/build/voice-robustness-probes.md). It covers ten STT lines, pause trials across six personas/two detectors, mhm, spoken interruption and typed controls.

- **Already on main:** CM's abort/crash fix (#3 / `d5ca234` plus follow-ups), MN's minWords/false-interruption-resume fix (#58 / `73ea9eb`). Do not wait for or duplicate those implementations.
- **Waiting for CM:** completed planned probe results, followed by the remaining persona/detector matrix under explicitly approved runs. CM owns the previously approved Frank/default-detector pilot; that pilot alone cannot close all acceptance. General voice demos and noisy-room observations are not the missing structured table.
- **Updated dependency state:** the old wait for LM's D-CM39 brain-default flip is superseded: CM performed it (`b864b2f`). #15 is still open but that step is done. CM now lists #71 stage/disclosure fixes, #70 re-run and #64 follow-up before restarting current-main voice work. LM's #4 S1.8 voice controls/live check remain open. Recheck current comments before chasing any old blocker.
- `interruption.minWords=2` suppresses a single spoken **“wait” as well as “mhm”**. Keep single-word and two-word controls; typed `lk.chat` should interrupt independently. This is the documented SDK expectation, not a completed live result.
- Next authorised step would be to obtain/inspect CM's results, record failures and complete the remaining approved matrix. **Do not run paid STT/voice on an earlier session's permission.** #58 remains in review pending the same live confirmation.

### #7 — Stage 2 conversation benchmark, explicitly parked

[Issue #7](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/7), assigned RM, `status:blocked`. Offline ingestion/metrics/report/chart checkpoint merged via [PR #50](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/pull/50), main `5b13400`. **Human priority park D-CM34/D-CM35 is the first blocker. The old engine-factory blocker is resolved.**

- PriMock57: pinned commit `cd2ac707ad03cb4d2531f4ec6b90c659bf4357c5`, 57 sessions, 2,666 patient / 2,681 clinician turns, CC BY 4.0.
- Fareez: Figshare article 16550013 v1 / file 30598530, CC0; archive 1,034,153,474 bytes. 272 text members → 228 admitted / 44 excluded for ambiguous roles → 10,961 patient / 11,087 clinician turns. Edited transcripts minimise fillers; do not treat disfluency counts as raw naturalness.
- Existing VIP baseline is **eight fake/template sessions, 108 patient turns**, not live acting-quality evidence. Aggregate artifacts are in [docs/build/benchmark-baseline/](../../docs/build/benchmark-baseline); replay logs/reports are now preserved under D-CM42, while downloaded corpora in `data/` stay ignored. Distinct jargon hits are not occurrence counts; leak/volunteering are unmeasured.
- Resume only after a human releases the Stage-2 park. Remaining acceptance: CM/shared jargon-occurrence helper (#6; frozen lexicons stay frozen), human-validated question-act/topic/volunteering definitions and a comparable real-engine analysis. Optional raters/judges belong with #36.
- New team #70 paid text scenarios and judge artifacts now exist under [docs/build/benchmark-runs/](../../docs/build/benchmark-runs/README.md). Inspect/reuse them if appropriate **after permission to resume**; do not automatically repeat paid runs or assume they complete the PriMock57/Fareez benchmark.
- CLI/source: `packages/engine/src/eval/benchmark/`; workspace command `npm run benchmark -w @vip/engine -- ...`. Existing subcommands include `download`, `normalize`, `compare`; consult source/brief before invoking. No paid call is needed to read existing artifacts.

## Team changes after our last completed task

These are **other owners' work**, observed on main `bff249a`, not RM's claims or new assignments:

- **CM `cm343`:** engine/voice/demo, contracts. #64 reduced repeated persona phrases (follow-up tics remain); #70 text scenario runner, rules/LLM runs and judge results are committed. **#71 is currently open/CM-owned and demo-blocking:** illegal proposed release stages, blocked teaching points, speaker denying true facts. Human chose to keep LLM Director and fix fast. CM also took #72 automatic paid-path spend logging (16:36 correction). Do not overlap guard/speaker/brain files.
- **MN `mauricioneubecker-star`:** #65 analyzer misreads and speaker symptom-echo/deflection fixes are on main (`9a1a44b`, `c41e92b`); #66 logs `engine@<sha>` (`099f144`); #69 doc fixes done. #58 awaits live evidence. New realism tracks **#74** natural speech and **#75** expressive voice belong to MN; they overlap speaker/context/voice files and need coordination with CM's #71/#3.
- **LM `LuckyLucas111`:** server/web #4 S1.8 and live check remain open; #67 tutor-only case-file UI follows. #15's default-switch step was completed by CM, even though the issue/status file may still say open. Body figure #47 / PR #52 is already merged; do not act on stale “waiting for approval” notes.
- **Current `.env.example`:** `DIRECTOR=llm`, `BRAIN_MODEL=gpt-5.4-mini`, `BRAIN_TIMEOUT_MS=2000`. This does not authorise a paid run and does not rewrite your local `.env`. For free manual work explicitly choose `DIRECTOR=rules SPEAKER=template LLM_MODE=replay`. Never print `.env` or copy secrets into the handoff.
- **D-CM42 just changed logging:** the whole `logs/` tree is now tracked; commit session logs with unique run/session names and no keys. D-CM40 curated run folders remain required summaries. [Text-eval guide](../../docs/build/text-eval.md) covers scenario/eval commands and judges. Do not follow older “logs are ignored” comments. D-CM36: no backup video required for now; text fallback stays required.
- General 15:35 voice-demo logs are now committed in `docs/build/benchmark-runs/2026-11-28-1535_voice-demo_5c93065/` (`6f6458e`). These are useful evidence, not a posted completion of #32's full planned matrix.

## Costs and evidence

RM has made **no project API calls** in these sessions. At snapshot, [BUDGET.md](../BUDGET.md) reports **~$0.97 team spend out of $30**, including estimated/unlogged voice components; `usage.jsonl` is not a dashboard invoice. Re-read current numbers, never subtract this snapshot as an authorisation. MN holds the shared key, delivered privately.

Every paid run needs a fresh explicit yes from **this session's human** with purpose/models/calls or minutes/estimate/hard stop. Afterwards update `coordination/usage.jsonl` and BUDGET; #72 is automating gaps. No standing approvals, including `VIP_LIVE`, voice tests, scenario runs or avatars. Account/subagent token billing is separate and not observable here.

Historical validation: #53 ended with 1,979 tests plus leakcheck; #63 ended with **2,077 tests**, typechecks, production web leakcheck and PR CI green. Two #63 review findings (cached-vs-live latency and LemonSlice retention) were fixed and rereviewed clean. Those counts are historical; the handoff task's current-main check is recorded on #73. Offline tests are not clinical, voice or live model quality evidence.

## Preserved artifacts and git state

Before this handoff, root main was clean and all RM task branches/worktrees were removed. The temporary branch for the final layout correction is `t-rm73-handoff-layout`; the writer should publish/close #73 and remove it before ending. D-CM42 arrived during this handoff, so the existing RM replay/evaluation logs are included in the publication after format/secret checks. No new run was performed. No RM implementation is waiting in a worktree; old subagents are finished and their IDs are not useful in a new account.

Portable logs preserved with this handoff:

- `logs/rm29-default-wired/`: `.txt`/`.jsonl` ten-turn conversations for P-downplayer/P-worrier, zero LLM calls.
- `logs/rm29-engine-anchors-template-transcript.txt`: earlier free anchor transcript.
- `logs/benchmark/report.{json,md}`, `logs/benchmark/fake-replays/`, optional figure script `logs/benchmark/figures/plot_baseline.py`, and `logs/eval/`. Public aggregate chart/data are also committed; raw imported corpora are not.

Local-only material, **not guaranteed on another checkout/account/machine**:

- `data/primock57/`, `data/fareez/`, `data/fareez/Data.zip`; preserved archive `/tmp/vip-fareez-source/Data.zip`.
- `/tmp/vip63-hosted-notes.md`, `/tmp/vip63-livekit-notes.md`: research working notes; report 18 is the portable deliverable.

Keep secrets and downloaded raw corpora out of git; review session logs before publishing under D-CM42. Avoid a fresh 1-GB download if the validated archive already exists. Existing descriptors/reports contain source hashes and provenance; preserve them.

## Safe pickup sequence and operational lessons

1. Read CLAUDE.md. Check `git status --short`, branch/worktrees and git/GitHub identity. Pull/rebase a clean unpublished checkout; refresh deps with `npm ci` as required. Worktrees link deps with `scripts/link-worktree-deps.sh`, never install their own dependency trees.
2. Read RM status, new MESSAGES, current DECISIONS and touched CONTRACTS. Query issues using explicit identity: `gh issue list --assignee raffaelmuehleisen --state open --json number,title,labels,assignees` and `gh issue view 32 --json body,comments,state,labels` (similarly #7). Current sources outrank this snapshot.
3. Preserve the stop/park instructions. Ask for task direction only when actually needed; don't reopen finished issues, claim other owners' work, run live models or start Stage 3 to “continue”. If resuming a task, claim/race-check and post the scoped plan first.
4. Review, `npm run check`, issue/status updates and a pushed handoff are required before ending. Commit/push reviewed work without repeating permission questions; never force-push. Use `Refs #N` for incomplete checkpoints and closing keywords only when that issue is truly done (even negative wording can trigger GitHub closure).
5. MESSAGES/DECISIONS are append-only. Pull before coordination edits, preserve both sides of append conflicts, get timestamps from `date '+%Y-%m-%d %H:%M'`. Never edit another person's status file. Published branches should merge current main rather than be rebased/force-pushed.
6. Avoid global stash operations across worktrees; do not pop unknown stashes. If HTTPS push lacks a helper, this worked: `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push`. Do not dump credential configuration or keys.
7. This gh version can fail default issue/PR reads with deprecated `projectCards`; use explicit `--json` fields. For multiline bodies/comments use `--body-file`. Before external API/library options, fetch current primary docs for the pinned version and record links; never implement from memory.

The next agent should be able to explain the current blockers and wait for an authorised next task with no missing RM code to recover. Publishing this handoff is the only new task started for the account switch.
