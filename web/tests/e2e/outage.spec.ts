import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "./fixtures";

/**
 * An API outage longer than the wake-up retries must not replace good cached
 * pages with the outage note. This test needs an API it can stop, so it builds
 * and serves its own copy of the site beside the one the other tests share:
 * build with the API up, stop the API, let the refresh window pass, and read
 * every cached page twice. Then a route with no saved copy yet, which Next
 * answers with a 500 showing the error page and does not save, so the route is
 * right again once the API is back.
 *
 * Next requires a page's `revalidate` to be a literal, so the window is
 * shortened in this copy's prerender manifest, which the server reads it from,
 * not in the code.
 *
 * That a visit asked for a refresh is read from the response: Next marks a page
 * it served while starting a refresh in the background with `x-nextjs-cache:
 * STALE`. The build can also leave the API's answers in Next's fetch cache,
 * fresh for five minutes, and a refresh that finds them there renders without
 * calling the API, so the outage would go untested. That cache is removed
 * before the server starts, and each refresh then has to reach the API and is
 * refused, which the server logs.
 */

const WEB = path.resolve(__dirname, "../..");
const ROOT = path.resolve(WEB, "..");
const DIST = ".next-outage";
const API_PORT = 8011;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_PORT = 3111;
const WINDOW_SECONDS = 3;
const ORIGIN = `http://localhost:${WEB_PORT}`;
const CACHED = ["/en", "/bg", "/en/report", "/en/population", "/en/method", "/en/about", "/en/scan", "/en/staff"];
const OUTAGE_TITLE = /The model service is not answering|Услугата с модела не отговаря/;

test.describe.configure({ mode: "serial" });
// With the API down: the browser's note about failed requests (the warm-up, a 500 or 404 document) and the staff page's session check.
const API_DOWN_ERRORS = /Failed to load resource|staff\/session failed: 500/;
test.use({ allowedConsoleErrors: [API_DOWN_ERRORS] });

let api: ChildProcess | null = null;
let web: ChildProcess | null = null;
/** What the server has written to each of its streams, kept whole so a line split across chunks still counts. */
const serverOutput = { stdout: "", stderr: "" };
/** Calls the server made to the API and had refused. */
function refused(): number {
  return Object.values(serverOutput).reduce((count, text) => count + text.split("ECONNREFUSED").length - 1, 0);
}
/** A demo client whose report the build pre-rendered. */
let demoReport = "";

function start(command: string, args: string[], cwd: string, env: Record<string, string>): ChildProcess {
  // Its own process group, so stopping it also stops the workers it starts.
  return spawn(command, args, { cwd, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
}

async function stop(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null || child.pid === undefined) {
    return;
  }
  const exited = new Promise((resolve) => child.once("exit", resolve));
  process.kill(-child.pid, "SIGTERM");
  await exited;
}

async function waitFor(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) {
        return;
      }
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${url} did not come up`);
}

function run(command: string, args: string[], cwd: string, env: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} failed:\n${output.slice(-4000)}`)),
    );
  });
}

async function startApi(): Promise<void> {
  api = start("python", ["-m", "uvicorn", "api.main:app", "--host", "127.0.0.1", "--port", String(API_PORT)], ROOT, {
    MPLBACKEND: "Agg",
    RATE_LIMIT_PER_MINUTE: "0",
  });
  await waitFor(`${API_URL}/healthz`, 120_000);
}

test.beforeAll(async () => {
  test.setTimeout(600_000);
  await startApi();

  // The build points next-env.d.ts and tsconfig.json at its own types; both are put back as they were.
  const touched = ["next-env.d.ts", "tsconfig.json"].map((file) => path.join(WEB, file));
  const before = touched.map((file) => readFileSync(file, "utf8"));
  try {
    // The build empties its own directory first.
    await run("npx", ["next", "build"], WEB, { NEXT_DIST_DIR: DIST, API_URL: API_URL });
  } finally {
    touched.forEach((file, index) => writeFileSync(file, before[index]!));
  }
  const manifestPath = path.join(WEB, DIST, "prerender-manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    routes: Record<string, { initialRevalidateSeconds: number | false }>;
  };
  demoReport = Object.keys(manifest.routes).find((route) => route.startsWith("/en/report/c_")) ?? "";
  expect(demoReport, "the build pre-rendered the demo reports").not.toBe("");
  for (const route of Object.values(manifest.routes)) {
    if (route.initialRevalidateSeconds) {
      route.initialRevalidateSeconds = WINDOW_SECONDS;
    }
  }
  writeFileSync(manifestPath, JSON.stringify(manifest));
  // Answers the build cached would let a refresh render without the API.
  rmSync(path.join(WEB, DIST, "cache", "fetch-cache"), { recursive: true, force: true });

  await stop(api);
  api = null;
  web = start("npx", ["next", "start", "--port", String(WEB_PORT)], WEB, { NEXT_DIST_DIR: DIST, API_URL: API_URL });
  web.stdout?.on("data", (chunk: Buffer) => (serverOutput.stdout += String(chunk)));
  web.stderr?.on("data", (chunk: Buffer) => (serverOutput.stderr += String(chunk)));
  await waitFor(`${ORIGIN}/robots.txt`, 60_000);
  // Every page from the build is now older than the window, so each visit below asks for a refresh.
  await new Promise((resolve) => setTimeout(resolve, (WINDOW_SECONDS + 1) * 1000));
});

test.afterAll(async () => {
  await stop(web);
  await stop(api);
  try {
    rmSync(path.join(WEB, DIST), { recursive: true, force: true, maxRetries: 5 });
  } catch {
    // macOS sometimes reports a directory busy right after the server stops; the next build empties it anyway.
  }
});

test("every cached page keeps its good copy while the API is down", async ({ page }) => {
  test.setTimeout(120_000);
  for (const route of [...CACHED, demoReport]) {
    for (const visit of [1, 2]) {
      const before = refused();
      const response = await page.goto(`${ORIGIN}${route}`);
      expect(response?.status(), `${route}, visit ${visit}`).toBe(200);
      if (visit === 1) {
        expect(response?.headers()["x-nextjs-cache"], `${route}: the first visit starts a refresh`).toBe("STALE");
      }
      await expect(page.getByRole("heading", { level: 1 }), `${route}, visit ${visit}`).not.toHaveText(OUTAGE_TITLE);
      // The footer still carries the served model's facts, which come from the API.
      await expect(page.locator("footer dl"), `${route}, visit ${visit}`).toBeVisible();
      if (visit === 1) {
        // The refresh the first visit asked for has called the API and been refused, so the second sees what Next
        // kept. (After a failed refresh Next waits a little before trying again, so the second visit asks for none.)
        await expect.poll(refused, { message: `${route}: the refresh did not reach for the API` }).toBeGreaterThan(before);
      }
    }
  }
});

test("a report link that names a scan, rendered per visit, shows the outage note", async ({ page }) => {
  const response = await page.goto(`${ORIGIN}${demoReport}?scan=s_any`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(OUTAGE_TITLE);
  await expect(page.locator("footer dl")).toHaveCount(0);
});

test.describe("a route with no saved copy", () => {
  // The error page logs what it caught: React's note that the server render failed (#441).
  test.use({ allowedConsoleErrors: [new RegExp(`${API_DOWN_ERRORS.source}|Minified React error #441`)] });

  test("fails without saving the failure, and is right once the API is back", async ({ page }) => {
    test.setTimeout(180_000);
    const route = "/en/report/c_000000000000";
    for (const visit of [1, 2]) {
      const response = await page.goto(`${ORIGIN}${route}`);
      expect(response?.status(), `visit ${visit}`).toBe(500);
      await expect(page.getByRole("heading", { level: 1 }), `visit ${visit}`).toHaveText(OUTAGE_TITLE);
      await expect(page.getByRole("button", { name: "Try again" }), `visit ${visit}`).toBeVisible();
    }
    await startApi();
    const response = await page.goto(`${ORIGIN}${route}`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nothing at this address");
  });
});
