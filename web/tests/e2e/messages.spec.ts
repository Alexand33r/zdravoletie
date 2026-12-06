import type { Page } from "@playwright/test";

import { expect, firstClientPath, test } from "./fixtures";

/** A key printed in place of its text, as next-intl does when a message is missing. */
const RAW_KEY =
  /MISSING_MESSAGE|(?<![\w./@-])(nav|footer|groups|regions|errors|report|population|scan|staff|method|about|landing)\.[a-zA-Z]\w*(\.\w+)*(?![\w/])/;

/** Text on the page and in the labels a screen reader reads, closed sections included. */
async function expectTranslated(page: Page) {
  await expect(page.locator("main")).toBeVisible();
  // Give client-only parts, which render after hydration, time to appear.
  await page.waitForLoadState("networkidle");
  const text = await page.evaluate(() => {
    const labels = [...document.querySelectorAll("[aria-label], [aria-valuetext], [placeholder], [title], [alt]")].flatMap((element) =>
      ["aria-label", "aria-valuetext", "placeholder", "title", "alt"].map((name) => element.getAttribute(name) ?? ""),
    );
    // One line per text node: run together, the end of one sentence and the start of the next can look like a key.
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const lines: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest("script, style, template")) {
        lines.push(node.textContent ?? "");
      }
    }
    return [...lines, ...labels].join("\n");
  });
  expect(text.match(RAW_KEY)?.[0], "no raw message key on the page").toBeUndefined();
}

for (const locale of ["en", "bg"]) {
  for (const route of ["", "/report", "/population", "/method", "/about", "/scan", "/staff"]) {
    test(`/${locale}${route} has every message its client parts read`, async ({ page, consoleErrors }) => {
      await page.goto(`/${locale}${route}`);
      await expectTranslated(page);
      expect(consoleErrors.filter((error) => /IntlError|MISSING_MESSAGE|ENVIRONMENT_FALLBACK/.test(error))).toEqual([]);
    });
  }

  test(`/${locale} a client report has every message its client parts read`, async ({ page }) => {
    await page.goto((await firstClientPath(page, 2)).replace("/en/", `/${locale}/`));
    await expectTranslated(page);
  });
}

test("moving between routes without a reload brings each route's messages along", async ({ page }) => {
  await page.goto("/en");
  for (const name of ["Report", "Population", "Method", "About", "New scan"]) {
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name, exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expectTranslated(page);
  }
});
