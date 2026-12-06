import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

test("colouring, selecting and clearing", async ({ page }) => {
  await page.goto("/en/population");
  const summary = page.getByRole("region", { name: "All scans shown" });
  await expect(summary).toContainText("158");

  // Nothing colours the points until the reader picks an input.
  await expect(page.getByLabel("Colour by")).toHaveValue("");
  await expect(page.getByText("158 scans shown")).toBeVisible();
  await page.getByLabel("Colour by").selectOption("wc");
  await expect(page.locator('[data-legend="continuous"]')).toContainText("Waist-to-hip ratio");
  await expect(page).toHaveURL(/color=wc/);

  const tools = page.getByRole("button", { name: "Selection tools" });
  await expect(tools).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: "Zoom to selection" })).toBeHidden();
  await tools.click();
  await expect(tools).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: "Zoom to selection" })).toBeDisabled();

  // Drag a rectangle over the upper part of the plot.
  const plot = page.getByRole("group", { name: "Age against estimated age gap" });
  const box = await plot.boundingBox();
  if (!box) {
    throw new Error("scatter not laid out");
  }
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.08);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.45, { steps: 8 });
  await page.mouse.up();

  const selected = page.getByRole("region", { name: "Selected scans" });
  await expect(selected).toBeVisible();
  await expect(selected).not.toContainText("158");

  await page.getByRole("button", { name: "Zoom to selection" }).click();
  await expect(page.getByRole("button", { name: "Reset zoom" })).toBeEnabled();
  await page.getByRole("button", { name: "Reset zoom" }).click();

  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByRole("region", { name: "All scans shown" })).toContainText("158");
});

test("the importance list recolours the chart and the table view lists the scans", async ({ page }) => {
  await page.goto("/en/population");
  await page.getByRole("region", { name: "Inputs the model leans on most" }).locator("summary").click();
  await page.getByRole("button", { name: "Colour the chart by Visceral fat level" }).click();
  await expect(page.getByLabel("Colour by")).toHaveValue("inFat");

  await page.getByText("158 scans as a table").click();
  await expect(page.getByRole("table").last().locator("tbody tr")).toHaveCount(158);
});

test("a selection brings its tools with it, and the distribution opens on request", async ({ page }) => {
  await page.goto("/en/population");
  const clear = page.getByRole("button", { name: "Clear selection" });
  await expect(clear).toBeHidden();

  const distribution = page.getByRole("region", { name: "Distribution of the estimated gap" });
  const histogram = distribution.getByRole("group", { name: "Distribution of the estimated gap" });
  await expect(histogram).toBeHidden();
  await distribution.locator("summary").click();
  await expect(histogram).toBeVisible();

  const plot = page.getByRole("group", { name: "Age against estimated age gap" });
  // Opening the distribution scrolled the page; the pointer works in viewport coordinates.
  await plot.scrollIntoViewIfNeeded();
  const box = await plot.boundingBox();
  if (!box) {
    throw new Error("scatter not laid out");
  }
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.08);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.45, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByRole("region", { name: "Selected scans" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Selection tools" })).toHaveAttribute("aria-expanded", "true");
  await clear.click();
  await expect(page.getByRole("region", { name: "All scans shown" })).toContainText("158");
});

/** The scatter's dots, in the order they are drawn. */
function dots(page: Page) {
  return page.getByRole("group", { name: "Age against estimated age gap" }).locator("circle[opacity]");
}

const fillsOf = (page: Page) => dots(page).evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).fill));

// The ramp's two ends, as the browser reports them.
const LOWEST = "rgb(180, 143, 20)";
const HIGHEST = "rgb(38, 7, 92)";

test("a measure is coloured continuously, between marked clamp bounds", async ({ page }) => {
  await page.goto("/en/population");
  await expect(dots(page)).toHaveCount(158);
  expect(new Set(await fillsOf(page)).size).toBe(1);

  await page.getByLabel("Colour by").selectOption("r20RightArm");
  const legend = page.locator('[data-legend="continuous"]');
  await expect(legend).toContainText("Right arm impedance, 20 kHz (Ω)");
  await expect(legend.locator("[data-gradient]")).toHaveCSS("background-image", /linear-gradient/);
  await expect(legend).toContainText(/≤ \d+/);
  await expect(legend).toContainText(/≥ \d+/);
  await expect(legend).toContainText(/\d+ or less/);
  // Every demo scan has this input, so there is no key for scans without it.
  await expect(legend.locator("[data-missing]")).toHaveCount(0);

  // Many shades, not a handful of bins; the clamped ends take the end colours, the highest drawn last.
  await expect.poll(async () => new Set(await fillsOf(page)).size).toBeGreaterThan(30);
  // Polled, since the fills are still fading in when the legend first shows.
  await expect
    .poll(async () => {
      const fills = await fillsOf(page);
      return [fills[0], fills.at(-1)];
    })
    .toEqual([LOWEST, HIGHEST]);
});

test("an input with few values gets one colour and one legend entry each, drawn from low to high", async ({ page }) => {
  await page.goto("/en/population?color=bodyShapeRisk");
  const legend = page.locator('[data-legend="discrete"]');
  const entries = legend.getByRole("listitem");
  await expect(entries).toHaveText(["0", "1", "2", "3", "4", "5"]);
  const swatches = await entries
    .locator("span[aria-hidden]")
    .evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).backgroundColor));
  expect(new Set(swatches).size).toBe(6);

  // Every dot settles on its class's colour, and the classes are drawn in order. Polled: the fills fade in.
  await expect
    .poll(async () => {
      const ranks = (await fillsOf(page)).map((fill) => swatches.indexOf(fill));
      return !ranks.includes(-1) && ranks.every((rank, index) => index === 0 || ranks[index - 1]! <= rank) && ranks.at(-1) === 5;
    })
    .toBe(true);

  // The tooltip names the same input and value.
  await dots(page).last().hover({ force: true });
  await expect(page.getByText("Body shape risk: 5")).toBeVisible();

  // Choosing nothing puts every dot back to the one series colour.
  await page.getByLabel("Colour by").selectOption("");
  await expect(legend).toBeHidden();
  await expect.poll(async () => new Set(await fillsOf(page)).size).toBe(1);
});

test("a number that stands for no measurement is named, and the missing key shows only when needed", async ({ page }) => {
  await page.goto("/en/population?color=bloodOxygen");
  const legend = page.locator('[data-legend="discrete"]');
  await expect(legend.getByRole("listitem").first()).toHaveText("0 (scanner: not measured)");
  await expect(legend.locator("[data-missing]")).toHaveText("not measured");
  await page
    .getByRole("region", { name: /as a table/ })
    .locator("summary")
    .click();
  await expect(page.getByRole("cell", { name: "0 (scanner: not measured)" }).first()).toBeVisible();

  await page.getByLabel("Colour by").selectOption("sportLevel");
  await expect(legend.getByRole("listitem").first()).toHaveText("−1 (scanner: not computed)");
  await expect(legend.locator("[data-missing]")).toHaveCount(0);
});

test("the Bulgarian legend of a sentinel input wraps inside a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/bg/population?color=bloodOxygen");
  const legend = page.locator('[data-legend="discrete"]');
  await expect(legend.getByRole("listitem").first()).toHaveText("0 (скенер: не е измерено)");
  await expect(legend.locator("[data-missing]")).toHaveText("не е измерено");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // Every entry stays on one line of its own height and inside the screen.
  for (const entry of await legend.getByRole("listitem").all()) {
    const box = (await entry.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }

  await page.getByLabel("Оцветяване по").selectOption("sportLevel");
  await expect(legend.getByRole("listitem").first()).toHaveText("−1 (скенер: не е изчислено)");
});

test("changing the input never passes through the uncoloured state", async ({ page }) => {
  await page.goto("/en/population?color=bone");
  await expect.poll(async () => new Set(await fillsOf(page)).size).toBeGreaterThan(30);
  // Hold the next column back, so the in-between is there to be looked at.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/population/features/wc", async (route) => {
    await held;
    await route.continue();
  });
  await page.getByLabel("Colour by").selectOption("wc");
  await expect(page.locator("[data-legend]")).toContainText("Bone");
  expect(new Set(await fillsOf(page)).size).toBeGreaterThan(30);
  release();
  await expect(page.locator("[data-legend]")).toContainText("Waist-to-hip ratio");
});

test("the colour change is animated, except under reduced motion", async ({ page }) => {
  await page.goto("/en/population");
  const duration = () =>
    dots(page)
      .first()
      .evaluate((node) => parseFloat(getComputedStyle(node).transitionDuration));
  await expect(dots(page).first()).toHaveCSS("transition-property", /fill/);
  expect(await duration()).toBeCloseTo(0.4, 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await duration()).toBeLessThan(0.001);
});

for (const [locale, label] of [
  ["en", "or more"],
  ["bg", "или повече"],
] as const) {
  test(`the legend fits a phone, ${locale} @phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const input of ["r20RightArm", "bodyShape"]) {
      await page.goto(`/${locale}/population?color=${input}`);
      const legend = page.locator("[data-legend]");
      await expect(legend).toBeVisible();
      if (input === "r20RightArm") {
        await expect(legend).toContainText(label);
      } else {
        await expect(legend.getByRole("listitem")).toHaveCount(8);
      }
      const outside = await legend.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return [...node.querySelectorAll("span:not(.sr-only), li")].filter((child) => {
          const rect = child.getBoundingClientRect();
          return rect.width > 1 && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5);
        }).length;
      });
      expect(outside, input).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}
