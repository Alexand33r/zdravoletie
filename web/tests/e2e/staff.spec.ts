import { expect, test } from "./fixtures";

/**
 * The API under test has a staff password and reads scans from a local stand-in
 * for the vendor's site, so no request leaves the machine.
 */
const PASSWORD = "e2e staff password, long enough";
// Invented: no real report has this id.
const FAKE_REPORT_ID = "100000000000001";
const LINK = `https://www.anovator.com/report/index.html?id=${FAKE_REPORT_ID}&lang=en_EN`;

// The test sends a wrong password and a bad link on purpose; the client logs both refusals.
test.use({ allowedConsoleErrors: [/status of 4(01|22)|POST \/staff\/(login|scan-from-link) failed: 4(01|22)/] });

test("staff sign in, open a scan from its link, and sign out @phone", async ({ page }) => {
  await page.goto("/en/staff");
  await expect(page.getByRole("heading", { level: 1, name: "Open a scan from its Anovator link" })).toBeVisible();

  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Wrong password.");

  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();

  const link = page.getByLabel("Anovator report link or scan id");
  await link.fill(`https://example.org/report?id=${FAKE_REPORT_ID}`);
  await page.getByRole("button", { name: "Open the scan" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This link could not be used.");

  await link.fill(LINK);
  await page.getByRole("button", { name: "Open the scan" }).click();
  const result = page.getByRole("region", { name: "Scan of 15 January 2025" });
  await expect(result).toBeVisible();
  await expect(result).toContainText("This is a real person's scan.");
  await expect(result).toContainText("may be one of the training scans");
  await expect(result).toContainText("Anovator printed a bodyAge of 36 at age 34, which is +2.0 years against the real age.");
  await expect(result).toContainText("The model's estimate for the same scan is");
  await expect(result.getByRole("heading", { name: /by Anovator's scoring/ })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Private Person");

  // A real scan is not written to the tab's storage.
  const stored = await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage }));
  expect(stored).not.toContain("22.5");

  await page.getByRole("button", { name: "Close the scan" }).click();
  await expect(result).toBeHidden();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
});

test("the staff page is reachable from the footer and is kept out of search", async ({ page }) => {
  await page.goto("/bg");
  await page.getByRole("contentinfo").getByRole("link", { name: "Служебен достъп" }).click();
  await expect(page).toHaveURL(/\/bg\/staff$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.getByLabel("Парола")).toBeVisible();
});
