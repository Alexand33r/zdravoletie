import { expect, firstClientPath, test } from "./fixtures";

test("the scenario sheet opens, takes the focus, closes on Escape and hands the focus back @phone", async ({ page }) => {
  await page.goto(await firstClientPath(page));
  const trigger = page.getByRole("button", { name: "Try a scenario" });
  const sheet = page.getByRole("dialog", { name: "Change these inputs" });
  await expect(sheet).toBeHidden();

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((dialog) => dialog.matches(":modal") && dialog.contains(document.activeElement))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
});

test("the scenario sheet releases the page when the reader leaves with it open", async ({ page }) => {
  await page.goto("/en/report");
  await page.getByRole("main").getByRole("listitem").first().getByRole("link").click();
  await page.getByRole("button", { name: "Try a scenario" }).click();
  await expect(page.getByRole("dialog", { name: "Change these inputs" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");

  // Back is a route change inside the app: the report unmounts with its sheet still open.
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Pick a client" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
});

test("a link to something inside a closed section opens it and scrolls there", async ({ page }) => {
  const path = await firstClientPath(page);

  // The heading sits in the summary, so nothing but the page's own script opens this one.
  await page.goto(`${path}#inputs-title`);
  const table = page.getByRole("table", { name: "Model inputs with their values and contributions" });
  await expect(table).toBeVisible();
  await expect(page.locator("#inputs-title")).toBeInViewport();

  // A target in the body of a closed section.
  await page.goto("/en");
  await page.goto(`${path}#body-title`);
  const bodyMap = page.getByRole("heading", { name: "Where it was measured" });
  await expect(bodyMap).toBeVisible();
  await expect(bodyMap).toBeInViewport();

  // The same when only the hash changes on a page that is already open.
  await page.goto(path);
  await expect(table).toBeHidden();
  await page.evaluate(() => {
    window.location.hash = "inputs-title";
  });
  await expect(table).toBeVisible();
});

test("a link to a limit that is not on the page yet opens the list and scrolls to it", async ({ page }) => {
  await page.goto("/en/about#limit-sample");
  const sample = page.getByRole("heading", { name: "158 scans from one centre." });
  await expect(sample).toBeVisible();
  await expect(sample).toBeInViewport();

  await page.goto("/en");
  await page.goto("/en/about#all-limits-title");
  await expect(sample).toBeVisible();
  await expect(page.locator("#all-limits-title")).toBeInViewport();

  await page.goto("/en");
  await page.goto("/en/method#sig-title");
  const pairs = page.getByRole("heading", { name: "No pair of models differs" });
  await expect(pairs).toBeVisible();
  await expect(pairs).toBeInViewport();
});

for (const width of [800, 1100]) {
  test(`the figures beside the dial keep their width at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(await firstClientPath(page));
    const figures = page.getByRole("region", { name: /by Anovator's scoring/ }).locator("dl");
    await expect(figures).toBeVisible();

    const box = await figures.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(256);
    const widths = await figures.locator("> div").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().width));
    expect(widths).toHaveLength(4);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(112);
    // No label is squeezed into a column of single words: two lines at most, as the longest label wraps once.
    const lines = await figures
      .locator("dt")
      .evaluateAll((labels) =>
        labels.map((label) => Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight))),
      );
    expect(Math.max(...lines)).toBeLessThanOrEqual(2);
  });
}
