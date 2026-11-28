import { loadRepoCase } from "@vip/shared/testing/contract";
import { describe, expect, it, vi } from "vitest";
import type { voice } from "@livekit/agents";
import type { Room } from "@livekit/rtc-node";
import {
  DEFAULT_ANAM_AVATAR_MODEL,
  isPublicLiveKitUrl,
  planAvatar,
  startAvatar,
  type AnamSessionOptions,
  type AvatarSessionLike,
  type StartAvatarDeps,
} from "../src/avatar/anam.js";
import { ANAM_AVATARS } from "../src/avatar/anamAvatars.js";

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
  ])("rejects %s", (u) => {
    expect(isPublicLiveKitUrl(u)).toBe(false);
  });
});

describe("planAvatar", () => {
  it("is off by default and for AVATAR=none", () => {
    expect(planAvatar({}, "P-downplayer")).toEqual({ kind: "none" });
    expect(planAvatar({ ...anamEnv, AVATAR: "none" }, "P-downplayer")).toEqual({ kind: "none" });
    expect(planAvatar({ ...anamEnv, AVATAR: " " }, "P-downplayer")).toEqual({ kind: "none" });
  });

  it("plans the persona's mapped avatar with the Cara 4 default model", () => {
    expect(planAvatar(anamEnv, "P-chatty")).toEqual({
      kind: "anam",
      avatarId: ANAM_AVATARS["P-chatty"]?.avatarId,
      name: ANAM_AVATARS["P-chatty"]?.name,
      avatarModel: DEFAULT_ANAM_AVATAR_MODEL,
      apiKey: "test-key",
    });
  });

  it("lets ANAM_AVATAR_ID and ANAM_AVATAR_MODEL override", () => {
    const plan = planAvatar({ ...anamEnv, ANAM_AVATAR_ID: "abc", ANAM_AVATAR_MODEL: "cara-4" }, "P-unknown");
    expect(plan).toMatchObject({ kind: "anam", avatarId: "abc", avatarModel: "cara-4" });
  });

  it.each([
    [{ ...anamEnv, AVATAR: "heygen" }, /unknown AVATAR/],
    [{ ...anamEnv, ANAM_API_KEY: "" }, /ANAM_API_KEY/],
    [{ ...anamEnv, LIVEKIT_URL: "ws://localhost:7880" }, /public LIVEKIT_URL/],
    [{ ...anamEnv }, /no Anam avatar for persona P-unknown/],
  ])("skips with a reason when misconfigured (%#)", (env, reason) => {
    const plan = planAvatar(env, "P-unknown");
    expect(plan.kind).toBe("skip");
    expect(plan.kind === "skip" && plan.reason).toMatch(reason);
  });

  it("never puts the API key into a skip reason", () => {
    const plan = planAvatar({ ...anamEnv, LIVEKIT_URL: "ws://localhost:7880" }, "P-downplayer");
    expect(JSON.stringify(plan)).not.toContain("test-key");
  });

  it("maps every persona of the repo cases to an avatar", () => {
    for (const caseId of ["angina-stable-001", "pneumonia-cap-001", "t2dm-newonset-001"]) {
      for (const p of loadRepoCase(caseId).personas) {
        expect(planAvatar(anamEnv, p.id), `${caseId}/${p.id}`).toMatchObject({ kind: "anam" });
      }
    }
  });
});

/** A session double: only `output.audio` is touched by startAvatar. */
function fakeSession(): voice.AgentSession {
  return { output: { audio: null } } as unknown as voice.AgentSession;
}
const room = {} as Room;

/**
 * Deps with a scripted avatar session.
 * @param behaviour What the fake's start / waitForJoin do.
 * @returns Deps, the recorded constructor options and the fake.
 */
function fakeDeps(behaviour: { start?: () => Promise<void>; join?: () => Promise<void> } = {}) {
  const created: AnamSessionOptions[] = [];
  const avatar: AvatarSessionLike = {
    start: vi.fn(async (session: voice.AgentSession) => {
      await (behaviour.start?.() ?? Promise.resolve());
      // The real plugin sets the DataStream output only after Anam accepted the session.
      (session.output as { audio: unknown }).audio = { kind: "datastream" };
    }),
    waitForJoin: vi.fn(async () => behaviour.join?.() ?? Promise.resolve()),
    aclose: vi.fn(async () => undefined),
  };
  const deps: StartAvatarDeps = {
    create: (opts) => {
      created.push(opts);
      return avatar;
    },
    warn: vi.fn(),
    info: vi.fn(),
  };
  return { deps, created, avatar };
}

describe("startAvatar", () => {
  it("does nothing for AVATAR=none (session untouched, no log)", async () => {
    const session = fakeSession();
    const { deps, created } = fakeDeps();
    expect(await startAvatar(session, room, { kind: "none" }, deps)).toBe(false);
    expect(created).toEqual([]);
    expect(session.output.audio).toBeNull();
    expect(deps.warn).not.toHaveBeenCalled();
  });

  it("warns once and keeps normal audio for a skip", async () => {
    const session = fakeSession();
    const { deps, created } = fakeDeps();
    expect(await startAvatar(session, room, { kind: "skip", reason: "why" }, deps)).toBe(false);
    expect(created).toEqual([]);
    expect(deps.warn).toHaveBeenCalledWith("avatar off: why");
  });

  it("starts the Anam session with the plan's persona config and waits for the join", async () => {
    const session = fakeSession();
    const { deps, created, avatar } = fakeDeps();
    const plan = planAvatar(anamEnv, "P-downplayer");
    expect(await startAvatar(session, room, plan, deps)).toBe(true);
    expect(created).toEqual([
      {
        personaConfig: { name: "Martin", avatarId: ANAM_AVATARS["P-downplayer"]?.avatarId, avatarModel: DEFAULT_ANAM_AVATAR_MODEL },
        apiKey: "test-key",
      },
    ]);
    expect(avatar.start).toHaveBeenCalledWith(session, room);
    expect(avatar.waitForJoin).toHaveBeenCalledWith({ timeout: 20_000 });
    expect(session.output.audio).toEqual({ kind: "datastream" });
    expect(avatar.aclose).not.toHaveBeenCalled();
  });

  it("falls back without throwing when Anam refuses the session", async () => {
    const session = fakeSession();
    const { deps, avatar } = fakeDeps({ start: () => Promise.reject(new Error("Anam /v1/engine/session failed: 400")) });
    expect(await startAvatar(session, room, planAvatar(anamEnv, "P-worrier"), deps)).toBe(false);
    expect(session.output.audio).toBeNull();
    expect(avatar.aclose).toHaveBeenCalled();
    expect(deps.warn).toHaveBeenCalledWith(expect.stringMatching(/Anam start failed: .*400/));
  });

  it("restores normal audio when the avatar never joins (patient must not go silent)", async () => {
    const session = fakeSession();
    const { deps, avatar } = fakeDeps({ join: () => Promise.reject(new Error("timed out waiting for avatar participant")) });
    expect(await startAvatar(session, room, planAvatar(anamEnv, "P-worrier"), deps, 5)).toBe(false);
    expect(avatar.waitForJoin).toHaveBeenCalledWith({ timeout: 5 });
    expect(session.output.audio).toBeNull();
    expect(avatar.aclose).toHaveBeenCalled();
  });
});
