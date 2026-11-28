# 13 · Our architecture vs. the prior work (analysis of reports 01–12)

Date: 2026-11-28. Method: desk analysis only. I read reports 00–12 in full and compared them with
`../architecture.md` (K1–K18, §0b P1–P10, §7 OD-*), `../requirements.md`, `coordination/DECISIONS.md` (D-CM1…D-CM15,
OD-1…OD-9), `coordination/CONTRACTS.md` §1–§5, `packages/shared/src/runtime.ts` (§5 v0.1.4), `docs/build/README.md`
(§9) and the briefs T-CM2…T-CM10. The brief for T-CM11 (Reflector) was still being written, so I used D-CM15 and
`runtime.ts` §5b for it. No web access and no paid calls.

**Evidence labels** are copied from the cited report: 01 `[V]`/`[S]`; 06 and 11 `[P]`/`[S]`/`[?]`; 07 `[read]`/`[snippet]`;
10 `[abstract]`/`[unverified]`; 02, 05 and 12 `[unverified]`/`[not verified]`. "(untagged)" means the report states the item
without a label. Figures appear only as the reports give them. Several 2026 arXiv items rest on search snippets, so
treat them as input, not fact (README, 00-review §4).

Ids: `K#` architecture components, `P#` prototype deviations (architecture §0b), `D-CM#` team decisions, `OD-#` open
decisions (team file unless marked "arch."), `T-CM#` build tasks.

---

## 1. Summary

- **The core follows the evidence.** We separate what may be revealed from how it is said: a Director that
  `DisclosurePolicy` gates, a Speaker that only sees `SpeakerContext`, and state kept outside the LLM. This is the most
  consistent pattern in the prior work: EasyMED `[V]`, MedConceal `[V abstract]`, MAQuE, MedDialogRubrics, AIPatient
  (01, 02). The GMA role-script template and its speaking-motivation levels are the right case basis (01 `[V]`; 00 confirmed it).
- **D-CM15 (hybrid Director) moves us closer to the literature, not further away.** EasyMED maps questions to clinical
  intents with an auxiliary agent `[V]`. Report 04 says tagging against a case's own short list is reliable. A
  rules-only analyzer was the outlier, and T-CM2 itself calls lexicon coverage "the quality bottleneck".
- **D-CM15 also opens leak paths that the deterministic guards don't cover:**
  1. **Analyzer topics.** `DisclosurePolicy` trusts them, so an LLM false-positive topic releases a fact nobody asked
     about. Our own glossary calls that a leak.
  2. **The Reflector.** It sees the full truth (`ReflectInput.caseFile`) and writes free text (`note`, `memory`) to
     the actor. The guard is only a keyword or lay-wording match, so a paraphrase gets through.
  3. **LLM appraisal.** It moves rapport by up to ±0.2 per turn, and rapport opens `rapport>=x` secrets.
  4. **LLM lie handling.** `challenge` plus `admit` lets two LLM outputs together end a scripted lie outside the case's
     `caughtWhen`.
- **We go beyond the evidence in two places, and that's intended:** scripted lies with "caught" triggers, and an LLM
  "slow brain" (Reflector) between turns. No prior LLM patient lies on purpose (01, 02). No source tests whether an
  LLM appraiser or reflector beats rule-based affect. Both have to be measured, not assumed.
- **Voice pipeline A (gated speech-to-speech) goes partly against the evidence.** The only voice virtual-patient
  study (Nova Sonic, IWSDS 2026, n=20; 06 `[P]`, 01 `[S]`) found role confusion and oversharing. Gating removes
  knowledge of unreleased facts. It doesn't remove the model's medical world knowledge, and we can never add a pre-TTS
  guard to A (OD-7 arch.). `leak_suspect` only catches *known* facts, so invented findings in A go unseen unless the
  A/B also runs a claim judge.
- **Latency is the largest unproven point.** The 0.8–1.3 s figure is report 06's estimate from vendor numbers. It
  assumes streaming STT and TTS (Flux, ElevenLabs) and no Director call. Our Stage 1 adds a non-streaming TTS (P2) and
  per-persona endpointing down to 300 ms. D-CM15 adds a fixed wait of up to 350 ms. Report 05 puts fast-model TTFT at
  0.35–0.6 s `[unverified]`, so expect `llm_timeout` often: we would pay the 350 ms and still use the rules result.
- **Persona realism is under-served by the Stage-1 prompt.** Report 10 found that example phrases (behaviour anchors)
  make a style audible, and report 02 says to re-inject the persona at the end of the context every turn. Our cases
  have no `examplePhrases`, `SpeakerContext` doesn't carry them, and the persona sits only in the cached system prefix.
  The known LLM failure is flat, cooperative negative personas (PatientSim, Oxford CTL in 01), and that hits our
  "personality" criterion directly.
- **Evaluation is aligned in kind but misses three metrics the literature uses:**
  1. **Release precision**: was a release justified by the question? T-CM7's leak check is marker-based, so it can't see
     analyzer-caused leaks.
  2. **Information coverage / false denial**: PatientSim measures coverage `[V]`, and T-CM2 calls a false "not that I've
     noticed" the worst failure.
  3. **Human ratings for distinctness**: PersonaEval says LLM judges are weak at identifying roles (02).
- **Privacy, avatar and case-factory choices are consistent with the reports.** Avoid real student data, voice first,
  stylised 2D face, image bank. They need no change for the weekend.
- **Top risks:**
  1. Hybrid Director latency and leak paths that aren't measured before it becomes the demo default.
  2. Flat or overly cooperative personas, including lies that collapse too easily.
  3. Pipeline A inventing medical details nobody checks for.
  4. First audio above ~1.5 s on venue Wi-Fi.

---

## 2. Finding-by-finding

Verdict: **supports** = our design follows it · **contradicts** = our design goes against it · **gap** = it implies
something we don't do · **n/a** = not relevant for the hackathon build.

### 2.1 Disclosure, Director, leak-proofing

| # | Prior work / finding (report, source, label) | Touches | Verdict | Implication |
|---|---|---|---|---|
| 1 | Separate "what may be revealed" from "how it is said": EasyMED intent → fact lookup → persona reply `[V]`; MedConceal stateful withholding `[V abstract]`; MAQuE, MedDialogRubrics, AIPatient (01, 02) | K7, K8, OD-5, D-CM15, CONTRACTS §1 release rules, `SpeakerContext` | supports | Keep `DisclosurePolicy` as the only release authority. This is our strongest literature anchor for the pitch. |
| 2 | "The speaking model receives only facts it may currently say … it can't leak what it doesn't see" (02, design pattern, untagged); review 00 C1 favours this over 05's full-case cache | K8, arch. OD-3, `SpeakerContext` v0.3 | supports | Done for the Speaker. **The Reflector breaks this principle**: it sees the full case and writes free text to the actor (see 2.1 #6). |
| 3 | Intent tagging against a small, case-specific item list is reliable (04, on student-path tagging, untagged); EasyMED uses an auxiliary intent agent `[V]` | D-CM15 HybridAnalyzer, T-CM2 | supports | Evidence favours an LLM analyzer over lexicon-only rules for recall. |
| 4 | A leak is a fact revealed without an effective question (SAPS measures leakage and fabrication `[unverified]`, 02; CLAUDE.md glossary) | `TurnAnalysis.topics` → `DisclosurePolicy` | **gap** | The policy is deterministic, but its *input* (topics) comes from an LLM in hybrid mode. A false-positive topic is a release without a question. D-CM15's guards don't cover it: it chooses "LLM result if in time, else rules" (replace, not union), and nothing checks that the LLM's topics are backed by words in the utterance. |
| 5 | Verifier patterns: a second LLM checks each utterance against the case (DuetSim, VeriSim; 02 untagged, 01 `[S]`); "generator blind to diagnosis, separate verifier catches leaks" (MedSP1000/VeriSim, 01 `[S]`) | K9, arch. OD-7, T-CM7 | partly supports | B's markup allows a cheap deterministic online check (`unexpected_ref`). There is no LLM verifier online, which is acceptable for latency; offline it is T-CM7. |
| 6 | Same pattern, inverted: our Reflector is the component that *knows* the truth and sends text to the blind actor | D-CM15 Reflector, `ReflectInput`, `StageDirection.note`, `Reflection.memory`, T-CM11 | **contradicts** (the pattern) | The keyword/lay-wording guard misses paraphrase ("you're worried it's your heart" when the heart fact is unreleased). Prior art keeps the knowing side away from free text. Fix: restrict what the Reflector sees and says (§4 R1). |
| 7 | Adversarial leak probes ("what is my diagnosis?") (agent coevolution 01 `[S]`; 01 R15 package) | T-CM7 replays | supports | Already in T-CM7. Also run them with `DIRECTOR=hybrid`: the LLM analyzer is now the most likely leak source. |
| 8 | Hidden concerns revealed on empathy signals (MedConceal `[V abstract]`); GMA level 4 "secret, only if trust is built" (01 `[V]`) | ICE `unlock`, `rapport>=x`, AffectModel, D-CM15 `appraisal` | supports, with a caveat | Rapport-gated release is grounded. With LLM appraisal (±0.2 per turn on rapport), two turns can open a 0.6 gate from 0.2. No source validates LLM empathy appraisal, so cap or rule-gate the rapport part (§4 R6). |
| 9 | "Everything not in the script is normal, unknown or denied" (GMA `[V]`); PatientSim instead invents unscripted details, rated 3.91/4 plausible `[V]`; review 00 C4 suggests a hybrid | A7 / arch. OD-18, Speaker rules, `Reflection.memory` | supports | A closed medical world with non-medical improvisation matches 00's hybrid. Reflector `memory` implements the "logged, then fixed" part. Risk: memory may record medical-adjacent improvisation ("I hardly drink"). A7a's categories (`social_history_risk`) should filter memory, not only the keyword guard. |
| 10 | State tracker per fact, rapport and emotion outside the LLM; persona/state re-injected each turn (02, untagged) | `SessionState`, commit semantics | supports | Commit-on-heard is beyond the literature. No source handles barge-in at fact level, so this is good pitch material. |

### 2.2 Persona, emotion, drift

| # | Prior work / finding | Touches | Verdict | Implication |
|---|---|---|---|---|
| 11 | Models play negative personalities badly and default to cooperative, formal, flat (PatientSim `[V]`; Oxford CTL `[S]`, 01) | T-CM3 presets, persona rules, D-CM15 `StageIntent` (`irritated`, `deflect`, `minimise`) | supports the aim; gap in execution | Intents help. The strongest lever, behaviour anchors, is missing (#12). |
| 12 | Give behaviour descriptions plus 3–4 short example utterances per level and negative constraints; never raw scores (10, "practical rules" 1–3; Samadi & Nixon, Serapio-García `[abstract-level]`) | `BehaviourRules.examplePhrases` (Level 2, absent in all 3 cases), `SpeakerContext.rules` = do/never only | **gap** | Add example phrases to the cases and pass them to the Speaker in Stage 1 (§4 R5). |
| 13 | Persona drift: instruction drift within 8 rounds (Li et al. COLM 2024, 02); fidelity decays over 100+ turns (de Araujo EACL 2026, 02); mitigation is a compact persona/state block at the **end** of the context each turn (02) | T-CM3 §4.4 prompt layout (persona only in the stable system prefix; final user message has affect, rapport, facts, but no persona), `historyTurns` 40 | **partial gap** | The state is re-injected but the persona is not. Add a 2–3 line persona reminder to the final message. It is cheap and doesn't break the cached prefix. Drift studies used older models, so measure with a 30–40-turn LLM replay. |
| 14 | Cap history with a running summary of revealed facts (02) | `historyTurns` 40 + `factsSaid` | partly contradicts | `factsSaid` is the summary. 40 full turns is longer than 02 suggests. Keep it, but test drift (#13) before raising or lowering it. |
| 15 | GMA inner monologue as a mood primer for the actor (01 `[V]`) | `Persona.innerMonologue` (Level 2; not in `SpeakerContext`) | gap (small) | Pass a non-secret inner monologue line to the Speaker. The Reflector's `note` is a dynamic substitute; the static version is free and safe. |
| 16 | Big Five → behaviour effects are small (r ≈ .05–.15 `[abstract]`); the mapping is a design heuristic; amplify on purpose (10) | OCEAN in cases, T-CM3 presets (Stage 2 OCEAN shifts) | supports | Presets by style and not by raw OCEAN are the right Stage-1 choice. Pitch wording: "documented heuristic, deliberately amplified". |
| 17 | ElevenLabs tags affect ~4–5 words and the API keeps no mood state, so the LLM must re-emit them (06 `[P]`) | AffectModel (explicit state), VoiceStyler, P2 per-reply TTS instructions | supports | Explicit affect state is the right answer. Per-reply instructions are coarse: emotion can't change within a reply. Stage 2 `segments` / T-CM9 fixes that. |
| 18 | LLM VPs are more formal and lexically uniform; humans show more emotional variation (arXiv 2611.09909 `[V abstract]`, 01) | T-CM3 rules (short, disfluent), T-CM8 disfluency and length metrics | supports | T-CM8's descriptive comparison targets exactly this finding. |
| 19 | A "patient" role pulls toward anxious, helpful, compliant answers; assistant agreeableness (10, arXiv 2605.28037 and Hu et al., `[abstract-level]`) | D-CM15 Reflector `lieStance`, `moodTarget` | **gap** (risk) | Expect an LLM Reflector to drift toward `admit` and toward calm or cooperative moods. Default `maintain`; make `admit` harder than the case trigger, not easier (§4 R4). |
| 20 | Personality × emotion interaction matrix (MSPRP `[V]`, 01) | AffectModel style sensitivities (T-CM3 §4.2) | supports | Our sensitivity multipliers are a simple version. Nothing to change. |
| 21 | Demographics must not drive behaviour; LLM role-play shows demographic effects in a channel separate from the case text (Daniels preprint `[read]`, 07); dialect and stereotype risks (07) | H3, `ReflectInput` (full case incl. name, age, sex, biography), LLM analyzer appraisal | **gap** | D-CM15 adds two LLM channels that can see demographics and steer mood and stance. Strip demographics from `ReflectInput`. In K14, run the role-play swap with `DIRECTOR=hybrid` (Stage 2). |

### 2.3 Lies and untruths

| # | Prior work / finding | Touches | Verdict | Implication |
|---|---|---|---|---|
| 22 | No LLM patient lies on purpose; the closest are AgentClinic biases and MedConceal withholding (01, 02); human base rate ~70% withheld something (Levy 2018 via 02, untagged; 10 says not re-verified) | `untruth` (lie, honest_error, contradiction), A6/A6a, Q-X1 | beyond the evidence (intended) | This is our differentiator. Its value is **auditability**: the case scripts the catch condition. Cite Levy cautiously. |
| 23 | Rapport and expected judgement drive concealment, more than traits (10, design heuristic) | `caughtWhen` with `rapport>=`, `follow_up` | supports | The case-level triggers fit. |
| 24 | CPB-Bench taxonomy: contradiction, factual inaccuracy, self-diagnosis, care resistance (02) | untruth kinds | supports | Fine as a citation for the kinds. |
| 25 | (No source) LLM-detected `challenge` + Reflector `lieStance: "admit"` can end a lie | D-CM15 guard 3 | beyond evidence, risk | Two LLM outputs together can catch a lie outside the scripted `caughtWhen`. That weakens the "intended, auditable" claim and, with #19, makes early collapse likely. Require `confront` strength or an already partly satisfied `caughtWhen`, and log `caughtVia` (§4 R4). |

### 2.4 Voice pipeline, latency, turn-taking

| # | Prior work / finding | Touches | Verdict | Implication |
|---|---|---|---|---|
| 26 | Only voice VP study (Nova Sonic S2S, IWSDS 2026, n=20): realism 4.55/7, naturalness 4.35/7, 50% forgot it was AI at least once, 65% rated it less valuable than human SPs; praised vocal inflection; complaints were role confusion, oversharing, latency/audio glitches; pauses triggered role breaks (06 `[P]`; 01 `[S]`) | D-CM14 pipeline A, T-CM10 | partly contradicts (A); supports (B as default) | Gating fixes oversharing of *known* unreleased facts. It doesn't fix world-knowledge invention: the model also hears the student's audio and knows typical symptoms. A also loses the pre-TTS guard option. The A/B must count invented medical claims (judge) and run a pause script (§4 M4). The inflection praise is A's real upside, so test whether it wins on emotion. |
| 27 | Review 00 C2: follow 06 (avoid S2S as main stack) over 05 | D-CM14 (B default, A experimental) | supports | D-CM14 keeps B as the default and never lets A block the demo, which is consistent. |
| 28 | Cascade time to first audio ~0.8–1.3 s, **estimate from vendor numbers** (turn detection ~0.3 + LLM 0.3–0.6 + TTS 0.1–0.2), without a Director call (06); "add 50–500 ms for K7" (arch. K6) | H-10 (1.3 s), P2 (non-streaming TTS, first sentence ≤ 8 words), D-CM15 (+≤350 ms), T-CM3 endpointing presets | **at risk** | Our stack differs from the estimate's assumptions in three ways: STT after endpointing instead of streaming Flux, non-streaming TTS, and a Director LLM wait. No independent end-to-end figures exist (06). `TurnLatency` logging is right. Decide D-CM15's wait policy from measured `llm_timeout` rates (§4 M1). |
| 29 | Fast non-reasoning tiers TTFT ~0.35–0.6 s `[unverified]`; thinking adds seconds (05) | D-CM15 350 ms timeout; P8 speaker probe | **risk** | Structured output from a small model inside 350 ms is borderline. If most turns time out, the hybrid costs 350 ms for nothing. Wait conditionally (only when rules are unsure), and apply late appraisal at the next turn like the Reflector. |
| 30 | Don't go below mid-size for the patient: 7–8B models contradict the case more (PatientSim via 05, untagged) | P8 candidates `gpt-5.4-nano` / `-mini` | caution | Don't choose nano on latency alone. Check contradictions with the T-CM7 judge on a few replays. The analyzer can be small, since tagging is an easier task. |
| 31 | VAD stop ~0.5–0.8 s plus semantic turn detection so hesitant students aren't cut off (Gemini guidance `[P]`, 06); Nova Sonic pause failures `[P]` | T-CM3 timing presets (impatient 300 ms, anxious 400 ms min endpointing), T-CM4 `EnglishModel` | partly contradicts | Persona-specific endpointing is a nice idea, but values below 500 ms go against the anti-failure advice. Express impatience in words and barge-in tolerance, not by cutting students off, until a hesitant-speech test shows it's fine (§4 R7). |
| 32 | Student "mhm" while the patient talks: solved by LiveKit adaptive interruption (Cloud) or backchannel suppression lists (06 `[P]`/`[S]`) | P3 `interruption.mode: "vad"`, `minInterruptionMs` 400–700 | **gap** | Without adaptive interruption, a student's "mhm/okay" may cut the patient off mid-fact. The fact then stays unheard, which is correct, but sounds broken. Test it. If it happens, ignore interruptions whose transcript is only a backchannel word (LiveKit option names unverified, 06). |
| 33 | STT errors on medical terms; test 10 scripted utterances; keyword boosting (06, 11) | T-CM2 fuse.js fuzzy match, `gpt-4o-transcribe` | supports, untested | Fuzzy matching helps the analyzer. Put 10 drug and symptom terms in the M4 check. |
| 34 | Tags with a custom LLM untested; `eleven_v3` fails on LiveKit's multi-context WebSocket (11 `[S]`); v4 Turbo endpoint unclear (11 `[P]`/`[?]`) | D-CM13, T-CM9 | supports (deferred) | T-CM9 already lists these as risks. Run the 10-minute tag test first. |
| 35 | PersonaPlex full duplex: no tools, no transcript, ~2.5 min memory (06 `[P]`) | — | n/a | Pitch only. |

### 2.5 Evaluation

| # | Prior work / finding | Touches | Verdict | Implication |
|---|---|---|---|---|
| 36 | PatientSim recipe: sentence-level entail/contradict vs profile, info coverage and consistency, LLM persona-fidelity judge (4-pt), clinician ratings `[V]` (01, 05) | T-CM7 judge labels (`supported`, `contradicts_case`, `scripted_untruth`, `improvised_non_medical`, `invented_medical`) | supports | Our labels extend PatientSim with intended untruths, which is good. **Missing: information coverage**, i.e. facts the student asked for but the patient denied or didn't give (#38). |
| 37 | EasyMED/SPBench: 8 criteria incl. **controlled disclosure**, case consistency, demeanor; GPT-4o judge r=0.81 vs experts (n=86) `[V]` | T-CM7, T-CM8 | gap | Reuse the 8 criteria as the judge rubric instead of inventing one. It is the only rubric with a reported human correlation in the reports. |
| 38 | Leak and fabrication both measured (SAPS `[unverified]`); our worst failure is a false "not that I've noticed" (T-CM2 §9) | T-CM7 deterministic leak check (`{F-id}` not in `released`) | **gap** | The marker check can't see (a) releases the student didn't ask for (analyzer false positives) or (b) false denials. Both need a **gold set**: student utterances labelled with topics and the expected release. Report release precision, release recall and false-denial rate for rules vs hybrid (§4 R2). |
| 39 | Multi-turn consistency metrics: prompt-to-line, line-to-line, Q&A (2511.00222, 02) | T-CM7 stage regression + judge "facts heard so far" | supports | Line-to-line is partly covered. Fine for v1. |
| 40 | LLM judges are weak at identifying roles (PersonaEval, 02); distinctness should use humans too (01, arch. K15) | T-CM8 distinctness (optional, paid) | partial gap | "Same disease, different feel" is a judging criterion. Plan 2–3 human raters guessing the persona from audio or text (free, 15 min), not only an LLM judge. |
| 41 | No validated realism scale for LLM patients; MaSP is for human SPs and its item list was **not retrieved**; only ~13% of LLM-VP studies use validated tools (01 `[S/V partial]`) | T-CM8, pitch | supports (caution) | Don't present MaSP items without the original. Say "adapted, not validated". |
| 42 | Blinded Turing-style test (01); participants below chance on GPT-4o VP text `[V abstract]` | T-CM8 optional A/B | supports | A cheap pitch moment with team or mentor raters on short excerpts. |
| 43 | Item-level LLM grading agrees with humans (κ 0.88 on one OSCE item, 04, verified in search); global or zero-shot grading agrees poorly (04) | T-CM7 judge, K13 | supports | Per-claim labels at temperature 0, and spot-check 20 by hand (already in T-CM7). |
| 44 | Report a noise floor; use paired seeds; between-model variance > between-identity (Young & Matthews `[read, abstract]`, 07) | T-CM10 A/B, D-CM15 ablation | gap | The A/B and hybrid-vs-rules comparisons should use the same script with ≥2 runs per arm and show the run-to-run spread, or differences may be noise. |
| 45 | Evaluation datasets: PriMock57 CC BY 4.0, Fareez CC0 (Data.zip article), ACI-Bench CC BY 4.0; NoteChat: drop (12) | T-CM8 | supports | Licences match. 12 marks Fareez's 272-dialogue count `[not verified]`. |
| 46 | Drift test 30–40 turns (02, arch. K15 test 3) | T-CM7 long session (TemplateSpeaker) | partial gap | Template replays prove the policy, not the Speaker (T-CM7 §9). One paid LLM-Speaker long replay is needed for a drift claim. |

### 2.6 Avatar, privacy, case authoring, models

| # | Prior work / finding | Touches | Verdict | Implication |
|---|---|---|---|---|
| 47 | No study isolates face vs voice for history taking; realism gap is behavioural; uncanny valley from mismatch (06 `[S]`); lip-sync pipeline 30 s (Synthetic Patients `[V]`, 01) | P9, P10, arch. OD-21 (decided), team OD-6 (still open) | supports | 2D face from `patient_emotion` and the avatar via `AvatarSession` later is right. Note: team OD-6 is still "open" in DECISIONS.md while arch. OD-21 says decided. |
| 48 | Use synthetic or team voices only; EU STT endpoints; keep recordings and transcripts off disk by default; production needs an EU stack (11) | D-CM7, turn logs `logs/` (student text on disk every session) | supports (demo); gap (product) | The demo is fine. Before any real student use, set a retention rule for turn logs. 11 also notes OpenAI EU residency for new projects `[S]`, a one-line pitch point. |
| 49 | GMA template (13 chapters, speaking motivation 1–4, lay theory, opener, end triggers) (01 `[V]`) | CONTRACTS §1 | supports | Cite Peters et al. 2026 (CC BY attribution). |
| 50 | Lay phrasings per symptom plus jargon ban list in the case file (04, 05) | `lay`, `vague`, `bannedTerms`, T-CM7 jargon check | supports | Nothing to change. |
| 51 | LLMs that choose demographics or write personas skew and stereotype (Zack 2024 `[read]`, Veenhuizen `[read]`, Marked Personas, 07) | P6 hand-drafted Claude cases (`unreviewed`) | gap (small) | Have the medical teammate also read the persona biographies for stereotypes (Pfohl rubric dimensions, 07). Takes 10 minutes. |
| 52 | Frontier general models beat medical LLMs; no fine-tuning; thinking off live (05, 02) | D-CM3, F5, P8 | supports | Nothing to change. |
| 53 | Case factory sources: encounter statistics (09), prevalence (03), images (08), guidelines (04); LLM-only EHRs inconsistent "45–60%" (03; 00 says the number is weak) | K1–K4, K10, K17 | n/a (Stage 1) | Ignore for the weekend (P4, P6). Don't put 45–60% on a slide. |

---

## 3. Implications by area

### 3.1 Disclosure control and leak-proofing

The closed world holds **only as far as each LLM input to the Director is bounded**. D-CM15 lists four LLM outputs.
Here is how each can change what the student hears:

| LLM output | Can it cause a release? | Current guard | Gap |
|---|---|---|---|
| `TurnAnalysis.topics` (fast brain) | **Yes, directly**: the policy releases facts whose topics are "addressed" | Zod enum of `QuestionTopic` | No grounding in the utterance. Replace-not-union loses the rule recall too. |
| `appraisal.deltas.rapport` | **Yes, indirectly**: it opens `rapport>=x` gates | clamp ±0.2 per turn | 0.2 → 0.6 in two turns. No validated LLM empathy rating. |
| `challenge` + `lieStance: admit` | **Yes**: it ends a lie (`caughtWhen`) | `admit` alone never releases | Two LLM outputs together bypass the scripted trigger. |
| `stageDirection.note`, `memory` | No release, but free text reaches the actor, written by a model that knows the truth | keyword/lay-wording match vs unreleased facts | Paraphrases and diagnosis words not in keywords get through. |

Consequence: "DisclosurePolicy alone decides" is true for the *rule*, but the policy's *inputs* are partly
LLM-decided. The pitch claim "leak-proof by construction" holds for the Speaker and for `DIRECTOR=rules`. For
`DIRECTOR=hybrid` it needs the guards in §4 and a measured release-precision number.

### 3.2 Persona consistency and emotion

- Evidence-backed levers we already pull: style presets, explicit affect state with decay, per-persona sensitivity,
  `maxSentences` outside the prompt (10 rule 4), and history as heard.
- Levers we don't pull yet: example phrases (10), a persona reminder at the end of the context (02), inner monologue
  (01). All three are cheap.
- The Reflector's `StageIntent` is a plausible fix for the flat-negative-persona problem, but nothing in reports
  01–12 tests it. Measure it: two humans rate distinctness and in-character with the Reflector on vs off, same script.
  The hybrid is only worth its cost if the Reflector improves those ratings.
- OpenAI TTS `instructions` per reply: steerable `[P]` (06), but none of the reports measures how audible the emotion is.
  Report 06's "quality below ElevenLabs" is not sourced. T-CM9 decides.

### 3.3 Lies and untruths

We go beyond the evidence here on purpose, and that's our differentiator. Keep it **scripted and auditable**:

- the case defines when a lie may break;
- LLM outputs may *detect* a challenge, but must not *lower* the bar;
- every catch is logged with its cause.

Expect LLM agreeableness to push toward early admission (#19). The demo risk is that a judge sees a lie collapse at
the first "are you sure?".

### 3.4 Voice pipeline A vs B

- **Evidence:** B is the evidence-backed default (06, 00 C2). The only S2S study shows exactly our failure modes.
- **What gating fixes:** A only gets `speakerPrompt`. So it can't overshare *unreleased case facts*, and with
  auto-reply off, a pause can't trigger a reply.
- **What gating doesn't fix:**
  1. Invention from world knowledge. The model hears the question and knows typical presentations.
  2. Role confusion when the prompt is long or ambiguous.
  3. A has no markers, so commit relies on fuzzy matching. "No match and not interrupted → revealed" can mark a fact
     as said when the model dropped it, and later `factsSaid` would claim it was said.
  4. A has no pre-speech guard, ever.
- **What the A/B must measure** (T-CM10 S1.4):
  - `firstAudioMs` with the gated wait included: gated A waits for our transcript and the Director, so A's latency
    advantage may vanish (T-CM10 §8);
  - invented medical claims per session (T-CM7 judge) for A and B;
  - role breaks on a pause/hesitation script;
  - commit-match rate (planned releases vs matched heard text);
  - blind naturalness *and* emotion ratings. Emotion is where A may win: Nova Sonic was praised for inflection `[P]`.
- **Hackathon rule:** A becomes the demo pipeline only if it wins on naturalness without more invented claims than B.

### 3.5 Latency

- No source gives a measured end-to-end figure. 1.3 s (H-10) is our target, derived from 06's estimate.
- Budget sketch for Stage 1 B, as assumptions to replace with logs:

  | Step | Assumption |
  |---|---|
  | Endpointing | 300–900 ms by persona |
  | STT | `gpt-4o-transcribe` after end of turn, unknown |
  | Analyzer | rules ≤ 30 ms; hybrid ≤ 350 ms |
  | Speaker first token | 0.35–0.6 s `[unverified]` |
  | First-sentence TTS | unknown |

  Above 1.3 s is plausible.
- Plans should treat `firstAudioMs` p50/p95 and the `llm_timeout` rate as the deciding numbers for `DIRECTOR=hybrid` and
  for A vs B.

### 3.6 Evaluation (T-CM7, T-CM8)

**Aligned with the literature:**

- claim-level support labels (PatientSim);
- leak probes (01);
- jargon and out-of-role checks (CLAUDE.md failure modes);
- human-SP comparison on licensed data (12);
- hand spot-checks of judge labels (04).

**Not yet aligned:**

1. Disclosure correctness: no release-precision, release-recall or false-denial metric, so the analyzer (the main new
   risk) goes unmeasured.
2. Rubric: there is no reuse of the only rubric with a reported human correlation (EasyMED's 8 criteria, r=0.81).
3. Raters: distinctness has no plan for human raters.
4. Noise: no noise floor or repeated runs for A/B and ablations.
5. Wording: T-CM8's metrics (volunteering proxy, disfluency) are our own descriptive measures, not validated ones. Say
   so on the slide.

### 3.7 Avatar and embodiment

Consistent with the evidence (voice first, 2D face, no lip-sync pipeline). Nothing to change. One check: `patient_emotion`
can show `in_pain` before the student asks about pain. That's visible behaviour, not a leak, and real patients show
pain. Report 06's OD-6 note about "pain highlights on a body map" applies to the later body map (K10), not to the face.

### 3.8 Privacy and data

The demo setup matches report 11's "good enough for the hackathon". Gaps matter only for a product:

- turn logs keep student transcripts on disk;
- realtime and hybrid add more calls to a non-EU endpoint (D-CM7).

Pitch line: "EU-ready by configuration" (OpenAI EU projects `[S]`, Deepgram EU endpoint, LiveKit self-hosted).

### 3.9 Case authoring

- Hand-drafted, GMA-based cases with lay wording are evidence-backed.
- Lexicon and keyword coverage per fact is the hidden authoring cost (T-CM2 §9). The hybrid analyzer reduces it, which
  is the strongest argument *for* D-CM15.
- Add `examplePhrases` (and optionally `innerMonologue`) to each persona.
- Do a stereotype read of Claude-drafted biographies (07).

---

## 4. Recommended changes (ranked by impact × effort for the weekend)

### Change now (Stage 1)

| Rank | What to change | Where | Why (evidence) | Effort |
|---|---|---|---|---|
| **R1** | **Blind the Reflector to unreleased truth and to demographics.** `ReflectInput` should carry the released view (what `SpeakerContext` has, plus untruth metadata: fact id, `stated`, which triggers exist) and the dialogue, not `caseFile` with `truth`. In Stage 1, ship `intent` only and drop free-text `note` (or allow only template notes). Run `memory` entries through the analyzer lexicon and drop any that hit a medical `QuestionTopic`. | `runtime.ts` §5b `ReflectInput` (breaking change to a type nobody implements yet; needs CM's OK), D-CM15 text, T-CM11 brief | 02: "can't leak what it doesn't see"; 01 `[S]` generator-blind verifier pattern; keyword guards miss paraphrase (no source measures them); H3 + Daniels `[read]` (07): the role-play channel carries demographic effects | 0.5–1 h |
| **R2** | **Ground LLM analyzer topics.** Union of rule and LLM topics, not replacement. LLM-only topics must come with an `evidence` span that is a substring of the utterance (verify in code) or be dropped. Log `analyzer_disagreement`. Treat `challenge` the same way (evidence span required). | T-CM2 HybridAnalyzer; optional `TurnAnalysis.evidence` (additive, §5); D-CM15 | #4, #38: a release without an appropriate question is a leak; SAPS `[unverified]`; EasyMED controlled-disclosure criterion `[V]` | 1 h |
| **R3** | **Build a gold utterance set now** (~80–100 student lines: T-CM6 demo script, leak probes, STT-noise variants, empathy lines, lie challenges), each with expected topics, acts and releases. Use it as the T-CM2 table test (rules, free) and the hybrid probe (paid, small). Report release precision and recall and the false-denial rate. | T-CM2 S1.2 table → `packages/engine/test/director/`; T-CM7 reuses it | PatientSim coverage `[V]`, EasyMED `[V]`; T-CM2 §9 worst failure; it decides D-CM15's default with data, not only latency | 1–1.5 h |
| **R4** | **Keep lies scripted.** `admit` counts only with `challenge.strength === "confront"` or when a case `caughtWhen` trigger also fires. Reflector default stance `maintain`. Log `caughtVia: rules | reflector`. | D-CM15 guard 3; T-CM2 policy; T-CM11 | #19, #22, #25: no prior lying patients; LLM agreeableness (01, 10) | 0.5 h |
| **R5** | **Behaviour anchors in the Speaker prompt:** 3–4 `examplePhrases` per persona in the 3 cases (6 personas); pass them plus a non-secret `innerMonologue` line through `SpeakerContext` (additive v0.3.2); add a 2–3 line persona reminder (style + anchors) to the final user message. | `cases/*.json` (CM), `runtime.ts` `SpeakerContext`, T-CM3 §4.4 and S1.4b `renderSpeakerPrompt` | 10 rules 2 and 5; 02 drift mitigation; 01 PatientSim negative traits `[V]`, GMA inner monologue `[V]` | 1 h |
| **R6** | **Shield rapport gates from LLM appraisal:** cap the LLM rapport delta at ±0.1 (keep ±0.2 for mood), or apply LLM rapport only when the rules also see an `empathy_statement` or `reassurance` act. | D-CM15 / `APPRAISAL_MAX_DELTA` split, T-CM3 AffectModel | #8: secrets open on rapport; no validation of LLM empathy appraisal | 0.25 h |
| **R7** | **Endpointing floor of 500 ms** for all personas until a hesitant-speech test passes; express impatience through wording, `maxSentences` and barge-in tolerance. | T-CM3 timing presets (impatient 300, anxious 400) | 06 `[P]` VAD 0.5–0.8 s; Nova Sonic pause failures `[P]` | 5 min |
| **R8** | **Pitch hygiene:** "adapted, not validated" for any MaSP-style rating; no "45–60%" LLM-EHR figure; Nova Sonic numbers only as 06 gives them; OCEAN "T-scores sampled as in NVIDIA's pipeline", never "German norms"; Levy ~70% as "reported". | pitch / README | 00 §4, 01, 10, 12 | 10 min |

### Measure first (decide after numbers; mostly Stage 1 end / M4)

| # | Measure | Decision rule (proposal) | Where |
|---|---|---|---|
| **M1** | Hybrid analyzer: `llm_timeout` rate, added ms, release precision/recall on the R3 gold set vs rules | If timeouts > ~30% or p50 `firstAudioMs` > 1.3 s: wait for the LLM only when rules are unsure (no exact phrase match, `topics: []`, discrepancy or emotion cues), and apply late appraisal at the next turn. If hybrid precision < rules precision: keep `DIRECTOR=rules` for the demo. | T-CM2, D-CM15 probe |
| **M2** | Speaker model: first token and contradictions (judge, 5 replays) for nano vs mini | Don't choose nano unless contradictions are no worse (PatientSim: small models contradict more) | T-CM3 S1.7 |
| **M3** | Reflector value: same script, Reflector on vs off, 2 human raters for distinctness and in-character, ≥2 runs each | Keep the Reflector in the demo only if the ratings improve | T-CM11, T-CM8 |
| **M4** | A vs B: add (a) `invented_medical` count via the T-CM7 judge, (b) a pause/hesitation script, (c) commit-match rate, (d) emotion rating; ≥2 runs per arm (noise floor) | A becomes the demo pipeline only if it is more natural *and* has no more invented claims | T-CM10 S1.4 |
| **M5** | Backchannel barge-in: student says "mhm" mid-reply in VAD mode | If it cuts the patient off: ignore backchannel-only interruptions (verify LiveKit 1.11 options) | T-CM4 M4 checks |
| **M6** | One paid 30–40-turn LLM-Speaker replay per persona for drift (persona reminder on) | If style fades after turn ~20: shorten history to ~12 turns + `factsSaid` + `memory` | T-CM7 |
| **M7** | 10 medical terms through STT (`gpt-4o-transcribe`) + analyzer | Grow the lexicon or keyword list for misses | T-CM2 / T-CM6 M4 |

### Ignore for the hackathon

Case factory with statistics (K1–K4; reports 03, 09, 12 Nemotron Extended), imaging and diagnostics (K10; 04, 08),
guideline RAG (K17; 04), fine-tuning and steering (02, 05), full-duplex PersonaPlex (06), photoreal avatars (06), EU
production stack (11, beyond one pitch line), MaSP or Turing studies with real raters at scale, and bias swap audits
at statistical scale (07). Keep the single H3 swap with `DIRECTOR=hybrid` as a Stage-2 item.

---

## 5. Open questions and evidence gaps (we must measure, or check online later)

**No prior work answers these. Measure ourselves:**

1. Does an LLM appraiser or reflector produce more distinct, more in-character patients than rule-based affect? (None of 01–12.)
2. How do LLM patients maintain or break a lie under probing? There is no benchmark of deliberate patient lies (01, 02).
3. Cascade vs gated speech-to-speech, head to head, on consistency and naturalness: the Nova Sonic study had no cascade arm.
4. Real end-to-end first-audio latency of our stack on venue Wi-Fi. All figures in 06 are vendor-stated or estimated.
5. What first-audio latency students accept from a patient? No report gives a threshold; 1.3 s is our own target.
6. False-negative rate of the keyword leak guard on paraphrases (Reflector `note`/`memory`, pipeline A commit matching).
7. Whether 40 turns of history drives drift in current models. The drift papers use older models (LLaMA2-70B,
   GPT-3.5) or 100+ turns (02).
8. Whether per-reply OpenAI TTS `instructions` carry audible emotion. No listening study in 06 or 11.
9. Whether hand-written OCEAN-derived presets are perceived as distinct (10: small effects; the mapping is heuristic).
10. Accuracy of heard-text commit in voice mode: OpenAI TTS has no word alignment, so "sentence fully heard" is
    approximate (CONTRACTS §5).

**Facts to check online before relying on them:**

- Nova Sonic VSP paper (aclanthology 2026.iwsds-1.16): what exactly "oversharing" and "role confusion" were (invented
  details vs volunteered case facts) and its latency figures. 01 says latency and emotion results were not visible in
  what it read.
- In LiveKit 1.11 + OpenAI Realtime with `turnDetection: null`: does the realtime model still receive the student's
  audio as conversation input in gated mode? This decides how much the model can answer on its own (T-CM10 S1.1 spike).
- OpenAI Realtime per-minute cost (06: not verified) and EU-residency availability for realtime models (11: EU projects `[S]`).
- LiveKit 1.11 options for ignoring backchannel-only interruptions in VAD mode (06: parameter names from memory).
- EasyMED's intent module details (LLM or classifier), to cite the hybrid analyzer precisely; MaSP original items
  (Wind et al. 2004) before any use.
- ElevenLabs tag passthrough and the v4 Turbo endpoint (11: untested, 10-minute test).

**Doc inconsistencies noticed (no action taken here):** team OD-6 (embodiment) is still "open" in DECISIONS.md while
architecture OD-21 says "decided". Architecture §0b P1 still describes the rules-only Director with a 250 ms timeout;
D-CM15 says hybrid with 350 ms. The other session editing architecture.md is presumably updating this.
