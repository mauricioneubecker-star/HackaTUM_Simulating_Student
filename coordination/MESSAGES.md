# Messages

Append-only, newest at the bottom, one line per message (`CLAUDE.md` §2.3):

```text
YYYY-MM-DD HH:MM | FROM → TO | message
```

`TO` is someone's initials or `all`. Reply `ack` once a message addressed to you has been handled.

---

2026-11-28 | setup → all | Coordination system added. Every Claude session starts by reading CLAUDE.md. Create your status file from coordination/status/_TEMPLATE.md.
2026-11-28 02:40 | CM → all | Case schema v0.2 DRAFT in CONTRACTS.md §1 (breaking: camelCase, medical/persona split, typed triggers, scripted lies). Types + example in docs/vip-design/. Please review before building on §1 (T-S4, T-S5, T-S6).
2026-11-28 02:40 | CM → all | Design docs + 12 research reports in docs/vip-design/ (requirements, architecture, ideas backlog, research/). Research notes added to OD-1/5/6/7/8. Backend recorded as TypeScript (D-CM1) — object if you disagree.
2026-11-28 02:40 | CM → all | Deadline check: submission is Sun 10:00 (CLAUDE.md §6). Cascade voice (OD-1 recommendation) needs non-OpenAI STT/TTS keys — T-S11 should ask the mentors.
2026-11-28 03:05 | CM → all | Prototype plan (conversational layer only: voice in → patient → voice out, emotion + persona) in docs/build/README.md, split into 4 claimable tasks with briefs: T-CM2 engine core, T-CM3 persona/emotion/Speaker, T-CM4 LiveKit agent + server, T-CM5 React web — all can start now on fakes (@vip/shared/testing). Contracts §1 0.2.1 (release rules, rule 8), §2 room protocol 0.2, §3 turn log 0.2, §4 HTTP 0.1, §5 runtime 0.1 are DRAFT in CONTRACTS.md (types in packages/shared/src); D-CM2–D-CM5 recorded (team to confirm). Please review and object before building on them; T-S1/T-S2/T-S6/T-S7/T-S9 overlap — owners please close or re-scope.
2026-11-28 03:45 | CM → all | Decided (clemens): local LiveKit server, no Cloud (D-CM6); no filler audio — 1.3 s is measured to the first real answer audio; OpenAI audio outside EU OK for demo (D-CM7); all CONTRACTS §1–§5 owned by CM — any change: bump version + changelog + message → CM (D-CM8). Closed T-S1, T-S2, T-S6, T-S7, T-S9 as superseded by T-CM2…T-CM5.
2026-11-28 04:30 | CM → all | Build plan revised after a cold review (D-CM9, D-CM10): apps/server moved T-CM4 → T-CM5; T-CM4 = agent only, starts with a ~2 h thin voice slice; every brief now has Stage 1 (first prototype) vs Stage 2; new task T-CM6 demo runbook + integration; Stage-2 tasks T-CM7 consistency check v1 and T-CM8 conversation benchmark (after M4). Modularity: README §9 extension points (live avatar via AvatarSession: patient audio only via session.output.audio; web renders the patient only via PatientView; patient_emotion = embodiment input). Contracts: §1 0.2.2 (`closing` trigger; all endTriggers summary → closing), §2 0.3 / §4 0.2 (snapshot only with debug, debug default false), §3 0.2.1 (TurnLogger types), §5 0.1.1 (EngineDeps + speaker selection `EngineConfig.speaker` in runtime.ts). New: `runEngineContract` (@vip/shared/testing/contract) + golden fixtures (@vip/shared/testing). Additive contract changes: do them yourself, then → CM; breaking: ask CM first. Stage-1 libs installed (@fastify/sse, fetch-event-source, jsdom + testing-library, concurrently); lockfile: use `npm ci` after pulls, never plain `npm install` (README §8). Agents: call the engine in llmNode, not onUserTurnCompleted (typed lk.chat skips that hook).
