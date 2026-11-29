#!/usr/bin/env node
/**
 * Student-side client for the #139 run: drives one text session through the HTTP API only and shows the student
 * exactly what the web UI's student mode shows (the patient's words, diagnostic results), nothing from the engine.
 * Every call is appended to `sessions/<label>/transcript.jsonl` next to this file.
 *
 *   node student-cli.mjs start <label> <caseId> <personaId>   create the session + opening line
 *   node student-cli.mjs say   <label> "<what the student says>"
 *   node student-cli.mjs order <label> <xray|mri|labs|ecg> [chest|head|hand|knee|lumbar_spine]
 *   node student-cli.mjs end   <label>
 *
 * Env: VIP_BASE (default http://localhost:8789). Hard cap: MAX_TURNS student turns per session (cost guard).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.VIP_BASE ?? "http://localhost:8789";
const MAX_TURNS = 22;
const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Paths and state of one labelled session.
 * @param label Session label (e.g. s1).
 * @returns Folder, state file and transcript file paths.
 */
function paths(label) {
  if (!/^s[0-9]+$/.test(label)) throw new Error(`bad label ${label} (use s1..s10)`);
  const dir = join(HERE, "sessions", label);
  return { dir, state: join(dir, "session.json"), transcript: join(dir, "transcript.jsonl") };
}

/**
 * Append one transcript line.
 * @param label Session label.
 * @param rec Record to write (a timestamp is added).
 * @returns Nothing.
 */
function log(label, rec) {
  appendFileSync(paths(label).transcript, `${JSON.stringify({ ts: new Date().toISOString(), ...rec })}\n`);
}

/**
 * Run one text turn and collect what the student would see.
 * @param sessionId Session id.
 * @param body `{kind:"open"}` or `{kind:"student", text}`.
 * @returns Patient text, emotion, turn number, diagnostic results, error.
 */
async function turn(sessionId, body) {
  const res = await fetch(`${BASE}/api/sessions/${sessionId}/turns`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return { error: `HTTP ${res.status}: ${await res.text()}` };
  const raw = await res.text();
  const out = { text: "", diagnostics: [], ended: false };
  for (const block of raw.split("\n\n")) {
    const data = block
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("");
    if (!data) continue;
    let e;
    try {
      e = JSON.parse(data);
    } catch {
      continue;
    }
    if (e.type === "patient_done") Object.assign(out, { text: e.text, turn: e.turn, emotion: e.emotion });
    else if (e.type === "error") out.error = e.message;
    else if (e.type === "state" && e.event?.type === "diagnostic_result") out.diagnostics.push(e.event.result);
    else if (e.type === "state" && e.event?.type === "session_ended") out.ended = true;
  }
  return out;
}

/**
 * Print a diagnostic result the way a student would read it.
 * @param r DiagnosticResult.
 * @returns Nothing.
 */
function printDiagnostic(r) {
  console.log(`[RESULT ${r.method}${r.region ? ` ${r.region}` : ""}] ${r.available ? "" : "not available in this case"}`);
  const { method, region, available, ...rest } = r;
  if (available) console.log(JSON.stringify(rest, null, 1));
}

const [cmd, label, ...args] = process.argv.slice(2);
try {
  if (!cmd || !label) throw new Error("usage: start|say|order|end <label> ...");
  const p = paths(label);
  if (cmd === "start") {
    const [caseId, personaId] = args;
    if (existsSync(p.state)) throw new Error(`${label} already started`);
    mkdirSync(p.dir, { recursive: true });
    const res = await fetch(`${BASE}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caseId, personaId, mode: "text" }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(`create failed: ${JSON.stringify(j)}`);
    writeFileSync(p.state, JSON.stringify({ sessionId: j.sessionId, caseId, personaId, turns: 0, ended: false }, null, 1));
    log(label, { kind: "start", caseId, personaId, sessionId: j.sessionId });
    const o = await turn(j.sessionId, { kind: "open" });
    log(label, { kind: "open", patient: o.text, emotion: o.emotion, error: o.error });
    console.log(o.error ? `[ERROR] ${o.error}` : `PATIENT: ${o.text}`);
  } else {
    const st = JSON.parse(readFileSync(p.state, "utf8"));
    if (st.ended) throw new Error("session already ended");
    if (cmd === "say") {
      const text = args.join(" ").trim();
      if (!text) throw new Error("nothing to say");
      if (st.turns >= MAX_TURNS) throw new Error(`turn cap ${MAX_TURNS} reached: end the session`);
      st.turns += 1;
      writeFileSync(p.state, JSON.stringify(st, null, 1));
      const o = await turn(st.sessionId, { kind: "student", text });
      log(label, { kind: "turn", n: st.turns, student: text, patient: o.text, emotion: o.emotion, turn: o.turn, diagnostics: o.diagnostics, error: o.error });
      if (o.error) console.log(`[ERROR] ${o.error}`);
      else console.log(`PATIENT: ${o.text}`);
      for (const r of o.diagnostics) printDiagnostic(r);
      if (o.ended) console.log("[session ended]");
      console.log(`(student turns used: ${st.turns}/${MAX_TURNS})`);
    } else if (cmd === "order") {
      const [method, region] = args;
      const res = await fetch(`${BASE}/api/sessions/${st.sessionId}/order`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(region ? { method, region } : { method }),
      });
      const j = await res.json();
      log(label, { kind: "order", method, region, response: j });
      if (!res.ok) console.log(`[ERROR] ${JSON.stringify(j)}`);
      else printDiagnostic(j.result);
    } else if (cmd === "end") {
      const res = await fetch(`${BASE}/api/sessions/${st.sessionId}/end`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      st.ended = true;
      writeFileSync(p.state, JSON.stringify(st, null, 1));
      log(label, { kind: "end", status: res.status, response: j });
      console.log(`[session ended] HTTP ${res.status}`);
    } else throw new Error(`unknown command ${cmd}`);
  }
} catch (e) {
  console.log(`[ERROR] ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
}
