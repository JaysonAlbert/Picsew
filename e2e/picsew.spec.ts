import { test, expect, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const demoVideoPath = path.join(repoRoot, "demo.MP4");
const testVideoPath = path.join(repoRoot, "test-video.mp4");
const runVideoE2E = process.env.PICSEW_VIDEO_E2E === "1";
const videoE2ESkipReason =
  "Set PICSEW_VIDEO_E2E=1 and run with a codec-capable Chrome browser.";
const onboardingStorageKey = "picsew:onboarding-seen:v1";
const demoVideoExpectations = [
  {
    fileName: "demo.MP4",
    videoPath: demoVideoPath,
    stats: { lowResFrames: 42, candidateKeyframes: 4, finalKeyframes: 4 },
  },
  {
    fileName: "demo1.mp4",
    videoPath: path.join(repoRoot, "demo1.mp4"),
    stats: { lowResFrames: 97, candidateKeyframes: 19, finalKeyframes: 19 },
  },
  {
    fileName: "demo2.mp4",
    videoPath: path.join(repoRoot, "demo2.mp4"),
    stats: { lowResFrames: 117, candidateKeyframes: 32, finalKeyframes: 32 },
  },
  {
    fileName: "demo3.mp4",
    videoPath: path.join(repoRoot, "demo3.mp4"),
    stats: { lowResFrames: 64, candidateKeyframes: 9, finalKeyframes: 8 },
  },
  {
    fileName: "demo4.mp4",
    videoPath: path.join(repoRoot, "demo4.mp4"),
    stats: { lowResFrames: 163, candidateKeyframes: 38, finalKeyframes: 38 },
  },
] as const;

type ProcessingStats = {
  lowResFrames: number;
  candidateKeyframes: number;
  finalKeyframes: number;
};

async function mockAnalytics(page: Page) {
  await page.route("https://picsew.ibotcloud.top/**", async (route) => {
    const url = route.request().url();

    if (url.includes("/ga/js")) {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "",
      });
      return;
    }

    await route.fulfill({
      status: 204,
      contentType: "text/plain",
      body: "",
    });
  });
}

async function waitForProcessingVideoMetadata(page: Page) {
  await page.waitForFunction(() => {
    const processingVideo = document.querySelector("video.hidden");

    return (
      processingVideo instanceof HTMLVideoElement &&
      processingVideo.readyState >= HTMLMediaElement.HAVE_METADATA &&
      processingVideo.videoWidth > 0 &&
      processingVideo.videoHeight > 0
    );
  });
}

function extractProcessingStats(consoleLogs: string[]): ProcessingStats {
  const lowResLog = consoleLogs.find((log) =>
    log.includes("Successfully extracted"),
  );
  const candidateLog = consoleLogs.find((log) =>
    log.includes("candidate keyframes"),
  );
  const finalLog = consoleLogs.find((log) =>
    log.includes("final keyframes after filtering"),
  );

  const lowResFrames = lowResLog?.match(
    /Successfully extracted (\d+) low-res frames\./,
  );
  const candidateKeyframes = candidateLog?.match(
    /Selected (\d+) candidate keyframes\./,
  );
  const finalKeyframes = finalLog?.match(
    /Selected (\d+) final keyframes after filtering\./,
  );

  expect(
    lowResFrames?.[1],
    `Missing low-res frame log in: ${consoleLogs.join("\n")}`,
  ).toBeTruthy();
  expect(
    candidateKeyframes?.[1],
    `Missing candidate keyframe log in: ${consoleLogs.join("\n")}`,
  ).toBeTruthy();
  expect(
    finalKeyframes?.[1],
    `Missing final keyframe log in: ${consoleLogs.join("\n")}`,
  ).toBeTruthy();

  const lowResFrameCount = lowResFrames?.[1];
  const candidateKeyframeCount = candidateKeyframes?.[1];
  const finalKeyframeCount = finalKeyframes?.[1];

  if (!lowResFrameCount || !candidateKeyframeCount || !finalKeyframeCount) {
    throw new Error(
      "Failed to extract processing statistics from console logs",
    );
  }

  return {
    lowResFrames: parseInt(lowResFrameCount, 10),
    candidateKeyframes: parseInt(candidateKeyframeCount, 10),
    finalKeyframes: parseInt(finalKeyframeCount, 10),
  };
}

/**
 * Helper function to run video processing test with console error detection
 */
async function runVideoProcessingTest(
  page: Page,
  videoPath: string,
  videoName: string,
  waitFor: "complete" | "stats" = "complete",
): Promise<{ consoleLogs: string[]; stats: ProcessingStats }> {
  // Capture console logs and errors
  const consoleLogs: string[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    const text = msg.text();
    consoleLogs.push(text);
    // Capture error-level logs
    if (msg.type() === "error") {
      consoleErrors.push(text);
    }
  });

  // Capture page errors (uncaught exceptions)
  page.on("pageerror", (error: Error) => {
    pageErrors.push(error.message);
  });

  await mockAnalytics(page);
  await page.addInitScript((storageKey) => {
    localStorage.setItem(storageKey, "1");
  }, onboardingStorageKey);
  await page.goto("/");

  // Use setInputFiles for video upload
  await page
    .locator('input[type="file"][accept*="video"]')
    .setInputFiles(videoPath);

  await expect(page.getByText(videoName, { exact: true })).toBeVisible();
  await waitForProcessingVideoMetadata(page);

  const startBtn = page.getByRole("button", { name: /Create screenshot/i });
  await expect(startBtn).toBeEnabled({ timeout: 180_000 });

  await startBtn.click();

  if (waitFor === "complete") {
    await expect(page.getByText("Your screenshot")).toBeVisible({
      timeout: 900_000,
    });
    await expect(
      page.getByRole("button", { name: /Save image/i }),
    ).toBeVisible();
  } else {
    await expect
      .poll(
        () =>
          consoleLogs.some((log) =>
            log.includes("final keyframes after filtering"),
          ),
        {
          timeout: 900_000,
          message:
            "Timed out waiting for final keyframe statistics to appear in logs",
        },
      )
      .toBe(true);
  }

  // Verify no console errors occurred (excluding known environment-specific issues)
  const criticalErrors = consoleErrors.filter(
    (err) =>
      !err.includes("Failed to load video metadata") &&
      !err.includes("Video metadata load timeout") &&
      !err.includes("Video load error"),
  );
  expect(
    criticalErrors,
    `Critical console errors detected: ${criticalErrors.join(", ")}`,
  ).toHaveLength(0);

  // Check for real page errors (not just warnings converted to errors)
  const criticalPageErrors = pageErrors.filter(
    (err) => !err.includes("Failed to load video metadata"),
  );
  expect(
    criticalPageErrors,
    `Page errors detected: ${criticalPageErrors.join(", ")}`,
  ).toHaveLength(0);

  return {
    consoleLogs,
    stats: extractProcessingStats(consoleLogs),
  };
}

test.describe("Picsew", () => {
  test("onboarding appears once and can be dismissed", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await expect(page.getByTestId("app-onboarding")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "A little recording. One long screenshot.",
      }),
    ).toBeVisible();

    await page.screenshot({ path: testInfo.outputPath("onboarding.png") });

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByTestId("app-onboarding")).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("app-onboarding")).toHaveCount(0);
  });

  test("home page shows simplified upload flow", async ({ page }) => {
    await page.addInitScript((storageKey) => {
      window.localStorage.setItem(storageKey, "1");
    }, onboardingStorageKey);

    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Create a screenshot" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Choose a recording" }),
    ).toBeVisible();
    await expect(
      page.getByText("Everything is processed on your device."),
    ).toBeVisible();
  });

  test("feedback page opens from utility menu", async ({ page }) => {
    await mockAnalytics(page);
    await page.addInitScript((storageKey) => {
      window.localStorage.setItem(storageKey, "1");
    }, onboardingStorageKey);
    await page.goto("/");

    await page.getByRole("button", { name: /open menu/i }).click();
    await page.getByRole("button", { name: /feedback/i }).click();
    await expect(page.getByTestId("feedback-page")).toBeVisible();
    await expect(
      page.getByTestId("feedback-page").getByRole("heading", {
        name: "Send Feedback",
      }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /back/i })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("feedback page stays inside the viewport on mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 400, height: 922 });
    await mockAnalytics(page);
    await page.addInitScript((storageKey) => {
      window.localStorage.setItem(storageKey, "1");
    }, onboardingStorageKey);
    await page.goto("/");

    await page.getByRole("button", { name: /open menu/i }).click();
    await page.getByRole("button", { name: /feedback/i }).click();

    const feedbackPage = page.getByTestId("feedback-page");
    await expect(feedbackPage).toBeVisible();

    const dialogBox = await feedbackPage.boundingBox();
    expect(dialogBox).not.toBeNull();
    expect(dialogBox?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(922);
    expect((dialogBox?.y ?? 0) + (dialogBox?.height ?? 0)).toBeGreaterThan(0);
  });

  test("feedback form shows inline validation, hides empty diagnostics, requires explicit beta consent, and offers GitHub fallback", async ({
    page,
  }) => {
    await mockAnalytics(page);
    await page.addInitScript((storageKey) => {
      window.localStorage.setItem(storageKey, "1");
    }, onboardingStorageKey);
    await page.goto("/");

    await page.getByRole("button", { name: /open menu/i }).click();
    await page.getByRole("button", { name: /feedback/i }).click();

    const feedbackPage = page.getByTestId("feedback-page");
    await expect(feedbackPage).toBeVisible();

    // Empty diagnostics box must not appear before uploading a video
    await expect(feedbackPage.getByTestId("feedback-diagnostics")).toHaveCount(
      0,
    );
    await expect(feedbackPage).not.toContainText("Duration: -s");

    // Submitting a 3-character message shows plain inline error and never raw JSON/ZodError
    await feedbackPage.getByLabel("Details").fill("abc");
    await expect(feedbackPage).toContainText("3 / 10");
    await feedbackPage
      .getByRole("button", { name: "Submit", exact: true })
      .click();
    const detailsError = feedbackPage.locator(
      "#feedback-message-feedback [role='alert']",
    );
    await expect(detailsError).toHaveText(
      "Please enter at least 10 characters.",
    );
    await expect(feedbackPage).not.toContainText("ZodError");
    await expect(feedbackPage).not.toContainText('"code"');

    // Switch to Feature request: beta consent is unchecked by default and records willingToTestBeta: false
    await feedbackPage.getByLabel("Category").click();
    await page.getByRole("option", { name: "Feature request" }).click();

    const betaCheckbox = feedbackPage.getByRole("checkbox", {
      name: /willing to test beta/i,
    });
    await expect(betaCheckbox).not.toBeChecked();

    await feedbackPage.getByLabel("Use case").fill("Long receipts");
    await feedbackPage.getByLabel("Requested feature").fill("Batch queue");
    await feedbackPage
      .getByLabel("Details")
      .fill("Allow stitching multiple recordings back to back.");
    await feedbackPage
      .getByRole("button", { name: "Submit", exact: true })
      .click();

    const statusBanner = feedbackPage.getByRole("status");
    await expect(statusBanner).toBeVisible();
    await expect(statusBanner).not.toContainText("Connect a backend endpoint");

    const githubLink = feedbackPage.getByTestId("feedback-github-link");
    await expect(githubLink).toBeVisible();
    const href = await githubLink.getAttribute("href");
    expect(href).toContain(
      "https://github.com/JaysonAlbert/Picsew/issues/new?",
    );
    expect(href).toContain("Batch+queue");
    expect(href?.length ?? 0).toBeLessThan(6000);

    await expect(
      feedbackPage.getByTestId("feedback-copy-report"),
    ).toBeVisible();

    const queuedRecords = await page.evaluate(() => {
      const raw = window.localStorage.getItem("picsew_feedback_queue");
      return raw ? JSON.parse(raw) : [];
    });
    expect(queuedRecords).toHaveLength(1);
    expect(queuedRecords[0].category).toBe("feature_request");
    expect(queuedRecords[0].willingToTestBeta).toBe(false);
  });

  test("[video] demo.mp4: upload through processing to preview", async ({
    page,
  }) => {
    test.skip(!runVideoE2E, videoE2ESkipReason);
    await runVideoProcessingTest(page, demoVideoPath, "demo.MP4");
  });

  test("[video] test-video.mp4: upload through processing to preview", async ({
    page,
  }) => {
    test.skip(!runVideoE2E, videoE2ESkipReason);
    await runVideoProcessingTest(page, testVideoPath, "test-video.mp4");
  });

  for (const { fileName, videoPath, stats } of demoVideoExpectations) {
    test(`[video] ${fileName}: processing stats stay stable`, async ({
      page,
    }) => {
      test.skip(!runVideoE2E, videoE2ESkipReason);
      const result = await runVideoProcessingTest(
        page,
        videoPath,
        fileName,
        "stats",
      );

      expect(result.stats).toEqual(stats);
    });
  }
});
