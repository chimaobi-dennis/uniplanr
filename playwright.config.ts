import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /.*\.e2e\.ts$/, // *.e2e.ts so vitest (which matches *.spec.ts/*.test.ts) never picks these up
  outputDir: "./test-results",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3, // `next dev` compiles on demand; more workers only makes the first hits slower
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL, trace: "retain-on-failure", screenshot: "only-on-failure",
    // Visitors who already declined analytics: the consent banner (fixed, bottom) would otherwise cover chat Send etc. consent.e2e.ts tests the banner itself with an empty state.
    storageState: { cookies: [], origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: "uniplanr.analytics-consent", value: "denied" }] }] },
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 5"], viewport: { width: 375, height: 812 } } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
  // Skipped when E2E_BASE_URL points at an already-running server.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next dev -p ${PORT}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        // Fakes everywhere except accounts (cookie sessions + e2e routes, WS-B). Admin sign-in is the e2e cookie, not ADMIN_DEV_ROLE (that only works while accounts is fake).
        env: { NEXT_TELEMETRY_DISABLED: "1", E2E_AUTH: "1", MODULE_ACCOUNTS: "real", MODULE_ALL: process.env.E2E_MODULE_ALL ?? "fake", ...(process.env.E2E_DATABASE_URL ? { DATABASE_URL: process.env.E2E_DATABASE_URL, APP_ENV: "staging" } : {}), APP_URL: baseURL, NEXT_PUBLIC_APP_URL: baseURL },
      },
});
