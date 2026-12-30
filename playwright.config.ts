import { defineConfig, devices } from "@playwright/test";

const enableVideoE2E = process.env.PICSEW_VIDEO_E2E === "1";

// The commit hook must exercise this checkout, even if another worktree
// already has a dev server running on the usual Playwright port.
const videoGate = process.env.PICSEW_VIDEO_GATE === "1";
const port = videoGate ? 3002 : 3001;
const baseURL = `http://127.0.0.1:${port}`;

// Keep E2E tests deterministic and isolated from any production feedback
// endpoint configured in the outer shell or CI workflow environment.
const webServerEnv: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  ),
);
webServerEnv.VITE_FEEDBACK_ENDPOINT = "";
webServerEnv.VITE_FEEDBACK_ANON_KEY = "";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: videoGate || !!process.env.CI,
  retries: !videoGate && process.env.CI ? 1 : 0,
  workers: 1,
  reporter: videoGate
    ? [["list"], ["./e2e/video-gate-reporter.ts"]]
    : process.env.CI
      ? "line"
      : "list",
  timeout: 900_000,
  use: {
    baseURL,
    locale: "en-US",
    trace: "on-first-retry",
  },
  projects: videoGate
    ? [
        {
          name: "chrome-video",
          grep: /\[video\]/,
          use: { ...devices["Desktop Chrome"], channel: "chrome" },
        },
        {
          name: "chromium",
          testMatch: "floating-overlay.spec.ts",
          use: devices["Desktop Chrome"],
        },
        {
          name: "mobile-webkit",
          testMatch: "floating-overlay.spec.ts",
          use: devices["iPhone 13"],
        },
      ]
    : [
        {
          name: enableVideoE2E ? "chrome-video" : "chromium",
          use: enableVideoE2E
            ? { ...devices["Desktop Chrome"], channel: "chrome" }
            : { ...devices["Desktop Chrome"] },
        },
        ...(!enableVideoE2E
          ? [
              { name: "firefox", use: { ...devices["Desktop Firefox"] } },
              { name: "mobile-webkit", use: { ...devices["iPhone 13"] } },
            ]
          : []),
      ],
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    env: webServerEnv,
    url: baseURL,
    reuseExistingServer: !process.env.CI && !videoGate,
    timeout: 120_000,
  },
});
