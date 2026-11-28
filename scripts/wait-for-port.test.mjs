/**
 * Tests of scripts/wait-for-port.mjs.
 */
import net from "node:net";
import { describe, expect, it } from "vitest";
import { waitForPort } from "./wait-for-port.mjs";

/** @returns {Promise<net.Server>} a listening server on a random 127.0.0.1 port. */
const listen = () =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => resolve(s));
  });

/** @returns {Promise<number>} a port that was free a moment ago. */
const freePort = async () => {
  const s = await listen();
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
};

describe("waitForPort", () => {
  it("returns true when the port is already open", async () => {
    const s = await listen();
    try {
      expect(await waitForPort(s.address().port, 2000, 50)).toBe(true);
    } finally {
      s.close();
    }
  });
  it("returns true when the port opens later", async () => {
    const port = await freePort();
    const late = net.createServer();
    setTimeout(() => late.listen(port, "127.0.0.1"), 300);
    try {
      expect(await waitForPort(port, 3000, 50)).toBe(true);
    } finally {
      late.close();
    }
  });
  it("returns false on timeout", async () => {
    expect(await waitForPort(await freePort(), 400, 50)).toBe(false);
  });
});
