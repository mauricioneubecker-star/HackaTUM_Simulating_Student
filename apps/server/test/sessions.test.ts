/** S1.2: SessionStore (idle sweep, touch, remove, closeAll) with stub encounters and a movable clock. */
import { describe, expect, it } from "vitest";
import type { Encounter } from "@vip/shared";
import { SessionStore, type TextSession } from "../src/sessions.js";

/** Stub encounter that records `end` and `close` calls. */
interface StubEncounter {
  encounter: Encounter;
  ends: string[];
  closed: number;
}

/**
 * Build a stub encounter; only `end` and `close` are used by the store.
 * @returns The stub and its call records.
 */
function stubEncounter(): StubEncounter {
  const stub: StubEncounter = { encounter: undefined as unknown as Encounter, ends: [], closed: 0 };
  stub.encounter = {
    end: (reason: string) => stub.ends.push(reason),
    close: async () => {
      stub.closed += 1;
    },
  } as unknown as Encounter;
  return stub;
}

/**
 * A text session around a stub encounter.
 * @param id Session id.
 * @param lastActive Last activity, epoch ms.
 * @returns The session and its stub.
 */
function textSession(id: string, lastActive: number): { session: TextSession; stub: StubEncounter } {
  const stub = stubEncounter();
  return { session: { mode: "text", id, encounter: stub.encounter, opened: false, busy: false, lastActive }, stub };
}

describe("SessionStore", () => {
  it("sweeps idle sessions: end(timeout), close and remove; keeps fresh ones", async () => {
    let now = 1000;
    const store = new SessionStore({ now: () => now, idleMs: 100 });
    const a = textSession("a", 1000);
    const b = textSession("b", 1050);
    store.add(a.session);
    store.add(b.session);
    store.add({ mode: "voice", id: "v", lastActive: 1000 });
    now = 1100;
    expect((await store.sweep()).sort()).toEqual(["a", "v"]);
    expect(a.stub.ends).toEqual(["timeout"]);
    expect(a.stub.closed).toBe(1);
    expect(store.get("a")).toBeUndefined();
    expect(store.get("v")).toBeUndefined();
    expect(store.get("b")).toBe(b.session);
    expect(b.stub.ends).toEqual([]);
  });

  it("keeps a busy session even when idle", async () => {
    let now = 0;
    const store = new SessionStore({ now: () => now, idleMs: 100 });
    const a = textSession("a", 0);
    a.session.busy = true;
    store.add(a.session);
    now = 500;
    expect(await store.sweep()).toEqual([]);
    expect(store.get("a")).toBe(a.session);
  });

  it("touch resets the idle time", async () => {
    let now = 0;
    const store = new SessionStore({ now: () => now, idleMs: 100 });
    const a = textSession("a", 0);
    store.add(a.session);
    now = 90;
    store.touch("a");
    now = 150;
    expect(await store.sweep()).toEqual([]);
    now = 190;
    expect(await store.sweep()).toEqual(["a"]);
  });

  it("remove deletes first and closes the encounter once", async () => {
    const store = new SessionStore({ now: () => 0, idleMs: 100 });
    const a = textSession("a", 0);
    store.add(a.session);
    const pending = store.remove("a");
    expect(store.get("a")).toBeUndefined();
    await pending;
    await store.remove("a");
    expect(a.stub.closed).toBe(1);
    expect(a.stub.ends).toEqual([]);
  });

  it("closeAll closes every text session without ending it", async () => {
    const store = new SessionStore({ now: () => 0, idleMs: 100 });
    const a = textSession("a", 0);
    const b = textSession("b", 0);
    store.add(a.session);
    store.add(b.session);
    store.add({ mode: "voice", id: "v", lastActive: 0 });
    await store.closeAll();
    expect([a.stub.closed, b.stub.closed]).toEqual([1, 1]);
    expect([...a.stub.ends, ...b.stub.ends]).toEqual([]);
    expect(store.get("a")).toBeUndefined();
    expect(store.get("v")).toBeUndefined();
  });

  it("reports a failing close through onError and still removes the session", async () => {
    let now = 0;
    const errors: string[] = [];
    const store = new SessionStore({ now: () => now, idleMs: 10, onError: (id) => errors.push(id) });
    const a = textSession("a", 0);
    a.session.encounter.close = async () => {
      throw new Error("disk full");
    };
    store.add(a.session);
    now = 20;
    expect(await store.sweep()).toEqual(["a"]);
    expect(errors).toEqual(["a"]);
    expect(store.get("a")).toBeUndefined();
  });
});
