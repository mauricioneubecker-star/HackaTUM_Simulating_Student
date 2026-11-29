# Project brief — VIP: Virtual Interview Patient

Background for humans and Claude. `CLAUDE.md` has the rules; this file has the context.
Status: 28 Nov 2026. *(This is the challenge background. What the team built, and which of the candidate technologies were chosen: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md); roadmap: [`docs/FUTURE.md`](FUTURE.md).)*

---

## 1. The challenge (Avelios @ hackaTUM 2026)

**Problem.** Medical students must practise history taking and breaking bad news. Simulated-patient
actors are the bottleneck: one trained actor, paid by the hour, a handful of 20-minute slots — so
every slot counts and students arrive nervous. Missing: *practice on demand, as often as you want,
at 11 pm, with no one watching.*

**Task.** Build a virtual patient that students can actually talk to:

1. a medical background story — symptoms, past illnesses, medication, a life story,
2. a distinct personality — anxious, chatty, or someone who downplays everything,
3. a conversation that flows — like talking to a person, not filling in a form.

A patient reveals the real story only when asked:

| Student asks | Patient says | What's really going on |
|---|---|---|
| What brings you in today? | "Just a bit tired lately." | Chest tightness on the stairs since Tuesday |
| Any medication? | "Nothing special." | Blood-pressure tablets, often forgotten |
| Do you smoke? | "Now and then." | 20 a day for 30 years |

**Ways to win (starting points, own ideas welcome):** voice-first realism (speech in and out,
low latency, interruptions and pauses) · patient engine (consistent persona, reveals facts only
when asked) · feedback coach (what the student covered, missed, how they communicated) ·
embodiment (avatar, facial expressions, emotion in the voice) · case creator for teachers ·
ML engineering such as patient-history extraction.

**The hard parts:** latency · selective disclosure · consistency · turn-taking (students interrupt,
pause, think aloud, change topic mid-sentence) · evaluation (show the patient behaves correctly,
beyond one lucky demo run).

**Avelios' early-choice tips:** speak like a patient · fix the patient's facts up front and never
contradict them · time each turn end to end from the first prototype · keys are capped, test
cheaply and cache · plan for a loud room (headset, backup video, text fallback) · cut scope on day one.

| Must have | Nice to have | Not needed |
|---|---|---|
| Believable medical background story | Structured patient-history extraction | Login, user management, polished UI |
| English (speaks and understands) | Feedback for the student | Every medical specialty |
| Distinct personality, emotion in the voice | Case creator for teachers | Business plan or pitch slides |
| Flowing conversation, facts only when asked | Avatar or facial expressions | |
| Working demo (recording or live at the table) | | |

**Judging:** naturalness · medical consistency · personality (same disease, different feel) · a demo that works.
**Resources:** capped OpenAI API key on request via Discord (team name, members, one contact person);
medically informed Avelios mentors on site all weekend. No dialogue dataset is provided.

---

## 2. What already exists (research, Nov 2026)

- **Commercial OSCE trainers with AI patients:** Geeky Medics (text free; voice and video avatar
  with AI credits; AI examiner), PLABable OSCE AI Patient (voice, timed 8-minute stations),
  MedSimAI (Cornell; text + voice; automated scoring with the MIRS rubric).
- **German university projects:** KIPS at Uniklinikum Würzburg (LLM patient, video-like, multiple
  visits), IU "KI-Patient:in IPL" (text chatbots for health programmes).
- **Classic virtual patients (pre-LLM):** CASUS (case-based, since 1993), Body Interact (3D, clinical
  reasoning), Shadow Health (nursing). Consistent because scripted, but no free conversation.
- **Reported failure modes** (Oxford project on OpenAI Realtime + LiveKit; Amazon Nova Sonic pilot,
  IWSDS 2026): volunteers too much, contradicts itself, slips into the doctor role, uses medical
  jargon, too polite for difficult patients, stops talking on pauses or background noise.
- **Evidence gap:** a 2025 scoping review found only 5 of 23 studies measuring learning outcomes
  objectively; most rely on user surveys. A measured evaluation is a real differentiator.
- **Promising pattern:** EasyMED (ACL 2026) separates case-grounded disclosure from response
  generation and reports better consistency and controlled disclosure.

## 3. Candidate technologies (not decisions — see `coordination/DECISIONS.md`)

| Area | Candidates and notes |
|---|---|
| Voice | OpenAI Realtime API (speech-to-speech; WebRTC from the browser with short-lived client secrets from a backend) or a cascaded STT → LLM → TTS pipeline |
| Models | Realtime family incl. a cheaper "mini" variant for development; text mode is much cheaper than audio for tests and eval |
| No-key fallback | Keyword-based mock patient; browser Web Speech API; HeadTTS (Kokoro TTS in the browser with visemes) |
| 3D avatar | TalkingHead (Three.js; lip-sync, moods, gestures, Mixamo animations); HeadAudio for audio-driven lip-sync; avatar sources: TalkingHead sample avatars, MetaPerson, Microsoft Rocketbox. Ready Player Me shut down 31 Jan 2026 |
| Pain on the face | Pain-related facial action units (PSPI: brow lowering, orbit tightening, nose wrinkle/upper lip raise, eye closure) mapped to ARKit blendshapes |

## 4. Sources

- Avelios challenge deck "VIP – Virtual Interview Patient" (hackaTUM, Nov 2026)
- hackaTUM schedule: https://hack.tum.de/
- OpenAI gpt-realtime-2 model page: https://developers.openai.com/api/docs/models/gpt-realtime-2
- OpenAI Realtime client secrets: https://developers.openai.com/api/reference/python/resources/realtime/subresources/client_secrets/methods/create
- MedSimAI: https://arxiv.org/abs/2503.05793
- Oxford AI-assisted simulated patient report: https://www.ctl.ox.ac.uk/sites/default/files/ctl/documents/media/final_report_-_ai-assisted_simulated_patient_for_clinical_training.pdf
- Nova Sonic virtual standardized patient (IWSDS 2026): https://aclanthology.org/2026.iwsds-1.16.pdf
- EasyMED / SPBench (ACL 2026): https://preview.aclanthology.org/ingest-acl/2026.acl-long.1243/
- Scoping review, LLM-based virtual patients (JMIR 2025): https://www.jmir.org/2025/1/e79091/PDF
- KIPS Würzburg: https://www.zm-online.de/news/detail/hier-trainieren-die-studierenden-arzt-patienten-gespraeche-mit-ki
- Geeky Medics virtual patients: https://support.geekymedics.com/en/article/how-do-i-access-the-virtual-patients-ai-patients-1i6in4b/
- TalkingHead: https://unpkg.com/@met4citizen/talkinghead@1.7.0/README.md
- HeadAudio: https://github.com/kyr0/HeadAudio
- Avatar platform status 2026 (vendor blog): https://avatarsdk.com/blog/2026/08/31/avatar-platforms-2026-whos-alive-whos-gone/
