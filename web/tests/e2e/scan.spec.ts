import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

test("the guided form validates and scores a scan @phone", async ({ page }) => {
  await page.goto("/en/scan");

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Body composition" })).toBeVisible();

  // A required field left empty blocks the step and says why.
  const fat = page.getByLabel(/^Body fat/);
  await fat.fill("");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("This one is needed.")).toBeVisible();
  await fat.fill("300");
  await fat.blur();
  await expect(page.getByText("Between 2.0 and 60.0.")).toBeVisible();
  await fat.fill("18.5");

  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Check before scoring" })).toBeVisible();
  await page.getByRole("button", { name: "Score this scan" }).click();

  const result = page.getByRole("region", { name: "New scan" });
  await expect(result).toBeVisible();
  await expect(result).toContainText("Computed from what you entered: Body mass index, Waist-to-hip ratio.");
  await expect(result.getByRole("heading", { name: /by Anovator's scoring/ })).toBeVisible();
});

test("a CSV is read in the browser and only model inputs are sent", async ({ page }) => {
  await page.goto("/en/scan");
  await page.getByRole("radio", { name: "Upload a CSV" }).click();

  const csv = [
    "name,email,sex,age,fat,muscle,fatTrunk,fatLeftArm,fatRightArm,fatLeftLeg,fatRightLeg,upperBody,lowerBody,humpbackRisk,spineRisk,pelvisRisk,postureRisk,kneeRisk,frontHeadRisk,weight,height,waist,hips",
    "Private Person,private@example.org,F,34,22.5,41.0,6.1,0.6,0.6,1.9,1.9,88,86,2,1,3,2,1,4,64,168,74,98",
    "Second Person,second@example.org,M,41,17.0,47.5,5.0,0.4,0.4,1.4,1.4,92,89,2,1,3,2,1,4,82,181,88,101",
  ].join("\n");

  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") {
      sent.push(request.postData() ?? "");
    }
  });

  await page.locator('input[type="file"]').setInputFiles({ name: "export.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText("2", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("2 columns are not model inputs")).toBeVisible();

  await page.getByRole("button", { name: "Score row 1" }).click();
  await expect(page.getByRole("region", { name: "New scan" })).toContainText("Row 1 of export.csv");

  const everything = sent.join("\n");
  expect(everything).toContain('"fat":22.5');
  expect(everything).not.toContain("Private Person");
  expect(everything).not.toContain("example.org");
});

test("a CSV without the required columns is refused with the reason", async ({ page }) => {
  await page.goto("/en/scan");
  await page.getByRole("radio", { name: "Upload a CSV" }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "short.csv", mimeType: "text/csv", buffer: Buffer.from("sex,fat\nF,20\n") });
  await expect(page.getByText("These columns are needed and were not found:")).toBeVisible();
  await expect(page.getByRole("button", { name: /Score row/ })).toHaveCount(0);
});

/** One uploaded scan, ordinary but for the inputs given. */
async function scoreScan(page: Page, inputs: Record<string, number>, warned: string) {
  const scan: Record<string, string | number> = {
    ...{ sex: "F", age: 34, fat: 22.5, muscle: 41, fatTrunk: 6.1, fatLeftArm: 0.6, fatRightArm: 0.6, fatLeftLeg: 1.9, fatRightLeg: 1.9 },
    ...{ upperBody: 88, lowerBody: 86, humpbackRisk: 2, spineRisk: 1, pelvisRisk: 3, postureRisk: 2, kneeRisk: 1, frontHeadRisk: 4 },
    ...{ weight: 64, height: 168, waist: 74, hips: 98 },
    ...inputs,
  };
  const csv = `${Object.keys(scan).join(",")}\n${Object.values(scan).join(",")}`;
  await page.goto("/en/scan");
  await page.getByRole("radio", { name: "Upload a CSV" }).click();
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "one.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Score row 1" }).click();
  const result = page.getByRole("region", { name: "New scan" });
  await expect(result).toContainText(`Outside the range seen in the study data: ${warned}`);
  return result;
}

/** Moves the waist in the scenario sheet and waits for the answer. */
async function tryScenario(page: Page) {
  await page.getByRole("button", { name: "Try a scenario" }).click();
  const panel = page.getByRole("dialog", { name: "Change these inputs" });
  await panel.getByRole("slider", { name: "Waist circumference" }).press("ArrowRight");
  await expect(panel.getByText("Scenario estimate")).toBeVisible();
  return panel;
}

/** The study saw arm spans between about 153 and 194 cm; a quarter of that span further is about 143 to 204. */
const scoreWithArmSpan = (page: Page, armSpan: number) => scoreScan(page, { armSpan }, "Arm span");

test("a value far outside the study's range takes the range away", async ({ page }) => {
  const result = await scoreWithArmSpan(page, 260);
  await expect(result.locator('[data-range="typical-error"]')).toContainText("Band: typical error of");
  await expect(result.locator('[data-range="interval"]')).toHaveCount(0);
  await expect(result.getByText("Far outside the study's range: Arm span. The 90% range does not apply to this scan.")).toBeVisible();
  await expect(result.getByText("In testing on clients the model had not seen")).toHaveCount(0);
  await expect(result.getByText(/likely [\d.]+ to [\d.]+/)).toHaveCount(0);

  const panel = await tryScenario(page);
  await expect(panel.locator("[data-scenario-range]")).toHaveCount(0);
  await expect(panel.getByText(/Arm span.*The 90% range does not apply to this scan\./)).toBeVisible();
});

test("a value just outside the study's range keeps the range", async ({ page }) => {
  const result = await scoreWithArmSpan(page, 200);
  await expect(result.locator('[data-range="interval"]')).toContainText("Likely between");
  await expect(result.getByText("Far outside the study's range")).toHaveCount(0);

  const panel = await tryScenario(page);
  await expect(panel.locator("[data-scenario-range]")).toBeVisible();
  await expect(panel.getByText("does not apply")).toHaveCount(0);
});

test("a weight the guided form allows but the study never came near takes the range away", async ({ page }) => {
  const statistics = JSON.parse(readFileSync(join(__dirname, "../../../models/feature_statistics.json"), "utf8")) as {
    features: Record<string, { p01: number; p99: number }>;
  };
  const { p01, p99 } = statistics.features.weight!;
  const weight = 150;
  // Beyond the padded study range, about 136 kg, and still inside the form's 180 kg.
  expect(weight).toBeGreaterThan(p99 + 0.25 * (p99 - p01));
  expect(weight).toBeLessThan(180);
  // Tall enough that the body mass index that follows is not itself far outside.
  const result = await scoreScan(page, { weight, height: 195 }, "Body mass index, Height, Weight");
  await expect(result.locator('[data-range="interval"]')).toHaveCount(0);
  await expect(result.getByText("Far outside the study's range: Weight. The 90% range does not apply to this scan.")).toBeVisible();
});

/** The one demo scan whose right arm fat reads a little below zero: under the form's minimum, but not far from the study. */
for (const withScenario of [false, true]) {
  test(`a demo report just past a form limit keeps its range${withScenario ? " under a scenario" : ""}`, async ({ page }) => {
    const clients = (await (await page.request.get("/api/clients")).json()) as { client_id: string; number: number }[];
    const client = clients.find((candidate) => candidate.number === 49)!;
    const detail = (await (await page.request.get(`/api/clients/${client.client_id}`)).json()) as {
      scans: { scan_id: string; scanned_on: string; features: Record<string, number | null> }[];
    };
    const scan = detail.scans.find((candidate) => candidate.scanned_on === "2025-06-14")!;
    expect(scan.features.fatRightArm).toBeLessThan(0);

    await page.goto(`/en/report/${client.client_id}?scan=${scan.scan_id}`);
    await expect(page.locator('[data-range="interval"]')).toContainText("Likely between");
    if (withScenario) {
      const panel = await tryScenario(page);
      await expect(panel.locator("[data-scenario-range]")).toBeVisible();
      await expect(panel.getByText("does not apply")).toHaveCount(0);
      await expect(page.locator('[data-range="interval"]')).toContainText("Likely between");
    }
    await expect(page.getByText("Far outside the study's range")).toHaveCount(0);
  });
}

test("the buttons above a Bulgarian result fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/bg/scan");
  await page.getByRole("radio", { name: "Качване на CSV" }).click();
  const csv =
    "sex,fat,muscle,fatTrunk,fatLeftArm,fatRightArm,fatLeftLeg,fatRightLeg,upperBody,lowerBody,humpbackRisk,spineRisk,pelvisRisk,postureRisk,kneeRisk,frontHeadRisk\nF,22.5,41,6.1,0.6,0.6,1.9,1.9,88,86,2,1,3,2,1,4";
  await page.locator('input[type="file"]').setInputFiles({ name: "one.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: "Оценете ред 1" }).click();
  await expect(page.getByRole("button", { name: "Експортирайте в PDF" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
