/**
 * Loads the LiveKit code (livekit-client and the transport on top of it) only when voice is used,
 * so a text-only visit does not download it. `preloadLiveKit()` starts the download early (the
 * picker offers voice); the transport returned by `createLazyTransport()` behaves like the LiveKit
 * transport and creates it once the code is there. When the code is already loaded, `unlockAudio()`
 * reaches the room synchronously, inside the user's Start click (browser autoplay rules).
 */
import type { VoiceTransport, VoiceTransportEvent } from "./transport.js";

/** What the lazily loaded module provides. */
export interface TransportModule {
  /**
   * Create the real transport.
   * @returns A transport for one session.
   */
  createLiveKitTransport(): VoiceTransport;
}

/** Loads the transport module once and remembers it. */
export interface TransportLoader {
  /**
   * Start (or join) loading the module; a failed load may be retried.
   * @returns The module.
   */
  preload(): Promise<TransportModule>;
  /** The module once loaded, else undefined. */
  readonly loaded: TransportModule | undefined;
}

/**
 * Create a loader around a dynamic import.
 * @param load Imports the module.
 * @returns The loader.
 */
export function createTransportLoader(load: () => Promise<TransportModule>): TransportLoader {
  let loaded: TransportModule | undefined;
  let loading: Promise<TransportModule> | undefined;
  return {
    preload() {
      loading ??= load().then(
        (m) => (loaded = m),
        (err: unknown) => {
          loading = undefined;
          throw err;
        },
      );
      return loading;
    },
    get loaded() {
      return loaded;
    },
  };
}

const liveKitLoader = createTransportLoader(() => import("./livekitTransport.js"));

/**
 * Start downloading the LiveKit code in the background (call when voice is offered).
 * @returns Resolves when loaded; a failure is reported by the transport's connect.
 */
export function preloadLiveKit(): Promise<void> {
  return liveKitLoader.preload().then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Create a transport that loads the LiveKit code on demand.
 * @param loader Module loader (default: the LiveKit transport module).
 * @returns A transport for one session.
 */
export function createLazyTransport(loader: TransportLoader = liveKitLoader): VoiceTransport {
  let inner: VoiceTransport | undefined;
  let ended = false;
  let unlockWanted = false;
  let disconnectPromise: Promise<void> | undefined;
  const listeners = new Map<(e: VoiceTransportEvent) => void, (() => void) | undefined>();

  /**
   * Create the real transport from the loaded module (once), hand it the listeners and a pending
   * audio unlock.
   * @param m The loaded module.
   * @returns The real transport, or undefined after disconnect.
   */
  const attach = (m: TransportModule): VoiceTransport | undefined => {
    if (ended) return undefined;
    if (!inner) {
      const created = m.createLiveKitTransport();
      inner = created;
      for (const listener of listeners.keys()) listeners.set(listener, created.on(listener));
      if (unlockWanted) created.unlockAudio();
    }
    return inner;
  };

  /**
   * The real transport for a call that needs a connected room.
   * @returns The transport.
   * @throws If the transport was never connected.
   */
  const required = (): VoiceTransport => {
    if (!inner || ended) throw new Error("voice transport is not connected");
    return inner;
  };

  return {
    get audioRoom() {
      return inner?.audioRoom;
    },

    on(listener) {
      listeners.set(listener, inner?.on(listener));
      return () => {
        listeners.get(listener)?.();
        listeners.delete(listener);
      };
    },

    unlockAudio() {
      if (ended) return;
      if (inner) {
        inner.unlockAudio();
        return;
      }
      unlockWanted = true;
      const loaded = loader.loaded;
      if (loaded) attach(loaded);
      else void loader.preload().then(attach, () => undefined);
    },

    async connect(creds, signal) {
      const m = await loader.preload();
      const transport = attach(m);
      if (!transport) throw new Error("voice transport was disconnected while loading");
      await transport.connect(creds, signal);
    },

    async setMicrophone(enabled) {
      await required().setMicrophone(enabled);
    },

    async sendText(text) {
      await required().sendText(text);
    },

    async sendControl(msg) {
      await required().sendControl(msg);
    },

    disconnect() {
      ended = true;
      disconnectPromise ??= inner ? inner.disconnect() : Promise.resolve();
      return disconnectPromise;
    },
  };
}
