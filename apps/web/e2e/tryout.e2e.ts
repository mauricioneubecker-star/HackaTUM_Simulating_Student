/**
 * UI loop try-out (docs/build/T-CM5-frontend.md §7.1), checkpoint S1.3: picker (student and tutor
 * view) and the dev-only look previews (encounter, encounter with a pain point, end screen).
 * Screenshots: logs/ui-loop/<UI_LOOP_CHECKPOINT>/cycle-<UI_LOOP_CYCLE>/<project>-<screen>.png.
 * Every test fails on browser console errors, page errors, failed requests and HTTP status ≥ 400.
 * TRYOUT_MOCK_API=1 answers /api/health and /api/cases in the browser (no server needed).
 */
import { fileURLToPath } from "node:url";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import type { CaseSummary, HealthResponse } from "@vip/shared";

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

  test("end screen", async ({ page }) => {
    await page.goto("/?preview=end");
    await expect(page.getByRole("heading", { name: "Session ended" })).toBeVisible();
    await expect(page.getByRole("button", { name: /new session/i })).toBeInViewport();
    await expectNoHorizontalOverflow(page, [".panel", ".transcript"]);
    await shoot(page, "end");
  });
});
