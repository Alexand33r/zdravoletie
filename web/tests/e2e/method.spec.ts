import { expect, test } from "./fixtures";

test("the experiments show the deployed model's numbers and respond to the metric", async ({ page }) => {
  await page.goto("/en/method");
  // The answer is on the page before anything is opened: the error per model, and which model is served.
  await expect(page.getByRole("group", { name: "MAE with its 95% confidence interval for each model" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Random forest, MAE: 2.51, 95% CI 1.43 to 3.59" })).toBeVisible();
  await expect(page.getByText("The app serves the random forest (MAE 2.51).")).toBeVisible();
  await expect(page.getByRole("heading", { name: "The five models cannot be told apart" })).toBeVisible();

  const first = page.getByRole("region", { name: "The five models cannot be told apart" });
  await expect(first.getByRole("heading", { name: "No pair of models differs" })).toBeHidden();
  await first.locator("summary").click();
  await expect(first.getByRole("heading", { name: "No pair of models differs" })).toBeVisible();
  // The corrected test decides; the thesis' Wilcoxon p-value rides along in each cell's note.
  await expect(
    first.getByText("Bonferroni-adjusted p-values from paired t-tests on MAE, corrected for the overlap between splits."),
  ).toBeVisible();
  await expect(first.locator('td[title*="thesis, Wilcoxon: adjusted p = 0.043"]')).toHaveCount(1);
  await expect(first.locator("td.bg-ink")).toHaveCount(0);
  const table = first.getByRole("table", { name: "Table: MAE for each model" });
  // Five models, then the average for everyone from the training data, which every model is drawn against.
  await expect(table.locator("tbody tr")).toHaveCount(6);
  await expect(table.locator("tbody tr").first()).toContainText("2.51 (1.43 to 3.59)");
  await expect(table.locator("tbody tr").last()).toContainText("the average for everyone (training data)");
  await expect(table.locator("tbody tr").last()).toContainText("2.74 (1.88 to 3.60)");
  await expect(first.getByText("Random forest has the lower MAE on 25 of 30 splits, which overlap.")).toBeVisible();
  await expect(first.getByText("The 3 splits whose unseen clients are all scans without a client code are the hardest")).toBeVisible();
  const strip = first.getByRole("group", { name: "MAE per split for each model" });
  await expect(strip.locator("desc")).toHaveText(/A dashed line marks the average for everyone \(training data\), at 2\.74\./);
  await expect(strip.locator("line[stroke-dasharray]")).toHaveCount(1);

  const second = page.getByRole("region", { name: "Synthetic scans lower the mean error, but no difference holds up" });
  await expect(second.getByText("Read this with care.")).toBeHidden();
  await second.locator("summary").click();
  await expect(page.getByText("Read this with care.")).toBeVisible();
  await expect(second.getByRole("table").locator("tbody tr")).toHaveCount(5);
  await expect(second.getByText("0 of 15 comparisons on MAE are significant after correction.")).toBeVisible();

  await page.getByRole("radiogroup", { name: "Metric" }).getByRole("radio", { name: "R²" }).click();
  await expect(page.getByText("Measured against each test set's own average, R² is below zero for every model.")).toBeVisible();
  await expect(
    page.getByText(
      "Random forest has an R² of +0.22 (95% CI −0.16 to +0.59): it explains little of the variation. The interval includes zero, so an advantage over the average for everyone is not established at this sample size.",
    ),
  ).toBeVisible();
  await expect(first.getByRole("group", { name: "R² per split for each model" }).getByText("each test set's own average")).toBeVisible();
  // The answer at the top stays in years whatever the experiments show.
  await expect(page.getByRole("group", { name: "MAE with its 95% confidence interval for each model" })).toBeVisible();
});

test("the protocol and the third experiment open on request", async ({ page }) => {
  await page.goto("/en/method");
  const protocol = page.getByRole("region", { name: "Protocol" });
  await expect(protocol.getByText("One fixed seed (42)")).toBeHidden();
  await protocol.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(protocol.getByText("One fixed seed (42)")).toBeVisible();
  await expect(protocol).toContainText("The interval is the corrected resampled t of Nadeau and Bengio");
  await expect(protocol).toContainText("The thesis used paired Wilcoxon tests, which treat the splits as independent");

  const third = page.getByRole("region", { name: "More measurements, same error" });
  await third.locator("summary").click();
  await expect(third.getByRole("table").locator("tbody tr")).toHaveCount(4);
  await expect(third.getByRole("group", { name: "MAE by feature group" })).toBeVisible();
});

test("the limitations are plain text on the about page", async ({ page }) => {
  await page.goto("/en/about");
  const limits = page.getByRole("region", { name: "What this is not" });
  await expect(limits.getByRole("listitem")).toHaveCount(3);
  await expect(limits.getByRole("heading", { name: "It copies a score. It does not measure health." })).toBeVisible();
  await expect(limits.getByRole("heading", { name: "It explains little of the variation." })).toBeVisible();
  await expect(limits).toContainText("lower than that of the average for everyone on 25 of them");
  await expect(limits).toContainText(
    "on 25 of them (the splits overlap), and its R² against that average is +0.22 (95% CI −0.16 to +0.59).",
  );
  await expect(limits).toContainText(
    "The interval includes zero, so an advantage over the average for everyone is not established at this sample size.",
  );
  await expect(limits.getByRole("heading", { name: "It is not medical advice." })).toBeVisible();

  await limits.getByText("All 8 limits").click();
  await expect(limits.getByRole("listitem")).toHaveCount(8);
  await expect(limits).toContainText("It explains little of the variation.");
  await expect(limits).toContainText("The typical error is about 2.51 years.");
  await expect(limits).toContainText(
    "It is a typical error, not a bound: 9 in 10 scans fall within about 4.8 years either side of the estimate.",
  );
  await expect(limits).toContainText("It is not medical advice.");
});

test("the four steps on the about page open one at a time, by pointer and by keyboard @phone", async ({ page }) => {
  await page.goto("/en/about");
  const steps = page.getByRole("tablist", { name: "From a scan to an age gap in four steps" });
  await expect(steps.getByRole("tab")).toHaveCount(4);
  await expect(steps.getByRole("tab", { name: /The scanner measures a body/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("Electrodes send a weak current");

  await steps.getByRole("tab", { name: /100 trees vote/ }).click();
  await expect(page.getByRole("tabpanel")).toContainText("A random forest was trained");

  await page.keyboard.press("ArrowRight");
  await expect(steps.getByRole("tab", { name: /The average is the estimate/ })).toBeFocused();
  await expect(page.getByRole("tabpanel")).toContainText("The forest's answer is the mean of its trees.");
  await expect(page.getByRole("img", { name: "Diagram of the path from a scan to an age gap" })).toBeVisible();
});

for (const locale of ["en", "bg"]) {
  test.describe(`method page at 390 px, ${locale}`, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test(`every expander keeps its title, action and mark inside the card @phone`, async ({ page }) => {
      await page.goto(`/${locale}/method`);
      const cards = await page.locator("main details").evaluateAll((nodes) =>
        nodes.map((card) => {
          const box = card.getBoundingClientRect();
          const summary = card.querySelector("summary")!;
          const style = getComputedStyle(summary);
          const inner = box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const outside = [...summary.querySelectorAll("*")]
            .filter((child) => {
              const rect = child.getBoundingClientRect();
              return (
                rect.left < box.left - 0.5 || rect.right > box.right + 0.5 || rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5
              );
            })
            .map((child) => child.tagName.toLowerCase());
          const title = summary.querySelector("h2, h3")!;
          return { id: title.id, outside, share: title.getBoundingClientRect().width / inner };
        }),
      );
      expect(cards.length).toBeGreaterThanOrEqual(4);
      for (const card of cards) {
        expect(card.outside, `${card.id} children outside the card`).toEqual([]);
      }
      for (const card of cards.filter((entry) => /^exp\d-title$/.test(entry.id))) {
        expect(card.share, `${card.id} share of the card's inner width`).toBeGreaterThanOrEqual(0.6);
      }
    });

    test(`the interval chart clips none of its tick labels @phone`, async ({ page }) => {
      await page.goto(`/${locale}/method`);
      const chart = page.locator("main svg[role=group]").first();
      await expect(chart).toBeVisible();
      await expect(chart.locator("text.tabular").first()).toBeVisible();
      const clipped = await chart.evaluate((svg) => {
        const box = svg.getBoundingClientRect();
        return [...svg.querySelectorAll("text.tabular")]
          .map((label) => ({ text: label.textContent, rect: label.getBoundingClientRect() }))
          .filter(({ rect }) => rect.left < box.left - 0.5 || rect.right > box.right + 0.5)
          .map(({ text }) => text);
      });
      expect(clipped).toEqual([]);
    });
  });
}

test("the method page says once how the error figures and the ranges group the scans without a client code", async ({ page }) => {
  await page.goto("/en/method");
  const ranges = page.getByRole("region", { name: "How the ranges are made" });
  await ranges.locator("summary").click();
  await expect(ranges).toContainText(
    "The error figures on this page set the 103 scans without a client code aside as one block, so they always land on the same side of a split. The ranges treat each of those scans as its own group.",
  );
  await expect(page.getByText("set the 103 scans without a client code aside as one block")).toHaveCount(1);
});

test("the landing page gives the typical error as a figure, not a bound, and R² against the average for everyone", async ({ page }) => {
  await page.goto("/en");
  const numbers = page.getByRole("region", {
    name: "A typical error of about two and a half years, and little of the variation explained",
  });
  await numbers.locator("summary").click();
  await expect(numbers).toContainText("It is not a bound: 9 in 10 scans fall within about 4.8 years either side of the estimate.");
  await expect(numbers.getByRole("heading", { name: "Explains little of the variation" })).toBeVisible();
  await expect(numbers).toContainText("+0.22");
  await expect(numbers).toContainText("Lower typical error than that average on 25 of 30 overlapping splits of unseen clients.");
  await expect(numbers).toContainText("The 95% interval includes zero: no advantage over that average is established.");
  await expect(numbers).toContainText("95% confidence interval 1.43 to 3.59");
  await expect(numbers).not.toContainText("±2.5");
});
