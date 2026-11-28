/**
 * VIP voice agent worker (T-CM4). `npm run dev -w @vip/agent` registers the worker as `vip-patient`
 * (explicit dispatch: the join token's room config dispatches it with the DispatchMetadata).
 * main.ts keeps only what every pipeline shares: dispatch parsing, case + engine, Encounter,
 * `vip.state` publishing, `vip.control` handling and shutdown.
 */
import { fileURLToPath } from "node:url";
import { ServerOptions, cli, defineAgent, type JobContext, type JobProcess, type voice } from "@livekit/agents";
import * as silero from "@livekit/agents-plugin-silero";
import { createEncounter } from "@vip/engine";
import { AGENT_NAME, TOPICS, type DispatchMetadata, type PatientEngine, type VipStateEvent } from "@vip/shared";
import { fakeEngineFactory } from "@vip/shared/testing";
import { handleControlText, forwardStateEvents, stopSessionOnEnd } from "./control.js";
import { readAgentEnv } from "./env.js";
import { pickPipeline } from "./pipelines/index.js";
import { parseDispatchMetadata } from "./protocol.js";
import { createVoiceProviders } from "./providers/index.js";
import { createNullLlmClient, createTurnLogger, findRepoRoot, loadCase, loadEngineConfigStub, loadEnv } from "./stubs/index.js";

const repoRoot = findRepoRoot();
loadEnv(repoRoot);

/**
 * Build the patient engine for this session.
 * @param engine `ENGINE` switch.
 * @param meta Dispatch metadata.
 * @param externalSpeaker Whether the chosen pipeline speaks for itself (realtime).
 * @returns The engine and its case file.
 * @throws For `ENGINE=real` (needs T-CM2).
 */
async function buildEngine(
  engine: "fake" | "real",
  meta: DispatchMetadata,
  externalSpeaker: boolean,
): Promise<{ engine: PatientEngine; cfg: ReturnType<typeof loadEngineConfigStub>; caseFile: Awaited<ReturnType<typeof loadCase>> }> {
  if (engine === "real") throw new Error("ENGINE=real needs T-CM2 (#1); use ENGINE=fake for now");
  const cfg = loadEngineConfigStub(process.env, repoRoot);
  const caseFile = await loadCase(cfg.casesDir, meta.caseId);
  const eng = fakeEngineFactory.create({
    caseFile,
    personaId: meta.personaId,
    llm: createNullLlmClient(),
    config: { ...cfg, externalSpeaker },
    sessionId: meta.sessionId,
  });
  return { engine: eng, cfg, caseFile };
}

export default defineAgent({
  /**
   * Load the Silero VAD once per worker process.
   * @param proc Job process.
   * @returns Resolves when loaded.
   */
  prewarm: async (proc: JobProcess) => {
    proc.userData.vad = await silero.VAD.load();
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
      const { engine, cfg, caseFile } = await buildEngine(env.engine, meta, pipeline.externalSpeaker);
      const providers = createVoiceProviders(process.env);
      const encounter = createEncounter({
        engine,
        caseFile,
        logger: createTurnLogger({ dir: cfg.logDir, sessionId: meta.sessionId }),
        mode: "voice",
        debug: meta.debug,
        allowDebug: cfg.allowDebug,
        pipeline: pipeline.name,
        models: { speaker: cfg.speaker, stt: providers.sttModel, tts: providers.ttsModel },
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
      });

      session = await pipeline.start({
        encounter,
        profile: engine.profile,
        meta,
        cfg,
        room: ctx.room,
        env: process.env,
        publish,
        vad: ctx.proc.userData.vad as silero.VAD,
        providers,
        job: ctx,
      });
      // Ended while the session was starting: the listener had no session to stop yet.
      if (encounter.ended) session.shutdown({ drain: false, reason: "vip_ended_during_start" });
    } catch (e) {
      console.error(`[vip] session setup failed: ${e instanceof Error ? e.message : String(e)}`);
      publish({ type: "error", message: "The session could not be started.", recoverable: false });
    }
  },
});

cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: AGENT_NAME }));
