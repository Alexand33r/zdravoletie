import { expect, test } from "./fixtures";

test("closed expanders print their content, charts included, and stay closed on screen", async ({ page }) => {
  await page.goto("/en/method");
  const expanders = page.locator("main details");
  // Three experiments, the protocol, and how the ranges are made.
  await expect(expanders).toHaveCount(5);
  const table = expanders.first().locator("table").first();
  const shown = () => table.evaluate((element) => element.checkVisibility({ contentVisibilityAuto: true }));
  expect(await shown()).toBe(false);
  // The charts in a closed expander have not been drawn: they have no width to draw in.
  const charts = expanders.first().locator("svg[role=group]");
  await expect(charts).toHaveCount(0);

  await page.emulateMedia({ media: "print" });
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  expect(await shown()).toBe(true);
  for (const index of [0, 1, 2]) {
    await expect(expanders.nth(index).locator("svg[role=group]").first()).toBeVisible();
  }
  await expect(expanders.first().getByText("Show the data")).toBeHidden();

  await page.emulateMedia({ media: "screen" });
  expect(await shown()).toBe(false);
  expect(await expanders.evaluateAll((all) => all.filter((element) => (element as HTMLDetailsElement).open).length)).toBe(0);
});

test("landing cards that never scrolled into view still print", async ({ page }) => {
  await page.goto("/en");
  const card = page.locator('[data-reveal="pending"]').last();
  const style = () => card.evaluate((element) => [getComputedStyle(element).opacity, getComputedStyle(element).transform]);
  await expect(card).toHaveCount(1);
  expect((await style())[0]).toBe("0");

  await page.emulateMedia({ media: "print" });
  expect(await style()).toEqual(["1", "none"]);

  await page.emulateMedia({ media: "screen" });
  await expect.poll(async () => (await style())[0]).toBe("0");
});
