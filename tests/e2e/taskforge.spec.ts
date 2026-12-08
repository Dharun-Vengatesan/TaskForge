import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { expect, test } from "@playwright/test";

const E2E_MONGO_URI = "mongodb://127.0.0.1:27017/taskforge_e2e_test";
const API_PORT = 3019;
const WEB_PORT = 5179;

async function waitForHttpOk(url: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test.describe("TaskForge Dashboard End-to-End (Real Processes)", () => {
  let apiProc: ChildProcess;
  let workerProc: ChildProcess;
  let viteProc: ChildProcess;
  let stderrLog = "";

  test.beforeAll(async () => {
    const rootDir = process.cwd();
    const sharedEnv = {
      ...process.env,
      NODE_ENV: "production",
      LOG_LEVEL: "warn",
      MONGODB_URI: E2E_MONGO_URI,
      QUEUE_DRIVER: "mongo",
      AUTH_REQUIRED: "false",
    };

    apiProc = spawn(process.execPath, [path.resolve(rootDir, "apps/api/dist/server.js")], {
      cwd: rootDir,
      env: {
        ...sharedEnv,
        API_HOST: "127.0.0.1",
        API_PORT: String(API_PORT),
        CORS_ORIGIN: `http://127.0.0.1:${WEB_PORT}`,
      },
      stdio: "pipe",
    });
    apiProc.stderr?.on("data", (d) => {
      stderrLog += `[api] ${String(d)}`;
    });

    workerProc = spawn(process.execPath, [path.resolve(rootDir, "apps/worker/dist/index.js")], {
      cwd: rootDir,
      env: {
        ...sharedEnv,
        WORKER_ID: "worker-e2e-1",
        WORKER_POLL_INTERVAL_MS: "150",
      },
      stdio: "pipe",
    });
    workerProc.stderr?.on("data", (d) => {
      stderrLog += `[worker] ${String(d)}`;
    });

    const webDir = path.resolve(rootDir, "apps", "web");
    const viteBin = path.resolve(webDir, "node_modules", "vite", "bin", "vite.js");
    viteProc = spawn(
      process.execPath,
      [viteBin, "--host", "127.0.0.1", "--port", String(WEB_PORT), "--strictPort"],
      {
        cwd: webDir,
        env: {
          ...process.env,
          VITE_API_BASE_URL: `http://127.0.0.1:${API_PORT}`,
        },
        stdio: "pipe",
      },
    );
    viteProc.stderr?.on("data", (d) => {
      stderrLog += `[vite] ${String(d)}`;
    });

    try {
      await Promise.all([
        waitForHttpOk(`http://127.0.0.1:${API_PORT}/health`),
        waitForHttpOk(`http://127.0.0.1:${WEB_PORT}`),
      ]);
    } catch (err) {
      throw new Error(`${(err as Error).message}\nStderr:\n${stderrLog}`);
    }
  });

  test.afterAll(async () => {
    viteProc?.kill();
    workerProc?.kill();
    apiProc?.kill();
  });

  test("submits a job, observes live completion, and verifies failed-job behaviour", async ({ page }) => {
    const suffix = Date.now().toString().slice(-5);
    const successName = `E2E Analytics ${suffix}`;
    const failName = `E2E Fail ${suffix}`;

    await page.goto(`http://127.0.0.1:${WEB_PORT}`);

    await expect(page.getByText("API Online")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("SSE Live")).toBeVisible({ timeout: 10_000 });

    // Navigate to Jobs explorer
    await page.getByRole("button", { name: "Jobs" }).click();

    // Submit successful job
    const jobForm = page.locator("form").first();
    await jobForm.locator("input").first().fill(successName);
    await jobForm.locator("select").first().selectOption("data.process");
    await jobForm.locator("textarea").fill('{"items": [10, 20, 30]}');
    await page.getByRole("button", { name: "Enqueue Job" }).click();

    const successRow = page.locator("tr", { hasText: successName });
    await expect(successRow).toBeVisible({ timeout: 10_000 });
    await expect(successRow.getByText("COMPLETED")).toBeVisible({ timeout: 12_000 });

    // Submit failing job with 1 attempt
    await jobForm.locator("input").first().fill(failName);
    await jobForm.locator("select").first().selectOption("email.send");
    await jobForm.locator('input[type="number"]').nth(1).fill("1");
    await jobForm
      .locator("textarea")
      .fill('{"simulateError": true, "errorMessage": "E2E SMTP Failure"}');
    await page.getByRole("button", { name: "Enqueue Job" }).click();

    const failRow = page.locator("tr", { hasText: failName });
    await expect(failRow).toBeVisible({ timeout: 10_000 });
    await expect(failRow.getByText("FAILED")).toBeVisible({ timeout: 12_000 });
  });
});
