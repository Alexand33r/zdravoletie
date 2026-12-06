import { DISCLAIMER, expect, expectNoAccessibilityViolations, firstClientPath, test } from "./fixtures";

const PAGES = [
  { path: "/en", heading: "Inside a body scanner's age score" },
  { path: "/en/report", heading: "Pick a client" },
  { path: "/en/scan", heading: "Score a scan that is not on record" },
  { path: "/en/population", heading: "Every scan at once" },
  { path: "/en/method", heading: "What the evidence supports" },
  { path: "/en/about", heading: "How a scan becomes an age" },
];

for (const { path, heading } of PAGES) {
  test(`${path} renders, keeps the framing visible and passes accessibility rules @phone`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("contentinfo")).toContainText(DISCLAIMER);
    await expect(page.getByRole("contentinfo")).toContainText("RandomForestRegressor");
    await expectNoAccessibilityViolations(page);
  });
}

test("the report page renders and passes accessibility rules @phone", async ({ page }) => {
  await page.goto(await firstClientPath(page, 3));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Client");
  await expect(page.getByText("Synthetic demo client")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toContainText(DISCLAIMER);
  await expectNoAccessibilityViolations(page);
});

test("the landing page links its five strongest inputs to the population view", async ({ page }) => {
  await page.goto("/en");
  const region = page.getByRole("region", { name: "The five inputs that move the score most" });
  await region.locator("summary").first().click();
  // The five inputs; the list of all of them below is still closed, so its link does not count.
  const links = region.getByRole("link");
  await expect(links).toHaveCount(5);
  await expect(links.first()).toContainText("Waist-to-hip ratio");
  await links.first().click();
  await expect(page).toHaveURL(/\/en\/population\?color=wc$/);
  await expect(page.locator('[data-legend="continuous"]')).toContainText("Waist-to-hip ratio");
});

test("every icon the page links to answers with an image", async ({ page, request }) => {
  await page.goto("/en");
  await expect(page.locator('link[rel="icon"]').first()).toBeAttached();
  const hrefs = await page.locator('link[rel*="icon"]').evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
  for (const href of hrefs) {
    const response = await request.get(href);
    expect(response.status(), href).toBe(200);
    expect(response.headers()["content-type"], href).toMatch(/^image\//);
  }
});

test("the helix canvas loads on a wide screen and stays out under reduced motion", async ({ page, browser }) => {
  await page.goto("/en");
  await expect(page.locator("main canvas")).toHaveCount(1, { timeout: 15_000 });

  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const still = await context.newPage();
  await still.goto("/en");
  await expect(still.getByRole("heading", { level: 1 })).toBeVisible();
  // A fixed window on purpose: it asserts that no canvas appears.
  await still.waitForTimeout(3500);
  await expect(still.locator("main canvas")).toHaveCount(0);
  await context.close();
});

test("the language switch keeps the path and Bulgarian is complete @phone", async ({ page }) => {
  await page.goto("/en/method");
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "БГ" }).click();
  await expect(page).toHaveURL(/\/bg\/method$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Какво показват резултатите");
  await expect(page.locator("html")).toHaveAttribute("lang", "bg");
});

test.describe("missing pages", () => {
  // Chromium logs the 404 document itself as a console error. That one is the point of the test.
  test.use({ allowedConsoleErrors: [/status of 404/] });

  test("the bare root redirects to a locale and unknown paths return 404", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/(en|bg)$/);
    const response = await page.goto("/en/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Nothing at this address" })).toBeVisible();
  });

  test("an unknown client id is a 404", async ({ page }) => {
    const response = await page.goto("/en/report/c_000000000000");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "Nothing at this address" })).toBeVisible();
  });
});
