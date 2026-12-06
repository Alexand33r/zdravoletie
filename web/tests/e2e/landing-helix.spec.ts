import type { Locator, Page, Response } from "@playwright/test";

import { expect, expectNoAccessibilityViolations, test } from "./fixtures";

const INPUTS = 88;
/** A property name three.js sets on its renderer. Minifiers keep property names, so it marks the three.js chunk. */
const THREE_MARKER = "isWebGLRenderer";

/** Scripts the page fetched, kept so their bodies can be searched. */
function recordScripts(page: Page): Response[] {
  const scripts: Response[] = [];
  page.on("response", (response) => {
    if (response.request().resourceType() === "script") {
      scripts.push(response);
    }
  });
  return scripts;
}

async function loadsThree(scripts: Response[]): Promise<boolean> {
  for (const script of scripts) {
    if ((await script.text().catch(() => "")).includes(THREE_MARKER)) {
      return true;
    }
  }
  return false;
}

test("the list of all inputs is reachable and opens with the keyboard alone", async ({ page }) => {
  await page.goto("/en");
  const focusedText = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");

  // Tab to the section's own summary and open it, then on to the list's summary and open that.
  for (const [label, presses] of [
    ["The five inputs that move the score most", 80],
    ["View as a list", 20],
  ] as const) {
    let reached = false;
    for (let press = 0; press < presses && !reached; press += 1) {
      await page.keyboard.press("Tab");
      reached = (await focusedText()).includes(label);
    }
    expect(reached, `Tab reaches "${label}"`).toBe(true);
    await page.keyboard.press("Enter");
  }

  const items = page.locator("#all-inputs").getByRole("list").getByRole("listitem");
  await expect(items).toHaveCount(INPUTS);
  await expect(items.first()).toBeVisible();
  await expect(items.first()).toContainText("Waist-to-hip ratio");
  // The demo client's contribution sits beside each input, named for a screen reader.
  await expect(items.first()).toContainText(/contribution for client \d{3}, years:/);
  await expectNoAccessibilityViolations(page);
});

test("under reduced motion there is no canvas and the list still works", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/en#all-inputs");
  // A link to the list opens both expanders around it.
  const items = page.locator("#all-inputs").getByRole("list").getByRole("listitem");
  await expect(items).toHaveCount(INPUTS);
  await expect(items.last()).toBeVisible();
  // A fixed window on purpose: it asserts that no canvas appears.
  await page.waitForTimeout(3000);
  await expect(page.locator("main canvas")).toHaveCount(0);
  await context.close();
});

const GLOBAL_SENTENCE =
  /^Each rung is one input\. Its length is the input's mean absolute contribution to the estimate, in years, over the \d+ study scans \(mean absolute SHAP value\)\.$/;

test("the view buttons switch the helix to the demo client and back, and scrolling leaves the view alone", async ({ page }) => {
  await page.goto("/en");
  await expect(page.locator("main canvas")).toHaveCount(1, { timeout: 20_000 });
  const caption = page.locator("[data-helix-caption]");
  const average = page.getByRole("button", { name: "Average across the study data" });
  const client = page.getByRole("button", { name: "One synthetic demo client" });
  const scrollY = () => page.evaluate(() => window.scrollY);
  await expect(caption).toHaveAttribute("data-helix-caption", "global");
  await expect(caption.getByText(GLOBAL_SENTENCE)).toBeVisible();
  await expect(
    caption.getByText("As the model that approximates the score sees it, on synthetic data. Not the scanner's formula."),
  ).toBeVisible();

  await client.click();
  await expect(caption).toHaveAttribute("data-helix-caption", "client");
  await expect(client).toHaveAttribute("aria-pressed", "true");
  await expect(average).toHaveAttribute("aria-pressed", "false");
  await expect(caption.getByText(/how many years it adds to or takes from the estimate for client \d{3}, latest scan/)).toBeVisible();
  await expect(caption.getByText("raises the estimate")).toBeVisible();
  await expect(caption.getByText(GLOBAL_SENTENCE)).toBeHidden();
  // The button changes the view in place: the page does not move.
  expect(await scrollY()).toBe(0);

  // Scrolling the page turns the helix but keeps the view the buttons chose.
  await page.mouse.wheel(0, 300);
  await expect.poll(scrollY).toBeGreaterThan(0);
  await expect(caption).toHaveAttribute("data-helix-caption", "client");
  await page.mouse.wheel(0, -300);
  await expect.poll(scrollY).toBe(0);
  await expect(caption).toHaveAttribute("data-helix-caption", "client");
  await expect(client).toHaveAttribute("aria-pressed", "true");

  await average.click();
  await expect(caption).toHaveAttribute("data-helix-caption", "global");
  await expect(average).toHaveAttribute("aria-pressed", "true");
  await expect(client).toHaveAttribute("aria-pressed", "false");
});

test("the keyboard steps through the rungs, shows the card and opens the panel", async ({ page }) => {
  await page.goto("/en");
  const control = page.getByRole("slider", { name: "Step through the 88 inputs" });
  await expect(control).toHaveCount(1, { timeout: 20_000 });
  await control.focus();
  await expect(control).toHaveAttribute("aria-valuetext", /^01 of 88\. Waist-to-hip ratio\. 0\.69 years on average$/);
  await expect(page.locator("[data-helix-label]")).toHaveCount(1);
  await expect(page.locator("[data-helix-label]")).toContainText("Waist-to-hip ratio");

  await page.keyboard.press("ArrowRight");
  await expect(control).toHaveAttribute("aria-valuetext", /^02 of 88\. [^.]+\. \d\.\d\d years on average$/);
  // The client's figures belong to the client view only, and the client's own order numbers and steps the rungs.
  await page.getByRole("button", { name: "One synthetic demo client" }).click();
  await expect(page.locator("[data-helix-caption]")).toHaveAttribute("data-helix-caption", "client");
  await control.focus();
  await expect(control).toHaveAttribute("aria-valuetext", /^01 of 88 for client \d{3}\. /);
  // Home lands on the rung tagged 01, whose tag stays and is drawn as the one being read.
  const clientTags = page.locator('[data-helix-tag="client"]');
  await expect(clientTags.first()).toContainText(/^01/);
  await expect(clientTags.first()).toBeVisible();
  await expect(clientTags.first()).toHaveAttribute("data-active", "");
  await expect(clientTags.nth(1)).not.toHaveAttribute("data-active");
  await page.keyboard.press("ArrowRight");
  await expect(control).toHaveAttribute(
    "aria-valuetext",
    /^02 of 88 for client \d{3}\. .+\. (Value for client \d{3}: .+\. )?((Raises|Lowers) the estimate by \d\.\d years|Contribution for client \d{3}: [+−]?\d\.\d years)$/,
  );
  await expect(page.locator("[data-helix-label]")).toContainText(/^02 of 88 for client \d{3}/i);
  const name = (await page.locator("[data-helix-label] span").nth(1).innerText()).trim();

  await page.keyboard.press("Enter");
  const panel = page.getByRole("complementary", { name });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(control).toBeFocused();
});

test("a lost WebGL context falls back to the static picture and takes the keyboard control with it", async ({ page }) => {
  await page.goto("/en");
  const canvas = page.locator("main canvas");
  await expect(canvas).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByRole("slider", { name: "Step through the 88 inputs" })).toHaveCount(1);

  await canvas.evaluate((element: HTMLCanvasElement) => {
    const gl = element.getContext("webgl2") ?? element.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  await expect(canvas).toHaveCount(0);
  await expect(page.getByRole("slider")).toHaveCount(0);
  const fallback = page.locator("[data-helix-fallback]");
  await expect(fallback).toHaveCSS("opacity", "1");
  await expect(fallback.locator("svg")).toBeVisible();
});

for (const { locale, primary, secondary } of [
  { locale: "en", primary: "Open a report", secondary: "See the evidence" },
  { locale: "bg", primary: "Отворете доклад", secondary: "Вижте резултатите" },
]) {
  test(`at 390 px the helix lies above the hero text, the first screen holds the title and both buttons, and three.js never loads (${locale}) @phone`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const scripts = recordScripts(page);
    await page.goto(`/${locale}`);
    const hero = page.locator("main section").first();
    const band = page.locator("[data-helix-band]");
    await expect(band).toBeVisible();
    // The wide-screen picture, which used to sit behind the text, is not shown at all.
    await expect(page.locator("[data-helix-fallback]")).toBeHidden();

    const bandBox = (await band.boundingBox())!;
    expect(bandBox.height).toBeGreaterThanOrEqual(60);
    const text = [
      hero.locator(".eyebrow"),
      hero.getByRole("heading", { level: 1 }),
      hero.locator("h1 + p"),
      hero.getByRole("link", { name: primary }),
      hero.getByRole("link", { name: secondary }),
    ];
    for (const element of text) {
      const box = (await element.boundingBox())!;
      const overlaps =
        box.x < bandBox.x + bandBox.width &&
        bandBox.x < box.x + box.width &&
        box.y < bandBox.y + bandBox.height &&
        bandBox.y < box.y + box.height;
      expect(overlaps, `the picture does not overlap ${await element.evaluate((node) => node.tagName)}`).toBe(false);
    }
    for (const element of [text[1]!, text[3]!, text[4]!]) {
      const box = (await element.boundingBox())!;
      expect(box.y + box.height, "on the first screen").toBeLessThanOrEqual(844);
    }

    // A fixed window on purpose, past the moment a wide screen would start loading the scene: nothing may load.
    await page.waitForTimeout(4000);
    await expect(page.locator("canvas")).toHaveCount(0);
    expect(await loadsThree(scripts)).toBe(false);
  });
}

test("a wide screen does load the three.js chunk, which the phone check above relies on", async ({ page }) => {
  const scripts = recordScripts(page);
  await page.goto("/en");
  await expect(page.locator("main canvas")).toHaveCount(1, { timeout: 20_000 });
  expect(await loadsThree(scripts)).toBe(true);
});

test("the header is solid over the dark hero once the page scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en");
  const header = page.locator("header").first();
  const background = () => header.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect.poll(background).toMatch(/^rgba\(0, 0, 0, 0\)|transparent$/);
  await page.evaluate(() => window.scrollTo(0, 200));
  await expect.poll(background).toBe("rgb(12, 47, 16)");
});

type Box = { x: number; y: number; width: number; height: number };

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Waits until the element, or the helix outline it reports, stays within a pixel over ten animation frames. The
 * card and the helix ease towards their places in the frame loop, so this counts frames rather than milliseconds.
 * Of the outline only the top and bottom are read: the idle turn keeps shifting its sides for as long as it runs.
 */
async function settled(locator: Locator, read: "box" | "data-helix-bounds") {
  await expect
    .poll(
      () =>
        locator.evaluate(async (element, what) => {
          const numbers = () => {
            if (what === "box") {
              const { x, y, width, height } = element.getBoundingClientRect();
              return [x, y, width, height];
            }
            const [, top, , bottom] = (element.getAttribute(what) ?? "").split(",").map(Number);
            return [top!, bottom!];
          };
          const before = numbers();
          for (let frame = 0; frame < 10; frame += 1) {
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          const after = numbers();
          return getComputedStyle(element).visibility === "visible" && after.every((value, i) => Math.abs(value - before[i]!) <= 1);
        }, read),
      { message: `${read} comes to rest` },
    )
    .toBe(true);
}

async function helixBounds(page: Page): Promise<Box> {
  const text = (await page.locator("[data-helix-bounds]").getAttribute("data-helix-bounds")) ?? "";
  const [left, top, right, bottom] = text.split(",").map(Number) as [number, number, number, number];
  return { x: left, y: top, width: right - left, height: bottom - top };
}

for (const width of [1440, 1280]) {
  test(`at ${width} px the card stays beside the helix, clear of it and of the hero text, and follows the state`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/en");
    const control = page.getByRole("slider", { name: "Step through the 88 inputs" });
    await expect(control).toHaveCount(1, { timeout: 20_000 });
    const card = page.locator("[data-helix-label]");
    const text = page.locator("main section h1").locator("..");
    await control.focus();

    // Rung 01, the last rung, and one in between: the card settles beside each.
    for (const key of ["Home", "End", "PageUp"]) {
      await page.keyboard.press(key);
      await expect(card).toHaveCount(1);
      await settled(card, "box");
      const box = (await card.boundingBox())!;
      const helix = await helixBounds(page);
      expect(helix.width, "the scene reports its outline").toBeGreaterThan(50);
      expect(overlaps(box, helix), `card for ${key} clear of the helix`).toBe(false);
      expect(overlaps(box, (await text.boundingBox())!), `card for ${key} clear of the text`).toBe(false);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y).toBeGreaterThanOrEqual(64);
    }
    // The global state never shows the client's figures.
    await expect(card).not.toContainText(/client/i);
    await expect(card).toContainText("years on average");

    // In the client view the bars and the tag column move; the card still keeps clear.
    await control.blur();
    await page.getByRole("button", { name: "One synthetic demo client" }).click();
    await expect(page.locator("[data-helix-caption]")).toHaveAttribute("data-helix-caption", "client");
    // The bars morph to the client view; the outline with its tags comes to rest once they arrive.
    await settled(page.locator("[data-helix-bounds]"), "data-helix-bounds");
    await control.focus();
    for (const key of ["Home", "End"]) {
      await page.keyboard.press(key);
      await settled(card, "box");
      const box = (await card.boundingBox())!;
      expect(overlaps(box, await helixBounds(page)), `client card for ${key} clear of the helix`).toBe(false);
      expect(overlaps(box, (await text.boundingBox())!), `client card for ${key} clear of the text`).toBe(false);
    }
    await expect(card).toContainText(/the estimate by \d\.\d years|Contribution for client/);
    await expect(card).not.toContainText("years on average");
  });
}

test("the two views are buttons that switch the state, by keyboard and by click", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en");
  await expect(page.locator("main canvas")).toHaveCount(1, { timeout: 20_000 });
  const caption = page.locator("[data-helix-caption]");
  const average = page.getByRole("button", { name: "Average across the study data" });
  const client = page.getByRole("button", { name: "One synthetic demo client" });
  await expect(average).toHaveAttribute("aria-pressed", "true");
  await expect(client).toHaveAttribute("aria-pressed", "false");

  await client.focus();
  await page.keyboard.press("Enter");
  await expect(caption).toHaveAttribute("data-helix-caption", "client");
  await expect(client).toHaveAttribute("aria-pressed", "true");
  await expect(average).toHaveAttribute("aria-pressed", "false");

  await average.click();
  await expect(caption).toHaveAttribute("data-helix-caption", "global");
  await expect(average).toHaveAttribute("aria-pressed", "true");
  await expect(client).toHaveAttribute("aria-pressed", "false");
});

/** The boxes of what is drawn in the hero text: its lines and its buttons. Its own box runs on past its longest line. */
async function heroInk(page: Page): Promise<Box[]> {
  return page
    .locator("main section h1")
    .locator("..")
    .evaluate((element) => {
      const boxes: Box[] = [];
      const add = ({ x, y, width, height }: DOMRect) => width > 0 && height > 0 && boxes.push({ x, y, width, height });
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        range.selectNodeContents(node);
        [...range.getClientRects()].forEach(add);
      }
      element.querySelectorAll("a, button").forEach((control) => add(control.getBoundingClientRect()));
      return boxes;
    });
}

const CLIENT_BUTTON = { en: "One synthetic demo client", bg: "Един синтетичен демонстрационен клиент" } as const;
const SLIDER = { en: "Step through the 88 inputs", bg: "Обходете 88-те входа" } as const;

for (const [width, height] of [
  [1280, 800],
  [1440, 900],
] as const) {
  for (const locale of ["en", "bg"] as const) {
    test(`at ${width}x${height} in ${locale} the helix fits the first screen with five named tags or none, and a tag opens its input`, async ({
      page,
    }) => {
      // Ten hovers, each waiting for the card to come to rest, and two panels: more than the default allows.
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height });
      await page.goto(`/${locale}`);
      await expect(page.getByRole("slider", { name: SLIDER[locale] })).toHaveCount(1, { timeout: 20_000 });
      const caption = page.locator("[data-helix-caption]");
      const card = page.locator("[data-helix-label]");
      const ink = await heroInk(page);

      for (const view of ["global", "client"] as const) {
        if (view === "client") {
          await page.getByRole("button", { name: CLIENT_BUTTON[locale] }).click();
        }
        await expect(caption).toHaveAttribute("data-helix-caption", view);
        await settled(page.locator("[data-helix-bounds]"), "data-helix-bounds");
        expect(await page.evaluate(() => window.scrollY)).toBe(0);

        // The whole helix with its tags is on the first screen, below the 64 px header.
        const helix = await helixBounds(page);
        expect(helix.y, `${view}: below the header`).toBeGreaterThanOrEqual(64);
        expect(helix.x).toBeGreaterThanOrEqual(0);
        expect(helix.x + helix.width).toBeLessThanOrEqual(width);
        expect(helix.y + helix.height, `${view}: above the bottom of the window`).toBeLessThanOrEqual(height);
        // And the caption's content sits under it. The caption's box is taller than an English view needs; its empty
        // top lets the pointer through to the canvas, so only what is drawn in it counts.
        for (const part of await caption.locator(":scope > *").all()) {
          expect(overlaps((await part.boundingBox())!, helix), `${view}: caption clear of the helix`).toBe(false);
        }

        // Five tags of the view on show, each with its rank and its input's name, or none at all when the names do
        // not fit beside the text; never a rank by itself. None of the other view's. English fits at both sizes.
        const tags = page.locator(`[data-helix-tag="${view}"]`);
        await expect(tags).toHaveCount(5);
        await expect(page.locator(`[data-helix-tag="${view === "global" ? "client" : "global"}"]:visible`)).toHaveCount(0);
        const visible = await page.locator(`[data-helix-tag="${view}"]:visible`).count();
        expect(locale === "en" ? [5] : [0, 5], `${view}: five tags or none`).toContain(visible);
        if (visible === 0) {
          continue;
        }
        for (const [index, tag] of (await tags.all()).entries()) {
          await expect(tag.locator("span").nth(0)).toHaveText(`0${index + 1}`);
          const name = tag.locator("span").nth(1);
          await expect(name).toBeVisible();
          expect((await name.innerText()).trim(), `${view}: tag ${index + 1} names its input`).not.toBe("");
        }

        /** No tag overlaps another, the hero text or, when given, the card. */
        const expectApart = async (cardBox?: Box) => {
          const boxes: Box[] = [];
          for (const tag of await tags.all()) {
            boxes.push((await tag.boundingBox())!);
          }
          for (const [a, box] of boxes.entries()) {
            for (let b = a + 1; b < boxes.length; b += 1) {
              expect(overlaps(box, boxes[b]!), `${view}: tags ${a + 1} and ${b + 1} apart`).toBe(false);
            }
            for (const line of ink) {
              expect(overlaps(box, line), `${view}: tag ${a + 1} clear of the hero text`).toBe(false);
            }
            if (cardBox) {
              expect(overlaps(box, cardBox), `${view}: tag ${a + 1} clear of the card`).toBe(false);
            }
          }
        };
        await expectApart();

        // Hovering a tag reads its rung: the card for its input shows, clear of every tag, and the tag stays, drawn
        // as the one being read. Clicking it opens the input's panel, and Escape closes it.
        for (const [index, tag] of (await tags.all()).entries()) {
          const feature = (await tag.getAttribute("data-helix-tag-feature"))!;
          await expect(async () => {
            const box = (await tag.boundingBox())!;
            await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
            await expect(card).toHaveAttribute("data-helix-label", feature, { timeout: 1000 });
          }).toPass({ timeout: 10_000 });
          await expect(tag).toHaveAttribute("data-active", "");
          await settled(card, "box");
          await expectApart((await card.boundingBox())!);

          if (index === 1) {
            const name = (await card.locator("span").nth(1).innerText()).trim();
            await page.mouse.down();
            await page.mouse.up();
            const panel = page.getByRole("complementary", { name });
            await expect(panel).toBeVisible();
            await page.keyboard.press("Escape");
            await expect(panel).toBeHidden();
          }
        }
        // Leaving the tags clears the card.
        await page.mouse.move(4, height - 4);
        await expect(card).toHaveCount(0);
      }
    });
  }
}

test("in Bulgarian the caption names the mean absolute SHAP value, and the client view numbers its own order", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/bg");
  await expect(page.locator("main canvas")).toHaveCount(1, { timeout: 20_000 });
  const caption = page.locator("[data-helix-caption]");
  await expect(
    caption.getByText(
      /^Всяка пречка е един вход\. Дължината ѝ е средният абсолютен принос на входа към оценката в години за \d+-те сканирания от изследването \(средна абсолютна SHAP стойност\)\.$/,
    ),
  ).toBeVisible();

  await page.getByRole("button", { name: "Един синтетичен демонстрационен клиент" }).click();
  await expect(caption).toHaveAttribute("data-helix-caption", "client");
  const control = page.getByRole("slider", { name: "Обходете 88-те входа" });
  await control.focus();
  await expect(control).toHaveAttribute("aria-valuetext", /^01 от 88 за клиент \d{3}\. /);
});

test("the feature panel never covers the selected rung", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/en");
  const control = page.getByRole("slider", { name: "Step through the 88 inputs" });
  await expect(control).toHaveCount(1, { timeout: 20_000 });
  const frame = page.locator("[data-helix-bounds]");
  for (const key of ["Home", "End"]) {
    await control.focus();
    await page.keyboard.press(key);
    await expect(frame).toHaveAttribute("data-helix-tip", /^\d+,\d+$/);
    const [x, y] = ((await frame.getAttribute("data-helix-tip")) ?? "").split(",").map(Number) as [number, number];
    await page.keyboard.press("Enter");
    const panel = page.getByRole("complementary");
    await expect(panel).toBeVisible();
    // The panel slides up while it fades in; at full opacity it is where it stays.
    await expect(panel).toHaveCSS("opacity", "1");
    const box = (await panel.boundingBox())!;
    const covers = x >= box.x && x <= box.x + box.width && y >= box.y - 16 && y <= box.y + box.height + 16;
    expect(covers, `panel clear of the tip for ${key}`).toBe(false);
    expect(box.y, "below the header").toBeGreaterThanOrEqual(64);
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  }
});
