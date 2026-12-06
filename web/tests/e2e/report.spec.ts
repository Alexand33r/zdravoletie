import { expect, firstClientPath, test } from "./fixtures";

test("the client list sorts, filters and opens a report", async ({ page }) => {
  await page.goto("/en/report");
  const cards = page.getByRole("main").getByRole("listitem");
  await expect(cards).toHaveCount(53);
  await expect(cards.first()).toContainText("001");

  await page.getByRole("radiogroup", { name: "Sort by" }).getByRole("radio", { name: "Age gap" }).click();
  await expect(cards.first()).not.toContainText("001");

  await page.getByRole("radiogroup", { name: "Sex" }).getByRole("radio", { name: "Female" }).click();
  await expect(page.getByText(/^\d+ of 53 clients$/)).not.toHaveText("53 of 53 clients");

  await page.getByLabel("Find").fill("017");
  await page.getByRole("radiogroup", { name: "Sex" }).getByRole("radio", { name: "All" }).click();
  await expect(cards).toHaveCount(1);
  await cards.first().getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Client 017");
});

test("a scenario moves the estimate and resets", async ({ page }) => {
  await page.goto(await firstClientPath(page));
  const trigger = page.getByRole("button", { name: "Try a scenario" });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Change these inputs" });
  await expect(panel.getByText("Move a slider to see how the estimate responds.")).toBeVisible();

  const waist = panel.getByRole("slider", { name: "Waist circumference" });
  await waist.focus();
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(panel.getByText("Scenario estimate")).toBeVisible();
  await expect(panel.getByText(/^Also updated: Waist-to-hip ratio/)).toBeVisible();

  // The page behind an open sheet is inert, so close the sheet to read the page.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await page.getByRole("region", { name: "Full breakdown" }).locator("summary").click();
  await expect(page.getByRole("heading", { name: "What moves the scenario estimate" })).toBeVisible();

  await trigger.click();
  await panel.getByRole("button", { name: "Reset" }).click();
  await expect(panel.getByText("Move a slider to see how the estimate responds.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "What moves the estimate" })).toBeVisible();
});

test("a scenario left running is named on the report and can be undone without opening the sheet", async ({ page }) => {
  await page.goto(await firstClientPath(page));
  const status = page.getByText("The estimate shown is a scenario.");
  await expect(status).toBeHidden();
  const dial = page.getByRole("img", { name: "Estimated age gap" }).locator("desc");
  const measured = await dial.textContent();

  await page.getByRole("button", { name: "Try a scenario" }).click();
  const panel = page.getByRole("dialog", { name: "Change these inputs" });
  const waist = panel.getByRole("slider", { name: "Waist circumference" });
  const start = await waist.getAttribute("aria-valuenow");
  await waist.focus();
  // To the lowest value: far enough that the rounded estimate reads differently.
  await page.keyboard.press("Home");
  await expect(panel.getByText("Scenario estimate")).toBeVisible();
  await page.keyboard.press("Escape");

  await expect(status).toBeVisible();
  await expect(dial).not.toHaveText(measured ?? "");
  await expect(page.getByText("Measured scan", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Return to the measured scan" }).click();
  await expect(status).toBeHidden();
  await expect(page.getByText("Measured scan", { exact: true })).toBeHidden();
  await expect(panel).toBeHidden();
  await expect(dial).toHaveText(measured ?? "");

  await page.getByRole("button", { name: "Try a scenario" }).click();
  await expect(waist).toHaveAttribute("aria-valuenow", start ?? "");
  await expect(panel.getByText("Move a slider to see how the estimate responds.")).toBeVisible();
});

test("a contribution can be pinned and the table lists every input", async ({ page }) => {
  await page.goto(await firstClientPath(page));
  await page.getByRole("region", { name: "Full breakdown" }).locator("summary").click();
  const row = page.getByRole("button", { name: /Waist-to-hip ratio/ }).first();
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "false");

  await page.getByText("All 88 model inputs").click();
  await expect(
    page.getByRole("table", { name: "Model inputs with their values and contributions" }).locator("tbody tr th[scope=row]"),
  ).toHaveCount(88);
});

test("scan history switches scans and updates the address", async ({ page }) => {
  await page.goto(await firstClientPath(page, 4));
  await page
    .getByRole("region", { name: /scans on record/ })
    .locator("summary")
    .click();
  const scans = page.getByRole("button", { name: /^Scan \d/ });
  await expect(scans.first()).toBeVisible();
  const count = await scans.count();
  expect(count).toBeGreaterThanOrEqual(4);
  await expect(scans.nth(count - 1)).toHaveAttribute("aria-pressed", "true");
  await scans.first().focus();
  await page.keyboard.press("Enter");
  await expect(scans.first()).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/scan=s_/);
});

test("the report exports a PDF", async ({ page }) => {
  await page.goto(await firstClientPath(page));
  await page.getByRole("button", { name: "Export PDF" }).click();
  const dialog = page.getByRole("dialog", { name: "Export this report" });
  await expect(dialog).toBeVisible();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download PDF" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^zdravoletie_report_\d{3}.*\.pdf$/);
  await expect(dialog).toBeHidden();
});
