# 11 - Voice privacy and vendor checks (R30, ElevenLabs tags, German STT/TTS)

Research date: Sat 2026-11-28. Method: web search plus page fetches, no paid calls, no sign-ups.
Confidence key: **[P]** vendor/EU primary page read by me; **[S]** secondary (search summary, blog, forum); **[?]** unverified or conflicting.
This is a summary of what sources say, not legal advice. Several vendor pages blocked automated fetches (Deepgram, ElevenLabs ZRM page, Speechmatics trust centre), so those rows rely on search snippets and are marked.

---

## 1. Summary

- **Voice and transcripts of students are personal data under GDPR** (any recording of an identifiable person). Voice is *biometric data in the Art. 9 sense only when processed to uniquely identify someone* (EDPB reasoning in its video-device and virtual-voice-assistant guidelines; I could not open the final VVA text to confirm the exact wording [?]). A plain STT -> LLM -> TTS cascade does not identify speakers, so it is normally ordinary personal data, not special-category. Avoid speaker-ID, voice-cloning of students and "voiceprint" features. Fictional patient content is not patient health data, but students may say real things about themselves.
- **Transfer basis in 2026:** the EU-US Data Privacy Framework (DPF) adequacy decision (10 July 2023) is still valid. The General Court dismissed Latombe's challenge on 3 Sept 2025 (T-553/23); an appeal is pending at the CJEU (C-703/25 P) and I found no hearing or judgment [S]. So US vendors that are DPF-certified are lawful transfer targets today, but with a known legal risk. SCCs are the fallback several vendors also offer.
- **EU residency is available for most of the voice stack, but mostly as an opt-in or enterprise feature:** Deepgram (EU endpoint, GA, self-serve base-URL change), AssemblyAI (EU streaming endpoint in Dublin, and EU files are excluded from training), ElevenLabs (EU residency, Enterprise only), LiveKit Cloud (Frankfurt project), OpenAI (EU data residency for new projects), Google (Vertex AI EU regions). **Weak spots: Anthropic** (inference geo only `us` / `global`, no `eu` in the official docs today) and **Cartesia** (no confirmed EU residency).
- **Most privacy-friendly practical combination:** LiveKit Cloud (Frankfurt) or self-hosted LiveKit in the EU + Deepgram EU endpoint (with `mip_opt_out`) or AssemblyAI EU endpoint + an EU-resident LLM (Claude via Bedrock/Vertex EU region, Gemini on Vertex EU, or OpenAI EU project) + ElevenLabs Enterprise EU residency with Zero Retention Mode (or a TTS run in the EU on own hardware). See section 4.
- **Good enough for the hackathon demo:** use synthetic/team voices only (no real students' data), US endpoints are acceptable, but switch Deepgram/AssemblyAI to EU endpoints (free, 1 line) and opt out of training. Say clearly in the pitch that production needs the EU stack. Do not store recordings.
- **ElevenLabs tag passthrough:** docs say the LLM "can output tags like `[laughs]`, `[whispers]`, `[sighs]`" and expressive mode turns on automatically with Eleven v4 Turbo [P]. The docs do **not** say anything specific about Custom LLM and tags [P]; there is no documented blocker either, except that Custom LLM cannot be combined with Realtime models [P]. Treat as **likely works, verify with a 5-minute test**. For the plain TTS API, tags are listed for v4 Turbo and v3 Conversational only, and the docs list them under the **Text to Dialogue WebSocket**, not the standard TTS stream-input WebSocket [P]. Confirm which endpoint/`model_id` accepts v4 Turbo before building on LiveKit/Pipecat.
- **German:** Deepgram Nova-3 (German + keyterm prompting), AssemblyAI Universal-3 Pro streaming (German, Medical Mode) and Speechmatics (dedicated German Medical Model, Dec 2025) are the strongest candidates for medical German STT. TTS: Cartesia Sonic 3.x (German listed, pronunciation dictionary) and ElevenLabs (multilingual) - German quality not independently tested here.

---

## 2. Answers per question

### 2.1 R30 - privacy of student voice data

**Is voice personal data / biometric?**
- Audio and transcripts of identifiable students are personal data (GDPR Art. 4(1)). Names, student IDs, course context and the voice itself identify.
- Biometric data (Art. 4(14)) is personal data from technical processing that allows or confirms unique identification. The EDPB treats voice as biometric when used to identify/authenticate a person, and video footage as biometric only when "specifically technically processed" to identify [S: secondary summaries of EDPB Guidelines 02/2021 and 3/2019]. Special-category treatment (Art. 9) then needs an Art. 9(2) exception, in practice explicit consent.
- Practical rule for us: no speaker identification, no voice cloning of students, no emotion/stress inference stored per student. STT + LLM + TTS with the student's audio discarded after transcription stays outside Art. 9 on this reading [interpretation, needs review by the university data protection officer].
- Basis for the university: likely consent (Art. 6(1)(a)) or a task of the university; a DPO/works-council decision, not ours. Any recording kept for research or evaluation (G2/G4) needs explicit informed consent. Fictional patient dialogue contains no real patient health data, but students may disclose their own data.

**EU-US transfers (2026)**
- DPF adequacy decision of 10 July 2023 stands. General Court dismissed the Latombe annulment action on 3 Sept 2025; Latombe appealed (C-703/25 P). No CJEU outcome found as of today [S: WilmerHale, Baker McKenzie, digitalpolicyalert]. Earlier frameworks (Safe Harbor, Privacy Shield) were struck down by the CJEU, so the risk is real but not realised. Advice from law-firm commentary: keep a transfer-impact fallback (SCCs) and prefer EU processing where cheap.
- Vendors certified under the DPF or offering SCCs: ElevenLabs states DPF + UK extension + Swiss-US certification [P-ish: ElevenLabs DPF policy page via search]; Cartesia's DPA relies on DPF and otherwise SCCs (Modules 2 and 3), UK addendum [P]; LiveKit DPA includes SCCs [P]; AssemblyAI and Deepgram publish a DPA (AssemblyAI DPA page exists; Deepgram DPF status not confirmed by me [?]).
- Important nuance: **EU endpoint does not equal "no US access"**. ElevenLabs states data is *stored* in the region but processing may still occur elsewhere (affiliates, subprocessors, moderation); strict EU-only processing needs Zero Retention Mode, and optional integrations such as Custom LLMs can still leave the EU [P]. LiveKit says media may pass through servers outside the EU unless region pinning is enabled, and external API calls from agents terminate wherever the provider is [P]. US-parent companies remain subject to the US CLOUD Act regardless of region [S: InfoQ July 2026 on Anthropic/Foundry].

**Retention and training (summary; details in the vendor table)**
- Defaults differ strongly. Deepgram: participation in the model improvement program is the default; opt-out via `mip_opt_out=true` [S/P]. AssemblyAI: training only on files permitted by contract; EU-server files, opted-out and BAA customers are excluded; opt-out gives zero retention for streaming [P]. Speechmatics: training is opt-in (toggle in portal), with a broad perpetual licence if enabled [P]. ElevenLabs: Enterprise gets Zero Retention Mode and residency; standard-tier training defaults are only described by third-party sites [?]. Cartesia: Zero Data Retention only for Enterprise [P]. LLM APIs: Anthropic Commercial Terms bar training on Customer Content [P-ish]; OpenAI API data not used for training by default [S]; Google paid Gemini API terms not verified [?].

### 2.2 ElevenLabs tag passthrough

| Question | Finding | Confidence |
|---|---|---|
| Agents + Custom LLM: are inline tags from our LLM interpreted? | Expressive-mode docs: "The LLM can output tags like [laughs], [whispers], or [sighs] to control specific moments of delivery"; expressive mode "is enabled automatically when you select Eleven v4 Turbo as your agent's TTS model"; each tag affects ~4-5 words. The page does not mention Custom LLM, either way. The Custom LLM page lists only: must be OpenAI Chat Completions/Responses-compatible SSE, must support function calling for system tools, must return reasoning separately, **cannot be used with a Realtime model**, plus a "buffer words" tip. | [P] docs; behaviour with Custom LLM **unverified** |
| Reasoning for "likely works" | The TTS layer in Agents receives the LLM's text stream; a Custom LLM is just another text source. No doc excludes it. Risk: the Agents platform may add its own tag instructions to the system prompt for the built-in LLMs (a third-party transcript says you can define tags in the system prompt but the UI is recommended); with a Custom LLM we must put the tag list in *our* prompt. | [?] inference |
| Forum/GitHub reports of tags read aloud with Custom LLM | Searched; found none (no evidence either way). | [S] negative result |
| Plain TTS API: which models interpret tags? | Models page: audio tags listed for **Eleven v4 Turbo** and **Eleven v3 Conversational** only; Eleven v3 and Flash v2.5 have no tags listed (v3 is known for tags in the blog, but the models page does not list them). | [P] |
| Which streaming endpoint serves v4 Turbo? | Models page: v4 Turbo and v3 Conversational listed under the **Text to Dialogue WebSocket**; Eleven v3 under Text to Dialogue and Text to Speech API. Standard TTS `stream-input` (single-voice) support for v4 Turbo not confirmed; the public examples use `model_id=eleven_v4`, and I found no page naming an `eleven_v4_turbo` id. | [P]/[?] |
| LiveKit/Pipecat with v3 | `eleven_v3` is not accepted on the multi-context WebSocket that the LiveKit plugin uses (403 reports); workaround is the HTTP stream with `tts.StreamAdapter`; GitHub issue #4901 / PR #4936 track support. Likely similar caveats for any newer model; check before relying on it. | [S] LiveKit community thread 1007, 810 |
| Action | 10-minute test before the build: (a) Agents + a stub Custom LLM that always replies "Well [sighs] I don't know"; listen whether the sigh is performed or read. (b) Same string through the TTS stream-input websocket with `eleven_v4` and with v3 over HTTP. Fall back: strip tags and use `voice_settings` / Cartesia emotion params. | recommended |

### 2.3 German STT / TTS (brief)

| Vendor | German evidence | Medical vocabulary / boosting |
|---|---|---|
| Deepgram Nova-3 | German added to Nova-3 (Sept 2025) [S]; German page says German in Nova and Flux families [S] | Keyterm prompting works for monolingual and multilingual Nova-3 and for Flux (up to ~100 terms / 500 tokens; third-party figures) [S]. Whether **Flux** itself supports German is not confirmed [?] - check the models/languages page. No EU-hosted Whisper. |
| AssemblyAI Universal-3 Pro streaming | German listed with EN/ES/FR/PT/IT, code-switching [S] | Medical Mode (`medical-v1`, +$0.15/h) reported for EN/ES/DE/FR; keyterms 100-200 terms; sources conflict whether prompt and keyterms can be combined [?]. Model names vary across docs (universal-3-pro / 3-5-pro / 3-6-pro) [?]. |
| Speechmatics | Dedicated **German Medical Model** (Dec 2025, real-time, ~1/3 lower WER vs prior German Enhanced on internal tests, vendor claim) [S]; on-prem option for German healthcare [S] | Custom dictionary for Enhanced/Standard; unclear if it applies to the medical model [?]. |
| ElevenLabs Scribe v2 Realtime | 90+ languages (report 06) [P] | Keyterm boosting not checked. |
| Cartesia Sonic 3.x (TTS) | `de` supported; Sonic 3.6 lists 44 languages [S]; pronunciation dictionary only on sonic-3 models [S] | Use the dictionary for drug names. |
| ElevenLabs TTS | Multilingual; whether **v4 Turbo** (tags) covers German at the same quality is not verified [?]. | Pronunciation dictionaries exist (not checked). |

Test German with 10 scripted medical utterances before choosing; no independent benchmark found.

---

## 3. Vendor table

Legend: EU = EU residency/endpoint; ZDR/NT = zero retention / no-training option; DPA; Certs. "[P]" = read; "[S]" = search snippet; "[?]" = not found.

| Vendor | EU residency / endpoint | Zero-retention / no-training | DPA / transfer basis | Certifications | Notes |
|---|---|---|---|---|---|
| **Deepgram** (STT; TTS) | `api.eu.deepgram.com`, GA since 2025-12-03; covers STT, TTS, Voice Agent; Flux at `wss://api.eu.deepgram.com/v2/listen`; AWS EU, country may change (Dedicated for fixed country); no Whisper in EU. Self-serve base-URL change, same keys [S/P] | Model Improvement Program is **default-on**; `mip_opt_out=true` per request (STT, TTS, Voice Agent settings); retained opted-out data only as long as needed; account-wide enforcement via Deepgram contact; pricing impact of opt-out unclear [S] | DPA / subprocessor page exist; DPF status not confirmed [?] | Trust page mentions several frameworks (PCI named) [S]; SOC 2 / HIPAA not verified here [?] | Cheapest quick win: EU host + `mip_opt_out`. |
| **AssemblyAI** (STT) | EU endpoint Dublin (AWS eu-west-1): `streaming.eu.assemblyai.com` (WS) and `api.eu.assemblyai.com` (REST); "keeps audio and transcription data in the EU" [S/P] | Streaming: opted-out customers get **zero retention** of audio/transcripts; training only on contract-permitted, PII-redacted files; **EU-server files excluded from training**; BAA customers excluded [P] | Public DPA (page exists) [S] | SOC 2 Type 1 and 2; AES-128/256, TLS 1.2+ [P] | Opt-out via support FAQ; no DPF info read [?]. |
| **ElevenLabs** (TTS, Agents) | **Enterprise** data residency: EU env `api.eu.residency.elevenlabs.io`, separate account/key; data **stored** in EU but processing may happen elsewhere; Agents: Custom/self-hosted LLMs always supported (but out-of-region processing possible) [P] | **Zero Retention Mode** (separate opt-in, stricter model requirements, confirm models with account team; agent config persisted; some products excluded) [P/S]; training defaults on non-Enterprise plans only from third-party sites [?] | Public DPA (processor role) and **DPF + UK + Swiss-US certification** statement [S/P] | SOC 2 / ISO not verified here [?] | Residency and ZRM are Enterprise, i.e. sales contact; v4 Turbo availability in ZRM/EU unverified [?]. |
| **Cartesia** (TTS; also STT) | No confirmed EU residency; changelog says calls "routed to US, EU or APAC based on origin"; LiveKit table marks EU endpoints for Sonic 3/3.5 (3.6 unclear) [S/?] | **ZDR for Enterprise** (TTS and STT): no storing, logging or training on Customer Content (except voice-clone samples) [P]. No general statement on training otherwise in the DPA [P] | DPA: DPF where available, else EU SCCs (Modules 2/3), UK addendum; sub-processor regions on Trust Center only [P] | GDPR, SOC 2 Type II, HIPAA, PCI-DSS SP (own claim) [S] | Fast but residency unclear: ask. |
| **Speechmatics** (STT) | EU and US cloud instances; jobs deleted 7 days after completion (older article, batch) [S]; on-prem / on-device for German healthcare [S]; exact EU location not found [?] | Training is **opt-in** via portal toggle (broad perpetual licence if on; independent controller for personal data under that addendum) [P]; default retention for real-time not found [?] | DPA and DPF not found [?]; EU Art. 27 representative named (The DPO Centre Europe) [S] | ISO 27001:2022, SOC 2 Type II, GDPR, HIPAA (own claim) [P] | Best on-prem path for hospitals. |
| **LiveKit Cloud** (WebRTC, agents, inference) | Project data region **EU (Frankfurt)** chosen at creation (cannot be changed; existing project needs migration); agents run in `eu-central`; Inference restricted to EU models for EU agents (default for new projects, cloud-deployed agents only); EU SIP endpoints [P] | Media not stored; observability data (transcripts, audio, traces) stored in the project region; can be disabled [P] | DPA with EU SCCs; self-serve via ToS, enterprise signs separately [P] | Not stated on the page [?] | Media may transit outside EU unless **region pinning** (Scale plan, enabled by LiveKit); plugins call each provider directly, so each provider's EU endpoint must be set. Self-hosting in the EU avoids all of this. |
| **Anthropic** (LLM) | `inference_geo`: only `"us"` and `"global"`; workspace geo only `"us"` (docs today). No `eu` value. EU inference only via Bedrock/Vertex regions chosen by endpoint [P] | Commercial Terms: no training on Customer Content [S]; ZDR eligible (excludes some "Covered Models") [P] | DPA incorporated in Commercial Terms [S]; SCC details not read [?] | not verified here | US-only inference at 1.1x price; "us" is not EU. Use Bedrock/Vertex EU endpoints for EU processing. |
| **OpenAI** (LLM) | EU data residency for **new** API Projects (in-region processing, existing projects cannot be converted); EU endpoint `eu.api.openai.com` [S] | API data not used for training by default; EU projects: requests handled in-region with zero data retention [S] | DPA offered [S] | not verified here | LiveKit forum thread uses these URLs without confirmation [S]. |
| **Google Gemini** (LLM) | Vertex AI: data at rest and ML processing in selected EU region (e.g. europe-west3 Frankfurt) for listed models; the direct Gemini API is not EU-pinned (forum + third party) [S] | Paid Gemini API / Vertex training and retention terms **not verified** [?] | Google Cloud DPA not verified here [?] | not verified here | Gemini Live / realtime EU availability not checked. |

---

## 4. Recommendations

### Hackathon demo (now)
1. **No real student data.** Use team members' voices and synthetic scripts; say so in the demo and the README. This removes most GDPR exposure by itself.
2. If cost-free, flip these anyway: Deepgram `api.eu.deepgram.com` + `mip_opt_out=true`, or AssemblyAI `streaming.eu.assemblyai.com`. Both are one-line changes and are good pitch material ("EU-ready by config").
3. Keep recordings and transcripts off disk by default (F9); log only anonymised evaluation transcripts with consent.
4. LLM: global Anthropic/OpenAI endpoints are fine for the demo; mention EU routes (Bedrock/Vertex EU, OpenAI EU project) as the production plan.
5. Run the 10-minute ElevenLabs tag test (section 2.2) first, since the whole emotion feature depends on it. Have Cartesia (emotion params) as fallback.

### Later product (German university/hospital deployment)
- **Most privacy-friendly managed stack (what the sources support today):**
  - Orchestration: self-hosted LiveKit (or LiveKit Cloud EU/Frankfurt with region pinning) in an EU region.
  - STT: Deepgram EU endpoint with `mip_opt_out`, or AssemblyAI EU (training excluded by default on EU servers, opt-out gives zero retention). If strict on-prem is required: Speechmatics on-prem (German Medical Model) [vendor claim].
  - LLM: Claude on Bedrock/Vertex in an EU region, Gemini on Vertex EU, or an OpenAI EU project; all with DPA and ZDR where eligible. Direct Anthropic API is not EU-pinned today.
  - TTS: ElevenLabs Enterprise EU residency + Zero Retention Mode (confirm v4 Turbo availability there), or self-hosted open TTS in the EU as the strictest option.
- **Process:** DPA with each vendor, a subprocessor list, a transfer impact assessment noting the DPF appeal (C-703/25 P), DPO sign-off, consent text for students, retention policy (e.g. delete audio immediately, keep transcripts N days), and an opt-in for any research recording. Ask Avelios what their hospital customers already accept.
- **Fully-EU/on-prem fallback** for cautious customers: Speechmatics on-prem STT + self-hosted open TTS + LLM on EU infrastructure (cost: quality and latency, conflicts with F2 "cloud APIs" today).
- **Ask vendors (questions to send):** Deepgram: DPF status, DPA, EU processing guarantee, opt-out price effect. Cartesia: EU residency for Sonic 3.6/STT. ElevenLabs: v4 Turbo in EU + ZRM, Custom-LLM egress. Anthropic: timeline for an EU inference geo.

---

## 5. Open items / unverified

- Whether tags from a Custom LLM are performed (no doc; test it). Exact model id and endpoint for v4 Turbo on the plain TTS stream.
- Deepgram DPA/DPF status, Cartesia and Speechmatics EU hosting locations, Speechmatics real-time default retention.
- Google paid Gemini terms (training/retention) and DPA; OpenAI/Anthropic SCC details and ZDR eligibility lists per model.
- Final EDPB wording that voice is biometric only when used to identify (secondary sources only).
- Status of the CJEU appeal C-703/25 P after the sources' dates.

---

## 6. Sources

GDPR / EU-US transfers
- WilmerHale on the CJEU appeal: https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20251201-european-court-of-justice-to-review-challenge-to-eu-us-data-privacy-framework
- Baker McKenzie, DPF "business as usual": https://connectontech.bakermckenzie.com/eu-us-data-privacy-framework-still-business-as-usual/
- Digital Policy Alert, Latombe appeal: https://digitalpolicyalert.org/event/35459-latombe-filed-appeal-against-general-court-dismissal-of-challenge-to-european-unionunited-states-data-protection-framework-adequacy-decision-in-latombe-v-commission
- noyb first reaction: https://noyb.eu/node/1569
- EDPB Guidelines 02/2021 on virtual voice assistants v2.0: https://www.edpb.europa.eu:443/system/files/2021-07/edpb_guidelines_202102_on_vva_v2.0_adopted_en.pdf
- EDPB biometrics topic: https://www.edpb.europa.eu/topics/ai-and-technology/biometrics_en
- Cuatrecasas summary of the VVA guidelines: https://www.cuatrecasas.com/en/global/intellectual-property/art/new-eu-guidelines-on-voice-assistants-and-data-protection

ElevenLabs
- Expressive mode: https://elevenlabs.io/docs/eleven-agents/customization/voice/expressive-mode
- Custom LLM: https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm
- Models (tags, streaming endpoints): https://elevenlabs.io/docs/overview/models
- Data residency / ZRM: https://elevenlabs.io/docs/overview/administration/data-residency
- DPA: https://elevenlabs.io/dpa ; DPF policy: https://elevenlabs.io/eu-us-data-privacy-framework-policy
- Eleven v4 announcement: https://elevenlabs.io/blog/eleven-v4 ; TTS vs TTD websockets: https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/tts-vs-ttd-websockets
- LiveKit community on eleven_v3 and WebSocket: https://community.livekit.io/t/elevenlabs-eleven-v3-with-livekit-agents-js-plugin-fails-with-websocket-403/1007 ; https://community.livekit.io/t/livekit-supports-elevenlabs-tts-models-but-why-not-eleven-v3/810

STT vendors
- Deepgram EU GA changelog: https://developers.deepgram.com/changelog/2025/12/3 ; regional endpoints: https://developers.deepgram.com/reference/regional-endpoints ; model improvement program: https://developers.deepgram.com/docs/the-deepgram-model-improvement-partnership-program ; trust: https://developers.deepgram.com/trust-security/ ; German page: https://deepgram.com/product/speech-to-text/german ; keyterms: https://developers.deepgram.com/docs/keyterm ; subprocessors: https://deepgram.com/privacy/subprocessors
- AssemblyAI retention/training: https://www.assemblyai.com/docs/data-retention-and-model-training.md ; EU streaming: https://www.assemblyai.com/docs/streaming/endpoints-and-data-zones.md ; EU FAQ: https://assemblyai.com/docs/faq/do-you-offer-servers-in-the-eu ; DPA: https://www.assemblyai.com/legal/dpa ; German: https://www.assemblyai.com/languages/german ; medical mode: https://www.assemblyai.com/docs/streaming/medical-mode.md
- Speechmatics security: https://www.speechmatics.com/security.md ; model training addendum: https://www.speechmatics.com/legal/data-retention-terms ; privacy policy: https://speechmatics.com/legal/privacy-policy ; German medical model: https://www.speechmatics.com/company/articles-and-news/speechmatics-sets-new-standard-for-real-time-medical-transcription-with-german-and-nordic ; EU/US cloud: https://www.speechmatics.com/company/articles-and-news/the-speechmatics-cloud-offering-is-now-available-in-the-united-states

TTS / infrastructure
- Cartesia DPA: https://cartesia.ai/legal/dpa ; ZDR: https://docs.cartesia.ai/enterprise/zero-data-retention ; GDPR blog: https://www.cartesia.ai/blog/gdpr-compliance ; models/languages: https://docs.cartesia.ai/build-with-cartesia/tts-models/latest
- LiveKit EU data residency: https://docs.livekit.io/deploy/admin/regions/data-residency.md ; DPA: https://livekit.com/legal/data-processing-addendum ; region pinning: https://docs.livekit.io/deploy/admin/regions/region-pinning.md ; provider EU endpoint thread: https://community.livekit.io/t/eu-data-residency-with-deepgram-openai-elevenlabs-how-to-configure-regional-endpoints/465

LLM providers
- Anthropic data residency: https://platform.claude.com/docs/en/manage-claude/data-residency ; commercial terms: https://www.anthropic.com/legal/commercial-terms ; regional compliance: https://claude.com/regional-compliance
- OpenAI data residency in Europe: https://openai.com/index/introducing-data-residency-in-europe/ ; expansion: https://openai.com/index/expanding-data-residency-access-to-business-customers-worldwide
- Google Vertex AI data residency: https://cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency ; Gemini API data zones thread: https://discuss.ai.google.dev/t/gemini-api-data-zones/78584
