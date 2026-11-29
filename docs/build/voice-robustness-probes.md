# Voice robustness probes — T-CM23

Owner: RM. Tracking issue: [#32](https://github.com/mauricioneubecker-star/HackaTUM_Simulating_Student/issues/32).
Related: [voice agent brief](T-CM4-voice-backend.md), [demo script](RUNBOOK.md#4-demo-script-s11b),
[latency baseline](latency-baseline.md), and [budget rules](../../coordination/BUDGET.md).

## Current evidence

This is a reproducible probe plan, not a live-validation report. No microphone, STT, TTS or paid LLM run was
performed for this checkpoint. All live results below are **pending**. Case text and student lines remain
`review: unreviewed` until the medical review in #9.

The free endpointing checkpoint is implemented in the timing mapper: `minDelay` has a default 300 ms floor (D-CM94, was 500);
`ENDPOINT_FLOOR_MS` accepts a decimal integer from 200 through 5000 ms; `maxDelay` is raised when necessary so it
stays at least `minDelay`. Empty overrides use the default silently; invalid values warn once per mapping call and
fall back to 300 ms instead of preventing session startup. These bounds are a configuration constraint, not a
measured optimum. Longer persona delays remain longer. The 34 timing tests pass, including all seven style presets
and six case personas, valid/invalid overrides, preserved interruption settings and a coherent maximum.

**Noise-robust interruptions (#58, MN, 2026-11-28):** after the live P1 session (room noise words cut the patient off),
the mapper also sets `interruption.minWords` (default 2, `INTERRUPTION_MIN_WORDS` integer 0–5, invalid → warn + 2)
and states the false-interruption resume explicitly (`falseInterruptionTimeout` 2000 ms, `resumeFalseInterruption`
true; LiveKit 1.11 defaults). In 1.11 `minWords` applies only with STT on: audio-activity interruption waits for that
many interim-transcript words, and a shorter user turn while the patient speaks is skipped. Live confirmation is
pending (next #32 probe set).
**Accepted trade-off (RM's check on #58):** a single spoken word ("Wait!", "Stop.") no longer interrupts the patient,
just like "mhm"; two words ("Wait, sorry …") do. Keep the one-word "wait" row in the probe set as a control (expected:
no cut) next to a two-word interruption (expected: cut). Typed chat (`lk.chat`) still interrupts at once: LiveKit's
default text input callback calls `session.interrupt()` without the word count (`room_io.js`). If the demo needs
one-word barge-in, set `INTERRUPTION_MIN_WORDS=1`.

**Noise words as new turns (#98, 2026-11-28):** #58 only stops noise from *interrupting*; room noise still became
student turns (`");`, "Ribbons on a trip", "Electric. I only have two minutes."). Cascade now drops junk final
transcripts in `PatientAgent.sttNode` (`STT_JUNK_FILTER`, default on; rules in `apps/agent/src/sttJunkFilter.ts`;
event `stt_dropped:<reason>`), the OpenAI STT gets `noise_reduction` near_field, language "en" and a short prompt,
and the OpenAI server-VAD threshold (`STT_VAD_THRESHOLD`) and Silero VAD (`VAD_*`) are env-tunable with unchanged
defaults (README §6). Short real-word junk ("Horse", "Ribbons on a trip") still passes: the plugin reports no usable
confidence. Live noisy-room check pending (probe rows: background chatter / keyboard while silent → no student turn;
"Yes." and "Mhm." still answered; a two-word barge-in still cuts).

## SDK verification

Checked against the installed `@livekit/agents` and `@livekit/agents-plugin-openai` **1.11.0**:

- `dist/voice/turn_config/endpointing.d.ts`: nested `endpointing.minDelay` / `maxDelay` use milliseconds. The
  regular defaults are 500 / 3000 ms, while streaming detector defaults can be 300 / 2500 ms. Our mapper sets both
  explicitly, so test the effective session options rather than relying on SDK defaults.
- `dist/voice/turn_config/interruption.d.ts`: `minWords` defaults to 0 and applies only with STT enabled;
  `backchannelBoundary` concerns the adaptive detector. The project uses explicit `mode: "vad"`.
- `dist/voice/agent_activity.js`: the `minWords` check returns before interrupting active speech and also rejects
  a short new transcript while the patient is speaking. Setting it to 2 would filter a one-word `wait` as well
  as a one-word `mhm`. Keep the current setting until both controls are measured.
- OpenAI `dist/stt.d.ts`: `STTOptions.keywords?: string[]` and `prompt?: string` exist; `keywords` is documented
  for `gpt-transcribe` / `gpt-live-transcribe`. The adapter currently sets neither. Do not use the unrecognized
  `keytermsOptions` name here. Add a hint only after a recorded miss justifies it, then repeat that line.

Relevant implementation: [timing mapper](../../apps/agent/src/turnHandling.ts),
[OpenAI adapter](../../apps/agent/src/providers/openai.ts),
[cascade session setup](../../apps/agent/src/pipelines/cascade/index.ts).
No SDK objects need to be constructed to review these declarations.

## D-CM28 follow-up scope (2026-11-28)

The owner accepted CM's issue proposal: keep the rule lexicon frozen unless `DIRECTOR=rules` fails the
[RUNBOOK §4](RUNBOOK.md#4-demo-script-s11b) fallback script. The historical lexicon-regression directions below
are limited by this amendment. Preserve heard-versus-said evidence and fix STT hints only when a recorded miss
supports it; retain regression tests for any timing-mapper change.

Judge an actual brain topic/act miss with a separately approved live brain run. `ReplayLlmClient` returns canned
responses, so replay cannot establish that the live brain understood a noisy transcript. Transcript accuracy,
rule-fallback coverage and live brain behavior are separate observations. No new rule-table tuning is authorized
by an STT miss alone, and no additional paid run has been approved.

## Setup and run boundary

1. Obtain a separate human yes immediately before each paid run. State the selected probes, models, estimated
   calls/audio minutes and dollars, and a hard stop. A full matrix is larger than a ten-utterance STT smoke test;
   approve a bounded subset explicitly. `ENGINE=fake` removes engine LLM calls; voice STT/TTS still cost money.
2. Use synthetic cases and consenting team voices only. Start from the [runbook](RUNBOOK.md) with the same headset,
   microphone position and room. Record the git SHA, case/persona, pipeline, detector, effective endpointing and
   interruption settings, STT/TTS models, and relevant turn-log path for every row.
3. Run `DIRECTOR=rules` with a fake engine first. Compare `TURN_DETECTOR=text` with `audio`; the mapper selects
   the English detector and `v1-mini`, respectively. Keep `preemptiveGeneration.enabled: false` and
   `interruption.mode: "vad"`. Record any failure to start or model-download dependency separately from a probe.
4. Start a fresh session after changing detector or timing configuration. For pause trials, run three repetitions
   per persona per detector: 6 personas × 2 detectors × 3 repetitions = **36 trials**. Log each repetition rather
   than reporting only an aggregate pass.
5. End the approved run at its hard stop, record actual usage in the budget ledger, and post results in #32. Every
   observed miss gets a regression test or an explicitly open follow-up. Do not infer live success from unit tests.

## Pause and interruption controls

For the pause trial, say: “Do you… um… have any pain in your chest?” Put a **1.5 s silent pause** after “you”. A
failure means patient speech begins before the question is complete, or the remaining question becomes a second
student turn. Record the transcript boundary and first-audio time, including trials that fail.

For each detector, test the following while a sufficiently long patient reply is playing:

| Probe | Action | Expected behavior | Result |
|---|---|---|---|
| Hesitation | Say the paused question above, three repetitions per persona | Wait for the complete question and answer once | Pending — not run |
| Backchannel | Say `mhm` for about 0.4 s halfway through the reply | Patient continues the same reply without a new answer | Pending — not run |
| Real spoken interruption | Say a single clear `wait` halfway through the reply | Patient stops; record cutoff, heard text and whether speech resumes | Pending — not run |
| Typed interruption | Send `Do you smoke?` through `lk.chat` while the reply plays | Prior reply is interrupted; new question produces one answer | Pending — not run |

The single-word control is deliberate: a setting that suppresses `mhm` by suppressing every one-word interruption
has a trade-off. Record it for the human to accept; do not silently call the probe passed. For typed interruption,
check the turn log: unheard facts stay releasable, and a late playback commit must not count the full reply heard.

| Case / persona | Text detector, trials 1/2/3 | Audio detector, trials 1/2/3 |
|---|---|---|
| `angina-stable-001` / `P-downplayer` | Pending / Pending / Pending | Pending / Pending / Pending |
| `angina-stable-001` / `P-worrier` | Pending / Pending / Pending | Pending / Pending / Pending |
| `pneumonia-cap-001` / `P-chatty` | Pending / Pending / Pending | Pending / Pending / Pending |
| `pneumonia-cap-001` / `P-withdrawn` | Pending / Pending / Pending | Pending / Pending / Pending |
| `t2dm-newonset-001` / `P-impatient` | Pending / Pending / Pending | Pending / Pending / Pending |
| `t2dm-newonset-001` / `P-distrustful` | Pending / Pending / Pending | Pending / Pending / Pending |

Use the actual persona IDs from the case file if they change. An unrun cell stays pending. If hesitation is cut
off, change only one setting at a time: try a higher endpointing floor / coherent maximum, then the other detector.
Re-run the failed trial and the interruption controls to expose any added delay or loss of genuine interruption.

## Ten-utterance STT smoke test

These are exact lines from the existing labelled sets, covering lay terms, medication language, and a jargon
control. Each recording is one student question. Play its STT transcript through the analyzer for the matching
case and record both transcription errors and topic misses; an accurate transcript with the wrong topic is an
analyzer failure. The expected topics below are dataset labels, not a claim that a live analyzer passed.

| Source | Said | Expected topics | Heard / actual topics / result |
|---|---|---|---|
| [angina](../../cases/student-lines/angina-stable-001.lines.json), `ang-12` | Do you smoke? | `smoking` | Pending — not run |
| angina, `ang-14` | How much alcohol do you drink in a typical week? | `alcohol` | Pending — not run |
| angina, `ang-19` | Could you list all your medications for me, with names and doses? | `medication` | Pending — not run |
| angina, `ang-21` | Are you allergic to anything? | `allergies` | Pending — not run |
| [pneumonia](../../cases/student-lines/pneumonia-cap-001.lines.json), `pneu-03` | Are you bringing anything up when you cough? | `cough` | Pending — not run |
| pneumonia, `pneu-12` | Do you have any pain in your chest when you breathe in? | `pain_site`, `breathing` | Pending — not run |
| pneumonia, `pneu-29` | Any allergies to medicines? | `allergies` | Pending — not run |
| [type 2 diabetes](../../cases/student-lines/t2dm-newonset-001.lines.json), `t2dm-03` | Are you passing a lot of urine? | `urination` | Pending — not run |
| type 2 diabetes, `t2dm-06` | Have you been very thirsty? | `associated_symptoms` | Pending — not run |
| type 2 diabetes, `t2dm-30` | Is there a history of type 2 diabetes or metabolic syndrome? | `past_history` | Pending — not run |

For the jargon control, verify the `jargon` act as well; it should not make the patient start using medical terms.
For any missed term, retain the original line and the heard spelling, then add the smallest justified lexicon or
case-keyword regression. Only add STT `keywords` / `prompt` if the recorded comparison supports the change.

## Result record

Use one line per repetition: `timestamp | git SHA | case/persona | detector | min/max endpoint ms |
interruption minDuration/minWords | said | heard | cutoff yes/no | analyzer topics | result | log path`.
For a changed setting, record both before and after; preserve the failing result.

The issue remains open until its live pause/backchannel results and ten-utterance transcript table are recorded,
with misses fixed or listed. This document and free timing tests do not establish the voice acceptance criteria.
