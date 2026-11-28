# OpenAI budget and paid-run ledger

Rules: `CLAUDE.md` §4 "Paid calls" and D-MN1 in `DECISIONS.md`. Everyone appends; never edit or delete others' lines.

## The key

- **One shared OpenAI service-account key from Avelios, hard limit $30 for the whole team** (received Sat 2026-11-28 ~11:20).
- Key holder: **MN (Mauricio)**. It lives only in local `.env` files. MN hands it to teammates out-of-band (in person / private
  message), never via the repo, GitHub issues/comments, `MESSAGES.md`, logs or screenshots.
- Avelios recommends tracking usage by logging traces of every LLM call: our turn log carries `tokens` per turn
  (`TurnLogLine`, CONTRACTS §3); every paid script must also print model + tokens (or audio seconds) + estimated $ per call.
- **More credits:** Avelios mentors are reachable Sat 10:00–18:00 and Sun from 10:00. Credits for Saturday night must be
  requested **before Sat 18:00** — MN checks this ledger at ~17:00 and asks if less than ~$10 is left. A working prototype
  makes an extension more likely.

## Before every paid run (no standing approvals)

1. Say what you run: purpose + issue, model(s), number of calls / audio minutes, **estimated $** (from current OpenAI prices).
2. Get an explicit **yes from your human** for exactly that run. Bigger or repeated runs → new yes.
3. Run it with a hard stop (max calls / `MAX_USD` in scripts); never loop on paid calls.
4. Append one line below with the actual cost (from logged tokens × price), then push.
5. Since 2026-11-28 15:29 (dashboard not visible to us): also append the run's usage to `coordination/usage.jsonl`
   (`npm run usage -- --collect --append` for automatically logged runs, #72; or `--from … --append`, see `CLAUDE.md` §4) and copy the `npm run usage` total into "Spent so far".

Paid = anything that uses the key: `LLM_MODE=live`, `SPEAKER=llm`, `DIRECTOR=llm`, STT/TTS (any voice session with
the real agent), Realtime, `VIP_LIVE` / `npm run test:live`, the latency probe (D-CM17), eval or benchmark runs.
Free: `LLM_MODE=replay` / `fake`, `SPEAKER=template`, `DIRECTOR=rules`, `npm run check`.

## Ledger (append-only, newest at the bottom)

```text
date time        | who | issue | what                                   | models            | calls / min | est. $ | actual $ | approved by
2026-11-28 11:20 | MN  | #16   | key received (no run)                  | —                 | —           | 0.00   | 0.00     | —
2026-11-28 12:11 | CM  | #3    | P1 first live voice test (fake engine, STT+TTS only) | gpt-4o-transcribe, gpt-4o-mini-tts | ~2×5 min    | 0.10   | (pending) | CM (yes in session)
2026-11-28 14:26 | CM  | #3 #1 | P1 voice test (fake engine) + first real-engine voice session, Frank, RUNBOOK §4 incl. 12b (ENGINE=real SPEAKER=llm LLM_MODE=live DIRECTOR=rules) | gpt-4o-transcribe, gpt-4o-mini-tts, speaker model per .env | ~2×5 min | 0.30 (incl. the 0.10 P1 line above) | (pending) | CM (yes in session)
2026-11-28 14:32 | CM  | #32   | RM's small probe set in the P1 session: 4 pause/interruption controls + 10 STT sentences, Frank, fake engine, default detector | gpt-4o-transcribe, gpt-4o-mini-tts | ~+5 min | 0.15 | (pending) | CM (yes in session)
2026-11-28 14:54 | CM  | #3 #32 | ACTUALS for the 14:26 and 14:33 lines: 4 short P1 sessions (14:45-14:49, fake engine, ~3 min audio in total, 3 openers); real-engine run and probe set NOT done (postponed by CM until brain + UI are in) | gpt-4o-transcribe, gpt-4o-mini-tts | ~3 min | — | ~0.03 (est. from durations, no billing view) | CM
2026-11-28 15:01 | MN  | #57   | brain latency probe P1: 14 RUNBOOK lines × Frank + Linda × 3 brain models, DIRECTOR=llm, TemplateSpeaker (brain only) | gpt-4.1-nano, gpt-4.1-mini, gpt-5.4-mini | 84 calls | 0.15 (hard stop 1.00) | 0.018 (usage.jsonl) | mauricio (yes in session)
2026-11-28 15:05 | MN  | #57   | brain latency probe P1, rerun of the two models whose calls were all rejected (no tokens) in run 1, with error messages logged | gpt-4.1-nano, gpt-5.4-mini | 56 calls | 0.05 (hard stop 0.50) | 0.00 (usage.jsonl) | mauricio (yes in session)
2026-11-28 15:12 | MN  | #57   | brain latency probe P1, run 3: gpt-5.4-mini after the #59 fix (reasoning none) | gpt-5.4-mini | 28 calls | 0.05 (hard stop 0.30) | 0.053 (usage.jsonl) | mauricio (yes in session)
```

**Spent so far: ~$3.54 of $30.00** (2026-11-28 19:46: `npm run usage` $3.445 after CM's 1851-fixes re-run $0.55, + ~$0.09 estimated unlogged STT/TTS from RM. Was "~$2.99" at 2026-11-28 19:45: `npm run usage` $2.895 after MN's listen check ($0.03 incl. ~$0.011 estimated TTS) + ~$0.09 estimated unlogged STT/TTS from RM. Was "~$2.96" at 2026-11-28 19:41: `npm run usage` $2.866 after RM's #93 Anam checks $0.063 logged, + ~$0.09 estimated unlogged STT/TTS. Was 2026-11-28 18:59: `npm run usage` $2.803 after CM's #91 re-run $0.55 and the 18:52 live demo start. Was 2026-11-28 18:30: `npm run usage` $2.251 after CM's #83 A/B $0.14. Was ~$2.11 at 2026-11-28 17:40: `npm run usage` $2.109 after CM's #80 re-run $0.49, live demo spend from 17:36 not yet collected. Was 17:12: $1.42 + MN #74 text check $0.20. Was "~$1.42" at 2026-11-28 17:05, `npm run usage`: $1.419, remaining $28.58; MN's 17:00 check (D-MN1): no extra credits needed from Avelios. Was "~$0.97" at the line below's time.) (update with every line). `npm run usage`: $0.937 logged (MN #57 $0.071; CM #70 text runs $0.61, live voice demo 15:35–16:07 $0.25 incl. estimated STT/TTS/brain lines). CM's 14:45 P1 voice runs (~$0.03) are not in `usage.jsonl`. Automated logging: #72.
2026-11-28 15:58 | CM  | #70   | text scenario run: packages/engine/evals/* + RUNBOOK demo script × Frank + Linda (~130 turns) twice, DIRECTOR=rules and DIRECTOR=llm, SPEAKER=llm (actor + brain) | gpt-5.4-mini | ~390 calls | 0.50 (hard stop 1.00) | pending | clemens (yes in session)
2026-11-28 16:09 | CM  | #70   | ACTUALS for the text scenario run line: rules run 130 turns 234852 tokens $0.194; llm run 130 turns 585846 tokens $0.418 (runner estimate from usage items, gpt-5.4-mini prices); both under hard stops (0.40 / 0.60) | gpt-5.4-mini | 130 actor + 260 actor/brain calls | 0.50 | 0.61 | clemens (yes in session)
2026-11-28 16:41 | CM  | #71 #70 | llm text scenario re-run after the #71 fix: all scripts × Frank + Linda (130 turns), DIRECTOR=llm, SPEAKER=llm | gpt-5.4-mini | ~250 calls | 0.42 (hard stop 0.60) | pending | clemens (yes in session)
2026-11-28 16:50 | CM  | #71 #70 | ACTUALS for the 16:39 llm re-run line: 130 turns, 603101 tokens | gpt-5.4-mini | 250 calls | 0.42 | 0.48 | clemens (yes in session)
2026-11-28 17:07 | MN  | #74   | text scenario check after dc26b70 (persona tics): packages/engine/evals/* × Frank + Linda (~130 turns), DIRECTOR=rules, SPEAKER=llm; compare with CM's 1601 run via npm run repetition | gpt-5.4-mini | ~130 calls | 0.20 (hard stop 0.40) | pending | mauricio (yes in session)
2026-11-28 17:09 | MN  | #74   | ACTUALS for the 17:07 text scenario check line: 130 turns, 245033 tokens (240389 in, 0 cached, 4644 out), runner est. $0.2012, under the hard stop 0.40 | gpt-5.4-mini | 130 speaker calls | 0.20 | 0.20 | mauricio (yes in session)
2026-11-28 17:34 | CM  | #80 #70 #74 | llm text scenario acceptance re-run after #80 (rule floor) and #74 (tics): packages/engine/evals/* × Frank + Linda (130 turns), DIRECTOR=llm, SPEAKER=llm | gpt-5.4-mini | ~250 calls | 0.48 (hard stop 0.60) | pending | clemens (yes in session)
2026-11-28 17:40 | CM  | #80 #70 #74 | ACTUALS for the 17:34 llm acceptance re-run line: 130 turns, 614849 tokens (598157 in, 51072 cached, 16692 out) | gpt-5.4-mini | 250 calls | 0.48 | 0.49 | clemens (yes in session)
2026-11-28 18:18 | CM  | #83 | latency A/B of the #83 levers: brain latency probe (RUNBOOK lines × Frank + Linda), levers off vs on, 2 runs | gpt-5.4-mini | ~56 calls | 0.15 (hard stop 0.30 per run) | pending | clemens (yes in session: "evaluate the latency improvement")
2026-11-28 18:30 | CM  | #83 | ACTUALS for the 18:18 latency A/B line: 2 probe runs x 28 brain calls, 161575 tokens (155577 in, 2688 cached, 5998 out; list prices), upper bound 0.18 per run, under the hard stop 0.30 | gpt-5.4-mini | 56 calls | 0.15 | 0.14 | clemens (yes in session)
2026-11-28 18:50 | CM  | #91 #101 #102 #103 | llm text scenario re-run after #91 (brain case context), #101 (demographics + bias rules), #102/#103 (logging): packages/engine/evals/* incl. angina-lie-pressure × Frank + Linda (148 turns), DIRECTOR=llm, SPEAKER=llm | gpt-5.4-mini | ~290 calls | 0.60 (hard stop 0.75) | pending | clemens (yes in session: "your authorized to perform the test run")
2026-11-28 18:59 | CM  | #91 #101 #102 #103 | ACTUALS for the 18:50 llm re-run line: 148 turns, 722523 tokens (705201 in, 80640 cached, 17322 out), runner est. $0.5524, under the hard stop 0.75 | gpt-5.4-mini | 284 calls | 0.60 | 0.55 | clemens (yes in session)
2026-11-28 19:15 | MN  | #75 #92 | voice listen check: web app, headset, Frank + Linda ~2 min each, TTS_PER_SENTENCE=1 vs 0, DIRECTOR=llm SPEAKER=llm (marin/cedar) | gpt-5.4-mini + gpt-4o-mini-tts + gpt-4o-transcribe | ~8 min audio, ~60 calls | 0.10 (stop after 10 min) | pending | mauricio (yes in session: "test vorbereiten … gleich testen")
2026-11-28 19:26 | RM  | #93 | Anam avatar live check: web app, one voice session (Frank, P-downplayer), AVATAR=anam on LiveKit Cloud (D-RM3), DIRECTOR=llm SPEAKER=llm, Raffael talks; stop after ~3 min (Anam Free session limit) | gpt-5.4-mini + gpt-4o-mini-tts + gpt-4o-transcribe (+ Anam Free minutes, $0) | ~3 min audio, ~25 calls | 0.15 (stop after one session) | pending | raffael (yes in session: "start a session for me and let me simulate a conversation")
2026-11-28 19:33 | RM  | #93 | Anam avatar extended test (Raffael asked to test extensively after the 19:26 check): web app voice sessions, AVATAR=anam on LiveKit Cloud, DIRECTOR=llm SPEAKER=llm, Raffael talks, any persona; hard stop $1.00 for this block (~30 min talk; 19:27 session cost ~$0.03 agent-side + STT/TTS) | gpt-5.4-mini + gpt-4o-mini-tts + gpt-4o-transcribe (+ Anam Free minutes, $0, 30 min/month) | ~30 min audio max | 1.00 (hard stop) | pending | raffael (yes in session: "please restart the server, so i can test it extensively")
2026-11-28 19:41 | CM  | #114 #115 #116 #117 #118 #107 | llm text scenario re-run after the 1851 fixes (#114 gate 0.55 + float fix, #115 ICE, #116 rule floor, #117 refs, #118 direction, #107 F-rest): packages/engine/evals/* Frank + Linda, DIRECTOR=llm, SPEAKER=llm, label llm-fixes-1851; one run, no retry | gpt-5.4-mini | ~290 calls | 0.60 (hard stop 0.90) | pending | clemens (yes in session: "go")
2026-11-28 19:41 | RM  | #93 | ACTUALS for the 19:26 check + 19:32 extended test lines: 4 voice sessions (2 with avatar for the full 3-min Anam Free limit, 1 refused 429 concurrent → SVG fallback, 1 short), logged gpt-5.4-mini $0.062 + STT $0.0004 (npm run usage --collect); STT/TTS mostly not auto-logged with the avatar output, estimated ~7 min audio ≈ $0.09 | gpt-5.4-mini + gpt-4o-transcribe + gpt-4o-mini-tts (+ Anam Free) | ~70 calls | 1.15 | ~0.15 (0.063 logged + ~0.09 est.) | raffael (yes in session)
2026-11-28 19:44 | MN  | #75 #92 | ACTUALS for the 19:16 listen check line: 8 sessions (Frank, Linda), LLM $0.016 + STT $0.004 (auto-logged) + TTS ~$0.011 (estimate: per-sentence TTS is not auto-logged) | gpt-5.4-mini + gpt-4o-transcribe + gpt-4o-mini-tts | ~1 audio min | 0.10 | 0.03 | mauricio (yes in session)
2026-11-28 19:45 | CM  | #114 #115 #116 #117 #118 #107 | ACTUALS for the 19:41 1851-fixes re-run line: 148 turns, 737895 tokens (721546 in, 96768 cached, 16349 out), runner est. $0.5494, under the hard stop 0.90; brain cache hits 36/136, speaker 0/148 | gpt-5.4-mini | 284 calls | 0.60 | 0.55 | clemens (yes in session: "go")
2026-11-28 19:49 | RM  | #113 #93 | self-test of the avatar → room-audio failover (Raffael: "please test it also yourself"): one headless-browser voice session (Frank), AVATAR=anam, SPEAKER=template DIRECTOR=rules LLM_MODE=replay (no LLM calls), mic not granted (no STT), 2–3 typed turns | gpt-4o-mini-tts (+ Anam Free 3 min) | ~1 min TTS audio | 0.03 (hard stop 0.10, one session) | pending | raffael (yes in session)
2026-11-28 19:59 | CM  | #75 #92 #114-#118 | live voice demo restart (web app, headset, cm-live on main 67e8fa4), ALLOW_DEBUG=true, DIRECTOR/SPEAKER per .env; CM talks to Frank/Linda; stop after ~30 min talk | gpt-5.4-mini + gpt-4o-mini-tts + gpt-4o-transcribe | ~30 min audio max | 0.50 (hard stop) | pending | clemens (yes in session: "yes restart it")
