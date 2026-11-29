/**
 * LiveKit voice transport (src/voice/livekitTransport.ts) on the scripted fake room: handler order,
 * agent discovery, subtitle segments, `vip.state` ordering, sending and cleanup (plan S1.7a, CONTRACTS §2).
 */
import type { Room } from "livekit-client";
import { describe, expect, it, vi } from "vitest";
import { FIXTURE_VOICE_TURN } from "@vip/shared/testing";
import {
  createLiveKitTransport,
  createTranscriptDecoder,
  findAvatarVideoTrack,
  stripCueTags,
  isPatientAgent,
  segmentFromStream,
  type RoomLike,
} from "../src/voice/livekitTransport.js";
import type { VoiceTransportEvent } from "../src/voice/transport.js";
import { createFakeRoom, type FakeRoom } from "./support/fakeRoom.js";

// Compile-time check: the real livekit-client Room satisfies the seam the fake implements.
const realRoomFits: (room: Room) => RoomLike = (room) => room;
void realRoomFits;

const CREDS = { livekitUrl: "ws://localhost:7880", token: "tok" };
const AGENT = "agent-AJ_1";
const TRANSCRIPTION = "lk.transcription";
const STATE = "vip.state";

/**
 * Let pending stream reads and promise chains run.
 * @returns Resolves on the next macrotask.
 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** The room events the transport listens to; all must be released when it stops. */
const ROOM_EVENTS = [
  "participantConnected",
  "participantDisconnected",
  "participantAttributesChanged",
  "trackSubscribed",
  "trackUnsubscribed",
  "reconnecting",
  "reconnected",
  "disconnected",
] as const;

/**
 * Listener counts of the room events the transport subscribes to.
 * @param fake The fake room.
 * @returns Event name to listener count.
 */
function roomListenerCounts(fake: FakeRoom): Record<string, number> {
  return Object.fromEntries(ROOM_EVENTS.map((e) => [e, fake.listenerCount(e)]));
}

/** Every transport room listener released. */
const NO_LISTENERS = Object.fromEntries(ROOM_EVENTS.map((e) => [e, 0]));

/**
 * Build a transport on a fresh fake room and record its events.
 * @param warn Optional warning sink.
 * @returns The fake room, the transport and the recorded events.
 */
function setup(warn = vi.fn()): {
  fake: FakeRoom;
  transport: ReturnType<typeof createLiveKitTransport>;
  events: VoiceTransportEvent[];
  warn: ReturnType<typeof vi.fn>;
} {
  const fake = createFakeRoom("student-1");
  const transport = createLiveKitTransport({ createRoom: () => fake.room, warn });
  const events: VoiceTransportEvent[] = [];
  transport.on((e) => events.push(e));
  return { fake, transport, events, warn };
}

/**
 * The events of one type.
 * @param events Recorded events.
 * @param type Event type.
 * @returns The matching events.
 */
function ofType<T extends VoiceTransportEvent["type"]>(
  events: VoiceTransportEvent[],
  type: T,
): Extract<VoiceTransportEvent, { type: T }>[] {
  return events.filter((e): e is Extract<VoiceTransportEvent, { type: T }> => e.type === type);
}

describe("isPatientAgent", () => {
  it("accepts an agent and rejects an avatar worker or a non-agent", () => {
    expect(isPatientAgent({ isAgent: true, attributes: {} })).toBe(true);
    expect(isPatientAgent({ isAgent: true, attributes: { "lk.publish_on_behalf": AGENT } })).toBe(false);
    expect(isPatientAgent({ isAgent: false, attributes: {} })).toBe(false);
  });
});

/**
 * A fake video track that records where it is attached.
 * @returns The track and its attach / detach log.
 */
function fakeTrack() {
  return {
    attach: vi.fn<(el: HTMLMediaElement) => HTMLMediaElement>((el) => el),
    detach: vi.fn<(el: HTMLMediaElement) => HTMLMediaElement>((el) => el),
  };
}

describe("findAvatarVideoTrack (#93)", () => {
  const track = fakeTrack();
  const avatar = { attributes: { "lk.publish_on_behalf": AGENT }, videoTrackPublications: new Map([["TR_v", { track }]]) };

  it("returns the subscribed video of the avatar speaking for the agent", () => {
    expect(findAvatarVideoTrack([{ attributes: {} }, avatar], AGENT)).toBe(track);
  });

  it("ignores avatars of another agent, non-avatars and unsubscribed publications", () => {
    expect(findAvatarVideoTrack([avatar], "agent-other")).toBeUndefined();
    expect(findAvatarVideoTrack([{ attributes: {}, videoTrackPublications: avatar.videoTrackPublications }], AGENT)).toBeUndefined();
    const unsubscribed = { ...avatar, videoTrackPublications: new Map([["TR_v", { track: undefined }]]) };
    expect(findAvatarVideoTrack([unsubscribed], AGENT)).toBeUndefined();
    expect(findAvatarVideoTrack([{ attributes: avatar.attributes }], AGENT)).toBeUndefined();
  });

  it("skips the track being unsubscribed", () => {
    expect(findAvatarVideoTrack([avatar], AGENT, track)).toBeUndefined();
  });
});

describe("#93 CP2: transcript decoder and cue strip", () => {
  it("passes plain text through and decodes JSON lines split across chunks", () => {
    const plain = createTranscriptDecoder();
    expect(plain.push("Now ") + plain.push("and then.") + plain.end()).toBe("Now and then.");
    const json = createTranscriptDecoder();
    const parts = ['{"text":"Now ","start', '_time":0}\n{"text":"and', ' then."}\n', '{"text":"!"}'];
    expect(parts.map((p) => json.push(p)).join("") + json.end()).toBe("Now and then.!");
  });
  it("ignores malformed or text-less JSON lines", () => {
    const d = createTranscriptDecoder();
    expect(d.push('{"text":"ok"}\n{broken\n{"start_time":1}\n') + d.end()).toBe("ok");
  });
  it("strips only emotion cue tags", () => {
    expect(stripCueTags("[surprised] Oh — no.")).toBe("Oh — no.");
    expect(stripCueTags("[sighs] Fine.")).toBe("[sighs] Fine.");
  });
});

describe("segmentFromStream", () => {
  const info = (attributes?: Record<string, string>) => ({
    id: "stream-9",
    mimeType: "text/plain",
    topic: TRANSCRIPTION,
    timestamp: 0,
    encryptionType: 0,
    ...(attributes ? { attributes } : {}),
  });

  it("takes role from the sender identity and id from lk.segment_id", () => {
    expect(segmentFromStream(info({ "lk.segment_id": "SG_1" }), "me", "me", "Hi", false)).toEqual({
      id: "SG_1",
      role: "student",
      text: "Hi",
      final: false,
    });
    expect(segmentFromStream(info(), AGENT, "me", "Hello", false)).toMatchObject({ id: "stream-9", role: "patient" });
  });

  it("is final by attribute, or when a patient stream closes, never for a closed student interim", () => {
    const interim = info({ "lk.segment_id": "SG_1", "lk.transcription_final": "false" });
    expect(segmentFromStream(info({ "lk.transcription_final": "true" }), "me", "me", "x", false).final).toBe(true);
    expect(segmentFromStream(interim, "me", "me", "x", true).final).toBe(false);
    expect(segmentFromStream(interim, AGENT, "me", "x", false).final).toBe(false);
    expect(segmentFromStream(interim, AGENT, "me", "x", true).final).toBe(true);
  });
});

describe("createLiveKitTransport", () => {
  it("registers both topics before connect resolves, so a stream sent during connect is not lost", async () => {
    const { fake, transport, events } = setup();
    fake.holdConnect = true;
    const connecting = transport.connect(CREDS, new AbortController().signal);
    expect(fake.handlerTopics()).toEqual([TRANSCRIPTION, STATE]);
    expect(fake.connects).toEqual([{ url: CREDS.livekitUrl, token: CREDS.token }]);
    await fake.stream(STATE, AGENT, [JSON.stringify(FIXTURE_VOICE_TURN[0])]);
    fake.finishConnect();
    await connecting;
    await flush();
    expect(events).toEqual([
      { type: "connection", state: "connecting", byUser: false },
      { type: "connection", state: "connected", byUser: false },
      { type: "state", event: FIXTURE_VOICE_TURN[0] },
    ]);
  });

  it("holds subtitles and state that arrive while connecting until after connected and the agent join", async () => {
    const { fake, transport, events } = setup();
    fake.join(AGENT, { "lk.agent.state": "listening" });
    fake.holdConnect = true;
    const connecting = transport.connect(CREDS, new AbortController().signal);
    await fake.stream(TRANSCRIPTION, AGENT, ["Hello."], { "lk.segment_id": "SG_p0" });
    await fake.stream(STATE, AGENT, [JSON.stringify(FIXTURE_VOICE_TURN[0])]);
    await flush();
    expect(events.map((e) => e.type)).toEqual(["connection"]);
    fake.finishConnect();
    await connecting;
    expect(events.map((e) => (e.type === "connection" ? e.state : e.type))).toEqual([
      "connecting",
      "connected",
      "agent",
      "agent_state",
      "transcription",
      "transcription",
      "state",
    ]);
    expect(ofType(events, "transcription").map((e) => e.segment.final)).toEqual([false, true]);
  });

  it("finds an agent that joined before connect and reports its state", async () => {
    const { fake, transport, events } = setup();
    fake.join(AGENT, { "lk.agent.state": "listening" });
    await transport.connect(CREDS, new AbortController().signal);
    expect(events.slice(-2)).toEqual([
      { type: "agent", joined: true },
      { type: "agent_state", state: "listening" },
    ]);
  });

  it("does not take an avatar participant with lk.publish_on_behalf for the agent", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    fake.join("avatar-1", { "lk.publish_on_behalf": AGENT, "lk.agent.state": "speaking" });
    fake.join("viewer", {}, { isAgent: false });
    expect(ofType(events, "agent")).toEqual([]);
    fake.join(AGENT, {});
    expect(ofType(events, "agent")).toEqual([{ type: "agent", joined: true }]);
    expect(ofType(events, "agent_state")).toEqual([]);
  });

  it("#93: reports the avatar's video on subscribe, null on unsubscribe (library order) and when the avatar leaves", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    fake.join(AGENT, {});
    fake.join("anam-avatar-agent", { "lk.publish_on_behalf": AGENT });
    expect(ofType(events, "avatar_video")).toEqual([]);
    const track = fakeTrack();
    fake.setVideoTrack("anam-avatar-agent", track);
    fake.setAttrs("anam-avatar-agent", {}); // unchanged track: no second event
    const shown = ofType(events, "avatar_video");
    expect(shown).toHaveLength(1);
    const el = {} as HTMLVideoElement;
    shown[0]?.video?.attach(el);
    shown[0]?.video?.detach(el);
    expect(track.attach).toHaveBeenCalledWith(el);
    expect(track.detach).toHaveBeenCalledWith(el);
    // trackUnsubscribed fires while the publication still holds the track: the face must come back anyway.
    fake.setVideoTrack("anam-avatar-agent", undefined);
    expect(ofType(events, "avatar_video").at(-1)).toEqual({ type: "avatar_video", video: null });
    fake.setVideoTrack("anam-avatar-agent", track);
    expect(ofType(events, "avatar_video").at(-1)?.video).not.toBeNull();
    fake.leave("anam-avatar-agent");
    expect(ofType(events, "avatar_video").at(-1)).toEqual({ type: "avatar_video", video: null });
  });

  it("#93: ignores an avatar that speaks for another agent", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    fake.join(AGENT, {});
    fake.join("other-avatar", { "lk.publish_on_behalf": "agent-other" });
    fake.setVideoTrack("other-avatar", fakeTrack());
    expect(ofType(events, "avatar_video")).toEqual([]);
  });

  it("reports agent state changes once each, warns on an unknown state, and the agent leaving", async () => {
    const { fake, transport, events, warn } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    fake.join(AGENT, { "lk.agent.state": "initializing" });
    fake.setAttrs(AGENT, { "lk.agent.state": "thinking" });
    fake.setAttrs(AGENT, { other: "x" });
    fake.setAttrs(AGENT, { "lk.agent.state": "dancing" });
    fake.setAttrs(AGENT, { "lk.agent.state": "speaking" });
    fake.leave(AGENT);
    await Promise.resolve();
    expect(events.filter((e) => e.type === "agent" || e.type === "agent_state")).toEqual([
      { type: "agent", joined: true },
      { type: "agent_state", state: "initializing" },
      { type: "agent_state", state: "thinking" },
      { type: "agent_state", state: "speaking" },
      { type: "agent", joined: false },
    ]);
    expect(warn).toHaveBeenCalledWith("unknown_agent_state:dancing", "dancing");
  });

  it("keeps the agent through a full reconnect (participants leave before reconnecting is emitted)", async () => {
    const { fake, transport, events } = setup();
    fake.join(AGENT, { "lk.agent.state": "listening" });
    await transport.connect(CREDS, new AbortController().signal);
    fake.reconnect();
    await flush();
    expect(ofType(events, "agent")).toEqual([{ type: "agent", joined: true }]);
    expect(ofType(events, "connection").map((e) => e.state)).toEqual([
      "connecting",
      "connected",
      "reconnecting",
      "connected",
    ]);
  });

  it("replaces student interims with the same segment id and keeps the final one", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    const interim = { "lk.segment_id": "SG_s1", "lk.transcription_final": "false" };
    await fake.stream(TRANSCRIPTION, "student-1", ["Do you"], interim);
    await flush();
    await fake.stream(TRANSCRIPTION, "student-1", ["Do you smoke"], interim);
    await flush();
    await fake.stream(TRANSCRIPTION, "student-1", ["Do you smoke?"], { ...interim, "lk.transcription_final": "true" });
    await flush();
    expect(ofType(events, "transcription").map((e) => e.segment)).toEqual([
      { id: "SG_s1", role: "student", text: "Do you", final: false },
      { id: "SG_s1", role: "student", text: "Do you smoke", final: false },
      { id: "SG_s1", role: "student", text: "Do you smoke?", final: true },
    ]);
  });

  it("grows a patient delta stream and marks it final on close", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    await fake.stream(TRANSCRIPTION, AGENT, ["Now ", "and ", "then."], {
      "lk.segment_id": "SG_p1",
      "lk.transcription_final": "false",
    });
    await flush();
    expect(ofType(events, "transcription").map((e) => [e.segment.text, e.segment.final, e.segment.role])).toEqual([
      ["Now ", false, "patient"],
      ["Now and ", false, "patient"],
      ["Now and then.", false, "patient"],
      ["Now and then.", true, "patient"],
    ]);
  });

  it("#93 CP2: decodes JSON transcript lines (avatar on) and hides the Anam cue tag", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    const line = (text: string, start?: number) => JSON.stringify(start === undefined ? { text } : { text, start_time: start }) + "\n";
    await fake.stream(TRANSCRIPTION, AGENT, [line("[warm] "), line("Thank ", 0), line("you, ", 0.3) + line("doctor.", 0.6)], {
      "lk.segment_id": "SG_p2",
      "lk.transcription_final": "false",
    });
    await flush();
    const texts = ofType(events, "transcription").map((e) => e.segment.text);
    expect(texts.at(-1)).toBe("Thank you, doctor.");
    expect(texts.every((t) => !t.includes("[warm]") && !t.includes("{"))).toBe(true);
  });

  it("#93 CP2: the real wire shape: the cue as its own word line before the first word; student JSON interims", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    const l = (text: string, end: number) => JSON.stringify({ text, end_time: end }) + "\n";
    await fake.stream(TRANSCRIPTION, AGENT, [l("[warm]", 0.1), l(" Thank", 0.3), l(" you.", 0.5)], {
      "lk.segment_id": "SG_p3",
      "lk.transcription_final": "false",
    });
    // Student transcripts: one stream per interim with the full text so far, replaced by segment id, then the final.
    const s = (text: string) => JSON.stringify({ text }) + "\n";
    await fake.stream(TRANSCRIPTION, "student-1", [s("Do you")], { "lk.segment_id": "SG_s1", "lk.transcription_final": "false" });
    await fake.stream(TRANSCRIPTION, "student-1", [s("Do you smoke?")], { "lk.segment_id": "SG_s1", "lk.transcription_final": "true" });
    await flush();
    const seg = ofType(events, "transcription").map((e) => e.segment);
    const patient = seg.filter((x) => x.role === "patient");
    expect(patient.at(-1)).toMatchObject({ text: "Thank you.", final: true });
    expect(patient.every((x) => !x.text.includes("[warm]"))).toBe(true);
    expect(seg.filter((x) => x.role === "student").at(-1)).toMatchObject({ id: "SG_s1", text: "Do you smoke?", final: true });
  });

  it("drops the rest of an older stream once a newer one for the same segment started", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    const attrs = { "lk.segment_id": "SG_s2", "lk.transcription_final": "false" };
    const slow = fake.stream(TRANSCRIPTION, "student-1", ["a", "b"], attrs, { delayMs: 20 });
    await fake.stream(TRANSCRIPTION, "student-1", ["any allergies"], attrs);
    await slow;
    await flush();
    expect(ofType(events, "transcription").map((e) => e.segment.text)).toEqual(["any allergies"]);
  });

  it("delivers vip.state messages in arrival order even when the first one reads slowly", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    const [first, second] = FIXTURE_VOICE_TURN.map((e) => JSON.stringify(e));
    const slow = fake.stream(STATE, AGENT, [first!.slice(0, 10), first!.slice(10)], undefined, { delayMs: 25 });
    await fake.stream(STATE, AGENT, [second!]);
    await slow;
    await flush();
    expect(ofType(events, "state").map((e) => e.event)).toEqual([FIXTURE_VOICE_TURN[0], FIXTURE_VOICE_TURN[1]]);
  });

  it("keeps delivering events after a listener throws", async () => {
    const { fake, transport, warn } = setup();
    const got: VoiceTransportEvent[] = [];
    let thrown = false;
    transport.on((e) => {
      if (e.type === "state" && !thrown) {
        thrown = true;
        throw new Error("listener bug");
      }
      got.push(e);
    });
    await transport.connect(CREDS, new AbortController().signal);
    await fake.stream(STATE, AGENT, [JSON.stringify(FIXTURE_VOICE_TURN[0])]);
    await fake.stream(STATE, AGENT, [JSON.stringify(FIXTURE_VOICE_TURN[1])]);
    await flush();
    expect(ofType(got, "state").map((e) => e.event)).toEqual([FIXTURE_VOICE_TURN[1]]);
    expect(warn).toHaveBeenCalledWith("listener_failed", "Error: listener bug");
  });

  it("ignores a malformed vip.state message with one warning and no event", async () => {
    const { fake, transport, events, warn } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    await fake.stream(STATE, AGENT, ["{not json"]);
    await flush();
    expect(ofType(events, "state")).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toBe("malformed_json");
  });

  it("sends typed input on lk.chat and control messages on vip.control", async () => {
    const { fake, transport } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    await transport.sendText("Any allergies?");
    await transport.sendControl({ type: "end_session" });
    expect(fake.sent).toEqual([
      { topic: "lk.chat", text: "Any allergies?" },
      { topic: "vip.control", text: '{"type":"end_session"}' },
    ]);
  });

  it("rejects sending before connect", async () => {
    const { transport } = setup();
    await expect(transport.sendText("hi")).rejects.toThrow(/not connected/);
  });

  it("reports the microphone state, and a refusal as a mic event with an error", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    await transport.setMicrophone(true);
    expect(fake.micEnabled).toBe(true);
    fake.failMic = new Error("Permission denied");
    await expect(transport.setMicrophone(true)).resolves.toBeUndefined();
    expect(ofType(events, "mic")).toEqual([
      { type: "mic", enabled: true },
      { type: "mic", enabled: false, error: "Permission denied" },
    ]);
  });

  it("#98: switches the mic on with echo cancellation, noise suppression and auto gain; off without options", async () => {
    const { fake, transport } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    await transport.setMicrophone(true);
    expect(fake.micOptions).toMatchObject({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    await transport.setMicrophone(false);
    expect(fake.micOptions).toBeUndefined();
  });

  it("unlocks audio on the room and exposes no audio room for a fake", () => {
    const { fake, transport } = setup();
    transport.unlockAudio();
    expect(fake.audioStarts).toBe(1);
    expect(transport.audioRoom).toBeUndefined();
  });

  it("is safe to disconnect twice and reports one user disconnect", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    const a = transport.disconnect();
    const b = transport.disconnect();
    expect(a).toBe(b);
    await a;
    await transport.disconnect();
    expect(fake.disconnects).toBe(1);
    expect(ofType(events, "connection").slice(-1)).toEqual([{ type: "connection", state: "disconnected", byUser: true }]);
    expect(ofType(events, "connection").filter((e) => e.state === "disconnected")).toHaveLength(1);
  });

  it("stops delivering events and releases its room listeners after disconnect", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    expect(roomListenerCounts(fake)).toEqual(Object.fromEntries(ROOM_EVENTS.map((e) => [e, 1])));
    await transport.disconnect();
    const count = events.length;
    await fake.stream(STATE, AGENT, [JSON.stringify(FIXTURE_VOICE_TURN[0])]);
    await fake.stream(TRANSCRIPTION, AGENT, ["Hello."]);
    await flush();
    expect(events).toHaveLength(count);
    expect(roomListenerCounts(fake)).toEqual(NO_LISTENERS);
  });

  it("reports a lost connection as a disconnect not caused by the user", async () => {
    const { fake, transport, events } = setup();
    await transport.connect(CREDS, new AbortController().signal);
    fake.drop();
    expect(events.at(-1)).toEqual({ type: "connection", state: "disconnected", byUser: false });
  });

  it("rejects and cleans up when the connection fails", async () => {
    const { fake, transport, events } = setup();
    fake.failConnect = new Error("could not establish signal connection");
    await expect(transport.connect(CREDS, new AbortController().signal)).rejects.toThrow(/signal connection/);
    expect(fake.disconnects).toBe(1);
    expect(roomListenerCounts(fake)).toEqual(NO_LISTENERS);
    await fake.stream(STATE, AGENT, [JSON.stringify(FIXTURE_VOICE_TURN[0])]);
    await flush();
    expect(events.map((e) => (e.type === "connection" ? e.state : e.type))).toEqual(["connecting"]);
    await expect(transport.connect(CREDS, new AbortController().signal)).rejects.toThrow(/only once/);
  });

  it("rejects with the abort reason when the signal aborts during connect", async () => {
    const { fake, transport } = setup();
    fake.holdConnect = true;
    const ctrl = new AbortController();
    const connecting = transport.connect(CREDS, ctrl.signal);
    await flush();
    ctrl.abort();
    await expect(connecting).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.disconnects).toBeGreaterThanOrEqual(1);
    expect(roomListenerCounts(fake)).toEqual(NO_LISTENERS);
  });

  it("rejects at once for an already aborted signal without touching the room", async () => {
    const { fake, transport } = setup();
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(transport.connect(CREDS, ctrl.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(fake.connects).toEqual([]);
  });

  it("disconnect during a pending connect rejects the connect and reports a user disconnect", async () => {
    const { fake, transport, events } = setup();
    fake.holdConnect = true;
    const connecting = transport.connect(CREDS, new AbortController().signal);
    await flush();
    await transport.disconnect();
    await expect(connecting).rejects.toThrow(/Client initiated disconnect/);
    expect(fake.disconnects).toBe(1);
    expect(ofType(events, "connection").map((e) => [e.state, e.byUser])).toEqual([
      ["connecting", false],
      ["disconnected", true],
    ]);
  });
});

describe("student_speech (T-CM109)", () => {
  /**
   * A connected transport with an agent, collecting its events.
   * @returns The fake room, the events and the transport.
   */
  async function connected() {
    const fake = createFakeRoom();
    fake.join(AGENT, { "lk.agent.state": "listening", "lk.agent.role": "patient" });
    const transport = createLiveKitTransport({ createRoom: () => fake.room });
    const events: VoiceTransportEvent[] = [];
    transport.on((e) => events.push(e));
    await transport.connect(CREDS, new AbortController().signal);
    return { fake, events, transport };
  }
  const speech = (events: VoiceTransportEvent[]): string[] =>
    events.flatMap((e) => (e.type === "student_speech" ? [e.state] : []));

  it("reports the local speaking flag, then gives up if the agent does not react", async () => {
    vi.useFakeTimers();
    try {
      const { fake, events } = await connected();
      fake.setLocalSpeaking(true);
      fake.setLocalSpeaking(false);
      expect(speech(events)).toEqual(["started", "ended"]);
      await vi.advanceTimersByTimeAsync(8000);
      expect(speech(events)).toEqual(["started", "ended", "gave_up"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("no give-up once the agent state changed; listener released on disconnect", async () => {
    vi.useFakeTimers();
    try {
      const { fake, events, transport } = await connected();
      fake.setLocalSpeaking(false);
      fake.setAttrs(AGENT, { "lk.agent.state": "thinking" });
      await vi.advanceTimersByTimeAsync(9000);
      expect(speech(events)).toEqual(["ended"]);
      await transport.disconnect();
      expect(fake.listenerCount("local:isSpeakingChanged")).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
