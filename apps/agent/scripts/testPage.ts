/**
 * Local voice test page (T-CM4, #3): `npm run testpage -w @vip/agent` -> http://localhost:8790.
 * Served from http://localhost so Chrome's Local Network Access does not block ws://localhost:7880
 * (LiveKit Meet / the hosted Playground are HTTPS and get blocked).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { findRepoRoot } from "@vip/engine";
import type { DispatchMetadata, PersonaId } from "@vip/shared";
import { buildToken } from "./token.js";

type Env = Record<string, string | undefined>;
const HERE = import.meta.dirname;

/**
 * List case ids with their persona ids from `cases/*.case.json` (for the page's select).
 * @param root Repo root.
 * @returns One entry per case.
 */
function listCases(root: string): { caseId: string; personas: string[] }[] {
  const dir = join(root, "cases");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".case.json"))
    .map((f) => {
      const c = JSON.parse(readFileSync(join(dir, f), "utf8"));
      return { caseId: String(c.caseId), personas: (c.personas ?? []).map((p: { id: string }) => p.id) };
    });
}

/**
 * Create the request handler for the test page.
 * @param env Environment (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET).
 * @returns A Node http request listener.
 */
export function createTestPageHandler(env: Env): (req: IncomingMessage, res: ServerResponse) => void {
  const root = findRepoRoot(HERE);
  const clientPath = fileURLToPath(import.meta.resolve("livekit-client"));
  const json = (res: ServerResponse, code: number, body: unknown): void => {
    res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(body));
  };
  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(readFileSync(join(HERE, "testPage.html")));
    } else if (url.pathname === "/livekit-client.esm.mjs") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      createReadStream(clientPath).pipe(res);
    } else if (url.pathname === "/personas") {
      json(res, 200, listCases(root));
    } else if (url.pathname === "/token") {
      const caseId = url.searchParams.get("case") ?? "";
      const persona = url.searchParams.get("persona") ?? "";
      if (!/^[a-z0-9-]+$/.test(caseId) || !/^P-[a-z-]+$/.test(persona)) return json(res, 400, { error: "bad case or persona" });
      const meta: DispatchMetadata = {
        sessionId: `s-${randomUUID().slice(0, 8)}`,
        caseId,
        personaId: persona as PersonaId,
        debug: url.searchParams.get("debug") === "1",
      };
      buildToken(meta, env).then(
        (token) => json(res, 200, { url: env.LIVEKIT_URL ?? "ws://localhost:7880", token, room: `vip-${meta.sessionId}` }),
        (e: unknown) => json(res, 500, { error: e instanceof Error ? e.message : String(e) }),
      );
    } else {
      json(res, 404, { error: "not found" });
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  dotenv.config({ path: join(findRepoRoot(HERE), ".env"), quiet: true });
  const port = Number(process.env.PORT_TEST_PAGE ?? 8790);
  createServer(createTestPageHandler(process.env)).listen(port, "127.0.0.1", () =>
    console.log(`VIP voice test page: http://localhost:${port}`),
  );
}
