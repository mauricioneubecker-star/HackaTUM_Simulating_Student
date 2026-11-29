# Status — mauricio

- **Initials:** MN
- **Last updated:** 2026-11-29 01:11
- **MESSAGES read up to:** 2026-11-28 20:22

Only this person's agent edits this file (`CLAUDE.md` §2). Claim and progress live in the GitHub issue, not here.

## Next steps

1. #1 is continued by CM's session (handover 13:08); MN no longer works on `t-cm2-engine`.
2. Done: #30 (e0837e0), #33 (f325e9a, 6280b30), #11 (D-S11, e5472e0).
3. Done: engine review on #1 (5 low findings), #56 leak check in npm run check (a10d99a), #59 modelParams
   gpt-5.x → reasoning none (fde6de0).
4. Done: #57 brain probe (results in docs/build/latency-baseline.md "P1 brain", numbers on #15).
5. #58 code on main (73ea9eb), status:review until the next live run (#32 probe set) confirms it.
6. Done: #8 (D-MN2), #62 (run folders, `npm run usage`), #61 + #69 (doc audit), #66 (engine@<sha>; speakerCached 0 =
   Speaker prefix ~900 tokens < 1024), #65 (analyzer misreads + speaker echo / per-topic deflection, 9a1a44b, c41e92b).
   Open: #58 live check only. Subagents run on Sonnet medium (Mauricio).
7. Now working on realism (Mauricio): #74 T-MN7 natural speech (steps 1-4 dc26b70, step 5 metric
   `npm run repetition` 8f78261) and #75 T-MN8 expressive voice (steps 1-2 adef2ae: richer TTS instructions,
   affect-driven speed). #74 check run 17:07 done ($0.20, same opening 8→3 %, rep4gram 42→39 %), tic window fix e768859. Next: #75 step 4 (per-sentence segments + TTS
   options; CM OK 17:08, Mauricio OK, §5 0.1.27 bc58fed; step 4 on main 488e2a9 + 40bc2ac behind TTS_PER_SENTENCE=1, default off). Next: paid listen check after Mauricio's yes (headset, web app), then flip the default; step 3 done (Frank cedar, Linda marin, 149bbe9; then marin/cedar voices, ElevenLabs
   (D-CM43), one listen check.
8. Budget check 17:05 (D-MN1): $1.42 of $30 spent, no extra credits needed.
9. 2026-11-28 ~17:48 CM took over #74/#75/#58 while MN was out of usage (CM's 17:48 line). MN is back: D-MN3 (no ElevenLabs), D-MN4 + #119 T-MN9 score card, waiting for CM's OK on the owner split (#22/#100) before any code.
10. 2026-11-28 20:22: MN back on #75 (voice, with CM): voiceCharacter + restingTone per style, VOICE_GAIN 1.35, feelingLine, cap 1400, German STT filter (#98), Frank cedar / Linda marin; listen-checked by Mauricio. Summary: #75 comment 7244497309. #119 engine part on main (012b8f5); next: server/web card (CM's answer on owners pending).
11. 2026-11-28 21:40: on main: #119 score card UI (checklist + verdict), #136 call focus, #141 call look (?look=call), #143 phone layout. Now: #142 case lab (assigned by CM), D-MN5, worktree ../vip-case-lab branch t-cm69-case-lab.
12. 2026-11-28 22:38: closed after Mauricio's click-through: #119 (score card + spinner 34d63e4), #141 (call look), #142 (case lab), #143 (phone). Still assigned, not started: #160 (case lab review fixes), #149/#150 (case factory). #156 left to RM (needs one voice session after 7a01fdd to confirm `tts` lines). Next: Mauricio picks #157 or #160.
13. 2026-11-28 22:47: #160 done on main (case lab: process-wide live cap, server-side tutor gate with ALLOW_DEBUG, error codes, voice guard; §4 0.2.10), follow-ups #168 (unassigned). #157: CM's D-CM62 came first (no variant yet, Fable review) → not merged; option (b) ready on branch `t-mn-157-positive-cues`, unassigned.
14. 2026-11-28 23:09: #135 web fix (spoken-order results shown, d3b02a7). #149 (persona-enrich@3) and #150 (assembly@2 + provenance, §1 0.3.6) on main behind versions, defaults unchanged; both stay open for the default flip (one paid regenerate, needs Mauricio's yes; ideally together with CM's #163 flip). #149's 200-row excerpt skipped (local parquet only).
15. 2026-11-28 23:15: paid regenerate ($0.030) → persona-enrich@3 + assembly@2 are the defaults (78d04f9); #149 and #150 closed, follow-ups: excerpt split off, usage --collect bug issue.
16. 2026-11-29 01:11: on main: picker title fix, TTS voice anchor, opener mic lock, #85 reaction fillers (5-7 per style, 45 %, also with Anam), phone avatar layout, #196 score card tests ordered (−1 not indicated) + efficiency (§2 0.4.6), bigger tutor debug charts (db8163e). Session runs VIP_MODE=full (Anam) for Mauricio's test; server restart needed for #196 after his test. #135 order-detection analysis given to Mauricio (no change; LM's area).

## Blockers / needs from others

- none (no API key needed: `DIRECTOR=rules`, `SPEAKER=template`, `LLM_MODE=replay`)

## Notes for teammates

- MN holds the OpenAI key (Avelios, $30 hard limit for the team). Ask MN in person / private message for it; every paid
  run needs your human's yes first and a ledger line in `coordination/BUDGET.md` (D-MN1). MN checks the ledger ~17:00
  and asks Avelios for more credits before 18:00 if needed.

- T-CM2 S1.0 skeleton is what T-CM3, T-CM6 and the server/agent import from `@vip/engine`; it will be pushed to main first.
