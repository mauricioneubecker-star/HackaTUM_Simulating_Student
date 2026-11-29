/**
 * A scripted stand-in for a LiveKit Room (tests and the dev voice replay): remote participants with
 * attributes, text streams with attributes and optional chunk delays, and a record of everything the
 * local participant sent. It behaves like livekit-client 2.25 where the transport depends on it:
 * a text stream without a registered handler is dropped, registering a topic twice throws,
 * participants already in the room at connect time appear without a `participantConnected` event,
 * and `disconnect()` during a pending connect rejects that connect.
 */
import type { AudioCaptureOptions, TextStreamHandler, TextStreamInfo } from "livekit-client";
import type { RoomLike } from "../voice/livekitTransport.js";

/** A remote participant as the transport sees it. */
interface FakeParticipant {
  identity: string;
  isAgent: boolean;
  attributes: Record<string, string>;
  /** Video publications (#93 avatar), keyed by track sid; `track` set while subscribed. */
  videoTrackPublications: Map<string, { track?: unknown }>;
}

/** Scripted room plus the controls a test or replay uses to drive it. */
export interface FakeRoom {
  /** The room to hand to `createLiveKitTransport({ createRoom: () => fake.room })`. */
  room: RoomLike;
  /**
   * Add a remote participant (before connect: present at connect time, without an event).
   * @param identity Participant identity.
   * @param attrs Initial attributes.
   * @param opts `isAgent` (default true: agents and avatar workers both join as agents).
   */
  join(identity: string, attrs: Record<string, string>, opts?: { isAgent?: boolean }): void;
  /**
   * Merge attributes into a participant and emit `participantAttributesChanged`.
   * @param identity Participant identity.
   * @param attrs Changed attributes.
   */
  setAttrs(identity: string, attrs: Record<string, string>): void;
  /**
   * Remove a participant and emit `participantDisconnected`.
   * @param identity Participant identity.
   */
  leave(identity: string): void;
  /**
   * Send a text stream to the local participant. Dropped (like livekit-client) when no handler is registered.
   * @param topic Stream topic.
   * @param from Sender identity reported to the handler.
   * @param chunks Text chunks, delivered in order.
   * @param attrs Stream attributes (`info.attributes`).
   * @param opts `delayMs` before each chunk.
   * @returns Resolves when the last chunk was delivered and the stream closed.
   */
  stream(
    topic: string,
    from: string,
    chunks: string[],
    attrs?: Record<string, string>,
    opts?: { delayMs?: number },
  ): Promise<void>;
  /**
   * Subscribe (track) or unsubscribe (undefined) a participant's video in livekit-client 2.x order (#93):
   * `trackSubscribed` after the publication holds the track; `trackUnsubscribed` while it still holds the old one.
   * @param identity Participant identity.
   * @param track The track, or undefined to unsubscribe.
   */
  setVideoTrack(identity: string, track: unknown): void;
  /**
   * Emit the local participant's `isSpeakingChanged` (the student starts or stops speaking, T-CM109).
   * @param speaking New speaking flag.
   */
  setLocalSpeaking(speaking: boolean): void;
  /** Simulate a lost connection: the room disconnects without the client asking. */
  drop(): void;
  /**
   * Simulate a full reconnect in livekit-client's order (Room.handleRestarting, esm.mjs:28497-28505):
   * every participant leaves with a `participantDisconnected` event, then `reconnecting`, then they
   * are back without an event, then `reconnected`.
   */
  reconnect(): void;
  /**
   * Number of listeners registered for a room event.
   * @param event Room event name.
   * @returns The listener count.
   */
  listenerCount(event: string): number;
  /** Release a connect held by `holdConnect`. */
  finishConnect(): void;
  /**
   * Topics with a registered text-stream handler.
   * @returns Topic names in registration order.
   */
  handlerTopics(): string[];
  /** What the local participant sent (`sendText`), in order. */
  sent: { topic: string; text: string }[];
  /** Arguments of each `connect` call. */
  connects: { url: string; token: string }[];
  /** Number of `disconnect` calls. */
  disconnects: number;
  /** Number of `startAudio` calls. */
  audioStarts: number;
  /** Last microphone state set successfully. */
  micEnabled: boolean;
  /** Capture options of the last successful `setMicrophoneEnabled` call (#98). */
  micOptions?: AudioCaptureOptions | undefined;
  /** When set, `connect` rejects with this error. */
  failConnect?: Error;
  /** When set, `setMicrophoneEnabled` rejects with this error. */
  failMic?: Error;
  /** When true, `connect` stays pending until `finishConnect()` (or `disconnect()`). */
  holdConnect?: boolean;
}

type Listener = (...args: unknown[]) => void;

/**
 * An async-iterable queue of text chunks: one per incoming stream.
 * @returns push / close and the async iterator.
 */
function createChunkQueue(): {
  push(chunk: string): void;
  close(): void;
  iterator(): AsyncIterator<string>;
} {
  const chunks: string[] = [];
  let closed = false;
  let wake: (() => void) | undefined;
  return {
    push(chunk) {
      chunks.push(chunk);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    iterator() {
      return {
        async next(): Promise<IteratorResult<string>> {
          while (chunks.length === 0 && !closed) await new Promise<void>((resolve) => (wake = resolve));
          wake = undefined;
          const value = chunks.shift();
          return value === undefined ? { done: true, value: undefined } : { done: false, value };
        },
      };
    },
  };
}

/**
 * Wait the given time (no timer for 0).
 * @param ms Milliseconds.
 * @returns Resolves after the delay.
 */
function delay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/**
 * Create a scripted room.
 * @param localIdentity Identity of the local (student) participant.
 * @returns The fake room and its controls.
 */
export function createFakeRoom(localIdentity = "student"): FakeRoom {
  const listeners = new Map<string, Set<Listener>>();
  const handlers = new Map<string, TextStreamHandler>();
  const remoteParticipants = new Map<string, FakeParticipant>();
  const waiting = new Map<string, FakeParticipant>();
  let state: "disconnected" | "connecting" | "connected" = "disconnected";
  let pendingConnect: { resolve(): void; reject(e: Error): void } | undefined;
  let streamCount = 0;

  /**
   * Call every listener of an event.
   * @param event Room event name.
   * @param args Event arguments.
   */
  const emit = (event: string, ...args: unknown[]): void => {
    for (const l of [...(listeners.get(event) ?? [])]) l(...args);
  };

  /** Move the participants joined before connect into the room and mark it connected. */
  const completeConnect = (): void => {
    for (const p of waiting.values()) remoteParticipants.set(p.identity, p);
    waiting.clear();
    state = "connected";
    emit("connected");
  };

  const room = {
    remoteParticipants,
    localParticipant: {
      identity: localIdentity,
      on(event: string, listener: Listener) {
        let set = listeners.get(`local:${event}`);
        if (!set) listeners.set(`local:${event}`, (set = new Set()));
        set.add(listener);
        return room.localParticipant;
      },
      off(event: string, listener: Listener) {
        listeners.get(`local:${event}`)?.delete(listener);
        return room.localParticipant;
      },
      async sendText(text: string, options?: { topic?: string }) {
        if (state !== "connected") throw new Error("fake room: not connected");
        fake.sent.push({ topic: options?.topic ?? "", text });
        return { id: `sent-${fake.sent.length}`, topic: options?.topic ?? "" };
      },
      async setMicrophoneEnabled(enabled: boolean, options?: AudioCaptureOptions) {
        if (fake.failMic) throw fake.failMic;
        fake.micEnabled = enabled;
        fake.micOptions = options;
        return undefined;
      },
    },
    get canPlaybackAudio() {
      return fake.audioStarts > 0;
    },
    async startAudio() {
      fake.audioStarts += 1;
    },
    on(event: string, listener: Listener) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(listener);
      return room;
    },
    off(event: string, listener: Listener) {
      listeners.get(event)?.delete(listener);
      return room;
    },
    registerTextStreamHandler(topic: string, callback: TextStreamHandler) {
      if (handlers.has(topic)) throw new Error(`A text stream handler for topic "${topic}" has already been set.`);
      handlers.set(topic, callback);
    },
    async connect(url: string, token: string) {
      fake.connects.push({ url, token });
      state = "connecting";
      await Promise.resolve();
      if (fake.failConnect) {
        state = "disconnected";
        throw fake.failConnect;
      }
      if (fake.holdConnect) {
        await new Promise<void>((resolve, reject) => (pendingConnect = { resolve, reject }));
        return;
      }
      completeConnect();
    },
    async disconnect() {
      fake.disconnects += 1;
      const pending = pendingConnect;
      pendingConnect = undefined;
      pending?.reject(new Error("Client initiated disconnect"));
      if (state === "disconnected") return;
      state = "disconnected";
      remoteParticipants.clear();
      emit("disconnected");
    },
  };
  const fake: FakeRoom = {
    sent: [],
    connects: [],
    disconnects: 0,
    audioStarts: 0,
    micEnabled: false,
    room: room as unknown as RoomLike,

    join(identity, attrs, opts = {}) {
      const p: FakeParticipant = {
        identity,
        isAgent: opts.isAgent ?? true,
        attributes: { ...attrs },
        videoTrackPublications: new Map(),
      };
      if (state === "connected") {
        remoteParticipants.set(identity, p);
        emit("participantConnected", p);
      } else {
        waiting.set(identity, p);
      }
    },

    setAttrs(identity, attrs) {
      const p = remoteParticipants.get(identity) ?? waiting.get(identity);
      if (!p) throw new Error(`fake room: no participant ${identity}`);
      p.attributes = { ...p.attributes, ...attrs };
      if (remoteParticipants.has(identity)) emit("participantAttributesChanged", { ...attrs }, p);
    },

    setVideoTrack(identity, track) {
      const p = remoteParticipants.get(identity);
      if (!p) throw new Error(`fake room: no participant ${identity}`);
      const pub = p.videoTrackPublications.get("TR_video") ?? {};
      p.videoTrackPublications.set("TR_video", pub);
      if (track !== undefined) {
        pub.track = track;
        emit("trackSubscribed", track, pub, p);
        return;
      }
      const prev = pub.track;
      if (prev === undefined) return;
      emit("trackUnsubscribed", prev, pub, p);
      pub.track = undefined;
    },

    leave(identity) {
      waiting.delete(identity);
      const p = remoteParticipants.get(identity);
      if (!p) return;
      remoteParticipants.delete(identity);
      emit("participantDisconnected", p);
    },

    async stream(topic, from, chunks, attrs, opts = {}) {
      const handler = handlers.get(topic);
      if (!handler) return;
      streamCount += 1;
      const queue = createChunkQueue();
      const info: TextStreamInfo = {
        id: `stream-${streamCount}`,
        mimeType: "text/plain",
        topic,
        timestamp: Date.now(),
        ...(attrs ? { attributes: { ...attrs } } : {}),
        encryptionType: 0,
      };
      const reader = {
        info,
        [Symbol.asyncIterator]: () => queue.iterator(),
        async readAll(): Promise<string> {
          let text = "";
          const it = queue.iterator();
          for (let r = await it.next(); !r.done; r = await it.next()) text += r.value;
          return text;
        },
      };
      handler(reader as unknown as Parameters<TextStreamHandler>[0], { identity: from });
      for (const chunk of chunks) {
        await delay(opts.delayMs ?? 0);
        queue.push(chunk);
      }
      queue.close();
    },

    setLocalSpeaking(speaking) {
      emit("local:isSpeakingChanged", speaking);
    },

    drop() {
      if (state === "disconnected") return;
      state = "disconnected";
      remoteParticipants.clear();
      emit("disconnected");
    },

    reconnect() {
      const present = [...remoteParticipants.values()];
      for (const p of present) {
        remoteParticipants.delete(p.identity);
        emit("participantDisconnected", p);
      }
      emit("reconnecting");
      for (const p of present) remoteParticipants.set(p.identity, p);
      emit("reconnected");
    },

    listenerCount(event) {
      return listeners.get(event)?.size ?? 0;
    },

    finishConnect() {
      const p = pendingConnect;
      pendingConnect = undefined;
      if (!p) return;
      completeConnect();
      p.resolve();
    },

    handlerTopics() {
      return [...handlers.keys()];
    },
  };

  return fake;
}
