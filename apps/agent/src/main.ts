/**
 * VIP voice agent worker (T-CM4). `npm run dev -w @vip/agent` registers the worker as `vip-patient`
 * (explicit dispatch: the join token's room config dispatches it with the DispatchMetadata).
 * main.ts keeps only what every pipeline shares: dispatch parsing, case + engine, Encounter,
 * `vip.state` publishing, `vip.control` handling and shutdown.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ServerOptions, cli, defineAgent, type JobContext, type JobProcess, type voice } from "@livekit/agents";
import * as silero from "@livekit/agents-plugin-silero";
import { loadEnv } from "@vip/shared/loadEnv";
import {
  FileCaseRepository,
  caseRepositoryFor,
  createEncounter,
  createEngineFactory,
  createLlmClient,
  createLlmWarmupFor,
  createTurnLogger,
  createUsageRecorder,
  defaultDeps,
  engineLabel,
  orderSpeechFromEnv,
  pickSwitches,
  formatSpendLine,
  findRepoRoot,
  loadEngineConfig,
} from "@vip/engine";
import { AGENT_NAME, TOPICS, type DispatchMetadata, type UsageRecorder, type EngineEnvConfig, type MvpCaseFile, type PatientEngine, type VipStateEvent } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { handleControlText, forwardStateEvents, stopSessionOnEnd } from "./control.js";
import { readAgentEnv } from "./env.js";
import { ensureOfflineTokenizerProbe, turnDetectorModelError } from "./modelFiles.js";
import { dropUnusedTurnRunners } from "./turnHandling.js";
import { pickPipeline, voiceModelLabels } from "./pipelines/index.js";
import { parseDispatchMetadata } from "./protocol.js";
import { createVoiceProviders } from "./providers/index.js";
import { realtimeModelId } from "./providers/openaiRealtime.js";
import { sileroVadOptions } from "./vadOptions.js";

// Anchor on this file, not the cwd (`npm run -w` starts in apps/agent). loadEngineConfig does not read env files itself.
const repoRoot = findRepoRoot(import.meta.dirname);
loadEnv(repoRoot); // .env.shared + .env, process env wins (#210)

/**
 * Build the patient engine for this session.
 * @param engine `ENGINE` switch (`fake` = fakeEngineFactory, `real` = the engine package's factory).
 * @param meta Dispatch metadata.
 * @param externalSpeaker Whether the chosen pipeline speaks for itself (realtime).
 * @param usage Spend recorder shared with the voice metrics (#72).
 * @returns The engine, its engine config and its validated case file.
 * @throws If the config is invalid, the case is unknown, or the factory cannot create the engine
 *   (e.g. `ENGINE=real` before the real engine is implemented).
 */
async function buildEngine(
  engine: "fake" | "real",
  meta: DispatchMetadata,
  externalSpeaker: boolean,
  usage: UsageRecorder,
): Promise<{ engine: PatientEngine; cfg: EngineEnvConfig; caseFile: MvpCaseFile }> {
  const cfg = loadEngineConfig(process.env, { repoRoot });
  const caseFile = await caseRepositoryFor(new FileCaseRepository(cfg.casesDir), process.env, cfg.allowDebug, repoRoot).get(meta.caseId); // Case lab cases (#168)
  if (!caseFile) throw new Error(`case not found: ${meta.caseId}`);
  const factory = engine === "real" ? createEngineFactory(defaultDeps()) : fakeEngineFactory;
  // No-op client unless SPEAKER=llm or a brain/analyzer model is set (default: template + rules, no LLM call).
  const eng = factory.create({
    caseFile,
    personaId: meta.personaId,
    llm: createLlmClient(cfg, { apiKey: process.env.OPENAI_API_KEY, usage }),
    config: { ...cfg, externalSpeaker },
    sessionId: meta.sessionId,
  });
  return { engine: eng, cfg, caseFile };
}

export default defineAgent({
  /**
   * Load the Silero VAD once per worker process, tuned by `VAD_*` env (#98; plugin defaults when unset).
   * @param proc Job process.
   * @returns Resolves when loaded.
   */
  prewarm: async (proc: JobProcess) => {
    proc.userData.vad = await silero.VAD.load(sileroVadOptions(process.env));
  },

  /**
   * One job = one encounter.
   * @param ctx Job context (room, dispatch metadata).
   * @returns Resolves when set up (the session keeps running).
   */
  entry: async (ctx: JobContext) => {
    await ctx.connect();
    const publish = (e: VipStateEvent): void => {
      ctx.room.localParticipant
        ?.sendText(JSON.stringify(e), { topic: TOPICS.state })
        .catch((err: unknown) => console.warn(`[vip] vip.state send failed: ${String(err)}`));
    };
    let meta: DispatchMetadata;
    try {
      meta = parseDispatchMetadata(ctx.job.metadata);
    } catch (e) {
      console.error(`[vip] ${e instanceof Error ? e.message : String(e)}`);
      publish({ type: "error", message: "Invalid session request.", recoverable: false });
      return;
    }
    try {
      const env = readAgentEnv(process.env);
      const pipeline = pickPipeline(meta, process.env);
      const usage = createUsageRecorder({ source: "agent", sessionId: meta.sessionId });
      const { engine, cfg, caseFile } = await buildEngine(env.engine, meta, pipeline.externalSpeaker, usage);
      const providers = createVoiceProviders(process.env);
      const encounter = createEncounter({
        engine,
        caseFile,
        logger: createTurnLogger({ dir: cfg.logDir, sessionId: meta.sessionId }),
        mode: "voice",
        debug: meta.debug,
        allowDebug: cfg.allowDebug,
        pipeline: pipeline.name,
        orderDetection: orderSpeechFromEnv(process.env), // #135: ORDER_SPEECH=off = no orders from the student's words
        // #103: non-secret switches for the session start line (allowlist in pickSwitches)
        switches: pickSwitches(process.env, {
          VOICE_PIPELINE: pipeline.name,
          SPEAKER: cfg.speaker,
          SPEAKER_MODEL: cfg.speakerModel,
          LLM_MODE: cfg.llmMode,
          DIRECTOR: cfg.director,
          BRAIN_MODEL: cfg.brainModel,
          ANALYZER_MODEL: cfg.analyzerModel,
        }),
        models: voiceModelLabels(pipeline.name, cfg, providers, process.env),
        engineLabel: engineLabel(env.engine === "fake" ? "fake" : "engine"), // #66: engine@<sha>, CONTRACTS §3
      });
      encounter.on(forwardStateEvents(publish));

      let session: voice.AgentSession | undefined;
      // Any end (end trigger, end_session, error) stops the voice session; see stopSessionOnEnd.
      encounter.on(stopSessionOnEnd(() => session));
      ctx.room.registerTextStreamHandler(TOPICS.control, (reader) => {
        reader
          .readAll()
          .then((text) => handleControlText(text, encounter, { log: (l) => console.warn(`[vip] ${l}`) }))
          .catch((err: unknown) => console.warn(`[vip] vip.control read failed: ${String(err)}`));
      });
      ctx.addShutdownCallback(async () => {
        encounter.end("user");
        await encounter.close();
        await usage.flush();
        console.log(formatSpendLine(usage.records)); // #72: session spend line
      });

      // #83 lever 2: free zero-token request that opens the LLM connection early (LLM_WARMUP, default on; live only).
      const warmup = createLlmWarmupFor(cfg, { apiKey: process.env.OPENAI_API_KEY });
      warmup?.warm("session_start");

      session = await pipeline.start({
        encounter,
        profile: engine.profile,
        caseFile,
        meta,
        cfg,
        room: ctx.room,
        env: process.env,
        publish,
        vad: ctx.proc.userData.vad as silero.VAD,
        providers,
        job: ctx,
        usage,
        ...(warmup ? { warmup: () => warmup.warm("user_speaking") } : {}),
        voiceModels: { stt: providers.sttModel, tts: providers.ttsModel, realtime: realtimeModelId(process.env) },
      });
      // Ended while the session was starting: the listener had no session to stop yet.
      if (encounter.ended) session.shutdown({ drain: false, reason: "vip_ended_during_start" });
    } catch (e) {
      console.error(`[vip] session setup failed: ${e instanceof Error ? e.message : String(e)}`);
      // #168: a gen- case needs CASE_FACTORY=1 + ALLOW_DEBUG in the agent's env; say so instead of the generic text.
      const notFound = e instanceof Error && e.message.startsWith("case not found");
      publish({
        type: "error",
        message: notFound ? "The voice agent does not know this case (a Case lab case needs CASE_FACTORY=1 and ALLOW_DEBUG on the agent too)." : "The session could not be started.",
        recoverable: !notFound,
      });
      ctx.shutdown("setup_failed");
    }
  },
});

// #155: `npm ci` wipes the turn-detector tokenizer (it lives in node_modules); say so in one line, not a stack trace.
const modelError = turnDetectorModelError(process.argv, process.env);
if (modelError) {
  console.error(`[vip] ${modelError}`);
  process.exit(1);
}
// #164: start without huggingface.co (tokenizer check answered from disk); only the en text EOU runner (upstream race).
ensureOfflineTokenizerProbe(process.argv, process.env);
dropUnusedTurnRunners();

cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }));
