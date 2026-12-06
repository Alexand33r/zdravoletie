import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

type Summary = { mean: number; ci_lower: number; ci_upper: number };
type Meta = {
  heldout: {
    mae: Summary;
    n_splits: number;
    baseline?: { mae: Summary; splits: number; splits_better_mae: number } | null;
  };
  intervals: { served_level: number; levels: { nominal: number; half_width: number }[] };
};

const COPY = {
  en: {
    label: "typical error on unseen clients",
    interval: (low: string, high: string) => `95% confidence interval ${low} to ${high} years`,
    button: "How this is measured",
    title: "How the typical error is measured",
    rows: ["This model", "The average for everyone"],
    link: "Open the method",
    headline: "Typical error on unseen clients, model by model",
  },
  bg: {
    label: "типична грешка върху нови клиенти",
    interval: (low: string, high: string) => `95% доверителен интервал от ${low} до ${high} години`,
    button: "Как е измерено",
    title: "Как се измерва типичната грешка",
    rows: ["Този модел", "Средната стойност за всички"],
    link: "Отворете метода",
    headline: "Типична грешка върху нови клиенти, модел по модел",
  },
} as const;

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

function one(value: number, locale: string): string {
  return new Intl.NumberFormat(locale === "bg" ? "bg-BG" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

async function metaOf(page: Page): Promise<Meta> {
  return (await (await page.request.get("/api/meta")).json()) as Meta;
}

function overlaps(a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

for (const locale of ["en", "bg"] as const) {
  const copy = COPY[locale];
  for (const viewport of VIEWPORTS) {
    test.describe(`the typical error in the hero at ${viewport.width}x${viewport.height} (${locale})`, () => {
      test.use({ viewport });

      test("shows the number and its interval, and explains them on request", async ({ page }) => {
        const meta = await metaOf(page);
        const { mae, n_splits: splits, baseline } = meta.heldout;
        const range = meta.intervals.levels.find((level) => Math.abs(level.nominal - meta.intervals.served_level) < 1e-9)!.half_width;
        await page.goto(`/${locale}`);

        const stat = page.locator("[data-error-stat]");
        await expect(stat).toContainText(one(mae.mean, locale));
        await expect(stat).toContainText(copy.label);
        await expect(stat).toContainText(copy.interval(one(mae.ci_lower, locale), one(mae.ci_upper, locale)));

        const button = page.getByRole("button", { name: copy.button });
        await expect(button).toHaveAttribute("aria-expanded", "false");
        await button.click();
        await expect(button).toHaveAttribute("aria-expanded", "true");
        const card = page.getByRole("dialog", { name: copy.title });
        await expect(card).toBeVisible();
        expect(await card.getAttribute("id")).toBe(await button.getAttribute("aria-controls"));
        await expect(card).toBeFocused();

        const chart = card.locator('svg[role="group"]');
        await expect(chart).toBeVisible();
        for (const row of copy.rows) {
          await expect(chart).toContainText(row);
        }

        const lines = card.locator("[data-error-lines] p");
        await expect(lines).toHaveCount(4);
        await expect(lines.nth(0)).toContainText(String(splits));
        await expect(lines.nth(1)).toContainText(one(mae.mean, locale));
        await expect(lines.nth(2)).toContainText(one(baseline!.mae.mean, locale));
        await expect(lines.nth(2)).toContainText(`${baseline!.splits_better_mae} `);
        await expect(lines.nth(2)).toContainText(String(baseline!.splits));
        await expect(lines.nth(3)).toContainText(one(range, locale));
        await expect(card).not.toContainText("±");

        if (viewport.width >= 768) {
          // Wide: the card opens upward over the hero text, inside the screen and clear of the helix caption.
          const box = (await card.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
          expect(box.width).toBeLessThanOrEqual(416.5);
          const caption = (await page.locator("[data-helix-caption]").boundingBox())!;
          expect(overlaps(box, caption), "the card stays clear of the helix caption").toBe(false);
          expect(box.y + box.height).toBeLessThanOrEqual((await button.boundingBox())!.y);
          // It has the room to show everything at once, without scrolling inside itself.
          expect(await card.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
        } else {
          // Narrow: it opens under the stat and pushes what follows down.
          const box = (await card.boundingBox())!;
          expect(box.y).toBeGreaterThan((await button.boundingBox())!.y);
          expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        }

        await page.keyboard.press("Escape");
        await expect(card).toBeHidden();
        await expect(button).toHaveAttribute("aria-expanded", "false");
        await expect(button).toBeFocused();

        // A press outside the card closes it too.
        await button.click();
        await expect(card).toBeVisible();
        await page.mouse.click(viewport.width - 10, viewport.height - 10);
        await expect(card).toBeHidden();
        await expect(button).toHaveAttribute("aria-expanded", "false");

        // A press inside it does not.
        await button.click();
        await card.getByRole("heading", { name: copy.title }).click();
        await expect(card).toBeVisible();
      });

      test("links to the method's headline, visible below the header", async ({ page }) => {
        await page.goto(`/${locale}`);
        await page.getByRole("button", { name: copy.button }).click();
        await page.getByRole("dialog").getByRole("link", { name: copy.link }).click();
        await expect(page).toHaveURL(new RegExp(`/${locale}/method#headline-title$`));
        const heading = page.getByRole("heading", { level: 2, name: copy.headline });
        await expect(heading).toBeInViewport();
        await expect
          .poll(async () => {
            const header = (await page.locator("header").first().boundingBox())!;
            const box = (await heading.boundingBox())!;
            return box.y - (header.y + header.height);
          })
          .toBeGreaterThanOrEqual(0);
      });
    });
  }
}

test("at 390 px the card opens under the stat and leaves the hero text where it was", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en");
  const title = page.getByRole("heading", { level: 1 });
  const before = (await title.boundingBox())!.y;
  await page.getByRole("button", { name: "How this is measured" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => (await title.boundingBox())!.y).toBeCloseTo(before, 0);
});
