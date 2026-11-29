# Research reports (27–28 Nov 2026)

Web research by Claude subagents (sonnet) for the VIP design, reviewed by the main session in [00-review.md](00-review.md).
Every finding has a verdict for this project: **Use now / Maybe / Pitch only / Don't use**. Sources are marked as verified,
snippet only or unverified. **Treat as input, not fact**; many 2026 numbers come from search snippets.
Design documents built on these: [requirements](../requirements.md) · [architecture](../architecture.md) · [ideas backlog](../ideas-backlog.md).

## Key findings and consequences

*(2026-11-29: the table covers reports 01 to 12. The consequences of reports 13 to 18 (architecture vs prior work, leak-proofing, hot-path latency, actor invention, input flagging, live avatar) are in the [ideas backlog](../ideas-backlog.md) "Improvement vectors" and, deduplicated with status, in [`docs/FUTURE.md`](../../FUTURE.md); what was built from them is in [`docs/ARCHITECTURE.md`](../../ARCHITECTURE.md) §3 and §8.)*

Full reports and a critical review: [`research/`](#reports) (link fixed, #61: was `research/README.md`, i.e. this file). Sources are marked there as verified or unverified.

| Area | Key finding | Consequence |
|---|---|---|
| Prior art ([01](01-simulated-patients-prior-art.md)) | LLM patient + structured case already exists (AgentClinic, PatientSim, EasyMED, MedConceal). Models play impatient or distrustful patients badly. No LLM patient lies on purpose | Our edge: voice, distinct personas, scripted lies with audit trail, measured consistency |
| SP standard ([01](01-simulated-patients-prior-art.md)) | **GMA role-script template v3.4** (CC BY 4.0): four speaking-motivation levels per fact, "not in the script = normal/unknown/denied", opener, inner monologue, lay theory | Basis of the case schema; cite Peters et al. 2026 |
| Personas (02, 10, 12) | Nemotron-Personas-Germany (CC BY 4.0, census-based, no Big Five in the open release). Big Five effects on behaviour are small | Demographics from Nemotron; OCEAN sampled by us; describe behaviour in words, not numbers |
| Disclosure and drift (02) | Separate "what may be said" from "how it's said"; persona drift starts after ~8 turns | Director/Speaker split; re-inject persona and state every turn |
| Models (05) | Frontier general models beat medical-specific LLMs; small models (≤8B) contradict the case more | Frontier models for generation, Speaker and feedback; medical LLM only as reviewer; no fine-tuning |
| Voice (06, 11) | Cascade keeps the controlled text step; ~0.8–1.3 s estimated. The only voice virtual-patient study (speech-to-speech) found role confusion and oversharing. Hume shut down. ElevenLabs tags with a custom LLM: untested | Cascade as main path; test tag passthrough first; headset on stage |
| Guidelines and assessment (04) | AWMF reuse unclear; no German lay-language resource; LLM-vs-human agreement good per item, poor for overall grades | Guidelines only offline; lay phrasings in the case file; checklist debrief, no grade |
| Statistics (03, 09) | No free German "reason for visit by age/sex" data; US NHAMCS 2022 (ED) and NAMCS 2019 (office) are free with reason + diagnosis | Presenting complaint from US visit data, labelled; prevalence feeds comorbidities |
| Imaging (08) | Wikimedia / NIH chest X-rays usable; AI-generated images don't reliably match findings | Small hand-checked image bank |
| Bias (07) | LLMs exaggerate demographic patterns when they choose demographics (e.g. 93% male patients) | Sample demographics in code; audit case text and role-play separately |
| Evaluation data (12) | PriMock57 (CC BY 4.0) and Fareez (CC0) usable as human reference transcripts; NoteChat: drop | A/B realism check against PriMock57 |

## Reports

**Review of all reports (01–07):** [00-review.md](00-review.md): spot checks, method problems, contradictions, gaps.

| File | Topic | Research questions | Status |
|---|---|---|---|
| [01-simulated-patients-prior-art.md](01-simulated-patients-prior-art.md) | existing LLM simulated patients, real recordings, how actors are trained, evaluating virtual patients | R13–R16, R18 | done |
| [02-personas-roleplay.md](02-personas-roleplay.md) | persona data, persona parameters, difficulty, fine-tuning, controlled disclosure, lying, persona drift | R1, R2, R4, R6, R12, R20 | done |
| [03-synthetic-patients-distributions.md](03-synthetic-patients-distributions.md) | real-world statistics (Germany and US), patient databases, Synthea, disease prediction models | R3, R10, R11, R21, R23 | done |
| [04-guidelines-diagnostic-paths.md](04-guidelines-diagnostic-paths.md) | guidelines, lay language, diagnostic path representation, automated assessment, diagnostics data | R5, R7, R19 | done |
| [05-medical-llms-model-stack.md](05-medical-llms-model-stack.md) | medical vs. frontier LLMs, model per pipeline part, fine-tuning, hallucination checks | R9, R12, R17 | done |
| [06-voice-emotion-avatar.md](06-voice-emotion-avatar.md) | voice stacks, interruptions, emotional TTS, avatar value | R8, R22 | done |
| [07-bias-fairness.md](07-bias-fairness.md) | known biases, epidemiology vs. stereotype, auditing, teaching about bias | R24–R26 | done |
| [08-imaging.md](08-imaging.md) | open imaging sources, AI-generated images, display | R27 | done |
| [09-encounter-statistics.md](09-encounter-statistics.md) | reason-for-visit statistics per setting, complaint → diagnosis | R28 | done |
| [10-ocean-behaviour-mapping.md](10-ocean-behaviour-mapping.md) | Big Five → patient behaviour evidence, mapping, presets | R29 | done |
| [11-voice-privacy-vendor-checks.md](11-voice-privacy-vendor-checks.md) | GDPR, EU residency per vendor, ElevenLabs tag passthrough, German STT/TTS | R30 | done |
| [12-nemotron-and-dataset-licences.md](12-nemotron-and-dataset-licences.md) | Nemotron-Personas-Germany schema/Big Five, evaluation dataset licences | Q-C11, Q-F6 | done |
| [13-architecture-vs-prior-work.md](13-architecture-vs-prior-work.md) | our architecture and build plan (K1–K18, P1–P10, D-CM13–D-CM15, T-CM2–T-CM11) checked against reports 01–12: what follows, contradicts or goes beyond the evidence; ranked changes | analysis of 01–12 (no new research) | done |
| [14-leak-proofing-llm-brain.md](14-leak-proofing-llm-brain.md) | leak paths of the D-CM16 brain + guard, secret-keeping/guardrail prior work, need-to-know brain input, blind slow-brain input design, leak-probe test design | risk 1 of 13; T-CM2 guard, T-CM11, T-CM7 | done |
| [15-hot-path-latency.md](15-hot-path-latency.md) | per-hop latency budget of our stack (rules vs. brain in series), cuts (reasoning none, JSON order, speculative actor start, warm connections), model shutdown dates, paid probe plan | risk 2 of 13; H-10, T-CM2, T-CM4, T-CM11 | done |
| [16-actor-invention-and-lie-persistence.md](16-actor-invention-and-lie-persistence.md) | actor misbehaviour: invented medical details / role breaks (esp. speech-to-speech, pipeline A) and scripted-lie collapse under challenge; mitigations + labelling metrics | risk 3 of 13; T-CM3, T-CM10, T-CM7 | done |
| [17-input-flagging-guard-frameworks.md](17-input-flagging-guard-frameworks.md) | which guardrail frameworks/classifiers/embedders could back the D-CM30 turn flagger (Prompt Guard 2, ProtectAI, NeMo, LLM Guard, hosted APIs), embeddings design, eval set, staged path keyword -> embedding kNN -> optional head | D-CM30 flagging module; extends 14 S2-2/S2-4, 16 | done |
| [18-live-avatar-options.md](18-live-avatar-options.md) | own-TTS live avatars vs pinned LiveKit JS seam, latency, emotion, synthetic appearance, privacy/terms and demo/class cost; hosted and self-hosted options, conditional #10 spike recommendation | E1, P9/D-CM22, F8/P11, R8; #63/D-CM41; updates 06 §2.3 | done (research only) |
