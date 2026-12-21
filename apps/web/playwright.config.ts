import { defineConfig } from "@playwright/test";

const isolated = process.env.NOVA_RUN_PRIVATE === "1";
const baseURL = isolated ? "http://127.0.0.1:4184" : "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./tests",
  workers: isolated ? 1 : 2,
  testMatch: isolated
    ? ["**/espace.spec.ts", "**/phase3.spec.ts", "**/phase4.spec.ts"]
    : "**/phase1.spec.ts",
  reporter: "list",
  use: {
    baseURL,
    locale: "fr-CA",
    timezoneId: "America/Toronto",
    viewport: { width: 1280, height: 850 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: isolated
    ? {
        command: "node --import tsx src/start.ts",
        cwd: "../private-api",
        env: { NOVA_PORT: "4184", NOVA_TEST_SERVER: "1", NOVA_TEST_PLANNER: "1" },
        url: baseURL,
        timeout: 60000,
        reuseExistingServer: false,
      }
    : {
        command: "node scripts/preview.mjs",
        env: { PORT: "4173", NOVA_HOST: "127.0.0.1" },
        url: baseURL,
        reuseExistingServer: true,
      },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
