# Board → GitHub Issues

**Tasks live in GitHub Issues since 2026-11-28 (D-CM12):** https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues

- Labels: `area:*`, `stage-1` / `stage-2` / `stage-3`, `status:doing` / `status:blocked` / `status:review`. Milestones: M1v … M5, Stage 2, Stage 3.
- **`stage-3` = do NOT start** (medical knowledge + case factory: #23, #24, #25, #37, #38, parts of #26; D-CM27).
- **Claim:** check nobody is assigned → assign yourself + add `status:doing` (`gh issue edit <n> --add-assignee @me --add-label status:doing`).
- **New task:** `gh issue create` with title `T-<initials><n>: …`, one `area:*` label, a stage label, a milestone.
- **Done:** `Closes #<n>` in the merging commit or PR. Rules: `CLAUDE.md` §2.2.

| Board ID | Issue |
|---|---|
| T-CM2 | [#1](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/1) |
| T-CM3 | [#2](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/2) |
| T-CM4 | [#3](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/3) |
| T-CM5 | [#4](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/4) |
| T-CM6 | [#5](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/5) |
| T-CM7 | [#6](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/6) |
| T-CM8 | [#7](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/7) |
| T-CM9 | [#13](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/13) |
| T-CM10 | [#14](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/14) |
| T-CM11 | [#15](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/15) |
| T-S3 | [#8](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/8) |
| T-S4 | [#9](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/9) |
| T-S10 | [#10](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/10) |
| T-S11 | [#11](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/11) |
| T-S12 | [#12](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/12) |
| T-S14 | [#16](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/16) |
| T-S15 | [#17](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/17) |
| T-CM11b | [#18](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/18) |
| T-CM12 | [#19](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/19) |
| T-RM1 | [#20](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/20) |
| T-CM13 | [#21](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/21) |
| T-CM14 | [#22](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/22) |
| T-CM15 | [#23](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/23) |
| T-CM16 | [#24](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/24) |
| T-CM17 | [#25](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/25) |
| T-CM18 | [#26](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/26) |
| T-CM19 | [#27](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/27) |
| T-CM20 | [#29](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/29) |
| T-CM21 | [#30](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/30) |
| T-CM22 | [#31](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/31) |
| T-CM23 | [#32](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/32) |
| T-CM24 | [#33](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/33) |
| T-CM25 | [#34](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/34) |
| T-CM26 | [#35](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/35) |
| T-CM27 | [#36](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/36) |
| T-CM28 | [#37](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/37) |
| T-CM29 | [#38](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/38) |
| T-CM30 | [#39](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/39) |
| T-CM31 | [#49](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/49) |

## Archive (the file-based board before the move; read-only)

```text
T-S1 | done | — | Agree on repo layout and record it (OD-9) (closed: superseded by D-CM5 (repo layout)) | area:infra | files: coordination/DECISIONS.md
T-S2 | done | — | Spike voice pipeline options, measure latency, prepare decision OD-1/OD-2 (closed: superseded by D-CM2/D-CM6; latency measured in T-CM4) | area:voice | files: spikes/voice/
T-S3 | review | @clemens 2026-11-28 02:14 | Draft case schema v0.1 → agree → mark CONTRACTS.md §1 as AGREED | area:case-data | files: coordination/CONTRACTS.md, docs/vip-design/  → #8
T-S4 | todo | — | Write first patient case (needs medical review) | area:case-data | files: cases/ (after T-S1)  → #9
T-S5 | todo | — | Second persona for the same case (personality demo) | area:case-data | files: cases/ (after T-S4)  → folded into #9
T-S6 | done | — | Keyword-based mock patient (works without API key) (closed: superseded by FakePatientEngine (@vip/shared/testing)) | area:patient-engine | files: spikes/mock-patient/
T-S7 | done | — | Agree on turn log format incl. latency + token usage (CONTRACTS.md §3) (closed: superseded by CONTRACTS §3 v0.2 (turnlog.ts)) | area:infra | files: coordination/CONTRACTS.md
T-S8 | todo | — | Eval harness skeleton: simulated students against the mock | area:eval | files: spikes/eval/  → folded into #6
T-S9 | done | — | UI shell: case select → conversation → report (closed: superseded by T-CM5) | area:ui | files: (after T-S1)
T-S10 | todo | — | Avatar spike, prepare decision OD-6 | area:avatar | files: spikes/avatar/  → #10
T-S11 | todo | — | Ask Avelios mentors: pitch length, live vs. video, weight of evaluation, other APIs allowed? Write answers to DECISIONS.md | area:demo | files: coordination/DECISIONS.md  → #11
T-S12 | todo | — | Record backup demo video (before Sun 29 Nov, 10:00) | area:demo | files: —  → #12
T-CM1 | done | @clemens 2026-11-28 03:30 | Prototype plan: split conversational-layer prototype into 4 build tasks, shared interfaces (packages/shared), test cases, contracts §2–§5 | area:infra | files: packages/shared/, cases/, docs/build/, coordination/CONTRACTS.md
T-CM2 | todo | — | Engine core: first push = compiling skeleton of src/index.ts + engine/deps.ts; Zod cases + FileCaseRepository, RuleAnalyzer, release rules (DisclosurePolicy), session/commit, SpeakerContext, TemplateSpeaker, PatientEngine factory, CLI, turn log (Stage 1/2 in brief) — brief docs/build/T-CM2-engine-core.md | area:patient-engine | files: packages/engine/src/{cases,director,engine,log,cli}/, packages/engine/src/index.ts, packages/engine/test/{cases,director,engine,log}/  → #1
T-CM3 | todo | — | Persona, emotion & Speaker: PersonaProfileFactory + presets, simple AffectModel, VoiceStyler, LlmSpeaker prompt + MarkupParser, OpenAI/Fake LlmClient, personaDeps() (Stage 1/2 in brief; scenario runner = stage 2) — brief docs/build/T-CM3-persona-emotion-speaker.md | area:patient-engine | files: packages/engine/src/{persona,affect,speaker,llm,scenarios}/, packages/engine/scenarios/, packages/engine/test/{persona,affect,speaker,llm,scenarios}/  → #2
T-CM4 | todo | — | Voice agent (LiveKit only): cp1 = thin voice slice (local livekit-server --dev, token script, fake engine, engine call in llmNode, per-reply TTS instructions, firstAudioMs logged, ~2 h), then persona timing, vip.state events, real engine — brief docs/build/T-CM4-voice-backend.md | area:voice | files: apps/agent/  → #3
T-CM5 | todo | — | Server + web: Fastify apps/server (health, cases, voice token + dispatch, text-mode SSE, end) and React+Vite apps/web (picker, text + voice mode, subtitles, SVG face, End, raw-JSON debug toggle) — brief docs/build/T-CM5-frontend.md | area:ui | files: apps/server/, apps/web/  → #4
T-CM6 | todo | — | Demo runbook + integration: S1.0 first = shared Encounter (createEncounter + buildTurnLogLine, transport-free session layer for agent/server/CLI, ≤1.5 h, before T-CM4 S1.3 / T-CM5 S1.2), early demo-script questions for T-CM2's analyzer table, install script (livekit-server, turn-detector files), .env.example, one-laptop `npm run demo` (concurrently), warm-up, headset + push-to-talk/mic-mute fallback, backup video (with T-S12), integration checks M4/M5 — brief docs/build/T-CM6-demo-integration.md | area:demo | files: packages/engine/src/encounter/, packages/engine/test/encounter/, scripts/, package.json (scripts), .env.example, docs/build/RUNBOOK.md  → #5
T-CM7 | todo | — | Stage 2: consistency check v1 — deterministic checks on turn logs + scenario replays, LLM judge behind VIP_LIVE — brief docs/build/T-CM7-consistency-check.md | area:eval | files: packages/engine/src/eval/, packages/engine/test/eval/, packages/engine/evals/, docs/build/T-CM7-consistency-check.md  → #6
T-CM8 | todo | — | Stage 2: conversation analysis benchmark — human SP transcripts (PriMock57, Fareez) vs. VIP transcripts, shared metrics — brief docs/build/T-CM8-conversation-benchmark.md | area:eval | files: packages/engine/src/eval/benchmark/ (same eval folder as T-CM7, separate subfolder), packages/engine/test/eval/benchmark/, data/ (gitignored downloads), docs/build/T-CM8-conversation-benchmark.md  → #7
```
