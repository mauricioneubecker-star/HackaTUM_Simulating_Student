/**
 * Live Anam avatar (#93, D-CM48, D-RM3): `AVATAR=anam` starts `@livekit/agents-plugin-anam` 1.11.0's `AvatarSession`
 * before `AgentSession.start`. The plugin points `session.output.audio` at a `DataStreamAudioOutput` to the Anam
 * worker, which joins the room as its own participant (`lk.publish_on_behalf` = agent, CONTRACTS §2
 * `PARTICIPANT_ROLES`) and publishes lip-synced video + audio; STT, engine and TTS stay unchanged.
 * Default `AVATAR=none`: nothing changes. Any misconfiguration or start failure logs one warning and the session runs
 * without avatar (the web app shows the still portrait, or the SVG face when the look has none); the plugin replaces the audio output only after Anam accepted the
 * session, so a failed start keeps the normal audio track.
 * Docs: https://docs.livekit.io/agents/models/avatar/plugins/anam/ · https://anam.ai/docs/integrations/livekit/configuration
 */
import * as anam from "@livekit/agents-plugin-anam";
import { getJobContext, voice } from "@livekit/agents";
import { RoomEvent, TrackPublishOptions, TrackSource, type RemoteParticipant, type Room } from "@livekit/rtc-node";
import { RoomServiceClient } from "livekit-server-sdk";
import type { AppearanceResult } from "@vip/engine";
import { AVATAR_AUDIO_SAMPLE_RATE, FailoverAudioOutput } from "./failoverAudio.js";

/** Avatar model when `ANAM_AVATAR_MODEL` is unset: Cara 4, the model Director Notes need (Anam's recommendation). */
export const DEFAULT_ANAM_AVATAR_MODEL = "cara-4.1-express";

/** What `startAvatar` should do for one session. */
export type AvatarPlan =
  | { kind: "none" }
  /** `AVATAR=anam` but it cannot run; `reason` is logged once. */
  | { kind: "skip"; reason: string }
  | { kind: "anam"; avatarId: string; name: string; avatarModel: string; apiKey: string; warning?: string };

/** The part of `resolveAppearance`'s result the avatar plan needs (a fake in tests). */
export type AvatarLook = Pick<AppearanceResult, "entry" | "notes"> & { look: Pick<AppearanceResult["look"], "quality"> };

/**
 * Whether a LiveKit URL can be reached by Anam's engine (it rejects loopback, private and single-label hosts with
 * HTTP 400 at `details.environment.livekitUrl`). A cheap pre-check so a local `livekit-server --dev` (D-CM6) skips
 * the avatar instead of failing at session start.
 * @param url `LIVEKIT_URL`.
 * @returns True for a public-looking host.
 */
export function isPublicLiveKitUrl(url: string | undefined): boolean {
  if (!url) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (host.startsWith("[")) return false; // IPv6 literals: loopback / private in practice here
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || !host.includes(".")) return false;
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!v4) return true;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  const cgnat = a === 100 && b >= 64 && b <= 127; // 100.64.0.0/10 (e.g. Tailscale)
  return !(a === 10 || a === 127 || a === 0 || cgnat || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
}

/**
 * Decide whether and how to start the avatar for a persona.
 * @param env Environment (`AVATAR`, `ANAM_API_KEY`, `ANAM_AVATAR_ID`, `ANAM_AVATAR_MODEL`, `LIVEKIT_URL`).
 * @param look The persona's resolved look (`resolveAppearance`, #220), or undefined without a case file. A `fallback`
 *   quality (no catalogue look fits) or a look without an Anam avatar plans a skip.
 * @returns The plan; never throws. `ANAM_AVATAR_ID` still overrides the avatar for every persona; a differing
 *   resolved look is reported in `warning`.
 */
export function planAvatar(env: Record<string, string | undefined>, look: AvatarLook | undefined): AvatarPlan {
  const mode = env.AVATAR?.trim().toLowerCase() || "none";
  if (mode === "none") return { kind: "none" };
  if (mode !== "anam") return { kind: "skip", reason: `unknown AVATAR=${mode} (allowed: none, anam)` };
  const apiKey = env.ANAM_API_KEY?.trim();
  if (!apiKey) return { kind: "skip", reason: "AVATAR=anam but ANAM_API_KEY is not set" };
  if (!isPublicLiveKitUrl(env.LIVEKIT_URL)) {
    return { kind: "skip", reason: "AVATAR=anam needs a public LIVEKIT_URL (Anam's engine joins the room; D-RM3)" };
  }
  const override = env.ANAM_AVATAR_ID?.trim();
  const mapped = look?.entry?.providers.anam;
  let warning: string | undefined;
  if (override) {
    if (mapped?.avatarId !== override) {
      warning = `ANAM_AVATAR_ID overrides the avatar chosen for this patient (${mapped ? `look ${look?.entry?.id}` : `no look: ${look ? look.look.quality : "no case file"}`})`;
    }
  } else if (!look) {
    return { kind: "skip", reason: "no case file, so no look to derive an avatar from (set ANAM_AVATAR_ID)" };
  } else if (!look.entry || look.look.quality === "fallback") {
    const why = look.notes.length > 0 ? `: ${look.notes.join("; ")}` : "";
    return { kind: "skip", reason: `no catalogue look fits this patient (match quality ${look.look.quality}${why}); the web shows the parametric face` };
  } else if (!mapped) {
    return { kind: "skip", reason: `look ${look.entry.id} has no Anam avatar (set ANAM_AVATAR_ID)` };
  }
  return {
    kind: "anam",
    avatarId: override || mapped!.avatarId,
    name: override ? "VIP patient" : mapped!.name,
    avatarModel: env.ANAM_AVATAR_MODEL?.trim() || DEFAULT_ANAM_AVATAR_MODEL,
    apiKey,
    ...(warning ? { warning } : {}),
  };
}

/** The part of an avatar session `startAvatar` uses (the Anam plugin's `AvatarSession`; a fake in tests). */
export interface AvatarSessionLike {
  /** Identity the avatar worker joins with (plugin default `anam-avatar-agent`). */
  readonly avatarIdentity: string;
  start(session: voice.AgentSession, room: Room): Promise<unknown>;
  /** Resolves once the avatar participant joined and published video; rejects after `timeout` ms. */
  waitForJoin(opts: { timeout: number }): Promise<void>;
  /** Removes the avatar participant (if any) and rolls back the start. */
  aclose(): Promise<void>;
}

/** Overall deadline for the Anam session request (the plugin's fetch has no timeout of its own) (ms). */
export const AVATAR_START_TIMEOUT_MS = 15_000;
/** How long `startAvatar` waits for the Anam worker to join with video before giving up (ms). */
export const AVATAR_JOIN_TIMEOUT_MS = 20_000;
/** After giving up, a worker of the abandoned session may still join (its token lives 60 s): removed in this window. */
export const AVATAR_LATE_JOIN_WATCH_MS = 90_000;

/** Timeouts of `startAvatar` (tests shorten them). */
export interface AvatarTimeouts {
  start: number;
  join: number;
  lateJoin: number;
}

const DEFAULT_TIMEOUTS: AvatarTimeouts = {
  start: AVATAR_START_TIMEOUT_MS,
  join: AVATAR_JOIN_TIMEOUT_MS,
  lateJoin: AVATAR_LATE_JOIN_WATCH_MS,
};

/** Options of the Anam plugin's `AvatarSession` constructor that we set. */
export type AnamSessionOptions = ConstructorParameters<typeof anam.AvatarSession>[0];

/** Injectable parts (tests). */
export interface StartAvatarDeps {
  create(opts: AnamSessionOptions): AvatarSessionLike;
  /**
   * Call `cb` when the participant `identity` joins or leaves the room.
   * @returns Unsubscribe.
   */
  onParticipant(room: Room, kind: "joined" | "left", identity: string, cb: () => void): () => void;
  /** Remove a participant from the room (server API). */
  removeParticipant(room: Room, identity: string): Promise<void>;
  /** Whether a participant is in the room now. */
  isInRoom(room: Room, identity: string): boolean;
  /** Create and start the room audio track the voice switches to when the avatar leaves (#113). */
  createFallbackAudio(room: Room): Promise<voice.AudioOutput>;
  /** Whether `out` is the avatar plugin's audio output (the one a late start must not install). */
  isAvatarOutput(out: unknown): boolean;
  warn(line: string): void;
  info(line: string): void;
}

/** Production deps (exported for tests). */
export const defaultDeps: StartAvatarDeps = {
  create: (opts) => new anam.AvatarSession(opts),
  onParticipant: (room, kind, identity, cb) => {
    const event = kind === "joined" ? RoomEvent.ParticipantConnected : RoomEvent.ParticipantDisconnected;
    const listener = (p: RemoteParticipant): void => {
      if (p.identity === identity) cb();
    };
    room.on(event, listener);
    return () => void room.off(event, listener);
  },
  removeParticipant: async (room, identity) => {
    const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
    if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !room.name) return;
    await new RoomServiceClient(LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET).removeParticipant(room.name, identity);
  },
  isInRoom: (room, identity) => room.remoteParticipants.has(identity),
  createFallbackAudio: async (room) => {
    // What RoomIO publishes without an avatar (DEFAULT_ROOM_OUTPUT_OPTIONS of @livekit/agents 1.11.0).
    const out = new voice.ParticipantAudioOutput(room, {
      sampleRate: AVATAR_AUDIO_SAMPLE_RATE,
      numChannels: 1,
      trackPublishOptions: new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }),
      queueSizeMs: 200,
    });
    // RoomIO closes only its own output: release this track's AudioSource at job shutdown.
    getJobContext(false)?.addShutdownCallback(() => out.close());
    await out.start(new AbortController().signal);
    return out;
  },
  isAvatarOutput: (out) => out instanceof voice.DataStreamAudioOutput,
  warn: (l) => console.warn(`[vip] ${l}`),
  info: (l) => console.log(`[vip] ${l}`),
};

/** What the pipeline does with a started (or skipped) avatar. */
export interface AvatarHandle {
  /** True when the avatar joined and the agent's audio goes to it. */
  readonly active: boolean;
  /**
   * Call right after `session.start`. Active: if the avatar leaves mid-session (Anam Free: 3-minute sessions), the
   * voice switches to a normal room audio track and the session keeps running (#113; the web shows the still portrait or
   * SVG face again); `onFailed` fires only if that switch fails, and the caller must end the session then (else the patient is
   * silent). `active()` false (session already ending) skips the switch. Abandoned start: nothing to do (#126: the
   * audio output is guarded against a late start already).
   */
  afterSessionStart(opts: { active(): boolean; onFailed(): void }): void;
}

const INACTIVE: AvatarHandle = { active: false, afterSessionStart: () => undefined };

/**
 * Reject after `ms` unless `p` settles first.
 * @param p The promise.
 * @param ms Deadline.
 * @param what Error text.
 * @returns `p`'s result.
 */
function withDeadline<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(what)), ms);
  });
  return Promise.race([p, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Keep an abandoned Anam start from installing its audio output (#126). The plugin's `start` ends with
 * `session.output.audio = new DataStreamAudioOutput(..)`; if that lands after we gave up, possibly during
 * `session.start` (RoomIO's output is already in place) or just before it (RoomIO would then keep the avatar's output
 * as "external"), the patient would be mute or play into a stream nobody reads. This shadows the `audio` accessor of
 * `output` (an `AgentOutput`) with an instance accessor that drops avatar-output assignments and forwards everything
 * else (RoomIO's own output, `null`) to the original accessor. Call the returned function once the late start has
 * settled: it removes the shadow.
 * @param output `session.output`.
 * @param isAvatarOutput Recognises the avatar plugin's output.
 * @param warn Logs when the accessor is not the one we know (e.g. after a @livekit/agents upgrade).
 * @returns Releases the guard.
 */
function guardAudioOutput(
  output: voice.AgentSession["output"],
  isAvatarOutput: (out: unknown) => boolean,
  warn: (line: string) => void,
): () => void {
  let proto: object | null = Object.getPrototypeOf(output);
  let original: PropertyDescriptor | undefined;
  while (proto && !(original = Object.getOwnPropertyDescriptor(proto, "audio"))) proto = Object.getPrototypeOf(proto);
  if (!original?.get || !original.set) {
    warn("avatar: session.output.audio is not an accessor (@livekit/agents changed?); a late Anam start is not guarded (#126)");
    return () => undefined; // fail open: leave the output alone
  }
  const { get, set } = original;
  Object.defineProperty(output, "audio", {
    configurable: true,
    enumerable: true,
    get: () => get.call(output),
    set: (value: unknown) => {
      if (!isAvatarOutput(value)) set.call(output, value);
    },
  });
  return () => void delete (output as { audio?: unknown }).audio;
}

/**
 * Start the avatar for this session, if planned. Call after `new AgentSession(...)` and before `session.start(...)`,
 * then `handle.afterSessionStart(...)` right after `session.start`.
 * On failure (refused, start over the deadline, no join in time) the audio output is reset to RoomIO's normal track,
 * a start landing late is kept from replacing it (#126), and a worker joining late is removed, so the web never shows a
 * mute face.
 * @param session The agent session (its audio output is redirected to the avatar on success).
 * @param room The job's room (connected).
 * @param plan From `planAvatar`.
 * @param deps Injectable constructor, room helpers and loggers.
 * @param timeouts Start, join and late-join windows (ms).
 * @returns The handle; never throws.
 */
export async function startAvatar(
  session: voice.AgentSession,
  room: Room,
  plan: AvatarPlan,
  deps: StartAvatarDeps = defaultDeps,
  timeouts: AvatarTimeouts = DEFAULT_TIMEOUTS,
): Promise<AvatarHandle> {
  if (plan.kind === "none") return INACTIVE;
  if (plan.kind === "skip") {
    deps.warn(`avatar off: ${plan.reason}`);
    return INACTIVE;
  }
  let avatar: AvatarSessionLike;
  try {
    avatar = deps.create({
      personaConfig: { name: plan.name, avatarId: plan.avatarId, avatarModel: plan.avatarModel },
      apiKey: plan.apiKey,
      connOptions: { maxRetry: 2, retryInterval: 1 }, // a refused config falls back in ~1 s, not ~4 s
    });
  } catch (e) {
    deps.warn(`avatar off: ${e instanceof Error ? e.message : String(e)}`);
    return INACTIVE;
  }
  let abandoned = false;
  let failover: FailoverAudioOutput | undefined;
  /** Set once the start is abandoned: releases the audio-output guard (#126). */
  let releaseGuard: (() => void) | undefined;
  const started = avatar.start(session, room).then(() => {
    if (!abandoned) return;
    // Landed after we gave up: the guard ignored its audio output; release it and close the Anam session.
    releaseGuard?.();
    void avatar.aclose().catch(() => undefined);
  });
  try {
    await withDeadline(started, timeouts.start, "Anam session start timed out");
    // The DataStream audio output waits for the avatar's video track: without a joined avatar the patient would stay
    // silent, so wait here (before session.start) and fall back on a timeout.
    await avatar.waitForJoin({ timeout: timeouts.join });
    const primary = session.output.audio;
    if (!primary) throw new Error("the avatar set no audio output");
    failover = new FailoverAudioOutput(primary, () => deps.createFallbackAudio(room));
    session.output.audio = failover; // RoomIO wraps this one at session.start; only its target changes later
  } catch (e) {
    abandoned = true;
    // The start may still land, also during session.start: ignore its audio output until it settles (#126).
    releaseGuard = guardAudioOutput(session.output, deps.isAvatarOutput, deps.warn);
    started.then(undefined, () => undefined).finally(() => releaseGuard?.()); // a late rejection is expected
    // Never log the key: the plugin's own errors carry only status and response body.
    deps.warn(`avatar off: Anam start failed: ${e instanceof Error ? e.message : String(e)}`);
    session.output.audio = null; // back to RoomIO's normal audio track (created in session.start)
    // A slow worker may still join (also while aclose runs): watch first, then close, then check once.
    const identity = avatar.avatarIdentity;
    const remove = (): void => {
      deps.removeParticipant(room, identity).catch((err: unknown) => deps.warn(`late avatar not removed: ${String(err)}`));
    };
    const stopWatch = deps.onParticipant(room, "joined", identity, remove);
    setTimeout(stopWatch, timeouts.lateJoin).unref?.();
    await avatar.aclose().catch(() => undefined);
    if (deps.isInRoom(room, identity)) remove();
    return INACTIVE;
  }
  if (plan.warning) deps.warn(plan.warning);
  deps.info(`avatar on: anam ${plan.name} (${plan.avatarId}, ${plan.avatarModel})`);
  const output = failover as FailoverAudioOutput;
  return {
    active: true,
    afterSessionStart: ({ active, onFailed }) => {
      const stop = deps.onParticipant(room, "left", avatar.avatarIdentity, () => {
        stop();
        if (!active()) return;
        deps.warn("avatar left mid-session (e.g. Anam plan session limit); voice switches to the room audio track");
        output.failover().then(
          () => deps.info("avatar off: voice continues on the room audio track (still portrait or SVG face in the web)"),
          (err: unknown) => {
            deps.warn(`avatar off: room audio track failed (${err instanceof Error ? err.message : String(err)}); ending the voice session`);
            onFailed();
          },
        );
      });
    },
  };
}
