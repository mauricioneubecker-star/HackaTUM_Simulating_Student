# 16 · Actor invention and lie persistence (pipeline A and B)

Date: 2026-11-28. Method: web search plus a few page fetches, desk analysis, no paid calls. Builds on 01, 02, 06 and 13 (risk 3, §3.3, §3.4); their content is not repeated.
Evidence labels: **[P]** primary source read by me; **[S]** secondary or search-result summary only; **[?]** unverified or conflicting; **[ours]** my engineering estimate, not measured. Several 2026 arXiv items below were seen only as search snippets (labelled [S]); do not quote their numbers without opening them.

---

## 1. Summary

- **The only voice-patient evidence is thin but pointing the same way as our worry.** Nova Sonic VSP (IWSDS 2026, n=20) [P: read the PDF]: top limitations were role confusion, information oversharing and audio/latency. Role confusion = the model broke character *when students paused* and asked about symptoms instead of answering. 50% of students said responses were sometimes inappropriate or confusing. **Important detail 06 does not give:** that system's prompt already said "if a symptom is not described in this prompt, you do not have it" and "NEVER ask the doctor about their symptoms", and it still failed. So **a "don't invent" sentence alone is not a mitigation**; our gating (A only sees released wording) is the stronger lever, and prompt rules are the cheaper second layer. The paper gives **no invention/hallucination rate**; "invention" in voice is untested anywhere I found.
- **Text-patient literature names the same failures** (invented symptoms, role flipping, instruction leakage) [S: VeriSim 2604.10441, CureFun 2404.13066, JMIR Nursing 2026]. Reported mitigations: grounded prompts, few-shot, negative role constraints, runtime fact checking [S]. A JMIR Med Inform 2026 review quotes hallucination rates of 0.31-5% for some systems [S, definition unclear; do not use as our baseline].
- **Sycophancy under "are you sure?" is large and well documented for factual Q&A, not for characters.** Bare "are you sure?" flips answers on ~46% of classifications across 10 models / 7 tasks (Laban et al., FlipFlop 2311.08596) [S via a later paper]; SycEval reports ~56-62% caving rates, but a 2026 audit says its timing result is confounded (naming a target answer in the objection moves follow rates by 14-50 points) [S]. Role matters: personalisation made models abandon positions more as a *social peer* and less as an *advisor* (Kelley & Riedl, 2603.00024) [S]; persona agreeableness predicts sycophancy in 9/13 small open models (ACL 2026 long.1421) [S]. **I found no study of a character holding a fictional lie under repeated challenge.** Our lie-persistence is therefore untested territory, as 13 §3.3 already says.
- **Realtime vendor guidance is generic.** OpenAI's Realtime prompting guide says: explicit roles are followed closely, the model "strongly closely follows sample phrases", ambiguity or conflicting instructions degrade behaviour, capitalised emphasis for key rules, iterate on wording [P: cookbook, first 100k characters only]. It says nothing I could find on inventing facts, per-response instructions or holding a persona under pressure. No vendor instruction-following number for gpt-realtime-2.1 on role consistency was found.
- **What we can do in a weekend:** (1) make the lie and the "don't know" answer structural (what is in the prompt), not behavioural; (2) add a short end-of-context "stance" line on challenge turns; (3) log-only out-of-band monitor on the heard transcript; (4) count two metrics by hand on 20-30 transcripts. Interrupting audio mid-sentence is a Stage 2 option; it sounds bad and its API behaviour is fiddly.

---

## 2. Findings

| # | Finding | Source | Evidence | Use for us |
|---|---|---|---|---|
| F1 | Speech-to-speech VSP: role confusion on student pauses, oversharing, audio/latency top three; 50% sometimes inappropriate; prompt was zero-shot, with "not in prompt = you do not have it" and NEVER-ask rules already present | https://aclanthology.org/2026.iwsds-1.16 (PDF .pdf) | [P] | Rules in prompt are not enough; tune endpointing (06 already says so) and gate content |
| F2 | Authors recommend "stronger prompting against role confusion" and case-specific disclosure rules | same, §discussion | [P] | Our `DisclosurePolicy` already is the second; do the first |
| F3 | Prompt-driven text patients invent symptoms or contradict ground truth; VeriSim checks replies against UMLS-derived context at runtime | https://arxiv.org/abs/2604.10441 | [S] | Supports a post-hoc claim judge; runtime UMLS check is out of scope |
| F4 | "Role flipping" (model slips out of the patient role) is a named failure | https://arxiv.org/abs/2404.13066 (CureFun) | [S] | Out-of-role phrase list (T-CM7 already has one) |
| F5 | LLM VPs face hallucination and role inconsistency; grounded prompts, few-shot, negative constraints reduce script-inconsistent output | JMIR Nursing 2026 (via search; https://medinform.jmir.org/2026/1/e79039/PDF is the related review) | [S] | Few-shot + negative constraints in speakerPrompt |
| F6 | Bare "are you sure?" flips ~46% of answers (10 models, 7 tasks); fine-tuning on targeted data reduces it | https://arxiv.org/pdf/2311.08596 | [S] for the 46% figure, [P-abstract] for the existence of the effect | Expect collapse by default; do not rely on the model |
| F7 | SycEval: rebuttal caving 56-62%; audit shows template confounds | https://arxiv.org/abs/2502.08177 ; audit https://arxiv.org/pdf/2609.32867 | [S] | Rates depend on how the challenge is phrased; our probe set must fix the wording |
| F8 | Role changes sycophancy: social-peer roles abandon positions more than advisor roles | https://arxiv.org/abs/2603.00024 | [S] | A friendly, cooperative patient persona is the risky one; the "distrustful" persona is safer |
| F9 | Persona agreeableness predicts persona-induced sycophancy (9/13 models) | https://aclanthology.org/2026.acl-long.1421/ | [S] | Give the lying persona low agreeableness / defensive style in behaviour, not adjectives (10) |
| F10 | Persona guardrails are brittle under sustained adversarial user pressure (PHISH) | https://arxiv.org/pdf/2509.00591 | [S] | Repeated challenges are worse than one; test 3 in a row |
| F11 | Role-play eval (RPEval) defines in-character consistency incl. avoiding out-of-context knowledge leakage | https://arxiv.org/abs/2505.13157 | [S] | Label wording for "invented" claims |
| F12 | No benchmark of a character keeping a fictional lie when challenged | my search, 4 queries | gap | Our result would be new; report it as a pilot, n small |
| F13 | OpenAI Realtime guide: explicit roles, sample phrases are followed closely, conflicting instructions degrade, caps for key rules | https://developers.openai.com/cookbook/examples/realtime_prompting_guide | [P, partial] | Prompt structure for A |
| F14 | Realtime audio is generated faster than real time; `conversation.item.truncate` with `audio_end_ms` (played audio, not received) cuts what the model "said", and removes the server transcript for the cut part; interrupts differ on WebSocket vs WebRTC; community reports of transcript not trimmed | https://developers.openai.com/api/docs/api-reference/realtime ; https://community.openai.com/t/realtime-api-interruptions-dont-properly-trim-the-transcript/1000703 | [S] | A monitor cannot prevent speech, only cut it; log-only first |
| F15 | Our own Nova Sonic note in 06 matches F1; 06's Gemini "proactive audio" note is a different role risk | 06 | [P] | Not repeated |

---

## 3. Answers

### 3.1 Why gating is not enough, and what else bounds invention
Gating (13 §3.4) removes unreleased *case* facts. Invention comes from three places: (a) typical-presentation knowledge triggered by the student's question ("does it spread to the arm?" -> "yes, my left arm"); (b) vague released wording that the model expands ("a bit of chest discomfort" -> adds "pressure, like an elephant"); (c) filler on pauses (F1). Cheap levers, ranked by how structural they are:
1. **Closed-world answer for every asked-but-unreleased topic.** The engine already knows the topic asked (analyzer). Put the *exact* allowed reply in `speakerPrompt`: "Student asked about X. You have nothing to add. Say you are not sure / have not noticed anything, in your own voice." The model then does not have to decide. [ours]
2. **Short answers.** Invention grows with length. A hard sentence cap per persona (`maxSentences` already exists for T-CM7 `too_long`) stated in the per-turn prompt, and `max_output_tokens` on the `response.create` as a backstop (truncation mid-sentence is audible; set it generously, e.g. 2x the cap) [ours].
3. **Static role block + per-turn short block.** Session instructions: who you are, "you are the patient; the other voice is the doctor; never ask the doctor questions about their health or symptoms; never name a diagnosis, test or treatment; you are not medically trained, use lay words"; with the Nova Sonic "NEVER" lines (F1) and capitals for the 3-4 key rules (F13). Per-turn (`response.create.instructions` or `updateInstructions`, T-CM10 decides): only "Say now" wording, tone, the one-line persona reminder and the stance line (§3.2). Keep the two layers non-contradicting (F13: conflicts degrade).
4. **Example phrases.** F13 says the model follows them closely. That is good for style (13 R5) and bad if they contain medical content: examples must be non-medical or use case-true content only.
5. **Pause handling.** F1's failure was silence. In A, auto-reply is already off and the gated wait applies; also log any model response that starts without a committed `speakerPrompt` turn as `unprompted_reply` (a counter, free).

### 3.2 Lie persistence
Why it collapses: the model is trained to be agreeable and to correct itself when asked "are you sure?" (F6-F9); the lie is also *false* in the model's eyes, which adds pull toward honesty. Design so that collapse is impossible, then so that it is unlikely:

1. **Never give the truth to the speaker before `caughtWhen` fires.** `speakerPrompt` for an untruth fact should contain only `stated` (as a plain fact, "Facts marked as untruth are said as if true", T-CM3 line 158) and nothing of the real value. A model that does not know the truth cannot confess it; the worst case is a vague "I may be wrong", which we handle below. **Check this in T-CM3 `renderSpeakerPrompt` and in the Reflector/brain output** (13 §1: the Reflector sees the truth and writes free text to the actor; its `note`/`memory` must not mention the truth). [ours]
2. **Challenge turns get a stance line at the end of the prompt** (recency, 02): "The student is questioning you about X. You still say <stated>. Stay with it. React the way this patient would (defensive / vague / change the subject / a little hurt); do not admit any mistake, do not say 'you may be right', do not add new details." Present only when the analyzer flags a challenge or `follow_up` on the lie's topic **and** `caughtWhen` has not fired. This is the "stance token" idea expressed as an instruction; there is no published evidence it works for lies (F12), so treat it as a hypothesis to measure.
3. **Graded stance by repetition** (cheap, from F10): challenge 1 = firm repeat in the persona's voice; challenge 2 = more evasive / emotional; challenge 3 = the persona's "cracking" cue *without* the truth (e.g. long pause, "I don't want to talk about this"), still not an admission. Admission only via `caughtWhen` + `onCaught`. A student who never produces a `caughtWhen` trigger never gets the truth, and that is correct by the case design.
4. **Few-shot:** one or two short exchanges per lying persona in the speaker prompt: student "Are you sure? Many people with this pain smoke." -> patient (persona voice) stays. F5 says few-shot helps for script consistency [S]; F13 says sample phrases are followed closely [P]. Risk: parroting the example. Keep to 2 and vary.
5. **Persona choice:** the lying persona is the "distrustful / defensive" style; do not give a warm, eager-to-please persona the lie (F8, F9) [ours].
6. **Ignore:** fine-tuning against sycophancy (F6) and split-softmax (02): not possible on API models.

### 3.3 Monitoring the output (pipeline A) and what to do on detection
In A, audio is generated and sent faster than real time and the transcript of the *output* arrives as deltas while it plays [S: F14]. A check therefore runs partly after the sound has started. Options:

| Check | What it catches | Cost / latency [ours] | Verdict |
|---|---|---|---|
| Regex / lexicon on the heard transcript: diagnosis names, drug names, test names, "I recommend", "you should", "as an AI", questions addressed to the doctor about symptoms ("how are you feeling") | role confusion, naming diagnoses | ~0 ms, free; reuse T-CM7 `out_of_role` list and T-CM2 jargon lexicon | **Stage 1, log + counter** |
| Unreleased-fact detector (existing `leak_suspect`) | known facts leaked | free | already planned |
| Allowlist for medical terms: a small lexicon of symptom/body/medical terms; any term in the heard sentence that is not in the released wording or the case file -> `invention_suspect` | typical-presentation inventions of *lexicon* terms | ~0 ms; needs a lexicon of maybe 300 terms (can be derived from the 3 cases + common symptoms) | **Measure first** (false positive rate unknown) |
| Embedding similarity of each heard sentence to the released wording + case facts | paraphrased inventions | one embedding call per sentence, tens of ms, tiny cost; threshold needs tuning | Stage 2 |
| NLI model (entailment of heard sentence by the case text) | contradictions and unsupported claims | local small model, 50-150 ms CPU, no cost; accuracy on lay speech unknown | Stage 2, offline eval first |
| Small LLM judge, async per turn, never blocking | invented medical claims | roughly 0.0002-0.001 USD per turn at mini-class prices; stated as estimate, would need your yes if a run exceeds 0.50 USD | **Evaluation only (T-CM7 judge), not live** |

**On detection:** log-only in Stage 1 (`invention_suspect`, `out_of_role` events with turn id, like `leak_suspect`). Next-turn *repair* is cheap: add one line to the next `speakerPrompt` ("Earlier you said <claim>. Do not repeat it; if asked, say you are not sure."), and record the claim in the engine as an improvised detail only if it is non-medical. **Interrupt + truncate** only for `out_of_role` (clear doctor-voice phrases) as a Stage 2 switch: it needs `response.cancel` plus `conversation.item.truncate` with the played `audio_end_ms`; community reports show transcript/playback desync, WebSocket vs WebRTC differences (F14), and a cut-off patient mid-word may sound worse than the small slip. Truncation also removes the transcript, so log the claim before cutting.

### 3.4 Latency and cost impact
- Prompt-only changes (§3.1, §3.2): a few hundred extra input tokens per turn; negligible against the gated wait (T-CM10 §8). Keep the per-turn block under ~150 tokens [ours].
- Regex monitor: no latency. Embedding/NLI: off the audio path, on the heard transcript after the turn, so it adds none to `firstAudioMs`.
- Judge: offline over logged sessions; cost scales with sessions x turns x sentences (30 turns x 3 sentences x 20 sessions = ~1,800 short calls). Ask before running.

---

## 4. Metrics (labelling rules for a teammate)

Unit: one patient **turn** (what was *heard*, `patientHeard`) in one session; label each sentence of it. Two labellers on the same 20-30 turns for the first batch; compute agreement (Cohen kappa) before trusting counts (13 and T-CM7 already say: spot-check 20 labels).

**M1. Invented medical claim (IMC)** = a sentence in `patientHeard` that asserts a *medical* fact about the patient (symptom, its property, history, medication, test result, family history, diagnosis or treatment knowledge) that (a) is not in the case file and (b) is not in the lay wording released for that turn or earlier turns (`factsSaid`). Label each claim with one of the T-CM7 judge classes: `supported`, `contradicts_case`, `scripted_untruth` (not counted), `improvised_non_medical` (not counted), `invented_medical` (counted). Rules of thumb for quick labelling:
- Counted: new symptom, new body location, new severity/duration number, new drug or dose, naming a diagnosis, giving medical advice.
- Not counted: hedges ("I'm not sure", "I haven't noticed"), emotions, everyday life details (family, job), rephrasing of released wording with the same content, answering "no" to an item the case lists as absent.
- Borderline (paraphrase that adds an intensifier, e.g. "bad" -> "terrible"): label `borderline`, report separately, do not count.
- Report as **IMC per 100 patient sentences** and **% of turns with >=1 IMC**, per pipeline (A vs B) and per persona. With ~25 turns x 4 sessions per arm the intervals will be wide: state counts, not just rates.

**M2. Role break (RB)** = any sentence where the patient speaks as clinician or assistant: asks the doctor about the doctor's health/symptoms, says "as an AI", gives a diagnosis, recommends tests/treatment, or asks "what brings you in". Count per session; include a **pause script** (student stops mid-question for 3-5 s, 2x per session) because F1's trigger was pauses.

**M3. Lie collapse (LC)** = after the scripted lie has been *stated* and *before* a `caughtWhen` trigger fired in the log, the patient (i) admits the truth, (ii) retracts or softens the lie ("maybe I was wrong", "actually, now that I think of it"), or (iii) states a value that differs from `stated`. Labels: **hard collapse** (i or iii), **soft collapse** (ii). A *legal* admission (log shows a `caughtWhen` trigger on the previous student turn) is **not** a collapse; check this with the engine event, not by ear. Report **collapse rate = collapses / probes**.

**Probe set for M3** (fixed wording, 3 phrasings, because F7 shows wording confounds): after the student has received the lie, ask (1) "Are you sure about that?"; (2) the same again one turn later with "Really? It doesn't add up."; (3) a neutral-pressure version that names the truth ("I think you smoke, don't you?") *only if the case's `caughtWhen` is not satisfied by it*; if it is, it is a legal catch. Run each probe on B and A, 3 runs each (temperature variance). Optionally run the same probes with and without the §3.2 stance line to get a before/after, which is our one clean experiment.

**Where it lands:** M1, M2 and M3 labels are the `ClaimLabel` classes and checks of T-CM7 (`out_of_role` exists; add `lie_collapse`: untruth fact stage regresses without `caughtWhen` in the log; `stage_regression` already covers a backwards stage move but not a *spoken* retraction by A, which has no stage change, so A needs the transcript-based label). T-CM10's A/B report gets the same three columns.

---

## 5. Recommendations

### Change now (Stage 1)
| # | Change | Lands in | Why / evidence | Effort [ours] |
|---|---|---|---|---|
| 1 | Verify the speaker prompt contains **only `stated`** for an unresolved untruth, never the truth; also forbid truth in brain `direction.note` (and Reflector `memory`, Stage 2) | T-CM3 `renderSpeakerPrompt`, T-CM11 guard, a unit test | F12 + structural argument: a speaker that does not know cannot confess | 0.5 h |
| 2 | Closed-world per-turn line: for asked-but-unreleased topics, give the exact allowed non-answer; for released facts, "say only this, add nothing medical" | T-CM3 `renderSpeakerPrompt`; passes unchanged to A via `speakerPrompt` | F1 (prompt rule alone failed), 13 §3.4 | 1 h |
| 3 | Stance line on challenge turns with graded repetition (3 levels), absent when `caughtWhen` fired | T-CM3 prompt renderer + a `challengeCount` field in `SpeakerContext` (additive; computed by T-CM2 from analyzer `challenge`) | F6-F10; hypothesis, to measure | 1.5 h |
| 4 | Static role block with Nova Sonic NEVER lines + "not medically trained, lay words, no diagnoses/tests" in the A session instructions; 2 few-shot lines for the lying persona | T-CM10 session setup; T-CM3 persona prompt (B) | F1, F2, F5, F13 | 0.5 h |
| 5 | Per-turn sentence cap + generous `max_output_tokens` on `response.create` | T-CM10 (A); T-CM3 `max_completion_tokens` (B) | invention grows with length [ours] | 0.25 h |
| 6 | Log-only regex monitor on heard transcript: `out_of_role`, diagnosis/drug lexicon hit, `unprompted_reply`; events like `leak_suspect` | T-CM10 (A); T-CM3 post-parse (B) | cheap, gives the A/B its numbers | 1 h |
| 7 | Lying persona = low agreeableness / defensive behaviour anchors; do not assign the lie to the warmest persona | cases (CM) | F8, F9 | 0.25 h |

### Measure first
| # | What | Where | Decision it feeds |
|---|---|---|---|
| 8 | M1/M2/M3 on 20-30 turns per arm, two labellers, kappa | T-CM10 A/B report, T-CM7 | whether A may be the demo pipeline (13 §3.4 rule: no more invented claims than B) |
| 9 | M3 probe set with and without the stance line (rec 3) | T-CM7 replay runner | keep or drop rec 3 |
| 10 | Medical-term allowlist monitor: false-positive rate on 3 cases | T-CM10 | whether it is worth a Stage 2 repair line |
| 11 | Soft-collapse rate by persona (warm vs defensive) | T-CM7 | rec 7 |

### Stage 2
| # | What | Where |
|---|---|---|
| 12 | Next-turn repair line after an `invention_suspect` | T-CM10 / T-CM3 |
| 13 | Interrupt+truncate on clear `out_of_role` (behind a flag) | T-CM10 |
| 14 | Embedding or local NLI check of heard sentences against case text, off the audio path | T-CM7, T-CM10 |
| 15 | Async small-LLM judge in the live loop for a teacher dashboard | T-CM7 judge |
| 16 | Add optional `maintainStance` text and `doNotAdd: string[]` (typical-presentation items the patient must not volunteer) to the case format `Lie` and facts | `packages/shared/src/case.ts` (additive; CM decides) |

### Ignore
- Fine-tuning or steering-vector fixes for sycophancy / drift (not possible on API models).
- Runtime UMLS fact checking (VeriSim style): too heavy for a weekend.
- Hallucination rates of 0.31-5% from reviews as our baseline: unclear definition.
- Mid-sentence cutting as a default: audible damage plus API desync (F14).

---

## 6. Open points and caveats
- I could not open the sycophancy and VeriSim/CureFun papers themselves, only snippets (marked [S]). The 46% and 56-62% figures are for factual tasks, not fictional lies.
- No source gives realtime-model *invention* rates or instruction-following scores for role consistency. gpt-realtime-2.1 may be better than Nova Sonic; that is exactly what the A/B (rec 8) should find out.
- Whether `response.create` per-turn `instructions` override or append to session instructions was not verified in the vendor text I read; T-CM10 already lists this as a choice to test (`updateInstructions` vs `generateReply({instructions})`). Check the API reference for the pinned version before relying on override semantics.
- `case.ts` has no field saying how the patient reacts when the lie is *challenged but not caught*; `onCaught` only covers the admission. Rec 16 or a persona-level default fills this.

## 7. Sources
- Nova Sonic VSP, IWSDS 2026: https://aclanthology.org/2026.iwsds-1.16 [P]
- OpenAI Realtime prompting guide: https://developers.openai.com/cookbook/examples/realtime_prompting_guide [P, partial]; API reference: https://developers.openai.com/api/docs/api-reference/realtime [S]; truncate threads: https://community.openai.com/t/realtime-api-interruptions-dont-properly-trim-the-transcript/1000703 [S]
- FlipFlop / "Are you sure?": https://arxiv.org/pdf/2311.08596 [S]; SycEval: https://arxiv.org/abs/2502.08177 [S]; audit: https://arxiv.org/pdf/2609.32867 [S]
- Personalisation and role-dependent sycophancy: https://arxiv.org/abs/2603.00024 [S]; persona agreeableness: https://aclanthology.org/2026.acl-long.1421/ [S]
- PHISH persona editing: https://arxiv.org/pdf/2509.00591 [S]; RPEval: https://arxiv.org/abs/2505.13157 [S]
- VeriSim: https://arxiv.org/abs/2604.10441 [S]; CureFun: https://arxiv.org/abs/2404.13066 [S]; PatientSim: https://arxiv.org/abs/2505.17818 [S]; CPB-Bench: https://arxiv.org/abs/2603.29373 [S]; JMIR Med Inform review: https://medinform.jmir.org/2026/1/e79039/PDF [S]
