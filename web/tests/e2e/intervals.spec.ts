import { expect, firstClientPath, test } from "./fixtures";

type Calibration = {
  served_level: number;
  levels: { nominal: number; half_width: number; coverage: number; coverage_coded_clients: number }[];
};

async function calibration(page: import("@playwright/test").Page) {
  const meta = (await (await page.request.get("/api/meta")).json()) as { intervals: Calibration };
  const served = meta.intervals.levels.find((level) => level.nominal === meta.intervals.served_level)!;
  return { served, intervals: meta.intervals };
}

const signed = (value: number) => (Math.abs(value) < 0.05 ? "0.0" : `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)}`);

for (const locale of ["en", "bg"] as const) {
  test(`a report shows its 90% range in place of the trees' spread (${locale})`, async ({ page }) => {
    const reportPath = (await firstClientPath(page)).replace("/en/", `/${locale}/`);
    const detail = (await (await page.request.get(`/api/clients/${reportPath.split("/").pop()}`)).json()) as {
      scans: { prediction: { age_gap: number; interval: { age_gap_low: number; age_gap_high: number; body_age_low: number | null } } }[];
    };
    const latest = detail.scans[detail.scans.length - 1]!.prediction;
    const { served } = await calibration(page);
    await page.goto(reportPath);

    const legend = page.locator('[data-range="interval"]');
    const words = locale === "en" ? "Likely between" : "Вероятно между";
    const decimal = (text: string) => (locale === "bg" ? text.replace(".", ",") : text);
    const words2 = locale === "en" ? ["and", "years"] : ["и", "години"];
    await expect(legend).toHaveText(
      `${words} ${decimal(signed(latest.interval.age_gap_low))} ${words2[0]} ${decimal(signed(latest.interval.age_gap_high))} ${words2[1]}`,
    );
    await expect(page.getByText(locale === "en" ? "forest's trees" : "дърветата в гората")).toHaveCount(0);
    // The note states what was measured, the conservative figure included.
    await expect(page.getByText(`${Math.round(served.coverage * 100)}%`, { exact: false }).first()).toBeVisible();
    await expect(page.locator("main")).toContainText(`${Math.round(served.coverage_coded_clients * 100)}%`);
    // The dial's description carries the same range.
    await expect(page.locator("svg desc").first()).toContainText(decimal(signed(latest.interval.age_gap_high)));
  });
}

test("the scenario shows its own range", async ({ page }) => {
  await page.goto(await firstClientPath(page));
  await page.getByRole("button", { name: "Try a scenario" }).click();
  const panel = page.getByRole("dialog", { name: "Change these inputs" });
  const answer = page.waitForResponse((response) => response.url().endsWith("/api/what-if") && response.ok());
  const waist = panel.getByRole("slider", { name: "Waist circumference" });
  await waist.focus();
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(panel.getByText("Scenario estimate")).toBeVisible();
  const scenario = ((await (await answer).json()) as { scenario: { interval: { age_gap_low: number; age_gap_high: number } } }).scenario;
  await expect(panel.locator("[data-scenario-range]")).toBeVisible();
  await expect(panel.locator("[data-scenario-range]")).toHaveText(
    `Likely between ${signed(scenario.interval.age_gap_low)} and ${signed(scenario.interval.age_gap_high)} years`,
  );
});

test("an answer from an API without intervals still shows the scenario, without a range", async ({ page }) => {
  // During a deploy the site can be newer than the API. The answer is stripped here, no deployed API is called.
  await page.route("**/api/what-if", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, Record<string, unknown>>;
    delete body.baseline!.interval;
    delete body.scenario!.interval;
    await route.fulfill({ response, json: body });
  });
  await page.goto(await firstClientPath(page));
  await page.getByRole("button", { name: "Try a scenario" }).click();
  const panel = page.getByRole("dialog", { name: "Change these inputs" });
  const waist = panel.getByRole("slider", { name: "Waist circumference" });
  await waist.focus();
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("ArrowLeft");
  }
  await expect(panel.getByText("Scenario estimate")).toBeVisible();
  await expect(panel.locator("[data-scenario-range]")).toHaveCount(0);
  // The dial falls back to the typical-error band for the scenario it now shows.
  await expect(page.locator('[data-range="typical-error"]')).toBeVisible();
  await expect(page.locator('[data-range="typical-error"]')).toContainText("Band: typical error of");
});

for (const locale of ["en", "bg"] as const) {
  test(`the method page says how the ranges are made, with the measured figures (${locale})`, async ({ page }) => {
    const { served, intervals } = await calibration(page);
    await page.goto(`/${locale}/method`);
    const title = locale === "en" ? "How the ranges are made" : "Как се получават диапазоните";
    const section = page.getByRole("region", { name: title });
    await section.locator("summary").click();
    await expect(section).toContainText(`${Math.round(served.coverage * 100)}%`);
    await expect(section).toContainText(`${Math.round(served.coverage_coded_clients * 100)}%`);
    const eighty = intervals.levels.find((level) => level.nominal === 0.8)!;
    await expect(section).toContainText(`${Math.round(eighty.coverage_coded_clients * 100)}%`);
    await expect(section).toContainText(served.half_width.toFixed(1).replace(".", locale === "bg" ? "," : "."));
  });
}
