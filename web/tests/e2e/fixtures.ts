import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";

type Fixtures = {
  consoleErrors: string[];
  /** Console errors a test expects, for example the browser's own note about a 404 document. */
  allowedConsoleErrors: RegExp[];
};

/** Fails the test when the page logs an error or throws. */
export const test = base.extend<Fixtures>({
  allowedConsoleErrors: [[], { option: true }],
  consoleErrors: [
    async ({ page, allowedConsoleErrors }, use) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") {
          errors.push(message.text());
        }
      });
      page.on("pageerror", (error) => errors.push(String(error)));
      await use(errors);
      const unexpected = errors.filter((error) => !allowedConsoleErrors.some((pattern) => pattern.test(error)));
      expect(unexpected, "console errors").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Automated accessibility rules. Catches regressions; it does not replace a manual pass. */
export async function expectNoAccessibilityViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.nodes.length} nodes`)).toEqual([]);
}

export async function firstClientPath(page: Page, minimumScans = 1): Promise<string> {
  const response = await page.request.get("/api/clients");
  const clients = (await response.json()) as { client_id: string; n_scans: number }[];
  const client = clients.find((candidate) => candidate.n_scans >= minimumScans);
  if (!client) {
    throw new Error(`no client with ${minimumScans} scans`);
  }
  return `/en/report/${client.client_id}`;
}

export const DISCLAIMER = "It is not a clinical measure of biological age";
