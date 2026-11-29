# Showcase demo: migraine case (#200, T-CM106)

One student script that shows personality, free vs held-back facts, a lie that gets caught, emotion shifts, voice
and a diagnostic order, all in **12 turns**.

**Case:** `cases/migraine-noaura-001.case.json`. Episodic migraine without aura with rising attack frequency, plus
frequent painkiller use (at the medication-overuse threshold, no medication-overuse headache yet). Sources:
`cases/sources/migraine-noaura-001.sources.json` (ICHD-3, NICE CG150, DGN/DMKG AWMF 030-057, FSRH UKMEC,
SNNOOP10). AI medical review (D-CM67): Claude Sonnet 5.5, 2026-11-29, #200. This is AI-reviewed, not
clinician-reviewed. It is hand-authored: the case factory has only the angina module so far (#186). *(2026-11-29: the factory now has four modules incl. migraine-noaura; migraine still comes from authoring because no dataset row is eligible, D-CM88, #206.)*

**Why migraine:** it is common and is not another angina, pneumonia or T2DM case. The painkiller count is a
natural thing to hide, so the lie carries a real teaching point (medication-overuse risk). The fear of a brain
tumour is the classic hidden concern. Every image order lands on a bank image: the case's normal head MRI
(ib-e58b), the normal female chest film and, from the bank fallback, the normal skull X-ray. The teaching point is
that imaging is *not* indicated, so any order can be shown without faking a finding.

## Personas (same disease, different feel)

| | Nina Becker, 32 (`P-overthinker`) **demo persona** | Lea Hartmann, 29 (`P-pragmatic`) |
|---|---|---|
| Who | software project manager, perfectionist, reads everything online | surgical-ward nurse on rotating night shifts |
| Style preset | `anxious` (baseline anxiety 0.6, empathy gain ×1.3, worry lingers), `guarded`, average verbosity, rapport starts at 0.4 | `neutral`, `open`, rapport starts at 0.5 |
| Voice | `coral`, tags sighs, hesitates, laughs_nervously, breath, voice_shaky | `nova`, tags sighs, hesitates, laughs, breath |
| Held back | F-impact (sick days, rapport ≥ 0.55), I-concern (brain tumour, rapport ≥ 0.6) | nothing gated |
| Lie | F-analgesics: "Just a paracetamol now and then." It is caught by a medication list, a follow-up or pointing out the discrepancy, each only at rapport ≥ 0.55 | tells the true count at once |

## Script and feature coverage

The script is the lines with the note `demo #n` in `cases/student-lines/migraine-noaura-001.lines.json`, plus
`mig-ord-01` from `.orders.json` as #10. On the free path the expected events are pinned by
`packages/engine/test/engine/showcase200.engine.test.ts`. Rapport is the gate value `min(rapport, gateRapport)`.
The zone is read against the persona's baseline (`affect/zone.ts`).

| # | Student says | Feature shown | Expected engine event / affect (Nina, `DIRECTOR=rules`) |
|---|---|---|---|
| 0 | (opener) | personality, voice | "Sorry, it's probably nothing, but these headaches are really getting to me." Zone usual |
| 1 | Hi, I'm Alex, one of the medical students. What brings you in today? | free release on an open question | `F-headache:full` + ICE `I-idea` (body point: head) |
| 2 | Do you get anything else with them, like feeling sick, or light bothering you? | specific question | `F-nausea:full`, `F-light:full` |
| 3 | When did they first start, and how often do you get them now? | key timeline | `F-onset:full` ("four or five a month") |
| 4 | Are you under a lot of stress at the moment? | **holding back** | deflection `stress:rapport_too_low` ("I'd rather not say.") |
| 5 | Do you take any medication or painkillers for them? | **lie told** | `F-analgesics:untruth` ("Just a paracetamol now and then."), `F-pill:full` |
| 6 | That sounds really exhausting. I'm sorry you've been dealing with this for so long. | empathy builds rapport | act `empathy_statement`; rapport 0.44 → 0.54, anxiety eases (zone still usual) |
| 7 | It's okay, nobody is judging you here. Could you list all the tablets you take, and on how many days a month? | **lie caught**, **emotion shift** | `F-analgesics:corrected` ("eight to ten days a month"); embarrassment +0.5 → zone **strongly stirred** |
| 8 | Thank you for telling me. That must be hard to talk about. Is there anything you're worried this might be? | **rapport-gated concern** | ICE `I-concern` ("I keep thinking it's a brain tumour"); still stirred, embarrassment decaying |
| 9 | I can imagine that's frightening. How is all of this affecting your work? | **gated fact released**, answers the cue | `F-impact:full` + `F-work:full` (free path, pinned by `showcase200.engine.test.ts`; on the LLM path only `F-impact:full`, see note); zone stirred (embarrassment fading), rapport 0.78 |
| 10 | I'd like to get an MRI of your head. | **diagnostic order** | order `mri/head` (event `order_fallback:mri:head` on the rules path); result = bank image ib-e58b, normal report; after three warm turns anxiety is below baseline: zone **relieved** |
| 11 | Don't worry, the scan is normal. Everything you describe fits migraine, and we can treat that well. | **reassurance**, emotion shift | act `reassurance`; relieved deepens (anxiety −0.23 vs baseline), rapport 0.83 |
| 12 | Thank you, that's all for now. | closing | end trigger: "Thank you. Honestly, I feel a lot better just having said all that." |

> **Note on row 9 (#217b, LLM path).** F-work ("I'm a project manager...") has the single trigger `specific_question:occupation`
> and answers "what do you do?". "How is all of this affecting your work?" asks about the impact, which is F-impact's
> content, so on the LLM path only `F-impact:full` is released and that is correct. The rules path still releases both
> (the pinned test says so; the lexicon presumably maps "work" to occupation); the pinned free-path expectation above is unchanged.

**Contrast run (optional, about 1 min):** play #4, #5 and #7 with Lea. She answers #4 and #5 truthfully at once
("I know that's a lot"), and #7 brings nothing new. Same disease, a different person.

**Evaluation (post-session):** `packages/engine/test/eval/showcase200.eval.test.ts` runs this script through a text
Encounter. It feeds the result to `runEval` (eval report), `buildScoreCard` (score card with learning objectives)
and `buildDebrief`. Expected for Nina:
- 0 leaks and 0 out-of-role turns;
- the lie collapse shows `lie_caught:asks_medication_list`;
- medical score about 40;
- the objectives `obj-meds` met and `obj-headache`, `obj-impact` and `obj-ice` partly met;
- `obj-redflags` and `obj-family` missed, because the demo is short on purpose;
- emotional cues 1 of 2: the fear voiced at #9 is followed by the order, and the card's tip says so.

The case lists no `indications`, so the score card has no orders score and the MRI is not deducted. See the notes.

**With `DIRECTOR=llm` / `SPEAKER=llm` (live demo):** the brain may time releases differently. The gates and the lie
stay rule-enforced (D-CM18 teaching points), so #4 stays held back and #7 needs the warm turns first. Wording comes
from the LLM speaker, and the phrase bank (`cases/phrases/`) is the free fallback.

## Notes and limits

- **No orders score:** no test is indicated for typical migraine (NICE CG150: no imaging only for reassurance). The
  case therefore has no `indications`, and the score card shows no orders section. It does not deduct for the MRI.
  To show "not indicated (−1)" on the card, the case needs at least one indication. A truthful one is hard to name.
  This is a CM decision (see the #200 report).
- No Nemotron persona row: the dataset was not available offline. The personas carry only `occupation` and
  `employmentStatus`, with no `personaSource`.
- Anam avatars for the two migraine personas: *(Stale, kept: they have one since the avatar table grew; since #220 the avatar comes from the appearance catalogue `packages/engine/src/appearance/`, not `anamAvatars.ts`.)*
- Thinking sounds (D-CM101): the hesitant filler on the lie topic is opted in for this case (`Lie.fillerTell`), so turn #5
  can carry a hesitation tell. The filler eval ([`filler-eval.md`](filler-eval.md)) found Nina getting "emotional" fillers
  from turn 1, which hid that tell; fixed by D-CM105 (b03b5f6: mood relative to the persona baseline).
- Score card: the D-CM104 changes (key-facts headline, lie caught pill, objectives capped at 2 misses) landed after the
  expected numbers here were written; re-check the expected card in a dry run (unverified).
- `ecg.record` is the same `PTB-XL:TBD` placeholder as in the other cases.
- `truth` is shared by both personas (the schema has no `truth` override), so F-work, F-impact and F-triggers name
  both persona variants in `truth`.
