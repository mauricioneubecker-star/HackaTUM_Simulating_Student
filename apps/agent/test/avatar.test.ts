import { loadRepoCase } from "@vip/shared/testing/contract";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { initializeLogger, voice } from "@livekit/agents";
import type { Room } from "@livekit/rtc-node";
import {
  DEFAULT_ANAM_AVATAR_MODEL,
  defaultDeps,
  isPublicLiveKitUrl,
  planAvatar,
  startAvatar,
  type AnamSessionOptions,
  type AvatarSessionLike,
  type StartAvatarDeps,
} from "../src/avatar/anam.js";
import { LOOK_CATALOGUE, resolveAppearance } from "@vip/engine";
import { FailoverAudioOutput } from "../src/avatar/failoverAudio.js";

/** Minimal sink standing in for the plugin's DataStreamAudioOutput / RoomIO's ParticipantAudioOutput. */
class SinkOut extends voice.AudioOutput {
  constructor(readonly label: string) {
    super(24_000, undefined, { pause: false });
  }
  override clearBuffer(): void {}
}

const REPO_CASES = ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001", "migraine-noaura-001"];

/**
 * Resolved look of an authored persona (what the cascade pipeline passes to `planAvatar`).
 * @param personaId Persona id of one of the four repo cases.
 * @returns The `resolveAppearance` result.
 */
function lookOf(personaId: `P-${string}`) {
  for (const id of REPO_CASES) {
    const c = loadRepoCase(id);
    if (c.personas.some((p) => p.id === personaId)) return resolveAppearance(c, personaId);
  }
  throw new Error(`no repo case has ${personaId}`);
}

/** Avatar id of an authored persona's look. */
const avatarOf = (personaId: `P-${string}`): string | undefined => lookOf(personaId).entry?.providers.anam?.avatarId;

const CLOUD = "wss://example-project.livekit.cloud";
const anamEnv = { AVATAR: "anam", ANAM_API_KEY: "test-key", LIVEKIT_URL: CLOUD };

describe("isPublicLiveKitUrl", () => {
  it.each([CLOUD, "https://lk.example.org", "ws://203.0.113.7:7880"])("accepts %s", (u) => {
    expect(isPublicLiveKitUrl(u)).toBe(true);
  });
  it.each([
    undefined,
    "",
    "not a url",
    "ws://localhost:7880",
    "ws://127.0.0.1:7880",
    "ws://10.0.0.5:7880",
    "ws://172.20.1.1:7880",
    "ws://192.168.1.10:7880",
    "ws://169.254.1.1:7880",
    "ws://[::1]:7880",
    "ws://livekit:7880",
    "ws://100.100.1.2:7880",
    "ws://box.local:7880",
    "ws://localhost.:7880",
  ])("rejects %s", (u) => {
    expect(isPublicLiveKitUrl(u)).toBe(false);
  });
});

describe("planAvatar", () => {
  it("is off by default and for AVATAR=none", () => {
    expect(planAvatar({}, lookOf("P-downplayer"))).toEqual({ kind: "none" });
    expect(planAvatar({ ...anamEnv, AVATAR: "none" }, lookOf("P-downplayer"))).toEqual({ kind: "none" });
    expect(planAvatar({ ...anamEnv, AVATAR: " " }, lookOf("P-downplayer"))).toEqual({ kind: "none" });
  });

  it("plans the persona's resolved avatar with the Cara 4 default model", () => {
    expect(planAvatar(anamEnv, lookOf("P-chatty"))).toEqual({
      kind: "anam",
      avatarId: avatarOf("P-chatty"),
      name: "Marie (home)",
      avatarModel: DEFAULT_ANAM_AVATAR_MODEL,
      apiKey: "test-key",
    });
  });

  it("lets ANAM_AVATAR_ID and ANAM_AVATAR_MODEL override, and warns when it differs from the resolved look", () => {
    const plan = planAvatar({ ...anamEnv, ANAM_AVATAR_ID: "abc", ANAM_AVATAR_MODEL: "cara-4" }, lookOf("P-chatty"));
    expect(plan).toMatchObject({ kind: "anam", avatarId: "abc", avatarModel: "cara-4", name: "VIP patient" });
    expect(plan.kind === "anam" && plan.warning).toMatch(/ANAM_AVATAR_ID overrides .*look-f-70s-01/);
  });

  it("does not warn when ANAM_AVATAR_ID equals the resolved avatar, and works without a look", () => {
    const same = planAvatar({ ...anamEnv, ANAM_AVATAR_ID: avatarOf("P-chatty") }, lookOf("P-chatty"));
    expect(same.kind === "anam" && same.warning).toBeUndefined();
    expect(planAvatar({ ...anamEnv, ANAM_AVATAR_ID: "abc" }, undefined)).toMatchObject({ kind: "anam", avatarId: "abc" });
  });

  it.each([
    [{ ...anamEnv, AVATAR: "heygen" }, /unknown AVATAR/],
    [{ ...anamEnv, ANAM_API_KEY: "" }, /ANAM_API_KEY/],
    [{ ...anamEnv, LIVEKIT_URL: "ws://localhost:7880" }, /public LIVEKIT_URL/],
    [{ ...anamEnv }, /no case file/],
  ])("skips with a reason when misconfigured (%#)", (env, reason) => {
    const plan = planAvatar(env, undefined);
    expect(plan.kind).toBe("skip");
    expect(plan.kind === "skip" && plan.reason).toMatch(reason);
  });

  it("never puts the API key into a skip reason", () => {
    const plan = planAvatar({ ...anamEnv, LIVEKIT_URL: "ws://localhost:7880" }, lookOf("P-downplayer"));
    expect(JSON.stringify(plan)).not.toContain("test-key");
  });

  it("plans the present avatar for every persona of the four repo cases", () => {
    const want: Record<string, string> = {
      "P-downplayer": "Harold", "P-worrier": "Eleanor", "P-chatty": "Marie (home)", "P-withdrawn": "William (lean)",
      "P-impatient": "Richard (table)", "P-distrustful": "Susan", "P-overthinker": "Layla (home)", "P-pragmatic": "Astrid (desk)",
    };
    for (const caseId of REPO_CASES) {
      for (const p of loadRepoCase(caseId).personas) {
        expect(planAvatar(anamEnv, resolveAppearance(loadRepoCase(caseId), p.id)), `${caseId}/${p.id}`).toMatchObject({ kind: "anam", name: want[p.id] });
      }
    }
  });

  it("plans an avatar for a generated P-generated patient with a good catalogue match", () => {
    const base = loadRepoCase("angina-stable-001");
    const generated = { ...base, personas: [{ ...base.personas[0], id: "P-generated" as const, person: { ...base.personas[0].person, name: "Gen Erated", age: 63, sex: "female" as const } }] } as typeof base;
    const plan = planAvatar(anamEnv, resolveAppearance(generated, "P-generated"));
    expect(plan).toMatchObject({ kind: "anam", avatarId: LOOK_CATALOGUE.find((e) => e.id === "look-f-60s-01")?.providers.anam?.avatarId });
  });

  it("skips a fallback look with a clear reason, unless ANAM_AVATAR_ID forces one (then it warns)", () => {
    const base = loadRepoCase("angina-stable-001");
    const kid = { ...base, personas: [{ ...base.personas[0], id: "P-generated" as const, person: { ...base.personas[0].person, age: 6 } }] } as typeof base;
    const look = resolveAppearance(kid, "P-generated");
    const plan = planAvatar(anamEnv, look);
    expect(plan.kind).toBe("skip");
    expect(plan.kind === "skip" && plan.reason).toMatch(/no catalogue look fits .*fallback.*parametric face/);
    const forced = planAvatar({ ...anamEnv, ANAM_AVATAR_ID: "abc" }, look);
    expect(forced).toMatchObject({ kind: "anam", avatarId: "abc" });
    expect(forced.kind === "anam" && forced.warning).toMatch(/no look: fallback/);
  });

  it("skips a look without an Anam avatar", () => {
    const look = lookOf("P-chatty");
    const bare = { ...look, entry: look.entry && { ...look.entry, providers: {} } };
    expect(planAvatar(anamEnv, bare)).toMatchObject({ kind: "skip", reason: expect.stringMatching(/no Anam avatar/) });
  });
});

/**
 * A real `AgentSession` (its `output` is the real `AgentOutput`, which `voice` does not export); only `output.audio`
 * is touched by startAvatar. Needs the logger initialised (beforeAll).
 * @returns The session.
 */
function fakeSession(): voice.AgentSession {
  return new voice.AgentSession({});
}
const room = {} as Room;
const FAST = { start: 50, join: 50, lateJoin: 1_000 };

/**
 * Deps with a scripted avatar session and a scriptable room.
 * @param behaviour What the fake's start / waitForJoin do.
 * @returns Deps, the recorded constructor options, the fake and a trigger for room participant events.
 */
function fakeDeps(
  behaviour: { start?: () => Promise<void>; join?: () => Promise<void>; inRoom?: boolean; fallbackFails?: boolean } = {},
) {
  const created: AnamSessionOptions[] = [];
  const datastream = new SinkOut("datastream");
  const roomTrack = new SinkOut("room-track");
  const watchers: { kind: "joined" | "left"; identity: string; cb: () => void; active: boolean }[] = [];
  const avatar: AvatarSessionLike = {
    avatarIdentity: "anam-avatar-agent",
    start: vi.fn(async (session: voice.AgentSession) => {
      await (behaviour.start?.() ?? Promise.resolve());
      // The real plugin sets the DataStream output only after Anam accepted the session.
      (session.output as { audio: unknown }).audio = datastream;
    }),
    waitForJoin: vi.fn(async () => behaviour.join?.() ?? Promise.resolve()),
    aclose: vi.fn(async () => undefined),
  };
  const deps: StartAvatarDeps = {
    create: (opts) => {
      created.push(opts);
      return avatar;
    },
    onParticipant: vi.fn((_room, kind, identity, cb) => {
      const w = { kind, identity, cb, active: true };
      watchers.push(w);
      return () => void (w.active = false);
    }),
    removeParticipant: vi.fn(async () => undefined),
    isInRoom: vi.fn(() => behaviour.inRoom ?? false),
    isAvatarOutput: (out) => out === datastream,
    createFallbackAudio: vi.fn(async () => {
      if (behaviour.fallbackFails) throw new Error("publish failed");
      return roomTrack;
    }),
    warn: vi.fn(),
    info: vi.fn(),
  };
  /**
   * Fire a room participant event to the active watchers.
   * @param kind Joined or left.
   * @param identity The participant.
   */
  const fire = (kind: "joined" | "left", identity: string): void => {
    for (const w of [...watchers]) if (w.active && w.kind === kind && w.identity === identity) w.cb();
  };
  return { deps, created, avatar, watchers, fire, datastream, roomTrack };
}

/**
 * Let pending promise callbacks run.
 * @returns Resolves on the next macrotask.
 */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("startAvatar", () => {
  beforeAll(() => initializeLogger({ pretty: false, level: "silent" }));

  it("does nothing for AVATAR=none (session untouched, no log)", async () => {
    const session = fakeSession();
    const { deps, created } = fakeDeps();
    const handle = await startAvatar(session, room, { kind: "none" }, deps, FAST);
    expect(handle.active).toBe(false);
    handle.afterSessionStart({ active: () => true, onFailed: () => undefined });
    expect(created).toEqual([]);
    expect(session.output.audio).toBeNull();
    expect(deps.warn).not.toHaveBeenCalled();
    expect(deps.onParticipant).not.toHaveBeenCalled();
  });

  it("warns once and keeps normal audio for a skip", async () => {
    const session = fakeSession();
    const { deps, created } = fakeDeps();
    expect((await startAvatar(session, room, { kind: "skip", reason: "why" }, deps, FAST)).active).toBe(false);
    expect(created).toEqual([]);
    expect(deps.warn).toHaveBeenCalledWith("avatar off: why");
  });

  it("starts the Anam session with the plan's persona config, waits for the join and wraps its audio output", async () => {
    const session = fakeSession();
    const { deps, created, avatar, datastream } = fakeDeps();
    const handle = await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-downplayer")), deps, FAST);
    expect(handle.active).toBe(true);
    expect(created).toEqual([
      {
        personaConfig: { name: "Harold", avatarId: avatarOf("P-downplayer"), avatarModel: DEFAULT_ANAM_AVATAR_MODEL },
        apiKey: "test-key",
        connOptions: { maxRetry: 2, retryInterval: 1 },
      },
    ]);
    expect(avatar.start).toHaveBeenCalledWith(session, room);
    expect(avatar.waitForJoin).toHaveBeenCalledWith({ timeout: FAST.join });
    expect(session.output.audio).toBeInstanceOf(FailoverAudioOutput);
    expect((session.output.audio as FailoverAudioOutput).switched).toBe(false);
    expect(session.output.audio).not.toBe(datastream);
    expect(avatar.aclose).not.toHaveBeenCalled();
  });

  it("logs the ANAM_AVATAR_ID mismatch warning when it starts the avatar", async () => {
    const { deps } = fakeDeps();
    await startAvatar(fakeSession(), room, planAvatar({ ...anamEnv, ANAM_AVATAR_ID: "abc" }, lookOf("P-downplayer")), deps, FAST);
    expect(deps.warn).toHaveBeenCalledWith(expect.stringMatching(/ANAM_AVATAR_ID overrides/));
  });

  it("uses the 15 s start / 20 s join defaults", async () => {
    const { deps, avatar } = fakeDeps();
    await startAvatar(fakeSession(), room, planAvatar(anamEnv, lookOf("P-downplayer")), deps);
    expect(avatar.waitForJoin).toHaveBeenCalledWith({ timeout: 20_000 });
  });

  it("#113: switches the voice to the room audio track when the avatar leaves mid-session; the session goes on", async () => {
    const session = fakeSession();
    const { deps, fire } = fakeDeps();
    const handle = await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-chatty")), deps, FAST);
    const onFailed = vi.fn();
    handle.afterSessionStart({ active: () => true, onFailed });
    const output = session.output.audio as FailoverAudioOutput;
    fire("left", "someone-else");
    expect(output.switched).toBe(false);
    fire("left", "anam-avatar-agent");
    fire("left", "anam-avatar-agent"); // watcher removed after the first leave
    await tick();
    expect(output.switched).toBe(true);
    expect(session.output.audio).toBe(output); // RoomIO's wrapper stays bound to the same output
    expect(deps.createFallbackAudio).toHaveBeenCalledOnce();
    expect(onFailed).not.toHaveBeenCalled();
    expect(deps.warn).toHaveBeenCalledWith(expect.stringMatching(/left mid-session/));
    expect(deps.info).toHaveBeenCalledWith(expect.stringMatching(/voice continues on the room audio track/));
  });

  it("#113: ends via onFailed only when the room audio track cannot be created", async () => {
    const { deps, fire } = fakeDeps({ fallbackFails: true });
    const handle = await startAvatar(fakeSession(), room, planAvatar(anamEnv, lookOf("P-chatty")), deps, FAST);
    const onFailed = vi.fn();
    handle.afterSessionStart({ active: () => true, onFailed });
    fire("left", "anam-avatar-agent");
    await tick();
    expect(onFailed).toHaveBeenCalledOnce();
  });

  it("#113: does not switch when the session is already ending (avatar removed at shutdown)", async () => {
    const { deps, fire } = fakeDeps();
    const handle = await startAvatar(fakeSession(), room, planAvatar(anamEnv, lookOf("P-chatty")), deps, FAST);
    handle.afterSessionStart({ active: () => false, onFailed: vi.fn() });
    fire("left", "anam-avatar-agent");
    await tick();
    expect(deps.createFallbackAudio).not.toHaveBeenCalled();
  });

  it("falls back without throwing when Anam refuses the session, and removes a worker that joins late", async () => {
    const session = fakeSession();
    const { deps, avatar, fire } = fakeDeps({ start: () => Promise.reject(new Error("Anam /v1/engine/session failed: 400")) });
    const handle = await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(handle.active).toBe(false);
    expect(session.output.audio).toBeNull();
    expect(avatar.aclose).toHaveBeenCalled();
    expect(deps.warn).toHaveBeenCalledWith(expect.stringMatching(/Anam start failed: .*400/));
    fire("joined", "anam-avatar-agent");
    expect(deps.removeParticipant).toHaveBeenCalledWith(room, "anam-avatar-agent");
  });

  it("removes a worker that joined while giving up (already in the room after aclose)", async () => {
    const { deps } = fakeDeps({ join: () => Promise.reject(new Error("timed out")), inRoom: true });
    await startAvatar(fakeSession(), room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(deps.onParticipant).toHaveBeenCalledWith(room, "joined", "anam-avatar-agent", expect.any(Function));
    expect(deps.removeParticipant).toHaveBeenCalledWith(room, "anam-avatar-agent");
  });

  it("restores normal audio when the avatar never joins", async () => {
    const session = fakeSession();
    const { deps, avatar } = fakeDeps({ join: () => Promise.reject(new Error("timed out waiting for avatar participant")) });
    const handle = await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(handle.active).toBe(false);
    expect(session.output.audio).toBeNull();
    expect(avatar.aclose).toHaveBeenCalled();
  });

  it("#126: keeps RoomIO's audio when an abandoned start lands during session.start", async () => {
    const session = fakeSession();
    let land: () => void = () => undefined;
    const { deps, avatar } = fakeDeps({ start: () => new Promise<void>((r) => (land = r)) });
    const handle = await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(handle.active).toBe(false);
    expect(deps.warn).toHaveBeenCalledWith(expect.stringMatching(/start timed out/));
    expect(avatar.waitForJoin).not.toHaveBeenCalled();
    // session.start: RoomIO installs its own audio output, then the pipeline calls afterSessionStart.
    const roomIo = new SinkOut("roomio");
    session.output.audio = roomIo;
    handle.afterSessionStart({ active: () => true, onFailed: () => undefined });
    land(); // the plugin's late `output.audio = DataStreamAudioOutput` is ignored …
    await tick();
    expect(session.output.audio).toBe(roomIo); // … so the session keeps its audio
    expect(avatar.aclose).toHaveBeenCalledTimes(2); // and the late Anam session is closed
    // Guard released after the late start settled: a normal assignment works on the plain accessor again.
    expect(Object.getOwnPropertyDescriptor(session.output, "audio")).toBeUndefined();
    const other = new SinkOut("other");
    session.output.audio = other;
    expect(session.output.audio).toBe(other);
  });

  it("#126: a start that lands before session.start does not leave the avatar output for RoomIO to keep", async () => {
    const session = fakeSession();
    let land: () => void = () => undefined;
    const { deps } = fakeDeps({ start: () => new Promise<void>((r) => (land = r)) });
    await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    land();
    await tick();
    expect(session.output.audio).toBeNull(); // RoomIO would otherwise preserve the DataStream output as "external"
  });

  it("#126: the guard forwards other assignments (RoomIO's output, null) while the late start is pending", async () => {
    const session = fakeSession();
    let land: () => void = () => undefined;
    const { deps } = fakeDeps({ start: () => new Promise<void>((r) => (land = r)) });
    await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    const roomIo = new SinkOut("roomio");
    session.output.audio = roomIo;
    expect(session.output.audio).toBe(roomIo);
    session.output.audio = null;
    expect(session.output.audio).toBeNull();
    land();
    await tick();
    expect(Object.getOwnPropertyDescriptor(session.output, "audio")).toBeUndefined(); // released afterwards
  });

  it("#126: warns (and leaves the output alone) when session.output.audio is not an accessor", async () => {
    const session = { output: { audio: null } } as unknown as voice.AgentSession;
    const { deps } = fakeDeps({ start: () => new Promise<void>(() => undefined) });
    await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(deps.warn).toHaveBeenCalledWith(expect.stringMatching(/not an accessor/));
  });

  it("#126: the installed @livekit/agents still exposes output.audio as a prototype accessor (guard precondition)", () => {
    const proto = Object.getPrototypeOf(fakeSession().output) as object;
    const d = Object.getOwnPropertyDescriptor(proto, "audio");
    expect(typeof d?.get).toBe("function");
    expect(typeof d?.set).toBe("function");
  });

  it("#126: the default isAvatarOutput matches the plugin's DataStreamAudioOutput only", () => {
    expect(defaultDeps.isAvatarOutput(Object.create(voice.DataStreamAudioOutput.prototype))).toBe(true);
    expect(defaultDeps.isAvatarOutput(new SinkOut("roomio"))).toBe(false);
    expect(defaultDeps.isAvatarOutput(null)).toBe(false);
  });

  it("#126: releases the guard when the abandoned start finally rejects", async () => {
    const session = fakeSession();
    let fail: (e: Error) => void = () => undefined;
    const { deps } = fakeDeps({ start: () => new Promise<void>((_, rej) => (fail = rej)) });
    await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(Object.getOwnPropertyDescriptor(session.output, "audio")).toBeDefined();
    fail(new Error("late refusal"));
    await tick();
    expect(Object.getOwnPropertyDescriptor(session.output, "audio")).toBeUndefined();
  });

  it("#126: the normal path installs no guard (audio wraps the avatar output as before)", async () => {
    const session = fakeSession();
    const { deps, avatar } = fakeDeps();
    const handle = await startAvatar(session, room, planAvatar(anamEnv, lookOf("P-worrier")), deps, FAST);
    expect(handle.active).toBe(true);
    expect(Object.getOwnPropertyDescriptor(session.output, "audio")).toBeUndefined();
    expect(session.output.audio).toBeInstanceOf(FailoverAudioOutput);
    // Nothing was rolled back and the room-track fallback stays unused until the avatar leaves.
    expect(avatar.aclose).not.toHaveBeenCalled();
    expect(deps.createFallbackAudio).not.toHaveBeenCalled();
  });
});
