import { defineConfig, devices } from "@playwright/test";

const WEB_PORT = 3100;
const API_PORT = 8000;
const VENDOR_PORT = 8765;
const CI = Boolean(process.env.CI);

/**
 * End-to-end tests run against a production build of the site and a real API
 * process serving the bundled demo population.
 *
 *   npm run build && npm run test:e2e
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    // CI runners and containers sit behind proxies that must not intercept localhost.
    launchOptions: { args: ["--no-proxy-server"], executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
  webServer: [
    {
      // Stands in for the scanner vendor's site, so the staff test stays on this machine.
      command: `python tests/vendor_stand_in.py ${VENDOR_PORT}`,
      cwd: "..",
      url: `http://127.0.0.1:${VENDOR_PORT}/healthz`,
      reuseExistingServer: !CI,
      timeout: 30_000,
    },
    {
      command: `python -m uvicorn api.main:app --host 127.0.0.1 --port ${API_PORT}`,
      cwd: "..",
      url: `http://127.0.0.1:${API_PORT}/healthz`,
      env: {
        MPLBACKEND: "Agg",
        RATE_LIMIT_PER_MINUTE: "0",
        STAFF_PASSWORD: "e2e staff password, long enough",
        ANOVATOR_ENDPOINT: `http://127.0.0.1:${VENDOR_PORT}/scan?id={report_id}`,
      },
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
    {
      command: `npm run start -- --port ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}/en`,
      env: { API_URL: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
