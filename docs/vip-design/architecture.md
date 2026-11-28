# VIP architecture (proposal)

By CM (clemens), from the brainstorming and research on 27–28 Nov 2026. **Proposals and research input, not team decisions**: decisions live in `coordination/DECISIONS.md`, interfaces in `coordination/CONTRACTS.md` (case schema §1 v0.2).

The three design documents: [requirements](requirements.md) · [architecture](architecture.md) · [ideas backlog](ideas-backlog.md). Research reports and their summary: [`research/`](research/README.md).

---

## Overview

Five building blocks, connected through three data structures (case file, turn plan, turn log):

```text
① Medical knowledge ──▶ ② Case factory ──▶ [Case file] ──▶ ③ Patient runtime ──▶ [Turn log] ──▶ ④ Learning feedback
   statistics, guidelines,   sample → generate     CONTRACTS §1      voice · Director ·          CONTRACTS §3      checklist debrief
   image bank, ECGs          → review (offline)                      Speaker · exam/results
                                                       └──────────────▶ ⑤ Quality & trust ◀──────────┘
                                                                         consistency checker, test suite, bias check
```

| Component | Role | Proposal |
|---|---|---|
| **Director** | Per turn: map the student's utterance to question topics → decide which facts may be said, update rapport/mood, handle lies (stated → caught) | Fast LLM tagging against the case's own small fact list + rules; state kept outside the LLM |
| **Speaker** | Turns the released facts into short lay speech with emotion tags | Fast non-reasoning frontier model, thinking off; receives a `SpeakerContext` only (CONTRACTS §1), so it can't leak |
| **Voice** | Speech in/out, turn-taking, barge-in | Research recommends a **cascade** (streaming speech-to-text → our Speaker → expressive text-to-speech) on LiveKit Agents or Pipecat; see OD-1 |
| **Results server** | Exam, labs, ECG, imaging | Lookups from the case file |
| **Consistency checker** | Splits patient sentences into claims; supported / contradicted / intended untruth / improvised non-medical | Offline in the test suite; async online flag |
| **Case factory** | Sampler → generator → reviewer | Frontier model generates, medical LLM (e.g. MedGemma 27B) reviews, human signs off |
| **Debrief** | Turn log vs. reference path | Per-item LLM judgement with quotes, after the encounter |

Principles: facts live in structured data and LLMs only choose words · results are looked up, never generated ·
every part sits behind a narrow interface so providers can be swapped (e.g. another TTS) · general patient rules
live in the Speaker prompt template, case-specific ones in the case file.

**MVP cut (Sunday 10:00 submission):** case file + 2 personas · Director + Speaker in text mode first · voice loop
with barge-in and emotion tags · body map + one lab panel + one ECG · turn log · offline consistency run for the
pitch numbers · text fallback and recorded backup demo. Everything in §2 "Later" is pitch only.

**Focus options** (pick one to go deep, others thin): (a) persona realism · (b) patient-history realism with lies
caught live · (c) case generation from statistics · (d) adherence to guidelines. (a) and (b) map directly onto the
judging criteria and are what research found least solved; (c) and (d) are mostly visible on slides.

### All components (K1–K17)

| Block | Component | MVP |
|---|---|---|
| ① Knowledge | K1 statistics tables (visit reasons, prevalence) · K17 guideline source (long-context now, semantic search later) · image bank, PTB-XL ECGs | thin |
| ② Case factory | K1 case sampler · K2 persona sampler (Nemotron + OCEAN) · K3 generator (rule skeleton → LLM narration → lay phrasings → reference path) · K4 reviewer (rules + medical LLM + human) | one offline run for the demo case |
| Case file | K5, see CONTRACTS §1 | must |
| ③ Runtime | K6 voice · K7 Director · K8 Speaker · K10 body map and results · K11 visits (later) | must (K11 later) |
| Turn log | K12, see CONTRACTS §3 | must |
| ④ Feedback | K13 checklist debrief | should |
| ⑤ Quality | K9 consistency checker · K14 bias check · K15 test suite | K15 offline run must |
| Cross-cutting | K16 frontend · swappable providers behind narrow interfaces | must |

### One student turn

1. Student speaks → voice activity detection → streaming speech-to-text, end of turn detected.
2. Director maps the utterance to question topics, updates rapport and mood, checks reveal rules and lies, and builds the `SpeakerContext` with only the facts allowed now.
3. Speaker streams a short lay reply with emotion tags → expressive text-to-speech → audio (target first audio ≤ ~1.3 s).
4. If the student interrupts, playback stops; only the part actually spoken counts as revealed.
5. Turn log line written; consistency checker runs in the background.

### Top risks for the live demo

| Risk | Mitigation |
|---|---|
| Latency > 1.5 s | Measure on the venue network on day 1; fast model, thinking off; stream a short reaction first; cached fillers |
| API failure / Wi-Fi | Hotspot; second provider behind the same interface; text mode; recorded backup video |
| Leak or contradiction on stage | Speaker sees only released facts; results only from lookups; leak probes in the test suite |
| Intended lie read as a bug | Show "scripted lie, caught at turn N" in overlay and debrief; say it in the pitch |
| Flat personality / drift | Behaviour rules per style; persona and state re-injected every turn; strongly contrasting personas |
| Speech-to-text errors, echo, cut-off students | Headset; keyword boosting from the case; tuned turn detection |
| Generated case medically wrong | Rule skeleton for numbers; medical-LLM review; medical teammate signs off |
| Integration crunch | Schemas first; text-mode loop before voice; feature freeze Sunday ~07:00 (submission 10:00) |
