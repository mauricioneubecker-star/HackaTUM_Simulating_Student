/**
 * Waits until a TCP port on 127.0.0.1 accepts connections (used by `npm run demo` so the agent starts after
 * livekit-server). Usage: `node scripts/wait-for-port.mjs <port> [timeoutMs]`; exit 0 = open, 1 = timeout.
 */
import net from "node:net";
import { fileURLToPath } from "node:url";

/**
 * Tries one TCP connect to 127.0.0.1:port.
 * @param {number} port TCP port.
 * @param {number} [connectTimeoutMs] Give up on this single attempt after this many ms.
 * @returns {Promise<boolean>} true if the connection succeeded.
 */
function tryConnect(port, connectTimeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host: "127.0.0.1" });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(connectTimeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/**
 * Polls 127.0.0.1:port until it is open or the timeout expires.
 * @param {number} port TCP port.
 * @param {number} [timeoutMs] Total time to wait.
 * @param {number} [intervalMs] Pause between attempts.
 * @returns {Promise<boolean>} true if the port opened in time, false on timeout.
 */
export async function waitForPort(port, timeoutMs = 20000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await tryConnect(port)) return true;
    if (Date.now() + intervalMs > deadline) return false;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]);
  const timeoutMs = process.argv[3] ? Number(process.argv[3]) : 20000;
  if (!Number.isInteger(port) || port <= 0) {
    console.error("usage: node scripts/wait-for-port.mjs <port> [timeoutMs]");
    process.exit(2);
  }
  const ok = await waitForPort(port, timeoutMs);
  console.error(ok ? `port ${port} is open` : `timeout: port ${port} not open after ${timeoutMs} ms`);
  process.exit(ok ? 0 : 1);
}
