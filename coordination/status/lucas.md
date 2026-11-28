# Status — lucas

- **Initials:** LM
- **Last updated:** 2026-11-28 21:53
- **MESSAGES read up to:** 2026-11-28 21:44

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps
- OD-10 diagnostic orders: #77, #78, #79 done. Follow-up (D-LM4, accepted by CM as D-CM53): **#132 engine part on main** (772e1e4, 2026-11-28 21:53); **#132 web part** (region chips, results keyed by method + region, results accepted without a client order) is built and reviewed, uncommitted in worktree `t-lm6-web`, waiting for LM's human to see the screenshots. **In progress:** #135 orders by speech through the brain (worktree `t-lm9-speech`: `packages/shared/src/runtime.ts`, `packages/engine/src/brain/{orders.ts,prompt.ts,schema.ts}`, `director/brainGuard.ts`, `diagnostics/orderGuard.ts`, `encounter/createEncounter.ts`, `llm/replay.ts`, `cases/student-lines/*.orders.json`; then the ask-back: `engine/context.ts`, `speaker/`), and #133 / #134 image bank (worktree `t-lm7-images`: `packages/engine/src/diagnostics/{imageBank,lookup}.ts`, `packages/shared/src/protocol.ts`, `apps/server/src/routes.ts`, `cases/images/`, `cases/*.case.json` `imageBankId`). Image candidates (Wikimedia Commons, CC0 / CC BY-SA 4.0) are found for X-ray chest / hand / knee, MRI head / knee and a pneumonia chest film; none for MRI lumbar spine and mild knee osteoarthritis (those stay text only). Subagents: Fable, effort medium.

1. #4 T-CM5 (closed by CM for LM, MESSAGES 17:51; kept for reference): on main: server S1.1 / S1.2 / S1.5 / S1.9, web S1.3 / S1.4 (M1), V0 (brand "LSD"), S1.6 face, S1.7a transport, S1.7b voice wiring (voice is the default when the server reports voice). **Left:** S1.8 moved to CM's implementer session (MESSAGES 16:50; #67 too, 16:51), no longer LM's (was: End handshake over `vip.control`, typed input on `lk.chat`, dev replay source, tutor latency bars; plan = the "voice-first" plan comment on #4, §1 S1.8 / §4 "End flows"), then the live voice check (paid: LM's yes per run + BUDGET.md line) → M3.
2. #15 T-CM11 (closed by CM for LM, MESSAGES 17:51; kept for reference): S1.1–S1.4 on main (`brain: createBrain` in `defaultDeps()`, used only with `DIRECTOR=llm`). **Left:** S1.5 = MN runs the latency probe (split agreed on #15), LM's session signs off from the numbers. RM may change the one D-CM38 line in `brain/prompt.ts` (released on #15).
3. #47 T-LM1: PR #52 is updated with all five review points and merged with main; waiting for CM's approval, then merge and close #47.
4. D-CM35: when these are done, post "Stage 1 done" and stop.

## Blockers / needs from others

- **`npm run check` is red on this machine (Node 26.13.1), not from LM's changes:** `packages/engine/test/llm/keepAlive.test.ts` (#83, CM) fails 2 tests. Node 26 bundles undici 8: `Symbol.for("undici.globalDispatcher.1")` holds a `Dispatcher1Wrapper`, the Agent sits under `.2`, so `createKeepAliveDispatcher` returns undefined (safe fallback, but no keep-alive on Node 26). All other tests, typecheck and leakcheck are green. Reported on #83.

- PR #52: CM's approval.
- Live voice run: the OpenAI key from MN in the local `.env`, LM's yes for that run (D-MN1). `livekit-server` 1.13.11 and the turn-detector model are installed here.
- LM asked (15:00) for much lower token use: lean runs from now on (one implementer + one small reviewer per checkpoint, no parallel streams on the same files).

## Notes for teammates

- This session coordinates subagents (at most Opus 5.5 / effort high): one worktree per issue, deps linked with `scripts/link-worktree-deps.sh`; only the main session pulls and pushes.
- Machine: Ubuntu 26.04, Node 26.13.1 (nvm), npm 11.20. `npm run check` is green on main here (2030 tests, 15:05), so the lockfile works on Linux x64.
- Findings from planning that are not mine to fix are listed in the #4 plan comments and in MESSAGES (`→ CM`, 12:36).
