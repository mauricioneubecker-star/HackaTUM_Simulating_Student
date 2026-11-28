# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 18:10
- **MESSAGES read up to:** 2026-11-28 18:07

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps
- OD-10 diagnostic orders (D-CM45, shape D-CM50): #77, #78, #79 claimed by LM. **#77 CP1–CP3 are on main (2026-11-28 18:10):** contract (§1 0.3.0 breaking: `Imaging.modality` narrowed; §2 0.3.10 `DiagnosticResult` / `diagnostic_result` / control `order`; §3 0.2.13 `OrderLogLine`; §4 0.2.3 `POST /api/sessions/:id/order`), `lookupDiagnostic` in @vip/engine, Zod shape + validator R10, fixtures `FIXTURE_DIAGNOSTIC_RESULTS`. **Now, in three parallel worktrees (`.claude/worktrees/t-77-od10-engine`, `t-78-od10-web`, `t-79-od10-cases`):** #77 CP4–CP5 (`Encounter.order`, order log writer + reader skips in `debrief/parseTurnLog.ts`, `eval/report.ts`, `scripts/latency.ts`, `scripts/repetition.ts`, agent control schema, server route, §5 bump), #78 web menu + result view (only `apps/web`; LM's human wants screenshots before any UI file is committed), #79 case data (the three `cases/*.case.json` + tests). Merge order: #77 rest, then #79, then #78. When #79 edits `cases/angina-stable-001.case.json`, keep MN's two `ttsVoiceId` lines (MESSAGES 17:18).

1. #4 T-CM5 (closed by CM for LM, MESSAGES 17:51; kept for reference): on main: server S1.1 / S1.2 / S1.5 / S1.9, web S1.3 / S1.4 (M1), V0 (brand "LSD"), S1.6 face, S1.7a transport, S1.7b voice wiring (voice is the default when the server reports voice). **Left:** S1.8 moved to CM's implementer session (MESSAGES 16:50; #67 too, 16:51), no longer LM's (was: End handshake over `vip.control`, typed input on `lk.chat`, dev replay source, tutor latency bars; plan = the "voice-first" plan comment on #4, §1 S1.8 / §4 "End flows"), then the live voice check (paid: LM's yes per run + BUDGET.md line) → M3.
2. #15 T-CM11 (closed by CM for LM, MESSAGES 17:51; kept for reference): S1.1–S1.4 on main (`brain: createBrain` in `defaultDeps()`, used only with `DIRECTOR=llm`). **Left:** S1.5 = MN runs the latency probe (split agreed on #15), LM's session signs off from the numbers. RM may change the one D-CM38 line in `brain/prompt.ts` (released on #15).
3. #47 T-LM1: PR #52 is updated with all five review points and merged with main; waiting for CM's approval, then merge and close #47.
4. D-CM35: when these are done, post "Stage 1 done" and stop.

## Blockers / needs from others

- PR #52: CM's approval.
- Live voice run: the OpenAI key from MN in the local `.env`, LM's yes for that run (D-MN1). `livekit-server` 1.13.11 and the turn-detector model are installed here.
- LM asked (15:00) for much lower token use: lean runs from now on (one implementer + one small reviewer per checkpoint, no parallel streams on the same files).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (2030 tests, 15:05), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
