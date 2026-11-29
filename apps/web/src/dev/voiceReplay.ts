/**
 * Dev-only voice replay (`?replay=voice`, T-CM5 S1.8): the scripted fake room driven through the REAL
 * LiveKit transport, with a fake API, so subtitles, agent state, face, End and typed input can be
 * rendered and tried without LiveKit, STT, TTS or a server. Loaded only through a dynamic import inside
 * `import.meta.env.DEV` (main.tsx), so it never reaches the production bundle.
 * `?replay=voice&replayFail=join|connect` makes the call fail (agent never joins / connect rejects).
 * An order (`vip.control {type:"order"}`, OD-10) is answered with the fixture's `diagnostic_result`.
 */
import type { SessionControllerOptions } from "../state/useSessionController.js";
import type { ScoreCard } from "@vip/shared";
import type { ApiClient } from "../api/client.js";
import { createLiveKitTransport } from "../voice/livekitTransport.js";
import type { VipControlMessage } from "@vip/shared";
import { FIXTURE_CASES, FIXTURE_DIAGNOSTIC_RESULTS, FIXTURE_VOICE_TURN } from "@vip/shared/testing";
import { createFakeRoom, type FakeRoom } from "./fakeRoom.js";

/** Example score card for the replay end screen (placeholder wording, no case facts). */
const REPLAY_SCORE_CARD: ScoreCard = {
  caseId: "replay",
  personaId: "P-replay" as ScoreCard["personaId"],
  scoredTurns: 6,
  enough: true,
  rapportEnd: 0.55,
  note: "Judged from the words in the transcript, not your tone of voice.",
  medical: {
    score: 50,
    missed: [{ id: "x-1", label: "Example key item", kind: "key_fact", weight: 3, status: "missed", hint: "ask about it next time" }],
    covered: [{ id: "x-2", label: "Example item", kind: "fact", weight: 1, status: "covered", turn: 1, studentQuote: "Do you smoke?" }],
  },
  orders: {
    points: 1,
    max: 5,
    ordered: [
      { method: "labs", label: "Blood tests", level: "must", points: 2, turn: 3, source: "button" },
      { method: "mri", region: "knee", label: "MRI (knee)", level: "not_relevant", points: -1, turn: 5, source: "speech" },
    ],
    missingEssential: ["ECG"],
    summary: "Essential: Blood tests. Missing: ECG. Not indicated (1 point off): MRI (knee).",
  },
  efficiency: { rating: "ok", turns: 6, minutes: 3.2, itemsFound: 3, itemsPerTurn: 0.5, repeatedQuestions: 1, emptyTurns: 1, unnecessaryTests: 1, summary: "6 questions in 3.2 min, 3 history items found (0.50 per question), 1 repeated question, 1 test not indicated." },
  communication: {
    score: 60,
    rating: "mixed",
    summary: "Done: the opening. Partly: open questions. Missing: the wrap-up (summary, closing).",
    items: [
      { id: "opening", label: "Opening", points: 2, max: 2, evidence: [{ turn: 1, student: "Hello" }] },
      { id: "question_style", label: "Question style", points: 1, max: 2, evidence: [], tip: "Ask more open questions." },
      { id: "structure", label: "Structure", points: 0, max: 2, evidence: [], tip: "Summarise before you finish." },
    ],
  },
};

const AGENT = "agent-replay";
const STUDENT = "student-replay";
const OPENER = "Morning. Honestly, it's probably nothing. My wife made me come.";
const QUESTION = "Do you smoke?";
const ANSWER = "Now and then.";

/**
 * Wait.
 * @param ms Milliseconds.
 * @returns Resolves after the delay.
 */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Publish one `vip.state` event from the fake agent.
 * @param fake The fake room.
 * @param event The event (any JSON-serialisable state event).
 * @returns Resolves when delivered.
 */
function publish(fake: FakeRoom, event: unknown): Promise<void> {
  return fake.stream("vip.state", AGENT, [JSON.stringify(event)]);
}

/**
 * Stream a transcription segment in two chunks.
 * @param fake The fake room.
 * @param from Sender identity.
 * @param id Segment id.
 * @param text Full text.
 * @param final Whether the segment is final.
 * @returns Resolves when delivered.
 */
function say(fake: FakeRoom, from: string, id: string, text: string, final: boolean): Promise<void> {
  const half = Math.ceil(text.length / 2);
  return fake.stream(
    "lk.transcription",
    from,
    [text.slice(0, half), text.slice(half)],
    { "lk.segment_id": id, "lk.transcription_final": String(final) },
    { delayMs: 60 },
  );
}

/**
 * Play the scripted call on a connected fake room: agent joins, opener, a spoken question with a turn
 * (emotion, tutor data, listening). Typed text gets a canned reply; End plays `session_ended`; an order gets the
 * fixture result of its method; other control messages are ignored.
 * @param fake The fake room.
 * @returns Resolves when the opening script finished.
 */
export async function playReplay(fake: FakeRoom): Promise<void> {
  const send = fake.room.localParticipant.sendText.bind(fake.room.localParticipant);
  let typed = 0;
  fake.room.localParticipant.sendText = (async (text: string, options?: { topic?: string }) => {
    const info = await send(text, options);
    if (options?.topic === "vip.control") {
      let msg: Partial<VipControlMessage> = {};
      try {
        msg = JSON.parse(text) as Partial<VipControlMessage>;
      } catch {
        // not JSON: ignored like an unknown control message
      }
      if (msg.type === "end_session") {
        void sleep(150).then(() => publish(fake, { type: "session_ended", reason: "user" }));
      } else if (msg.type === "order" && msg.method !== undefined && Object.hasOwn(FIXTURE_DIAGNOSTIC_RESULTS, msg.method)) {
        const result = FIXTURE_DIAGNOSTIC_RESULTS[msg.method];
        void sleep(150).then(() => publish(fake, { type: "diagnostic_result", result }));
      }
    } else if (options?.topic === "lk.chat") {
      const n = ++typed;
      void (async () => {
        fake.setAttrs(AGENT, { "lk.agent.state": "thinking" });
        await sleep(300);
        fake.setAttrs(AGENT, { "lk.agent.state": "speaking" });
        await say(fake, AGENT, `typed-${n}`, "I see. Let me think about that.", true);
        fake.setAttrs(AGENT, { "lk.agent.state": "listening" });
      })();
    }
    return info;
  }) as typeof fake.room.localParticipant.sendText;

  fake.join(AGENT, { "lk.agent.state": "initializing" });
  await sleep(400);
  fake.setAttrs(AGENT, { "lk.agent.state": "speaking" });
  await say(fake, AGENT, "opener", OPENER, true);
  fake.setAttrs(AGENT, { "lk.agent.state": "listening" });
  await sleep(600);
  await say(fake, STUDENT, "q1", QUESTION, false);
  await say(fake, STUDENT, "q1", QUESTION, true);
  fake.setAttrs(AGENT, { "lk.agent.state": "thinking" });
  await sleep(500);
  for (const event of FIXTURE_VOICE_TURN) {
    if (event.type === "session_ended") break; // End plays it
    await publish(fake, event);
  }
  fake.setAttrs(AGENT, { "lk.agent.state": "speaking" });
  await say(fake, AGENT, "a1", ANSWER, true);
  fake.setAttrs(AGENT, { "lk.agent.state": "listening" });
}

/**
 * Build the replay: a fake API (fixture cases, voice allowed, tutor view allowed) and a transport
 * factory whose rooms play the script once connected.
 * @param params The page's query string.
 * @returns API client and controller options for `<App>`.
 */
export function createVoiceReplay(params: URLSearchParams): { api: ApiClient; voice: SessionControllerOptions } {
  const fail = params.get("replayFail");
  const api: ApiClient = {
    getHealth: async () => ({ ok: true, engine: "fake", voice: true, debugAllowed: true }),
    getCases: async () => FIXTURE_CASES,
    createSession: async (req) => {
      if (req.mode !== "voice") throw new Error("Replay supports voice sessions only.");
      return { mode: "voice", sessionId: "replay-session", livekitUrl: "ws://replay", token: "replay", roomName: "replay" };
    },
    streamTurn: async () => {
      throw new Error("Replay supports voice sessions only.");
    },
    endSession: async () => {},
    setSessionDebug: async (_id, debug) => ({ debug }),
    // A canned example card so the end screen's score card can be seen in replay (UI audit); not real case data.
    getScore: async () => {
      await sleep(2500); // like the real server, which waits for the session's last log line
      return { card: REPLAY_SCORE_CARD };
    },
    order: async () => {
      throw new Error("Replay supports voice sessions only.");
    },
  };
  const createVoiceTransport = () => {
    const fake = createFakeRoom(STUDENT);
    if (fail === "connect") fake.failConnect = new Error("replay: connect failed");
    const transport = createLiveKitTransport({ createRoom: () => fake.room });
    if (fail !== "join") {
      const off = transport.on((e) => {
        if (e.type === "connection" && e.state === "connected") {
          off();
          void playReplay(fake);
        }
      });
    }
    return transport;
  };
  return { api, voice: { createVoiceTransport } };
}
