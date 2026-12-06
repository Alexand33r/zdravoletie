import { expect, test } from "./fixtures";

test("robots.txt is plain text, keeps the staff area out and points at the sitemap", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("text/plain");
  const body = await response.text();
  expect(body).toMatch(/^User-Agent: \*$/im);
  expect(body).toMatch(/^Disallow: \/\*\/staff$/im);
  expect(body).toMatch(/^Sitemap: https?:\/\/[^\s]+\/sitemap\.xml$/im);
});

test("the sitemap lists the public pages in both languages with their alternates", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("xml");
  const body = await response.text();
  for (const locale of ["en", "bg"]) {
    for (const path of ["", "/method", "/population", "/about"]) {
      expect(body).toContain(`/${locale}${path}</loc>`);
    }
  }
  expect(body).toMatch(/hreflang="bg"/);
  expect(body).toMatch(/hreflang="en"/);
  expect(body).not.toContain("/staff");
  expect(body).not.toContain("/report");
});

test("page descriptions carry the study counts the API reports", async ({ page }) => {
  for (const locale of ["en", "bg"]) {
    await page.goto(`/${locale}`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\d+ (scans|сканирания)/);
    await page.goto(`/${locale}/population`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\d+/);
    await expect(page.locator('meta[name="description"]')).not.toHaveAttribute("content", /[{}]/);
  }
});
