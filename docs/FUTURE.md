# VIP roadmap and future directions

> **Canonical roadmap.** It merges the future items that were spread over the ideas backlog, the case-generation and
> calibration READMEs, the latency analysis, the build plan, deferrals in
> [`coordination/DECISIONS.md`](../coordination/DECISIONS.md) and open GitHub issues (state checked 2026-11-29). Each item
> links to its source; the sources keep their full text. What is built today: [`ARCHITECTURE.md`](ARCHITECTURE.md).
>
> Status words: **idea** (named, not researched) · **researched** (a report or analysis exists, nothing built) ·
> **partly built** (code on `main` covers part of it) · **parked** (decided to wait). Issue numbers link to
> [GitHub](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues).

## Vision

VIP should grow from four demo cases into a **practice curriculum for history taking**: patients that answer by voice
in under two seconds, cases that are clinician-reviewed and calibrated ("an empathic student solves this in about n
turns"), and a grader whose scores have been validated against human raters. Every step keeps the rule that made the
prototype trustworthy: deterministic case rules decide what the patient may reveal, and numbers never come from an LLM.

Three headline directions carry the plan below:

1. **Sub-2 s voice.** Measure, then cut the remaining hops: streaming STT, a faster TTS behind the existing seam,
   speculative speaker start (Month 1; [`build/latency-analysis.md`](build/latency-analysis.md)).
2. **A validated grader.** Calibration targets per case, gold expected releases, a human-rated study and a clinician
   sign-off (Month 2; [`calibration/README.md`](calibration/README.md)).
3. **A case factory at scale.** More disease modules, a seeded persona sample with a distribution audit, an auditor
   from another model family, real ECGs and images (Month 3; [`case-generation/README.md`](case-generation/README.md)).

The numbered sections after the 3-month plan are the **full backlog**, grouped by area, each item with its status and
source.

## Next 3 months (ambitious, but each step builds on code that exists)

**Month 1: a measured, faster, safer patient**

1. *Latency to ~1.5 s p50.* Re-measure per hop with tonight's end-of-turn settings (venue baseline #173), then add
   streaming STT, a faster TTS behind the existing `TtsAdapter` seam, and a speculative speaker start on interim
   transcripts ([`build/latency-analysis.md`](build/latency-analysis.md) §3, research 15, D-CM86).
2. *Evaluation you can trust.* Gold expected releases per student line with recall / false-denial report (#89), a
   15-minute team red-team turned into regression lines (#87), a persona-drift curve over long sessions (#162), and the
   blocked consistency check and human-transcript benchmark (#6, #7) unblocked on today's turn logs.
3. *Finish the filler and avatar loop.* Listen-check the D-CM105 filler rules live, make avatar delay measurable
   (playback stamp), and run the avatar A/B once (latency-analysis §2 to §4).

**Month 2: a grader that teaches**

4. *Calibration target per case* (#197, D-CM84): each case says "an empathic student can solve this in about n turns";
   the grader reports turns to each gated item against the target, missed or late items, the lie caught, and
   efficiency ([`calibration/README.md`](calibration/README.md)).
5. *Validate with people.* A small human-rated study with medical students (#36) to validate the deterministic score
   card and the LLM judge; check the 8 to 12 turn targets against real students (D-CM83).
6. *Clinician review.* Replace "AI-reviewed" with a clinician sign-off for the authored cases and the disease modules
   (D-CM67 states the gap).

**Month 3: from four cases to a curriculum**

7. *Case factory at scale.* More disease modules (next candidates COPD exacerbation, UTI, GERD, iron-deficiency
   anaemia; #186 follow-up), a ~200-row seeded persona sample (#178), an auditor from another model family,
   structured objectives for generated cases, and statistical case sampling with a distribution audit (D-CM59, #24, #26).
8. *Real diagnostics.* PTB-XL ECG records rendered in the browser, a sourced radiology image set with an image-first
   pairing rule and a credits page (#21, #187, [`case-generation/README.md`](case-generation/README.md) §4.2).
9. *Teaching workflow.* Follow-up visits with disease progression (#27), a teacher-facing case setup built on the
   picker and personality designer (#37), and a German-language version (requirements "Later").

Preconditions that stay true for every step: deterministic rules decide what the patient may reveal; numbers never come
from an LLM; every paid run needs a human yes and a budget line.

## 1. Realism: voice, avatar, latency

| Item | Why | Status | Source |
|---|---|---|---|
| Streaming STT | ~0.1 s final instead of ~1 s; the only way to the 1.3 s stretch | researched | [latency-analysis §3](build/latency-analysis.md), research 15 |
| Faster / expressive second TTS | first audio ~1 s; ElevenLabs dropped (D-MN3), provider TBD; `TtsAdapter` seam stays | researched | D-MN3, research 11 / 15, [ideas backlog](vip-design/ideas-backlog.md) |
| Per-sentence expressive TTS (`TTS_PER_SENTENCE=1`) | tag-aware instructions per sentence | partly built (off until a listen check) | `.env.shared`, #75 (closed; no open tracker for the listen check) |
| Speculative speaker / preemptive generation on interim transcripts | start the reply before the brain is final | researched *(#218 / D-CM113: the speculative speaker on the rule plan is built, off by default (`SPECULATIVE_SPEAKER=on`); offline hit-rate estimate 51% overall, 21 to 24% on the newest free-phrasing runs (corrected with the engine's own predicate: 51% best guess, at most 57%; newest runs 21%, at most 23%; latency-analysis §6.1); live hit rate and saving unverified until the paid A/B. Preemptive generation on interim transcripts stays researched)* | latency-analysis §3 / §6, research 15 T4 / T6 / T10, #218 |
| Late brain result used for the next turn; hybrid fast path only if brain p50 > 1 s | keep the brain off the critical path when slow | researched | research 15, [ideas backlog](vip-design/ideas-backlog.md) |
| Further latency measurement: venue baseline (#173), cap check at the new 1000 ms setting, avatar A/B | numbers after the D-CM94 / D-CM95 / D-CM98 cuts; each run ~$0.10 to $0.15, needs a human yes | parked | latency-analysis §4 (the cap check there still names 1500 ms), #173 |
| Avatar delay measurable (`waitPlaybackStart` stamp) | avatar sessions understate delay today | partly built (allowlist done) | latency-analysis §2 |
| Avatar early filler (blink / nod at end of speech) | perceived latency; needs an avatar control channel | idea | latency-analysis §3 |
| Live listen check of the filler rules after the eval fixes (baseline-relative mood, slow threshold 1500 ms, no filler on social turns, max 2 in a row) | eval found ~95% fire rate and a Nina false positive before the fixes | fixes built (b03b5f6); live check open | D-CM105, [filler-eval](build/filler-eval.md) |
| Reaction-first opening and avatar lead-in | sound inside the reply stream for the avatar | partly built (#85 doing, #202 review) | #85, #202, D-CM101 |
| Patient backchannels, talk-over, proactive turn | "mhm" while the student talks; real conversation dynamics | parked | #34, requirements S-2, research 06 |
| Live avatar expansion: longer sessions (Free plan caps 3 min), per-case appearance, other providers behind the seam | avatar built and optional; scale and choice open | partly built | D-CM48, D-RM3, [research 18](vip-design/research/18-live-avatar-options.md) |
| Realtime speech-to-speech A/B against cascade | pipeline A built, A/B never run | partly built | #14 (closed: built, A/B not run), D-CM14 |
| Slow brain: persona-bounded mood arc, anti-repetition, improvised memory | off-hot-path depth; must beat the deterministic arm E | partly built (engine code, off by default) | D-CM57, D-CM61, #159, [slowbrain-experiment](build/slowbrain-experiment.md) |
| Hybrid two-speed Director (`DIRECTOR=hybrid`, `LlmAnalyzer` / `HybridAnalyzer`) and Reflector | accepted by the config schema but not implemented | idea (design only) | D-CM15 / D-CM16, [build README §2](build/README.md), #18 closed |
| Brain assesses the student (for feedback and patient reaction) | richer feedback and more realistic reactions | parked | #100 |
| Brain strict Structured Outputs | every key required, case-id enums | parked (undecided) | #127 |
| Structured pain-baseline case field | replace the negation-aware regex | parked | D-CM65 |

## 2. Case generation, imaging and diagnostics sourcing

| Item | Why | Status | Source |
|---|---|---|---|
| Statistical persona and case sampling (encounter mix, p(disease \| age, sex), SES multiplier, batch chi-square audit) | representative patient populations | parked | D-CM59, #24, [case-generation §4.1](case-generation/README.md), research 03 / 09 / 13 |
| Seeded ~200-row Nemotron excerpt incl. migration background | today only 6 hand-picked rows | parked | #178 |
| More illnesses and a disease drafter in the CLI | four modules today | partly built | #186, [spike README](../spikes/case-factory/README.md) "Open items" |
| Auditor from another model family; text-engine smoke test of generated cases | independent audit errors | idea | spike README, case-generation §4.1 |
| Structured learning objectives and indications for generated cases | objectives and orders tiles work only for authored cases | idea | spike README, CONTRACTS §1 R13 |
| Provenance / AI-review tag on the case card | data exists (CONTRACTS §1 0.3.6); card shows "unreviewed" | parked post-hackathon | D-CM90 |
| Clinician review of authored and generated cases | AI-reviewed only today | idea | D-CM67 |
| Persona enrichment bug for couple households | blocks the migraine dataset row | open bug | #206 |
| Teacher case setup UI | tutor-facing picker covers part of it | parked | #37, requirements Q-U1 |
| Real ECG from PTB-XL records, rendered in the browser | the ECG is a `PTB-XL:TBD` placeholder | researched | #21, case-generation §4.2, research 04 |
| Radiology image sourcing (NIH ChestX-ray14, RSNA, Commons) with image-first pairing and per-module acceptable image lists, CI check that the label fits the diagnosis | real images that match the case | partly built (hand-picked licensed bank) | case-generation §4.2, research 08, D-LM4, D-LM6, D-LM7, D-CM103, #134 |
| Image credits page and machine-readable credits table with licence CI | unlock CC BY-SA images properly | parked | #187, D-LM5 |
| Rule-derived per-case labs and findings (never LLM numbers), abnormal markers | consistent results for generated cases | idea | case-generation §4.2 |
| A normal-baseline image that does not give away the diagnosis | design question | idea | case-generation §4.2, #134 |
| AI-generated medical images | research advises against | researched, rejected for now | research 08 |
| Clickable exam body map (inspect, palpate, percuss, auscultate), heart / lung sounds | K10 exam part; pain figure and orders exist | parked | #21, architecture K10 |
| Body figure shows only confirmed-heard pain points | stricter leak rule for the figure | parked | #55 |
| Case-format cleanups (ICE trigger rename, split keywords, new topics, sex-conditional negatives, optional sections) | simpler authoring | idea | [ideas backlog](vip-design/ideas-backlog.md) "case-format cleanups" (from the D-CM19 review), CONTRACTS §1 0.2.6 changelog (parked for Stage 2); #170 (closed) only raised the sex-conditional negatives point; no open issue |
| Follow-up visit / disease progression; Synthea multi-visit histories | longitudinal cases | parked / idea | #27, requirements "Later", research 03 |

## 3. Evaluation, calibration and grader

| Item | Why | Status | Source |
|---|---|---|---|
| Calibration target in the case file | a grader needs "solvable in n turns per student type" | parked (stage 3) | #197, D-CM84 |
| Better grader metrics (turns to each gated item vs target, missed or late items, lie caught, efficiency) | teach pacing, not only coverage | partly built (lie pill, efficiency tile) | D-CM84, D-CM104, #196 |
| Calibration research questions (are 8 to 12 turns right; synthetic vs real "average" student; empathy-dependent gates; per-persona appraisal rate; LLM variance; difficulty levels); extend beyond the four demo personas | calibration was fitted to authored pairings only | researched (open questions) | [calibration README](calibration/README.md), D-CM82, D-CM83 |
| Score card remaining fixes (F6, F8, F9) | after the demo-critical F1 to F5, F7 | parked | D-CM104 (fixed F1 to F5, F7); no open issue (closed with #214) |
| Score card orders penalty refinements, order timing | orders tile exists; #196 still doing | partly built | #196, D-CM85 |
| Learning objectives follow-ups (judge criterion, factory audit, W8 lint) | richer objectives | parked | #169 |
| Checklist debrief against a reference path (K13) | largely replaced by the score card | parked (blocked) | #22, D-CM56 |
| Guideline source: file provider, later semantic guideline search | grounded feedback | parked | #23, requirements C-6, research 04 |

## 4. Research and validation

| Item | Why | Status | Source |
|---|---|---|---|
| Human-rated evaluation and judge validation, persona-distinctness test | proof beyond automated metrics | parked | #36, requirements OD-8 |
| Consistency check v1 and conversation benchmark vs PriMock57 / Fareez | harness code exists; issues blocked | partly built | #6, #7, [text-eval](build/text-eval.md), `packages/engine/src/eval/` |
| Online consistency checker (async per-turn flags) | today's online guards are the actor monitor and canary | parked | #35, architecture K9 |
| Persona drift benchmark over long sessions | research 02 reports drift after ~8 turns | parked | #162 |
| Gold expected releases, recall / false-denial report | measure under- and over-disclosure | parked | #89 |
| Team red-team before a freeze | regression lines from real attacks | parked | #87 |
| Bias audit: distribution and swap tests | swap runner exists (`scenarios/swap*.ts`), distribution audit not | partly built | #26, research 07 |
| Leak-proofing next steps (blind reflect input, semantic memory filter, `not_in_case` deflections, quarantined analyzer) | defence in depth | researched | research 14, [ideas backlog](vip-design/ideas-backlog.md) |
| Actor invention and lie persistence follow-ups (next-turn repair, interrupt on `out_of_role`, NLI check, `maintainStance` / `doNotAdd` fields) | fewer invented details | researched | research 16 |
| Input flagging staged path (normalise + fuzzy, done; then local embedding kNN, optional classifier head) | sturdier meta-probe detection | partly built (keyword + fuzzy) | research 17, D-CM32 |
| Improvisation classifier for invented details | label harmless vs risky inventions | idea | requirements A7a, Q-A5 |
| Process mining of the student path, Delphi-2M, FHIR export | pitch-level ideas | idea | requirements "Later / pitch only" |

## 5. Platform, configuration and operations

| Item | Why | Status | Source |
|---|---|---|---|
| Full config cleanup: one `VIP_MODE` preset table, mode keys out of `.env.shared`, root dev script, worktree `.env` link, `PORT` from config | fewer start paths and surprises | parked post-hackathon | D-CM100, #212 |
| Demo-day config freeze checklist | reproducible demos | parked | #172 |
| Privacy check of the tracked `logs/` folder | before a wider audience sees the repo | parked | #175 |
| Paid end-to-end round for what replay cannot test | live-only checks (wording, voice fidelity) | partly done (#193 closed) | [e2e-coverage](build/e2e-coverage.md), D-CM73 |
| GDPR-safe speech processing (EU provider or on-prem) | speech goes to OpenAI outside the EU today (D-CM7) | idea | D-CM7, pitch deck "Honest about limits" |
| Deployment, login, persistence | out of scope for the prototype | idea | [build README §1](build/README.md) |
| Open bugs and polish: gated ICE volunteered unasked (#199), stray space before punctuation (#198), Node 26 keep-alive tests (#188), usage collect skipping reused logs (#177) | correctness | open | GitHub issues |

## Superseded "future" items (already built)

Purpose: for readers of older team documents. Listed so old documents are not misread; details in [`ARCHITECTURE.md`](ARCHITECTURE.md).

- Live avatar (was "phase 2"): built behind `AVATAR=anam` (D-CM48, #93).
- Score card / debrief (was "Stage 2" / "out of scope"): built (D-MN4, #119, D-CM104).
- Diagnostic orders, imaging regions, image bank (was "Stage 3"): built in reduced scope (D-LM4 / D-CM53, D-LM6, D-LM7).
- Case factory and generated cases (was "Stage 3, do not start"): built behind `CASE_FACTORY=1` with live generation
  (D-MN5, D-CM54, D-CM97).
- Consistency and eval harness (was "Stage 2"): deterministic checks, lie-collapse and invented-detail metrics,
  benchmark, swap runner on `main` (D-CM76, D-CM77).
- Filler audio (was "no filler audio", build README §10): built (#85, #213, D-CM101).
