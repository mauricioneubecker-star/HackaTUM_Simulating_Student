import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMOTION_LABELS } from "@vip/shared";
import { createTestPageHandler } from "../scripts/testPage.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer(createTestPageHandler({ LIVEKIT_API_KEY: "devkey", LIVEKIT_API_SECRET: "secret" }));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("test page server", () => {
  it("serves the page and the livekit client module", async () => {
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("/livekit-client.esm.mjs");
    const js = await fetch(`${base}/livekit-client.esm.mjs`);
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("javascript");
    await js.body?.cancel();
  });

  it("lists personas from the case files", async () => {
    const cases = (await (await fetch(`${base}/personas`)).json()) as { caseId: string; personas: string[] }[];
    expect(cases.find((c) => c.caseId === "angina-stable-001")?.personas).toContain("P-worrier");
  });

  it("issues a token carrying the requested persona", async () => {
    const r = await fetch(`${base}/token?case=angina-stable-001&persona=P-worrier&debug=1`);
    expect(r.status).toBe(200);
    const body = (await r.json()) as { url: string; token: string; room: string };
    expect(body.url).toBe("ws://localhost:7880");
    expect(body.room).toMatch(/^vip-s-/);
    const p = JSON.parse(Buffer.from(body.token.split(".")[1]!, "base64url").toString("utf8"));
    expect(JSON.parse(p.roomConfig.agents[0].metadata)).toMatchObject({ personaId: "P-worrier", caseId: "angina-stable-001", debug: true });
  });

  it("rejects a bad persona or case with 400", async () => {
    expect((await fetch(`${base}/token?case=angina-stable-001&persona=evil`)).status).toBe(400);
    expect((await fetch(`${base}/token?case=../x&persona=P-worrier`)).status).toBe(400);
  });

  it("#189: decodes the avatar's JSON-line transcript and strips every cue tag (labels in sync with EMOTION_LABELS)", async () => {
    const html = await (await fetch(`${base}/`)).text();
    const labels = /const CUE_TAG = \/\\\[\(\?:([a-z|]+)\)/.exec(html)?.[1]?.split("|");
    expect(labels?.sort()).toEqual(EMOTION_LABELS.filter((l) => l !== "neutral").sort());
    const src = /const transcriptDecoder = (\(\) => \{[\s\S]*?\n\});/.exec(html)?.[1];
    const make = new Function(`return ${src}`)() as () => { push(c: string): string; end(): string };
    const json = make();
    const text = json.push('{"text":"[warm]","end_time":0.1}\n{"text":" Thank"') + json.push(',"start_time":0.2}\n{"text":" you."}') + json.end();
    expect(text).toBe("[warm] Thank you.");
    const plain = make();
    expect(plain.push("Now ") + plain.push("and then.") + plain.end()).toBe("Now and then.");
  });
});
