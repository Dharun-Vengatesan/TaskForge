import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45_000,
  retries: 0,
  use: {
    ...(process.env["CI"] ? {} : { channel: "chrome" }),
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
});
