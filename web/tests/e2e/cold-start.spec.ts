import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

import { expect, firstClientPath, test } from "./fixtures";

type Client = { client_id: string; n_scans: number };

async function clientList(page: Page): Promise<Client[]> {
  return (await page.request.get("/api/clients")).json() as Promise<Client[]>;
}

/** Counts the browser's own warm-up requests to the API. */
function countHealthChecks(page: Page): () => number {
  let count = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/healthz") {
      count += 1;
    }
  });
  return () => count;
}

test("the build holds a pre-rendered report for every demo client in both languages", async ({ page }) => {
  const clients = await clientList(page);
  expect(clients.length).toBeGreaterThan(0);
  for (const locale of ["en", "bg"]) {
    for (const { client_id } of clients) {
      const file = path.join(process.cwd(), ".next/server/app", locale, "report", `${client_id}.html`);
      expect(existsSync(file), file).toBe(true);
    }
  }
  const html = readFileSync(path.join(process.cwd(), ".next/server/app/en/report", `${clients[0]!.client_id}.html`), "utf8");
  expect(html).toContain("Synthetic demo client");
});

test("a link that names a scan still has that scan in its first HTML, and unknown clients are not found", async ({ page }) => {
  const reportPath = await firstClientPath(page, 2);
  const detail = (await (await page.request.get(`/api/clients/${reportPath.split("/").pop()}`)).json()) as {
    scans: { scan_id: string; scanned_on: string }[];
  };
  const [older, latest] = [detail.scans[0]!, detail.scans[detail.scans.length - 1]!];
  const heading = (date: string) =>
    `scan of ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(date))}`;
  expect(older.scanned_on).not.toBe(latest.scanned_on);

  expect(await (await page.request.get(reportPath)).text()).toContain(heading(latest.scanned_on));
  expect(await (await page.request.get(`${reportPath}?scan=${older.scan_id}`)).text()).toContain(heading(older.scanned_on));
  expect((await page.request.get("/en/report/c_nobody")).status()).toBe(404);
});

test("the API is warmed once per session from a report or the scan page, never from the landing page", async ({ page }) => {
  const checks = countHealthChecks(page);
  await page.goto("/en");
  // A fixed window on purpose: it asserts that no request is made.
  await page.waitForTimeout(3000);
  expect(checks(), "the landing page asks nothing of the API").toBe(0);

  const clients = await clientList(page);
  await page.goto(`/en/report/${clients[0]!.client_id}`);
  await expect.poll(checks).toBe(1);

  for (const next of [`/en/report/${clients[1]!.client_id}`, "/en/scan", `/bg/report/${clients[0]!.client_id}`]) {
    await page.goto(next);
    // A fixed window on purpose: a second warm-up request would have to show itself before the next page.
    await page.waitForTimeout(2500);
  }
  expect(checks(), "once per session").toBe(1);
});

test("the scan page warms the API too", async ({ page }) => {
  const checks = countHealthChecks(page);
  await page.goto("/en/scan");
  await expect.poll(checks).toBe(1);
});

test("while the API is slow to answer, the scenario says the model is starting, then shows the result", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // The API is stood in for by holding the request here, never by calling a deployed one.
  await page.route("**/api/what-if", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(await firstClientPath(page));
  await page.getByRole("button", { name: "Try a scenario" }).click();
  const panel = page.getByRole("dialog");
  const waking = panel.getByText("Starting the model, this can take up to 30 seconds");
  await panel.getByRole("slider", { name: "Waist circumference" }).press("ArrowLeft");
  await expect(panel.getByText("Computing…")).toBeVisible();
  await expect(waking).toBeVisible({ timeout: 8000 });

  release();
  await expect(panel.getByText("Scenario estimate")).toBeVisible();
  await expect(waking).toHaveCount(0);
});

test("a scan opened from the population table, without a reload, shows that scan", async ({ page }) => {
  await page.goto("/en/population#table-title");
  const links = page.locator('table a[href*="?scan="]');
  await expect(links.first()).toBeVisible();
  // A scan that is not its client's latest, so showing the latest by mistake would be noticed.
  const clients = (await clientList(page)).filter((client) => client.n_scans > 1);
  const detail = (await (await page.request.get(`/api/clients/${clients[0]!.client_id}`)).json()) as {
    scans: { scan_id: string; scanned_on: string }[];
  };
  const older = detail.scans[0]!;
  const href = `/en/report/${clients[0]!.client_id}?scan=${older.scan_id}`;
  const link = page.locator(`table a[href="${href}"]`);
  await page.evaluate(() => Object.assign(window, { stayedOnOnePage: true }));
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${clients[0]!.client_id}\\?scan=${older.scan_id}$`));
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  await expect(page.getByText(`scan of ${date.format(new Date(older.scanned_on))}`)).toBeVisible();
  expect(await page.evaluate(() => "stayedOnOnePage" in window)).toBe(true);
});
