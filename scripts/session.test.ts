/** `npm run session` (scripts/session.ts, STARTUP.md, D-RM4): one variable, three cost modes. */
import { describe, expect, it } from "vitest";
import { COMMANDS, MODES, confirmation, isLocalLiveKit, parseDotenv, planSession, readMode, tutorEnv } from "./session.js";

const keys = { OPENAI_API_KEY: "k", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s", ANAM_API_KEY: "a" };
const cloud = "wss://example.livekit.cloud";
const dot = (o: Record<string, string>) => new Map(Object.entries(o));

describe("confirmation (D-CM100)", () => {
  const f = (o: Partial<{ yes: boolean; dry: boolean; tty: boolean }>) => ({ yes: false, dry: false, tty: true, ...o });
  it("free never asks, even without a terminal", () => {
    expect(confirmation("free", f({ tty: false }))).toBe("none");
  });
  it("a paid mode asks on a terminal and refuses without one (no hang)", () => {
    expect(confirmation("voice", f({}))).toBe("ask");
    expect(confirmation("full", f({}))).toBe("ask");
    expect(confirmation("voice", f({ tty: false }))).toBe("refuse");
  });
  it("--yes and --dry-run skip the question", () => {
    expect(confirmation("full", f({ yes: true, tty: false }))).toBe("none");
    expect(confirmation("voice", f({ dry: true, tty: false }))).toBe("none");
  });
});

describe("CASE_FACTORY_LIVE per mode (D-CM97, D-CM100)", () => {
  it("only free blanks it; voice and full leave the settings alone", () => {
    expect(MODES.free.env.CASE_FACTORY_LIVE).toBe("");
    expect(MODES.voice.env).not.toHaveProperty("CASE_FACTORY_LIVE");
    expect(MODES.full.env).not.toHaveProperty("CASE_FACTORY_LIVE");
  });
});

describe("readMode", () => {
  it("takes the merged .env/.env.shared value (shared default voice) unless the process env sets one", () => {
    expect(readMode({}, dot({ VIP_MODE: "voice" }))).toBe("voice");
    expect(readMode({ VIP_MODE: "free" }, dot({ VIP_MODE: "voice" }))).toBe("free");
  });
  it("environment beats .env, default free, case-insensitive", () => {
    expect(readMode({}, dot({}))).toBe("free");
    expect(readMode({}, dot({ VIP_MODE: "voice" }))).toBe("voice");
    expect(readMode({ VIP_MODE: "FULL" }, dot({ VIP_MODE: "voice" }))).toBe("full");
  });
  it("rejects an unknown mode with the allowed values", () => {
    expect(() => readMode({ VIP_MODE: "cheap" }, dot({}))).toThrow(/free, voice, full/);
  });
});

describe("planSession", () => {
  it("free: server + web only, no paid settings, LiveKit credentials blanked (text only)", () => {
    const p = planSession({}, dot({}));
    expect(p.processes).toEqual(["server", "web"]);
    expect(p.errors).toEqual([]);
    expect(p.spec.env).toMatchObject({ SPEAKER: "template", DIRECTOR: "rules", LLM_MODE: "replay", AVATAR: "none", LIVEKIT_URL: "", CASE_FACTORY_LIVE: "" });
    expect(p.spec.paid).toBe("");
  });
  it("voice: LLM brain + speaker, no avatar; starts local LiveKit when LIVEKIT_URL is local", () => {
    const local = planSession({ VIP_MODE: "voice" }, dot({ ...keys, LIVEKIT_URL: "ws://localhost:7880" }));
    expect(local.processes).toEqual(["livekit", "server", "agent", "web"]);
    expect(local.livekitPort).toBe(7880);
    expect(local.spec.env).toMatchObject({ SPEAKER: "llm", DIRECTOR: "llm", LLM_MODE: "live", AVATAR: "none", VOICE_PIPELINE: "cascade" });
    expect(local.spec.env).not.toHaveProperty("CASE_FACTORY_LIVE"); // D-CM97/D-CM100: live generate stays on
    expect(planSession({ VIP_MODE: "voice" }, dot({ ...keys, LIVEKIT_URL: "ws://127.0.0.1:7999" })).livekitPort).toBe(7999);
    expect(local.notes.join(" ")).toMatch(/human said yes/);
    const remote = planSession({ VIP_MODE: "voice" }, dot({ ...keys, LIVEKIT_URL: cloud }));
    expect(remote.processes).toEqual(["server", "agent", "web"]);
    expect(remote.errors).toEqual([]);
  });
  it("full: avatar on; needs a public LiveKit URL and the Anam key", () => {
    expect(planSession({ VIP_MODE: "full" }, dot({ ...keys, LIVEKIT_URL: cloud })).spec.env.AVATAR).toBe("anam");
    expect(planSession({ VIP_MODE: "full" }, dot({ ...keys, LIVEKIT_URL: cloud })).errors).toEqual([]);
    expect(planSession({ VIP_MODE: "full" }, dot({ ...keys, LIVEKIT_URL: "ws://localhost:7880" })).errors.join()).toMatch(/public LIVEKIT_URL/);
    const { ANAM_API_KEY: _drop, ...noAnam } = keys;
    expect(planSession({ VIP_MODE: "full" }, dot({ ...noAnam, LIVEKIT_URL: cloud })).errors.join()).toMatch(/ANAM_API_KEY/);
  });
  it("a paid mode from .env gets an extra warning; an empty LIVEKIT_URL is an error, not a local LiveKit", () => {
    expect(planSession({}, dot({ ...keys, VIP_MODE: "voice", LIVEKIT_URL: cloud })).notes.join(" ")).toMatch(/comes from \.env/);
    expect(planSession({ VIP_MODE: "voice" }, dot({ ...keys, VIP_MODE: "voice", LIVEKIT_URL: cloud })).notes.join(" ")).not.toMatch(/comes from \.env/);
    const empty = planSession({ VIP_MODE: "voice" }, dot({ ...keys, LIVEKIT_URL: "" }));
    expect(empty.errors.join()).toMatch(/LIVEKIT_URL is not set/);
    expect(empty.processes).not.toContain("livekit");
  });
  it("full keeps the cascade pipeline (the avatar needs it)", () => {
    expect(planSession({ VIP_MODE: "full" }, dot({ ...keys, LIVEKIT_URL: cloud })).spec.env.VOICE_PIPELINE).toBe("cascade");
  });
  it("paid modes refuse to start without the OpenAI key or LiveKit credentials", () => {
    expect(planSession({ VIP_MODE: "voice" }, dot({ LIVEKIT_URL: cloud })).errors.join()).toMatch(/OPENAI_API_KEY.*LIVEKIT_API_KEY|LIVEKIT_API_KEY.*OPENAI/s);
  });
  it("every process has a command; the modes only differ in the documented switches", () => {
    for (const m of Object.values(MODES)) for (const p of m.processes) expect(COMMANDS[p]).toBeTruthy();
    expect(Object.keys(MODES)).toEqual(["free", "voice", "full"]);
  });
});

describe("helpers", () => {
  it("parseDotenv strips quotes and ignores comments; isLocalLiveKit", () => {
    expect([...parseDotenv('# c\nVIP_MODE="voice"\nX=1 \nKEY= # todo\n')]).toEqual([["VIP_MODE", "voice"], ["X", "1"], ["KEY", ""]]);
    expect(isLocalLiveKit("ws://localhost:7880")).toBe(true);
    expect(isLocalLiveKit("ws://127.0.0.1:7880")).toBe(true);
    expect(isLocalLiveKit(cloud)).toBe(false);
  });
});

describe("tutorEnv", () => {
  it("tutor view and Case lab are on by default, whatever .env says", () => {
    expect(tutorEnv({})).toEqual({ ALLOW_DEBUG: "true", CASE_FACTORY: "1" });
    expect(tutorEnv({ VIP_STUDENT: "0" })).toEqual({ ALLOW_DEBUG: "true", CASE_FACTORY: "1" });
  });
  it("VIP_STUDENT=1 (./start.sh --student) turns both off", () => {
    expect(tutorEnv({ VIP_STUDENT: "1" })).toEqual({ ALLOW_DEBUG: "false", CASE_FACTORY: "" });
    expect(tutorEnv({ VIP_STUDENT: "true" })).toEqual({ ALLOW_DEBUG: "false", CASE_FACTORY: "" });
  });
});
