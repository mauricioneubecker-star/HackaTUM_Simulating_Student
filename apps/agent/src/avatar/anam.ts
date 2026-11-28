/**
 * Live Anam avatar (#93, D-CM48, D-RM3): `AVATAR=anam` starts `@livekit/agents-plugin-anam` 1.11.0's `AvatarSession`
 * before `AgentSession.start`. The plugin points `session.output.audio` at a `DataStreamAudioOutput` to the Anam
 * worker, which joins the room as its own participant (`lk.publish_on_behalf` = agent, CONTRACTS §2
 * `PARTICIPANT_ROLES`) and publishes lip-synced video + audio; STT, engine and TTS stay unchanged.
 * Default `AVATAR=none`: nothing changes. Any misconfiguration or start failure logs one warning and the session runs
 * without avatar (the web app shows the SVG face); the plugin replaces the audio output only after Anam accepted the
 * session, so a failed start keeps the normal audio track.
 * Docs: https://docs.livekit.io/agents/models/avatar/plugins/anam/ · https://anam.ai/docs/integrations/livekit/configuration
 */
import * as anam from "@livekit/agents-plugin-anam";
import type { voice } from "@livekit/agents";
import type { Room } from "@livekit/rtc-node";
import { ANAM_AVATARS } from "./anamAvatars.js";

/** Avatar model when `ANAM_AVATAR_MODEL` is unset: Cara 4, the model Director Notes need (Anam's recommendation). */
export const DEFAULT_ANAM_AVATAR_MODEL = "cara-4.1-express";

/** What `startAvatar` should do for one session. */
export type AvatarPlan =
  | { kind: "none" }
  /** `AVATAR=anam` but it cannot run; `reason` is logged once. */
  | { kind: "skip"; reason: string }
  | { kind: "anam"; avatarId: string; name: string; avatarModel: string; apiKey: string };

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
  if (host.startsWith("[")) return false; // IPv6 literals: loopback / private in practice here
  if (host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) return false;
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!v4) return true;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return !(a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168));
}

/**
 * Decide whether and how to start the avatar for a persona.
 * @param env Environment (`AVATAR`, `ANAM_API_KEY`, `ANAM_AVATAR_ID`, `ANAM_AVATAR_MODEL`, `LIVEKIT_URL`).
 * @param personaId The session's persona (picks the avatar from `ANAM_AVATARS`).
 * @returns The plan; never throws.
 */
export function planAvatar(env: Record<string, string | undefined>, personaId: string): AvatarPlan {
  const mode = env.AVATAR?.trim().toLowerCase() || "none";
  if (mode === "none") return { kind: "none" };
  if (mode !== "anam") return { kind: "skip", reason: `unknown AVATAR=${mode} (allowed: none, anam)` };
  const apiKey = env.ANAM_API_KEY?.trim();
  if (!apiKey) return { kind: "skip", reason: "AVATAR=anam but ANAM_API_KEY is not set" };
  if (!isPublicLiveKitUrl(env.LIVEKIT_URL)) {
    return { kind: "skip", reason: "AVATAR=anam needs a public LIVEKIT_URL (Anam's engine joins the room; D-RM3)" };
  }
  const override = env.ANAM_AVATAR_ID?.trim();
  const mapped = ANAM_AVATARS[personaId];
  const avatarId = override || mapped?.avatarId;
  if (!avatarId) return { kind: "skip", reason: `no Anam avatar for persona ${personaId} (set ANAM_AVATAR_ID)` };
  return {
    kind: "anam",
    avatarId,
    name: override ? "VIP patient" : (mapped?.name ?? "VIP patient"),
    avatarModel: env.ANAM_AVATAR_MODEL?.trim() || DEFAULT_ANAM_AVATAR_MODEL,
    apiKey,
  };
}

/** The part of an avatar session `startAvatar` uses (the Anam plugin's `AvatarSession`; a fake in tests). */
export interface AvatarSessionLike {
  start(session: voice.AgentSession, room: Room): Promise<unknown>;
  /** Resolves once the avatar participant joined and published video; rejects after `timeout` ms. */
  waitForJoin(opts: { timeout: number }): Promise<void>;
  /** Removes the avatar participant (if any) and rolls back the start. */
  aclose(): Promise<void>;
}

/** How long `startAvatar` waits for the Anam worker to join with video before giving up (ms). */
export const AVATAR_JOIN_TIMEOUT_MS = 20_000;

/** Options of the Anam plugin's `AvatarSession` constructor that we set. */
export type AnamSessionOptions = ConstructorParameters<typeof anam.AvatarSession>[0];

/** Injectable parts (tests). */
export interface StartAvatarDeps {
  create(opts: AnamSessionOptions): AvatarSessionLike;
  warn(line: string): void;
  info(line: string): void;
}

const defaultDeps: StartAvatarDeps = {
  create: (opts) => new anam.AvatarSession(opts),
  warn: (l) => console.warn(`[vip] ${l}`),
  info: (l) => console.log(`[vip] ${l}`),
};

/**
 * Start the avatar for this session, if planned. Call after `new AgentSession(...)` and before `session.start(...)`.
 * @param session The agent session (its audio output is redirected to the avatar on success).
 * @param room The job's room (connected).
 * @param plan From `planAvatar`.
 * @param deps Injectable constructor and loggers.
 * @param joinTimeoutMs Join wait (default `AVATAR_JOIN_TIMEOUT_MS`).
 * @returns True when the avatar joined; false for `none`, `skip`, a failed start or no join in time (never throws).
 */
export async function startAvatar(
  session: voice.AgentSession,
  room: Room,
  plan: AvatarPlan,
  deps: StartAvatarDeps = defaultDeps,
  joinTimeoutMs = AVATAR_JOIN_TIMEOUT_MS,
): Promise<boolean> {
  if (plan.kind === "none") return false;
  if (plan.kind === "skip") {
    deps.warn(`avatar off: ${plan.reason}`);
    return false;
  }
  let avatar: AvatarSessionLike | undefined;
  try {
    avatar = deps.create({
      personaConfig: { name: plan.name, avatarId: plan.avatarId, avatarModel: plan.avatarModel },
      apiKey: plan.apiKey,
    });
    await avatar.start(session, room);
    // The DataStream audio output waits for the avatar's video track: without a joined avatar the patient would stay
    // silent, so wait here (before session.start) and fall back on a timeout.
    await avatar.waitForJoin({ timeout: joinTimeoutMs });
    deps.info(`avatar on: anam ${plan.name} (${plan.avatarId}, ${plan.avatarModel})`);
    return true;
  } catch (e) {
    // Never log the key: the plugin's own errors carry only status and response body.
    deps.warn(`avatar off: Anam start failed: ${e instanceof Error ? e.message : String(e)}`);
    session.output.audio = null; // back to RoomIO's normal audio track (set in session.start)
    await avatar?.aclose().catch(() => undefined);
    return false;
  }
}
