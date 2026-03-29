import { defineConfig, devices } from "@playwright/test";

/** Dedicated port so Playwright does not conflict with a local dev server on :3000. */
const E2E_PORT = 3050;
const E2E_ORIGIN = `http://127.0.0.1:${E2E_PORT}`;

/**
 * E2E tests mock upstream API routes (`NEXT_PUBLIC_API_BASE` empty → same-origin `/api/*`).
 * @see `plan/frontend_plan.md` Phase 12
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: E2E_ORIGIN,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev --turbopack -p ${E2E_PORT}`,
    url: E2E_ORIGIN,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
