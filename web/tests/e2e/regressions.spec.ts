import { expect, test } from "./fixtures";

const PAGES = ["", "/report", "/scan", "/population", "/method", "/about"];

for (const locale of ["en", "bg"]) {
  for (const path of PAGES) {
    test(`/${locale}${path} does not scroll sideways on a phone @phone`, async ({ page }) => {
      await page.goto(`/${locale}${path}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    });
  }
}

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  for (const path of ["/en", "/en/method"]) {
    test(`${path} shows all of its content after a hard load`, async ({ page }) => {
      await page.goto(path);
      const hidden = await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        return [...document.querySelectorAll("main *")].filter((node) => {
          const style = getComputedStyle(node);
          return style.opacity === "0" && node.textContent?.trim();
        }).length;
      });
      expect(hidden).toBe(0);
    });
  }
});

test("a helix rung shows its card on hover, opens its panel on click and Escape closes it", async ({ page }) => {
  await page.goto("/en");
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  const labels = page.locator("[data-helix-label]");
  await expect(labels).toHaveCount(0);
  // The slider arrives with the ready scene.
  await expect(page.getByRole("slider", { name: "Step through the 88 inputs" })).toHaveCount(1, { timeout: 20_000 });

  const box = await canvas.boundingBox();
  if (!box) {
    throw new Error("the helix canvas has no box");
  }
  // Nodes are meshes on the canvas with no page element to aim at, so sweep the pointer until one answers.
  // The bars are still growing at first, so a sweep that finds nothing is run again.
  await expect(async () => {
    let found = false;
    for (let y = box.y + box.height * 0.2; y < box.y + box.height * 0.8 && !found; y += 24) {
      for (let x = box.x + box.width * 0.2; x < box.x + box.width * 0.8 && !found; x += 24) {
        await page.mouse.move(x, y);
        found = (await labels.count()) > 0;
      }
    }
    expect(found, "a rung answers the pointer").toBe(true);
  }).toPass({ timeout: 20_000 });
  await expect(labels).toHaveCount(1);
  const name = (await labels.first().locator("span").nth(1).innerText()).trim();

  await page.mouse.down();
  await page.mouse.up();
  const panel = page.getByRole("complementary", { name });
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});
