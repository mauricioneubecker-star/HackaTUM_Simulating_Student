/**
 * Lazy transport (src/voice/lazyTransport.ts): the LiveKit code loads on demand; with the code
 * already loaded the audio unlock happens synchronously; listeners, unlock and disconnect given
 * before the code arrived are honoured. Driven by the real LiveKit transport on the fake room.
 */
import { describe, expect, it, vi } from "vitest";
import { createLazyTransport, createTransportLoader, type TransportModule } from "../src/voice/lazyTransport.js";
import { createLiveKitTransport } from "../src/voice/livekitTransport.js";
import type { VoiceTransportEvent } from "../src/voice/transport.js";
import { createFakeRoom, type FakeRoom } from "./support/fakeRoom.js";

const CREDS = { livekitUrl: "ws://localhost:7880", token: "tok" };

/**
 * A loader whose import resolves only when `finish()` is called.
 * @returns The loader, the rooms it created and the release function.
 */
function deferredLoader() {
  const rooms: FakeRoom[] = [];
  const module: TransportModule = {
    createLiveKitTransport: () => {
      const fake = createFakeRoom("student-1");
      rooms.push(fake);
      return createLiveKitTransport({ createRoom: () => fake.room, warn: vi.fn() });
    },
  };
  let finish: () => void = () => undefined;
  const load = vi.fn(() => new Promise<TransportModule>((resolve) => (finish = () => resolve(module))));
  return { loader: createTransportLoader(load), rooms, load, finish: () => finish() };
}

describe("createLazyTransport", () => {
  it("unlocks audio synchronously once the code is loaded", async () => {
    const { loader, rooms, load, finish } = deferredLoader();
    const preloading = loader.preload();
    finish();
    await preloading;
    const transport = createLazyTransport(loader);
    transport.unlockAudio();
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.audioStarts).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("applies an unlock, and listeners added before the code arrived, once it is there", async () => {
    const { loader, rooms, finish } = deferredLoader();
    const transport = createLazyTransport(loader);
    const events: VoiceTransportEvent[] = [];
    transport.on((e) => events.push(e));
    transport.unlockAudio();
    expect(rooms).toHaveLength(0);
    const connecting = transport.connect(CREDS, new AbortController().signal);
    finish();
    await connecting;
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.audioStarts).toBe(1);
    expect(events.map((e) => e.type)).toEqual(["connection", "connection"]);
    await transport.setMicrophone(true);
    expect(rooms[0]!.micEnabled).toBe(true);
  });

  it("stops delivering to a listener after unsubscribe", async () => {
    const { loader, rooms, finish } = deferredLoader();
    const transport = createLazyTransport(loader);
    const listener = vi.fn();
    const off = transport.on(listener);
    const connecting = transport.connect(CREDS, new AbortController().signal);
    finish();
    await connecting;
    off();
    rooms[0]!.join("agent-1", { "lk.agent.state": "listening" });
    expect(listener.mock.calls.map(([e]) => (e as VoiceTransportEvent).type)).toEqual(["connection", "connection"]);
  });

  it("a disconnect while the code loads makes connect reject without creating a room", async () => {
    const { loader, rooms, finish } = deferredLoader();
    const transport = createLazyTransport(loader);
    const connecting = transport.connect(CREDS, new AbortController().signal);
    await transport.disconnect();
    finish();
    await expect(connecting).rejects.toThrow(/disconnected/);
    expect(rooms).toHaveLength(0);
    expect(transport.audioRoom).toBeUndefined();
  });

  it("calls that need a room reject before connect", async () => {
    const { loader } = deferredLoader();
    const transport = createLazyTransport(loader);
    await expect(transport.setMicrophone(true)).rejects.toThrow(/not connected/);
    await expect(transport.sendText("hi")).rejects.toThrow(/not connected/);
  });
});

describe("createTransportLoader", () => {
  it("loads once, and again after a failed load", async () => {
    const module: TransportModule = { createLiveKitTransport: () => createLiveKitTransport({ createRoom: () => createFakeRoom().room }) };
    const load = vi.fn<() => Promise<TransportModule>>().mockRejectedValueOnce(new Error("chunk failed")).mockResolvedValue(module);
    const loader = createTransportLoader(load);
    await expect(loader.preload()).rejects.toThrow("chunk failed");
    expect(loader.loaded).toBeUndefined();
    await expect(loader.preload()).resolves.toBe(module);
    await loader.preload();
    expect(load).toHaveBeenCalledTimes(2);
    expect(loader.loaded).toBe(module);
  });
});
