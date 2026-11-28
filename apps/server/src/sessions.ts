/** In-memory session store with idle expiry (text sessions own an Encounter; voice sessions only a record). */
import type { Encounter, VipStateEvent } from "@vip/shared";

/** A text-mode session: one Encounter, driven by POST …/turns. */
export interface TextSession {
  mode: "text";
  id: string;
  encounter: Encounter;
  /** True once open() has resolved for this session. */
  opened: boolean;
  /** True while a turn is running; released by the turn itself. */
  busy: boolean;
  /** Aborts the running turn (client gone, end while busy). */
  turnAbort?: AbortController;
  /** Settles when the running turn has committed and released `busy`. */
  turnDone?: Promise<void>;
  /** The `session_ended` event, kept for the end response's snapshot. */
  endedEvent?: Extract<VipStateEvent, { type: "session_ended" }>;
  /** Last request for this session, epoch ms. */
  lastActive: number;
}

/** A voice-mode session: the agent runs the encounter; the server only issued the token. */
export interface VoiceSession {
  mode: "voice";
  id: string;
  lastActive: number;
}

/** Any stored session. */
export type Session = TextSession | VoiceSession;

/** Options of SessionStore. */
export interface SessionStoreOptions {
  /** Clock, epoch ms. */
  now: () => number;
  /** Idle time after which sweep() expires a session. */
  idleMs: number;
  /** Called when closing a session's encounter fails (the session is removed anyway). */
  onError?: (id: string, err: unknown) => void;
}

/** Sessions by id. */
export class SessionStore {
  private readonly sessions = new Map<string, Session>();

  /** @param opts Clock, idle time and error callback. */
  constructor(private readonly opts: SessionStoreOptions) {}

  /**
   * Store a session.
   * @param s The session.
   * @returns Nothing.
   */
  add(s: Session): void {
    this.sessions.set(s.id, s);
  }

  /**
   * Look up a session.
   * @param id Session id.
   * @returns The session, or undefined.
   */
  get(id: string): Session | undefined {
    return this.sessions.get(id);
  }

  /**
   * Mark a session as active now.
   * @param id Session id.
   * @returns Nothing.
   */
  touch(id: string): void {
    const s = this.sessions.get(id);
    if (s) s.lastActive = this.opts.now();
  }

  /**
   * Remove a session: delete it first (later lookups miss), then close a text session's encounter (flushes its log).
   * Errors from close go to `onError`.
   * @param id Session id.
   * @returns Resolves when the encounter is closed.
   */
  async remove(id: string): Promise<void> {
    const s = this.sessions.get(id);
    if (!s) return;
    this.sessions.delete(id);
    await this.closeSession(s);
  }

  /**
   * Expire idle sessions that are not busy: a text session gets `end("timeout")`, then it is removed.
   * @returns Ids of the expired sessions.
   */
  async sweep(): Promise<string[]> {
    const now = this.opts.now();
    const expired = [...this.sessions.values()].filter(
      (s) => now - s.lastActive >= this.opts.idleMs && !(s.mode === "text" && s.busy),
    );
    for (const s of expired) if (s.mode === "text") s.encounter.end("timeout");
    await Promise.all(expired.map((s) => this.remove(s.id)));
    return expired.map((s) => s.id);
  }

  /**
   * App shutdown: remove every session and close each encounter (logs are flushed; no end event is emitted).
   * @returns Resolves when all encounters are closed.
   */
  async closeAll(): Promise<void> {
    const all = [...this.sessions.values()];
    this.sessions.clear();
    await Promise.all(all.map((s) => this.closeSession(s)));
  }

  /**
   * Close a text session's encounter, reporting a failure instead of throwing.
   * @param s The session (already removed from the map).
   * @returns Resolves when closed.
   */
  private async closeSession(s: Session): Promise<void> {
    if (s.mode !== "text") return;
    try {
      await s.encounter.close();
    } catch (err) {
      this.opts.onError?.(s.id, err);
    }
  }
}
