/**
 * UI loop try-out (docs/build/T-CM5-frontend.md §7.1): picker (student and tutor view), the text
 * interview scenario (S1.4: Start → "Hello, what brings you in?" → "Do you smoke?" → a typed
 * follow-up → End → end screen, with tutor view off and on) and the dev-only look previews,
 * including the voice layout per agent state (V0: `?preview=encounter&call=…`), the picker's
 * Voice / Text choice (`?preview=picker&voice=…`) and the voice error screens
 * (`?preview=error&voice=…`, S1.7). Voice previews also check that the newest subtitle line is
 * never cut off, including after the subtitle area shrinks.
 * Screenshots: logs/ui-loop/<UI_LOOP_CHECKPOINT>/cycle-<UI_LOOP_CYCLE>/<project>-<screen>.png.
 * Every test fails on browser console errors, page errors, failed requests and HTTP status ≥ 400.
 * TRYOUT_MOCK_API=1 answers the whole API in the browser (no server needed): health, cases, and a
 * scripted text session whose SSE bodies are built from literal events in the fixtures' order; its first
 * student turn also carries a `patient_body` event (CONTRACTS §2 0.3.5), so the pain marker is checked.
 * Without it the spec runs against a running server (it must run with ENGINE=fake, the default is real since D-CM46) and only checks reply shapes.
 * The diagnostic orders steps (T-LM3, #78) mock POST /api/sessions/:id/order in both modes, so the layout checks see
 * the same fixture text everywhere; "orders: real route" runs only against a real server and checks the server route
 * and the case data (#77, #79).
 */
import { fileURLToPath } from "node:url";
import { expect, test as base, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import type {
  BodyPoint,
  CaseSummary,
  CreateSessionRequest,
  HealthResponse,
  OrderRequest,
  QuestionTopic,
  TextTurnEvent,
  TextTurnRequest,
} from "@vip/shared";
import { FIXTURE_DIAGNOSTIC_RESULTS } from "@vip/shared/testing";

const CHECKPOINT = process.env.UI_LOOP_CHECKPOINT ?? "S1.3";
const CYCLE = process.env.UI_LOOP_CYCLE ?? "1";
const OUT_DIR = fileURLToPath(new URL(`../../../logs/ui-loop/${CHECKPOINT}/cycle-${CYCLE}/`, import.meta.url));
const MOCK_API = process.env.TRYOUT_MOCK_API === "1";

/** Public summaries of the three real cases (what GET /api/cases returns), for the mocked API only. */
const CASES: CaseSummary[] = [
  {
    caseId: "angina-stable-001",
    setting: "GP",
    doorNote: "Patient with chest discomfort. Take a focused history. 8 minutes.",
    review: "unreviewed",
    personas: [
      { personaId: "P-downplayer", name: "Frank Miller", age: 58, sex: "male", style: "stoic_minimiser" },
      { personaId: "P-worrier", name: "Linda Hoffmann", age: 61, sex: "female", style: "anxious" },
    ],
  },
  {
    caseId: "pneumonia-cap-001",
    setting: "ED",
    doorNote: "Older adult with fever and cough, brought in by family. Take a focused history. 8 minutes.",
    review: "unreviewed",
    personas: [
      { personaId: "P-chatty", name: "Margaret Klein", age: 71, sex: "female", style: "verbose" },
      { personaId: "P-withdrawn", name: "Walter Klein", age: 74, sex: "male", style: "withdrawn" },
    ],
  },
  {
    caseId: "t2dm-newonset-001",
    setting: "GP",
    doorNote: "Adult in their early 50s, tired for weeks. Take a focused history. 8 minutes.",
    review: "unreviewed",
    personas: [
      { personaId: "P-impatient", name: "Tom Berger", age: 52, sex: "male", style: "impatient" },
      { personaId: "P-distrustful", name: "Sabine Wolf", age: 54, sex: "female", style: "distrustful" },
    ],
  },
];

/** The student's lines of the text scenario (brief §7.1). */
const QUESTIONS = ["Hello, what brings you in?", "Do you smoke?", "How many cigarettes a day?"] as const;

/** One scripted patient reply of the mocked session: wording, emotion and what the tutor sees. */
interface MockReply {
  deltas: string[];
  emotion: "neutral" | "concerned";
  intensity: number;
  /** Fact released and heard this turn (tutor data only). */
  fact?: { id: `F-${string}`; stage: "vague" | "full"; topic: QuestionTopic };
  /** Body-figure list after this turn (a `patient_body` event, both modes); only facts heard in full. */
  body?: BodyPoint[];
}

const MOCK_OPENER: MockReply = {
  deltas: ["Morning. ", "Honestly, it's probably nothing. ", "My wife made me come."],
  emotion: "neutral",
  intensity: 0.2,
};

/** Mocked replies keyed by the student's text; anything else gets the closed-world negative. */
const MOCK_REPLIES: Record<string, MockReply> = {
  [QUESTIONS[0]]: {
    deltas: ["My chest ", "gets a bit tight ", "when I climb the stairs."],
    emotion: "neutral",
    intensity: 0.3,
    fact: { id: "F-chest-tightness", stage: "full", topic: "chief_complaint" },
    body: [{ region: "chest", felt: ["My chest gets a bit tight when I climb the stairs"] }],
  },
  [QUESTIONS[1]]: {
    deltas: ["Now ", "and then."],
    emotion: "concerned",
    intensity: 0.35,
    fact: { id: "F-smoking", stage: "vague", topic: "smoking" },
  },
  [QUESTIONS[2]]: {
    deltas: ["Twenty a day, ", "for thirty years."],
    emotion: "neutral",
    intensity: 0.4,
    fact: { id: "F-smoking", stage: "full", topic: "smoking" },
  },
};
const MOCK_NEGATIVE: MockReply = { deltas: ["Not that I've noticed."], emotion: "neutral", intensity: 0.2 };

/**
 * Collect everything that must fail a try-out run.
 * @param page The page to watch.
 * @returns Live list of problems.
 */
function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console error: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => {
    const reason = r.failure()?.errorText ?? "?";
    // Our own AbortController (StrictMode's first effect run in dev, unmounts) is not a failure.
    if (reason === "net::ERR_ABORTED") return;
    problems.push(`request failed: ${r.url()} (${reason})`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return problems;
}

const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems = watchProblems(page);
      await use(problems);
      expect(problems, "console errors / failed requests").toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * Answer the picker's API calls in the browser.
 * @param page The page.
 * @param health Health response to serve.
 * @returns Promise resolved once the routes are installed.
 */
async function mockApi(page: Page, health: HealthResponse): Promise<void> {
  await page.route("**/api/health", (route) => route.fulfill({ json: health }));
  await page.route("**/api/cases", (route) => route.fulfill({ json: CASES }));
}

/**
 * Encode events as a text/event-stream body, one `data:` line per event.
 * @param events The events.
 * @returns The body text.
 */
function sseBody(events: TextTurnEvent[]): string {
  return events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("");
}

/**
 * Events of one mocked turn in the fixtures' order: [session_started,] patient_emotion, deltas,
 * patient_done, [turn_debug only when the session was created with debug], [patient_body if the reply has one].
 * @param turn Turn number (0 = opener).
 * @param reply The scripted reply.
 * @param session Case, persona and debug flag of the session.
 * @returns The events.
 */
function mockTurnEvents(turn: number, reply: MockReply, session: CreateSessionRequest): TextTurnEvent[] {
  const persona = CASES.find((c) => c.caseId === session.caseId)?.personas.find((p) => p.personaId === session.personaId);
  const doorNote = CASES.find((c) => c.caseId === session.caseId)?.doorNote ?? "";
  const text = reply.deltas.join("");
  const events: TextTurnEvent[] = [];
  if (turn === 0) {
    events.push({
      type: "state",
      event: {
        type: "session_started",
        sessionId: "mock-session",
        caseId: session.caseId,
        personaId: session.personaId,
        personaName: persona?.name ?? "Patient",
        doorNote,
      },
    });
  }
  events.push({ type: "state", event: { type: "patient_emotion", turn, emotion: reply.emotion, intensity: reply.intensity, at: Date.now() } });
  for (const delta of reply.deltas) events.push({ type: "patient_delta", text: delta });
  events.push({ type: "patient_done", turn, text, emotion: reply.emotion });
  if (session.debug && turn > 0) {
    const fact = reply.fact;
    const affect = { anxiety: 0.3, irritation: 0.1, sadness: 0.1, pain: 0.2, embarrassment: 0, label: reply.emotion, intensity: reply.intensity };
    events.push({
      type: "state",
      event: {
        type: "turn_debug",
        debug: {
          turn,
          topics: fact ? [fact.topic] : [],
          acts: ["closed_question"],
          released: fact ? [{ id: fact.id, toStage: fact.stage, say: text, because: `addressed:${fact.topic}` }] : [],
          iceReleased: [],
          deflections: [],
        },
        commit: { revealed: fact ? [{ id: fact.id, stage: fact.stage }] : [], iceRevealed: [], unheard: [] },
        rapport: 0.4,
        affect,
        latency: { analyzeMs: 2, planMs: 1, firstAudioMs: 40 },
        snapshot: {
          sessionId: "mock-session",
          caseId: session.caseId,
          personaId: session.personaId,
          turn,
          rapport: 0.4,
          affect,
          ended: false,
          facts: fact ? { [fact.id]: { stage: fact.stage, spokenAtTurn: turn } } : {},
          ice: {},
        },
      },
    });
  }
  if (reply.body) events.push({ type: "state", event: { type: "patient_body", turn, points: reply.body } });
  return events;
}

/**
 * Answer the text-session calls in the browser: POST /api/sessions, …/turns (SSE) and …/end.
 * @param page The page.
 * @returns Promise resolved once the routes are installed.
 */
async function mockSession(page: Page): Promise<void> {
  let session: CreateSessionRequest | null = null;
  let turn = 0;
  await page.route("**/api/sessions", (route) => {
    session = route.request().postDataJSON() as CreateSessionRequest;
    turn = 0;
    return route.fulfill({ status: 201, json: { mode: "text", sessionId: "mock-session" } });
  });
  await page.route("**/api/sessions/*/turns", (route) => {
    const req = route.request().postDataJSON() as TextTurnRequest;
    if (!session) return route.fulfill({ status: 404, json: { error: "session_not_found" } });
    const reply = req.kind === "open" ? MOCK_OPENER : (MOCK_REPLIES[req.text] ?? MOCK_NEGATIVE);
    const body = sseBody(mockTurnEvents(req.kind === "open" ? 0 : ++turn, reply, session));
    return route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body });
  });
  await page.route("**/api/sessions/*/end", (route) => route.fulfill({ json: {} }));
}

/**
 * Answer diagnostic orders in the browser with the shared fixture results (T-LM3, #78).
 * @param page The page.
 * @returns Promise resolved once the route is installed.
 */
async function mockOrders(page: Page): Promise<void> {
  await page.route("**/api/sessions/*/order", (route) => {
    const { method } = route.request().postDataJSON() as OrderRequest;
    const result = FIXTURE_DIAGNOSTIC_RESULTS[method];
    if (!result) return route.fulfill({ status: 400, json: { error: "invalid_body" } });
    return route.fulfill({ json: { result } });
  });
}

/**
 * Save a viewport screenshot named after the project and screen.
 * @param page The page.
 * @param screen Screen name.
 * @returns Promise resolved once saved.
 */
async function shoot(page: Page, screen: string): Promise<void> {
  await page.screenshot({ path: `${OUT_DIR}${test.info().project.name}-${screen}.png`, animations: "disabled" });
}

/**
 * Fail if the page or one of the given containers overflows horizontally.
 * @param page The page.
 * @param selectors Containers that must not scroll sideways.
 * @returns Promise resolved after the check.
 */
async function expectNoHorizontalOverflow(page: Page, selectors: string[]): Promise<void> {
  const overflowing = await page.evaluate((sels) => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`page ${root.scrollWidth} > ${root.clientWidth}`);
    for (const sel of sels) {
      document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
        if (el.scrollWidth > el.clientWidth + 1) out.push(`${sel} ${el.scrollWidth} > ${el.clientWidth}`);
      });
    }
    return out;
  }, selectors);
  expect(overflowing).toEqual([]);
}

/**
 * Fail if an element is not fully inside another one (clipped).
 * @param inner The element.
 * @param outer Its container.
 * @returns Promise resolved after the check.
 */
async function expectInside(inner: Locator, outer: Locator): Promise<void> {
  const a = await inner.boundingBox();
  const b = await outer.boundingBox();
  expect(a && b, "both elements rendered").toBeTruthy();
  if (!a || !b) return;
  expect(a.x).toBeGreaterThanOrEqual(b.x - 1);
  expect(a.y).toBeGreaterThanOrEqual(b.y - 1);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 1);
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + b.height + 1);
}

/**
 * Fail if the newest transcript line is not fully visible inside the subtitle area (cut off at the
 * bottom or scrolled away).
 * @param page The page.
 * @returns Promise resolved after the check.
 */
async function expectNewestLineVisible(page: Page): Promise<void> {
  await expectInside(page.locator(".transcript .bubble-row").last(), page.locator(".transcript"));
}

/**
 * Fail if the subtitle area is not scrolled to its end: the bottom of the newest line must lie
 * inside the area (its top may scroll away when the line is taller than the area).
 * @param page The page.
 * @returns Promise resolved after the check.
 */
async function expectPinnedToEnd(page: Page): Promise<void> {
  const last = await page.locator(".transcript .bubble-row").last().boundingBox();
  const area = await page.locator(".transcript").boundingBox();
  expect(last && area, "both elements rendered").toBeTruthy();
  if (!last || !area) return;
  expect(last.y + last.height).toBeLessThanOrEqual(area.y + area.height + 1);
  expect(last.y + last.height).toBeGreaterThan(area.y + area.height - 40);
}

test.describe("picker", () => {
  test("student view", async ({ page }) => {
    if (MOCK_API) await mockApi(page, { ok: true, engine: "fake", voice: false, debugAllowed: false });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Choose a patient" })).toBeVisible();
    await expect(page.locator(".case-card")).toHaveCount(3);
    if (MOCK_API) await expect(page.getByRole("checkbox", { name: /tutor view/i })).toHaveCount(0);
    const text = (await page.locator("body").textContent()) ?? "";
    for (const c of CASES) {
      expect(text, "case id names the diagnosis").not.toContain(c.caseId);
      for (const p of c.personas) expect(text, "persona style is tutor-only").not.toContain(p.style);
    }
    await expect(page.getByRole("button", { name: /start interview/i })).toBeInViewport();
    await expectNoHorizontalOverflow(page, [".panel", ".picker__cases", ".case-card"]);
    await shoot(page, "picker-student");
  });

  test("tutor view", async ({ page, request }) => {
    if (MOCK_API) await mockApi(page, { ok: true, engine: "fake", voice: false, debugAllowed: true });
    else {
      const health = (await (await request.get("/api/health")).json()) as HealthResponse;
      expect(health.engine, "the try-out runs against the fake engine only").toBe("fake");
      test.skip(health.debugAllowed !== true, "server has ALLOW_DEBUG off");
    }
    await page.goto("/");
    await page.getByRole("checkbox", { name: /tutor view/i }).check({ force: true });
    await expect(page.getByText("stoic_minimiser")).toBeVisible();
    await expect(page.getByRole("button", { name: /start interview/i })).toBeInViewport();
    await expectNoHorizontalOverflow(page, [".panel", ".picker__cases", ".case-card"]);
    await shoot(page, "picker-tutor");
  });

  test("voice server: Voice preselected, pipeline select in tutor view", async ({ page }) => {
    test.skip(!MOCK_API, "needs the mocked health with voice: true");
    await mockApi(page, { ok: true, engine: "fake", voice: true, debugAllowed: true });
    await page.goto("/");
    await expect(page.getByRole("radio", { name: "Voice" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Voice pipeline" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /start interview/i })).toBeInViewport();
    await shoot(page, "picker-voice");
    await page.getByRole("checkbox", { name: /tutor view/i }).check({ force: true });
    await expect(page.getByRole("combobox", { name: "Voice pipeline" })).toBeVisible();
    await page.getByRole("radio", { name: "Text" }).check({ force: true });
    await expect(page.getByRole("combobox", { name: "Voice pipeline" })).toHaveCount(0);
    await page.getByRole("radio", { name: "Voice" }).check({ force: true });
    await expect(page.getByRole("button", { name: /start interview/i })).toBeInViewport();
    await expectNoHorizontalOverflow(page, [".panel", ".picker__cases", ".picker__foot"]);
    await shoot(page, "picker-voice-tutor");
  });
});

test.describe("look previews (dev only)", () => {
  /**
   * Checks shared by both encounter previews.
   * @param page The page.
   * @returns Promise resolved after the checks.
   */
  async function checkEncounter(page: Page): Promise<void> {
    const side = page.locator(".encounter__side");
    const interview = page.locator(".encounter__interview");
    await expect(interview).toBeVisible();
    const s = await side.boundingBox();
    const i = await interview.boundingBox();
    expect(s && i && i.width / s.width, "interview panel is dominant (~70 %)").toBeGreaterThan(1.8);
    await expect(page.locator(".patient-frame svg.face")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message to the patient" })).toBeInViewport();
    await expect(page.locator(".bubble--current")).toBeInViewport();
    await expectInside(page.locator(".encounter__composer"), interview);
    await expectInside(page.locator(".body-view"), side);
    await expectNoHorizontalOverflow(page, [".panel", ".transcript", ".encounter__transcript"]);
  }

  test("encounter", async ({ page }) => {
    await page.goto("/?preview=encounter");
    await checkEncounter(page);
    await expect(page.getByText("Findings appear here during the interview.")).toBeVisible();
    await shoot(page, "encounter");
  });

  test("encounter with pain point", async ({ page }) => {
    await page.goto("/?preview=encounter&pain=1");
    await checkEncounter(page);
    const callout = page.getByRole("note");
    await expect(callout).toHaveCount(1);
    await expect(callout).toContainText("Comes on with exertion");
    await expectInside(callout, page.locator(".body-view"));
    await shoot(page, "encounter-pain");
  });

  for (const state of ["joining", "listening", "thinking", "speaking"] as const) {
    test(`voice layout: ${state}`, async ({ page }) => {
      await page.goto(`/?preview=encounter&call=${state}`);
      const interview = page.locator(".encounter__interview");
      const bar = page.locator(".call-bar__row");
      const pill = page.getByRole("status");
      await expect(bar).toBeVisible();
      await expect(pill).toHaveAttribute("data-activity", state);
      await expect(pill).toContainText(/Patient is/);
      await expect(page.locator(".patient-frame svg.face")).toBeVisible();
      await expect(page.getByRole("button", { name: /^Mic/ })).toBeInViewport();
      await expect(page.getByRole("button", { name: "Use text instead" })).toBeInViewport();
      const input = page.getByRole("textbox", { name: "Message to the patient" });
      await expect(input).toHaveAttribute("placeholder", "Type instead…");
      await expect(input).toBeInViewport();
      // Order in the panel: frame, call bar, subtitles, composer.
      const frame = await page.locator(".patient-frame").boundingBox();
      const b = await bar.boundingBox();
      const t = await page.locator(".encounter__transcript").boundingBox();
      const c = await page.locator(".encounter__composer").boundingBox();
      expect(frame && b && t && c, "zones rendered").toBeTruthy();
      if (frame && b && t && c) {
        expect(b.y).toBeGreaterThanOrEqual(frame.y + frame.height);
        expect(t.y).toBeGreaterThanOrEqual(b.y + b.height);
        expect(c.y).toBeGreaterThanOrEqual(t.y + t.height);
        expect(c.height, "typed input is secondary: lower than the call bar").toBeLessThan(b.height);
      }
      if (state !== "joining") {
        await expect(page.locator(".bubble--current")).toBeInViewport();
        await expectNewestLineVisible(page);
      }
      await expectInside(page.locator(".encounter__composer"), interview);
      await expectInside(bar, interview);
      await expectNoHorizontalOverflow(page, [".panel", ".transcript", ".encounter__transcript", ".call-bar__row"]);
      await shoot(page, `voice-${state}`);
    });
  }

  test("voice layout: microphone blocked", async ({ page }) => {
    await page.goto("/?preview=encounter&call=listening&mic=blocked");
    await expect(page.getByText(/allow it in the browser and click the mic, or use text instead/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message to the patient" })).toBeInViewport();
    await expectNewestLineVisible(page);
    await expectNoHorizontalOverflow(page, [".panel", ".call-bar__row"]);
    await shoot(page, "voice-mic-blocked");
  });

  test("voice layout: a long newest subtitle stays fully visible, also after the area shrinks", async ({ page }) => {
    await page.goto("/?preview=encounter&call=speaking&mic=blocked&long=1");
    await expect(page.locator(".bubble--current")).toContainText("walked the dog");
    await expectNewestLineVisible(page);
    await shoot(page, "voice-long-line");
    // The window gets lower (e.g. a browser bar appears): the subtitles stay pinned to their end.
    const size = page.viewportSize();
    expect(size).toBeTruthy();
    if (size) await page.setViewportSize({ width: size.width, height: size.height - 80 });
    await expect(async () => expectPinnedToEnd(page)).toPass({ timeout: 2_000 });
  });

  for (const kind of ["join", "unavailable"] as const) {
    test(`voice error: ${kind}`, async ({ page }) => {
      await page.goto(`/?preview=error&voice=${kind}`);
      await expect(page.getByRole("alert")).toContainText(kind === "join" ? "The patient did not join." : "Voice is not available.");
      await expect(page.getByRole("button", { name: "Continue in text mode" })).toBeInViewport();
      await expect(page.getByRole("button", { name: /retry/i })).toBeInViewport();
      await expect(page.getByRole("button", { name: /back/i })).toBeInViewport();
      await expectNoHorizontalOverflow(page, [".panel"]);
      await shoot(page, `voice-error-${kind}`);
    });
  }

  for (const offer of ["available", "unavailable"] as const) {
    test(`picker mode choice: voice ${offer}`, async ({ page }) => {
      await page.goto(`/?preview=picker&voice=${offer}`);
      await expect(page.getByRole("heading", { name: "Choose a patient" })).toBeVisible();
      if (offer === "available") {
        await expect(page.getByRole("radio", { name: "Voice" })).toBeChecked();
        await expect(page.getByRole("radio", { name: "Text" })).not.toBeChecked();
      } else {
        await expect(page.getByRole("radio", { name: "Voice" })).toHaveCount(0);
        await expect(page.getByText(/Voice is not available/)).toBeVisible();
      }
      await expect(page.getByRole("button", { name: /start interview/i })).toBeInViewport();
      await expectNoHorizontalOverflow(page, [".panel", ".picker__cases", ".picker__foot"]);
      await shoot(page, `picker-voice-${offer}`);
    });
  }

  test("faces (S1.6)", async ({ page }) => {
    await page.goto("/?preview=faces");
    await expect(page.locator("svg.face")).toHaveCount(8 * 3 + 1);
    await page.screenshot({
      path: `${OUT_DIR}${test.info().project.name}-faces.png`,
      fullPage: true,
      animations: "disabled",
    });
    // Talking mouth mid-animation (animations stay on for this one).
    await page.locator('[data-face="speaking"]').screenshot({
      path: `${OUT_DIR}${test.info().project.name}-face-speaking.png`,
    });
    for (const [label, intensity] of [
      ["concerned", "1"],
      ["distressed", "0.6"],
    ] as const) {
      await page.goto(`/?preview=encounter&emotion=${label}&intensity=${intensity}&speaking=1`);
      await checkEncounter(page);
      await expect(page.locator(".patient-view")).toHaveAttribute("data-emotion", label);
      await expect(page.locator("svg.face")).toHaveClass(/is-speaking/);
      await shoot(page, `encounter-${label}`);
    }
  });

  test("end screen", async ({ page }) => {
    await page.goto("/?preview=end");
    await expect(page.getByRole("heading", { name: "Session ended" })).toBeVisible();
    await expect(page.getByRole("button", { name: /new session/i })).toBeInViewport();
    await expectNoHorizontalOverflow(page, [".panel", ".transcript"]);
    await shoot(page, "end");
  });
});

test.describe("text interview (S1.4)", () => {
  /**
   * Prepare the page: mocked API or a check that the real server runs the fake engine.
   * @param page The page.
   * @param request API request context (real server only).
   * @param tutor Whether the tutor view is wanted.
   * @returns Promise resolved once ready (the test is skipped if tutor view is unavailable).
   */
  async function prepare(
    page: Page,
    request: APIRequestContext,
    tutor: boolean,
  ): Promise<void> {
    if (MOCK_API) {
      await mockApi(page, { ok: true, engine: "fake", voice: false, debugAllowed: tutor });
      await mockSession(page);
      return;
    }
    const health = (await (await request.get("/api/health")).json()) as HealthResponse;
    expect(health.engine, "the try-out runs against the fake engine only").toBe("fake");
    if (tutor) test.skip(health.debugAllowed !== true, "server has ALLOW_DEBUG off");
  }

  /**
   * Type a question, send it and wait until the patient's answer is final and the turn closed.
   * @param page The page.
   * @param text The question.
   * @param patientLines Number of final patient lines expected afterwards.
   * @returns Promise resolved once the turn is done.
   */
  async function ask(page: Page, text: string, patientLines: number): Promise<void> {
    const input = page.getByRole("textbox", { name: "Message to the patient" });
    const send = page.getByRole("button", { name: "Send" });
    await input.fill(text);
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.locator(".bubble--student").last()).toHaveText(new RegExp(escapeRegExp(text)));
    await expect(page.locator('.bubble--patient[data-final="true"]')).toHaveCount(patientLines);
    // The turn is closed once a typed message could be sent again.
    await input.fill("…");
    await expect(send).toBeEnabled();
    await input.fill("");
  }

  /**
   * Checks of every encounter screenshot: layout and no horizontal overflow.
   * @param page The page.
   * @returns Promise resolved after the checks.
   */
  async function checkEncounterLayout(page: Page): Promise<void> {
    await expect(page.locator(".patient-frame svg.face")).toBeVisible();
    await expect(page.getByRole("button", { name: "End Session" })).toBeInViewport();
    await expect(page.getByRole("textbox", { name: "Message to the patient" })).toBeInViewport();
    await expect(page.locator(".bubble--current")).toBeInViewport();
    await expect(page.locator(".door-note")).toBeVisible();
    await expectInside(page.locator(".encounter__composer"), page.locator(".encounter__interview"));
    await expectNoHorizontalOverflow(page, [".panel", ".transcript", ".encounter__transcript", ".tutor-block"]);
  }

  /**
   * Student mode must not show tutor data anywhere on the page.
   * @param page The page.
   * @returns Promise resolved after the checks.
   */
  async function expectNoTutorData(page: Page): Promise<void> {
    await expect(page.locator("pre")).toHaveCount(0);
    await expect(page.getByText("Revealed so far")).toHaveCount(0);
    const text = (await page.locator("body").textContent()) ?? "";
    expect(text, "no fact ids").not.toMatch(/\bF-[A-Za-z]/);
    expect(text, "no release reasons").not.toContain("because");
    for (const c of CASES) {
      expect(text, "case id names the diagnosis").not.toContain(c.caseId);
      for (const p of c.personas) expect(text, "persona style is tutor-only").not.toContain(p.style);
    }
  }

  /**
   * Picker → Start; logs the time until the first patient text appears.
   * @param page The page.
   * @param tutor Switch the tutor view on first.
   * @returns Promise resolved once the opener is final.
   */
  async function startInterview(page: Page, tutor: boolean): Promise<void> {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Choose a patient" })).toBeVisible();
    if (tutor) await page.getByRole("checkbox", { name: /tutor view/i }).check({ force: true });
    await page.getByRole("radio", { name: /Frank Miller/ }).check({ force: true });
    // The text scenario chooses Text explicitly once the picker offers a mode choice.
    const textMode = page.getByRole("radio", { name: "Text", exact: true });
    if ((await textMode.count()) > 0) await textMode.check({ force: true });
    const t0 = Date.now();
    await page.getByRole("button", { name: /start interview/i }).click();
    await expect(page.locator(".bubble--patient").first()).toBeVisible();
    const ms = Date.now() - t0;
    const label = `${test.info().project.name} ${tutor ? "tutor" : "student"}`;
    console.log(`[tryout] ${label}: Start → first patient text ${ms} ms`);
    test.info().annotations.push({ type: "start-to-first-patient-text-ms", description: String(ms) });
    await expect(page.locator('.bubble--patient[data-final="true"]')).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Patient Interview" })).toBeVisible();
  }

  /**
   * End the interview, check the end screen and go back to the picker.
   * @param page The page.
   * @param prefix Screenshot name prefix.
   * @returns Promise resolved on the picker.
   */
  async function endInterview(page: Page, prefix: string): Promise<void> {
    await page.getByRole("button", { name: "End Session" }).click();
    await expect(page.getByRole("heading", { name: "Session ended" })).toBeVisible();
    const transcript = page.getByRole("list", { name: "Conversation" });
    for (const q of QUESTIONS) await expect(transcript).toContainText(q);
    await expect(page.getByRole("button", { name: /new session/i })).toBeInViewport();
    await expectNoHorizontalOverflow(page, [".panel", ".transcript"]);
    await shoot(page, `${prefix}-4-end`);
    await page.getByRole("button", { name: /new session/i }).click();
    await expect(page.getByRole("heading", { name: "Choose a patient" })).toBeVisible();
  }

  test("student view", async ({ page, request }) => {
    await prepare(page, request, false);
    await startInterview(page, false);
    if (MOCK_API) await expect(page.locator(".bubble--patient").first()).toHaveText(/My wife made me come\./);
    await checkEncounterLayout(page);
    await expectNoTutorData(page);
    // Text mode: no call bar, the composer is the primary input.
    await expect(page.locator(".call-bar")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Message to the patient" })).toHaveAttribute(
      "placeholder",
      "Type your question …",
    );
    await shoot(page, "text-student-1-opener");

    await ask(page, QUESTIONS[0], 2);
    if (MOCK_API) {
      await expect(page.locator('[data-point-marker="chest"]')).toBeVisible();
      await expect(page.getByRole("note")).toContainText("My chest gets a bit tight when I climb the stairs");
      await expectInside(page.getByRole("note"), page.locator(".body-view"));
    }
    await expectNoTutorData(page);
    await shoot(page, "text-student-1b-body");
    await ask(page, QUESTIONS[1], 3);
    if (MOCK_API) await expect(page.locator(".bubble--patient").last()).toHaveText(/Now and then\./);
    await checkEncounterLayout(page);
    await expectNoTutorData(page);
    await shoot(page, "text-student-2-smoke");

    await ask(page, QUESTIONS[2], 4);
    await checkEncounterLayout(page);
    await expectNoTutorData(page);
    await shoot(page, "text-student-3-followup");

    await endInterview(page, "text-student");
  });

  /**
   * Fail unless the top of a result card shows inside the side panel (the panel scrolls, the card may be taller).
   * @param page The page.
   * @param card The result card.
   * @returns Promise resolved after the check.
   */
  async function expectCardTopShown(page: Page, card: Locator): Promise<void> {
    const c = await card.boundingBox();
    const s = await page.locator(".encounter__side").boundingBox();
    expect(c && s, "card and side panel rendered").toBeTruthy();
    if (!c || !s) return;
    expect(c.y, "card top below the panel top").toBeGreaterThanOrEqual(s.y - 1);
    expect(c.y + 40, "card title inside the panel").toBeLessThanOrEqual(s.y + s.height);
  }

  /**
   * Height of an element in px.
   * @param page The page.
   * @param selector CSS selector.
   * @returns The height.
   */
  async function heightOf(page: Page, selector: string): Promise<number> {
    return (await page.locator(selector).boundingBox())?.height ?? 0;
  }

  test("orders (T-LM3)", async ({ page, request }) => {
    await prepare(page, request, false);
    await mockOrders(page);
    await startInterview(page, false);
    const orders = page.getByRole("region", { name: "Diagnostics" });
    const result = (name: string) => orders.getByRole("region", { name: `${name} result` });

    // a) Before any order: four enabled buttons, no result, everything fits without scrolling.
    for (const name of ["Order X-ray", "Order MRI", "Order blood count", "Order ECG"]) {
      await expect(orders.getByRole("button", { name })).toBeEnabled();
    }
    await expect(orders.locator(".orders__result")).toHaveCount(0);
    await checkEncounterLayout(page);
    await expectInside(orders, page.locator(".encounter__side"));
    const figure = await heightOf(page, ".body-view");
    expect(figure, "body figure has room").toBeGreaterThanOrEqual(200);
    await shoot(page, "orders-a-before");

    // b) Blood count: a plain four-column table, nothing marks a value.
    await orders.getByRole("button", { name: "Order blood count" }).click();
    const labs = result("Fixture panel");
    const table = labs.getByRole("table");
    await expect(table).toBeVisible();
    await expect(table.getByRole("columnheader")).toHaveText(["Name", "Value", "Unit", "Reference"]);
    await expect(table.getByRole("row")).toHaveCount(1 + FIXTURE_DIAGNOSTIC_RESULTS.labs.labs!.length);
    await expect(table.locator("tbody [class], tbody [style], tbody strong, tbody svg")).toHaveCount(0);
    await expect(labs).not.toContainText(/abnormal/i);
    await expectNoHorizontalOverflow(page, [".panel", ".orders", ".orders__result"]);
    await expectCardTopShown(page, labs);
    // The figure keeps its size when results arrive.
    expect(await heightOf(page, ".body-view")).toBeCloseTo(figure, 0);
    await shoot(page, "orders-b-labs");

    // c) X-ray: findings, impression and the image placeholder.
    const xrayReport = FIXTURE_DIAGNOSTIC_RESULTS.xray.report!;
    await orders.getByRole("button", { name: "Order X-ray" }).click();
    const xray = result("X-ray");
    await expect(xray).toContainText(xrayReport.findings);
    await expect(xray).toContainText(xrayReport.impression!);
    await expect(xray).toContainText("Image not available in this case.");
    await expectCardTopShown(page, xray);
    await shoot(page, "orders-c-xray");

    // d) MRI: the case defines none.
    await orders.getByRole("button", { name: "Order MRI" }).click();
    await expect(result("MRI")).toContainText("Not available in this case.");
    await expectCardTopShown(page, result("MRI"));
    await shoot(page, "orders-d-mri");

    // e) ECG: findings only.
    await orders.getByRole("button", { name: "Order ECG" }).click();
    await expect(result("ECG")).toContainText(FIXTURE_DIAGNOSTIC_RESULTS.ecg.report!.findings);
    await expectCardTopShown(page, result("ECG"));
    await shoot(page, "orders-e-ecg");

    // f) All four stay after one more question; the side panel scrolls, the page does not, the figure kept its size.
    await ask(page, QUESTIONS[0], 2);
    await expect(orders.locator(".orders__result")).toHaveCount(4);
    await checkEncounterLayout(page);
    await expectNoTutorData(page);
    await expectNoHorizontalOverflow(page, [".panel", ".orders", ".orders__result"]);
    expect(await heightOf(page, ".body-view")).toBeCloseTo(figure, 0);
    await page.locator(".encounter__side").evaluate((el) => (el.scrollTop = 0));
    await expect(page.getByRole("heading", { name: "Patient information" })).toBeInViewport();
    await shoot(page, "orders-f-all");
  });

  test("orders: real route and case data (T-LM3)", async ({ page, request }) => {
    test.skip(MOCK_API, "needs the real server route (#77) and the case data (#79)");
    await prepare(page, request, false);
    await startInterview(page, false);
    const orders = page.getByRole("region", { name: "Diagnostics" });
    for (const name of ["Order blood count", "Order X-ray", "Order MRI", "Order ECG"]) {
      await orders.getByRole("button", { name }).click();
    }
    await expect(orders.locator(".orders__result")).toHaveCount(4);
    await expect(orders.getByRole("button", { name: "Ordered diagnostics (4)" })).toBeVisible();
    // Every demo case defines all four results (D-CM45): real text, never the fixture and never "not available".
    await expect(orders).not.toContainText("Fixture");
    await expect(orders).not.toContainText("Not available in this case.");
    const labs = orders.locator('.orders__result[data-method="labs"]');
    await expect(labs.getByRole("columnheader", { includeHidden: true })).toHaveText(["Name", "Value", "Unit", "Reference"]);
    expect(await labs.locator("tbody tr").count()).toBeGreaterThanOrEqual(3);
    for (const method of ["xray", "mri", "ecg"]) {
      await expect(orders.locator(`.orders__result[data-method="${method}"] dd`).first()).toHaveText(/\S{3,}/);
    }
    await expectNoTutorData(page);
    await shoot(page, "orders-real-all");
  });

  test("orders in the tutor view (T-LM3)", async ({ page, request }) => {
    await prepare(page, request, true);
    await mockOrders(page);
    await startInterview(page, true);
    const orders = page.getByRole("region", { name: "Diagnostics" });
    for (const name of ["Order X-ray", "Order MRI", "Order blood count", "Order ECG"]) {
      await orders.getByRole("button", { name }).click();
    }
    await expect(orders.locator(".orders__result")).toHaveCount(4);
    // The tutor block is never squeezed by the orders: it shows its content up to its own cap (and at least 180 px
    // of it when it has that much); the side panel scrolls instead.
    const tutor = await page.locator(".tutor-block").evaluate((el) => ({ shown: el.clientHeight, content: el.scrollHeight }));
    expect(tutor.shown).toBeGreaterThanOrEqual(Math.min(tutor.content, 180) - 1);
    await checkEncounterLayout(page);
    await expectNoHorizontalOverflow(page, [".panel", ".orders", ".orders__result", ".tutor-block"]);
    await shoot(page, "orders-tutor-all");
    await page.locator(".tutor-block").scrollIntoViewIfNeeded();
    await expect(page.getByRole("region", { name: /revealed so far/i })).toBeInViewport();
    await shoot(page, "orders-tutor-all-scrolled");
  });

  test("tutor view", async ({ page, request }) => {
    await prepare(page, request, true);
    await startInterview(page, true);
    await expect(page.getByRole("region", { name: /revealed so far/i })).toBeVisible();
    await ask(page, QUESTIONS[0], 2);
    await ask(page, QUESTIONS[1], 3);
    await ask(page, QUESTIONS[2], 4);
    const revealed = page.getByRole("region", { name: /revealed so far/i });
    await expect(revealed.locator(".revealed__item").first()).toBeVisible();
    if (MOCK_API) {
      await expect(revealed.locator(".revealed__item")).toHaveCount(2);
      await expect(revealed).toContainText("Twenty a day, for thirty years.");
    }
    await checkEncounterLayout(page);
    await shoot(page, "text-tutor-3-revealed");

    await page.getByText(/raw turn data/i).click();
    const pre = page.locator("pre").first();
    await expect(pre).toBeVisible();
    await expect(pre).toContainText('"turn_debug"');
    await expect(page.locator(".tutor-block")).toContainText(/F-[a-z]/);
    await expectNoHorizontalOverflow(page, [".panel", ".tutor-block", ".debug-panel__json"]);
    await shoot(page, "text-tutor-3b-raw-json");

    await endInterview(page, "text-tutor");
  });
});

/**
 * Escape text for use in a RegExp.
 * @param text Literal text.
 * @returns The escaped pattern.
 */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
