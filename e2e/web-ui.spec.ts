import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

// Exercise the real UI and export lifecycle independently of codec availability.
// Real processing is covered separately by the existing [video] scenarios.
async function prepareJourney(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("picsew:onboarding-seen:v1", "1");
    const src = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      "src",
    );
    Object.defineProperty(HTMLMediaElement.prototype, "src", {
      ...src,
      set(value: string) {
        if (!this.classList.contains("hidden")) src?.set?.call(this, value);
      },
    });
    const load = HTMLMediaElement.prototype.load;
    HTMLMediaElement.prototype.load = function () {
      if (
        !(this instanceof HTMLVideoElement) ||
        !this.classList.contains("hidden")
      ) {
        load.call(this);
        return;
      }
      Object.defineProperties(this, {
        duration: { value: 2, configurable: true },
        videoWidth: { value: 720, configurable: true },
        videoHeight: { value: 1280, configurable: true },
      });
      this.dispatchEvent(new Event("loadedmetadata"));
    };
  });
  await page.route("**/src/lib/opencv.ts*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "export async function getOpenCV() { return {}; }",
    }),
  );
  await page.route("**/src/lib/picsew.ts*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export async function processVideo(video, log, canvas, progress) {
        progress(64);
        await new Promise(resolve => setTimeout(resolve, 1200));
        canvas.width = 720; canvas.height = 3600;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 720, 3600);
        ctx.fillStyle = '#087a70'; ctx.fillRect(0, 0, 720, 160);
        ctx.font = 'bold 40px system-ui'; ctx.fillStyle = '#fff';
        ctx.fillText('A weekend in the city', 32, 96);
        for (let i = 0; i < 10; i++) {
          const y = 230 + i * 320;
          ctx.fillStyle = '#202124'; ctx.font = 'bold 30px system-ui';
          ctx.fillText(['Morning coffee', 'A walk by the river', 'Places to remember'][i % 3], 32, y);
          ctx.fillStyle = '#f2f2f7'; ctx.fillRect(32, y + 24, 656, 170);
          ctx.fillStyle = '#5c636b'; ctx.font = '24px system-ui';
          ctx.fillText('Take a moment. Keep the whole story.', 48, y + 90);
        }
        progress(100);
        return "success";
      }`,
    }),
  );
}

async function selectRecording(page: Page) {
  await page.locator('input[type="file"]').setInputFiles({
    name: "weekend-recording.mov",
    mimeType: "video/quicktime",
    buffer: Buffer.from(
      "UI fixture; processing is replaced at module boundary",
    ),
  });
}

for (const appearance of ["large text", "dark"] as const) {
  test(`all three routes remain readable with ${appearance}`, async ({
    page,
  }, testInfo) => {
    await prepareJourney(page);
    await page.setViewportSize(
      appearance === "large text"
        ? { width: 320, height: 568 }
        : { width: 375, height: 667 },
    );
    if (appearance === "dark") await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    if (appearance === "large text")
      await page.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
    await selectRecording(page);
    const create = page.getByRole("button", {
      name: "Create screenshot",
      exact: true,
    });
    await expect(create).toBeEnabled();
    await create.scrollIntoViewIfNeeded();
    await expect(create).toBeInViewport();
    await create.click();
    await expect(page.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "64",
    );
    await page.screenshot({
      path: testInfo.outputPath("processing.png"),
      fullPage: true,
    });
    await expect(
      page.getByRole("heading", { name: "Your screenshot" }),
    ).toBeVisible();
    await expect(page.getByText("Result details", { exact: true })).toHaveCount(
      0,
    );
    const dimensions = await page.evaluate(() => ({
      width: innerWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.width);
    const image = await page
      .getByRole("img", { name: "Generated long screenshot" })
      .boundingBox();
    expect(image?.width).toBeLessThanOrEqual(dimensions.width);
    await page.screenshot({
      path: testInfo.outputPath("preview.png"),
      fullPage: true,
    });
    const reset = page.getByRole("button", { name: "New capture" });
    await reset.scrollIntoViewIfNeeded();
    await expect(reset).toBeInViewport();
    await reset.click();
    await expect(create).toBeDisabled();
  });
}

test("selection, accessible progress, content-first viewer, save and new capture", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  await page.goto("/");
  const create = page.getByRole("button", {
    name: "Create screenshot",
    exact: true,
  });
  await expect(create).toBeDisabled();
  await selectRecording(page);
  await expect(create).toBeEnabled();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(create).toBeDisabled();
  await selectRecording(page);
  await expect(
    page.getByText("weekend-recording.mov", { exact: true }),
  ).toBeVisible();
  await expect(create).toBeEnabled();
  await page.mouse.move(0, 0);

  await page.screenshot({
    path: testInfo.outputPath("upload.png"),
    fullPage: true,
  });
  await create.click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "64",
  );
  await page.screenshot({
    path: testInfo.outputPath("processing.png"),
    fullPage: true,
  });
  await expect(
    page.getByRole("heading", { name: "Your screenshot" }),
  ).toBeVisible();
  await expect(page.getByText("Result details", { exact: true })).toHaveCount(
    0,
  );
  await page.screenshot({
    path: testInfo.outputPath("preview.png"),
    fullPage: true,
  });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save image", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("long-screenshot.png");
  await page.getByRole("button", { name: "New capture" }).click();
  await expect(create).toBeDisabled();
  await expect(
    page.getByText("weekend-recording.mov", { exact: true }),
  ).toHaveCount(0);
});

test("onboarding keeps keyboard focus in the dialog and returns it to import", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  const title = dialog.getByRole("heading", { level: 2 });
  await expect(title).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Continue" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Skip" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Continue" })).toBeFocused();
  await page.screenshot({
    path: testInfo.outputPath("onboarding-keyboard.png"),
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Choose video" }),
  ).toBeFocused();
});

test("OpenCV is not requested on initial mount and loads once on video selection", async ({
  page,
}) => {
  const opencvRequests: string[] = [];
  page.on("request", (request) => {
    if (/opencv/i.test(request.url())) {
      opencvRequests.push(request.url());
    }
  });
  await prepareJourney(page);
  await page.goto("/");

  const create = page.getByRole("button", {
    name: "Create screenshot",
    exact: true,
  });
  await expect(
    page.getByRole("button", { name: "Choose video" }),
  ).toBeVisible();
  await expect(create).toBeDisabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(opencvRequests).toEqual([]);

  await selectRecording(page);
  await expect(create).toBeEnabled();
  expect(opencvRequests).toHaveLength(1);

  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(create).toBeDisabled();
  await selectRecording(page);
  await expect(create).toBeEnabled();
  expect(opencvRequests).toHaveLength(1);
});

test("OpenCV load failure offers a page reload", async ({ page }, testInfo) => {
  await prepareJourney(page);
  let requests = 0;
  await page.route("**/src/lib/opencv.ts*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body:
        requests++ === 0
          ? 'export async function getOpenCV() { throw new Error("init failed"); }'
          : "export async function getOpenCV() {}",
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(requests).toBe(0);
  await selectRecording(page);
  await expect(page.getByRole("alert")).toContainText("Reload the page");
  await page.screenshot({ path: testInfo.outputPath("opencv-recovery.png") });
  await page.getByRole("button", { name: "Reload page" }).click();
  await selectRecording(page);
  await expect(
    page.getByRole("button", { name: "Create screenshot" }),
  ).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("small-screen onboarding remains dismissible at enlarged text", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const dialog = page.getByRole("dialog");
  const continueButton = dialog.getByRole("button", {
    name: "Continue",
    exact: true,
  });
  await expect(continueButton).toBeVisible();
  await continueButton.scrollIntoViewIfNeeded();
  await expect(continueButton).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath("onboarding-large.png"),
    fullPage: true,
  });
  await continueButton.click();
  await expect(dialog).toHaveCount(0);
  const width = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  await page.screenshot({
    path: testInfo.outputPath("upload-large.png"),
    fullPage: true,
  });
});

test("Chinese dark mode keeps the import action reachable", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  await page.addInitScript(() => {
    localStorage.setItem("i18nextLng", "zh");
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "创建长截图" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "创建长截图", exact: true }),
  ).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath("dark-upload.png"),
    fullPage: true,
  });
  const controls = await page.getByRole("button").evaluateAll((buttons) =>
    buttons.map((button) => {
      const r = button.getBoundingClientRect();
      return { width: r.width, height: r.height };
    }),
  );
  for (const control of controls) {
    expect(control.width).toBeGreaterThanOrEqual(44);
    expect(control.height).toBeGreaterThanOrEqual(44);
  }
});

for (const viewport of [
  { width: 640, height: 900 },
  { width: 647, height: 871 },
  { width: 1280, height: 1000 },
  { width: 1440, height: 1400 },
]) {
  test(`desktop ${viewport.width}px keeps actions beside their content across all routes`, async ({
    page,
  }, testInfo) => {
    await prepareJourney(page);
    await page.setViewportSize(viewport);
    await page.goto("/");
    const create = page.getByRole("button", {
      name: "Create screenshot",
      exact: true,
    });
    const privacy = page.getByText("Everything is processed on your device.", {
      exact: true,
    });
    async function expectNearbyActions(previous: typeof privacy) {
      const before = await previous.boundingBox();
      const action = await page.locator(".app-primary-action").boundingBox();
      expect(before).not.toBeNull();
      expect(action).not.toBeNull();
      const gap = action!.y - (before!.y + before!.height);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(32);
    }
    await expect(create).toBeDisabled();
    const createBox = await create.boundingBox();
    expect(createBox).not.toBeNull();
    expect(createBox!.width).toBeGreaterThanOrEqual(160);
    expect(createBox!.width).toBeLessThanOrEqual(280);
    expect(createBox!.height).toBeGreaterThanOrEqual(44);
    await expectNearbyActions(privacy);
    await page.screenshot({ path: testInfo.outputPath("desktop-empty.png") });
    await selectRecording(page);
    await expect(create).toBeEnabled();
    await expectNearbyActions(privacy);
    await page.screenshot({ path: testInfo.outputPath("desktop-upload.png") });
    await create.click();
    await expect(page.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "64",
    );
    const processing = await page
      .getByTestId("processing-stage-card")
      .boundingBox();
    expect(processing).not.toBeNull();
    expect(processing!.height).toBeLessThanOrEqual(360);
    await page.screenshot({
      path: testInfo.outputPath("desktop-processing.png"),
    });
    await expect(
      page.getByRole("heading", { name: "Your screenshot" }),
    ).toBeVisible();
    const viewer = page.getByRole("region", {
      name: "Generated long screenshot",
    });
    await expectNearbyActions(viewer);
    await expect(
      page.getByRole("button", { name: "Save image", exact: true }),
    ).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "New capture", exact: true }),
    ).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath("desktop-preview.png") });
    await expect(page.getByText("Result details", { exact: true })).toHaveCount(
      0,
    );
    const overflow = await page.evaluate(() => ({
      content: document.documentElement.scrollWidth,
      viewport: innerWidth,
    }));
    expect(overflow.content).toBeLessThanOrEqual(overflow.viewport);
    await page.getByRole("button", { name: "New capture" }).click();
    await expect(create).toBeDisabled();
    await expectNearbyActions(privacy);
  });
}

test("narrow mobile keeps the upload action at the bottom without covering content", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const action = await page
    .getByRole("button", {
      name: "Create screenshot",
      exact: true,
    })
    .boundingBox();
  const caption = await page.locator(".product-privacy").boundingBox();
  expect(action).not.toBeNull();
  expect(caption).not.toBeNull();
  expect(action!.y).toBeGreaterThan(caption!.y + caption!.height);
  expect(action!.y + action!.height).toBeGreaterThanOrEqual(820);
  expect(action!.y + action!.height).toBeLessThanOrEqual(844);
  await page.screenshot({ path: testInfo.outputPath("mobile-empty.png") });
});

test("desktop short windows keep actions reachable at enlarged text", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/");
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  await selectRecording(page);
  const create = page.getByRole("button", {
    name: "Create screenshot",
    exact: true,
  });
  await expect(create).toBeEnabled();
  await create.scrollIntoViewIfNeeded();
  await expect(create).toBeInViewport();
  await page.screenshot({
    path: testInfo.outputPath("desktop-large-upload.png"),
    fullPage: true,
  });
  await create.click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "64",
  );
  await expect(
    page.getByRole("heading", { name: "Your screenshot" }),
  ).toBeVisible();
  await expect(page.getByText("Result details", { exact: true })).toHaveCount(
    0,
  );
  const save = page.getByRole("button", { name: "Save image", exact: true });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  const dimensions = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: innerWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
  await page.screenshot({
    path: testInfo.outputPath("desktop-large-preview.png"),
    fullPage: true,
  });
  const reset = page.getByRole("button", { name: "New capture" });
  await reset.scrollIntoViewIfNeeded();
  await expect(reset).toBeInViewport();
  await reset.click();
  await expect(create).toBeDisabled();
});

for (const appearance of ["light", "dark"] as const) {
  test(`technology theme and dominant mobile preview in ${appearance}`, async ({
    page,
  }, testInfo) => {
    await prepareJourney(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ colorScheme: appearance });
    await page.goto("/");
    await selectRecording(page);
    await page
      .getByRole("button", { name: "Create screenshot", exact: true })
      .click();
    const viewer = page.getByRole("region", {
      name: "Generated long screenshot",
    });
    await expect(viewer).toBeVisible();
    await expect(page.getByText("Result details", { exact: true })).toHaveCount(
      0,
    );
    const region = await viewer.boundingBox();
    expect(region!.height).toBeGreaterThanOrEqual(667 * 0.75);
    const image = page.getByRole("img", { name: "Generated long screenshot" });
    const fitted = await image.boundingBox();
    // Public interaction: zoom must actually change rendered width, not just a label.
    await viewer.focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await image.boundingBox())!.width)
      .toBeCloseTo(fitted!.width * 2, 0);
    await viewer.evaluate((element) => {
      element.scrollTop = 300;
      element.scrollLeft = 100;
    });
    expect(
      await viewer.evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath("zoomed-preview.png") });
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await image.boundingBox())!.width)
      .toBeCloseTo(fitted!.width, 0);
    const controls = page.getByRole("button");
    for (const button of await controls.all()) {
      const bounds = await button.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
    }
    const contrast = await page.evaluate(() => {
      const luminance = (color: string) => {
        const channels = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number)
          .map((v) => {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
        return (
          channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722
        );
      };
      const shell = getComputedStyle(document.querySelector(".product-shell")!);
      const action = getComputedStyle(
        document.querySelector(".app-primary-action")!,
      );
      const ratio = (a: string, b: string) => {
        const x = luminance(a),
          y = luminance(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      };
      return {
        text: ratio(shell.color, shell.backgroundColor),
        action: ratio(action.color, action.backgroundColor),
      };
    });
    expect(contrast.text).toBeGreaterThanOrEqual(4.5);
    expect(contrast.action).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({
      path: testInfo.outputPath("technology-preview.png"),
    });
    // The original export is independent of viewer zoom or scroll.
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save image", exact: true }).click();
    const exported = await download;
    expect(exported.suggestedFilename()).toBe("long-screenshot.png");
    const png = await readFile((await exported.path())!);
    expect(png.readUInt32BE(16)).toBe(720);
    expect(png.readUInt32BE(20)).toBe(3600);
    await page
      .getByRole("button", { name: "New capture", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Create screenshot", exact: true }),
    ).toBeDisabled();
  });
}

test("precision studio fixes feedback buttons, anchored menu, theme toggle, and preview zoom button", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  // Capture wide desktop light upload stage
  await page.screenshot({
    path: testInfo.outputPath("precision-desktop-light-upload.png"),
  });

  // Toggle dark mode from header and verify explicit theme attribute
  const themeToggle = page.getByRole("button", {
    name: "Switch to dark mode",
    exact: true,
  });
  await themeToggle.click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: testInfo.outputPath("precision-desktop-dark-upload.png"),
  });

  // Switch back to light mode
  await page
    .getByRole("button", { name: "Switch to light mode", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.mouse.move(0, 0);

  // Verify utility menu anchors close to the menu button and auto-closes on language switch
  const menuButton = page.getByRole("button", { name: /open menu/i });
  await menuButton.click();
  const menuSheet = page.locator("#app-utility-sheet");
  await expect(menuSheet).toBeVisible();
  const triggerBox = await menuButton.boundingBox();
  const sheetBox = await menuSheet.boundingBox();
  expect(triggerBox).not.toBeNull();
  expect(sheetBox).not.toBeNull();
  expect(
    Math.abs(
      sheetBox!.x + sheetBox!.width - (triggerBox!.x + triggerBox!.width),
    ),
  ).toBeLessThanOrEqual(4);
  await page.screenshot({
    path: testInfo.outputPath("precision-desktop-menu.png"),
  });

  // Switch language inside menu -> menu closes automatically
  await menuSheet.getByRole("button", { name: "中文", exact: true }).click();
  await expect(menuSheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "创建长截图" })).toBeVisible();

  // Switch back to English and open Feedback page
  await page.getByRole("button", { name: "打开菜单" }).click();
  await page
    .locator("#app-utility-sheet")
    .getByRole("button", { name: "English", exact: true })
    .click();
  await expect(page.locator("#app-utility-sheet")).toHaveCount(0);
  await page.getByRole("button", { name: /open menu/i }).click();
  await page.getByRole("button", { name: /feedback/i }).click();

  // Verify Submit and Cancel stay cleanly inside feedback card without overflow or wrapping
  const feedbackCard = page.getByTestId("feedback-page");
  await expect(feedbackCard).toBeVisible();
  const cardBox = await feedbackCard.boundingBox();
  const submitBox = await feedbackCard
    .getByRole("button", { name: "Submit", exact: true })
    .boundingBox();
  const cancelBox = await feedbackCard
    .getByRole("button", { name: "Cancel", exact: true })
    .boundingBox();
  expect(cardBox).not.toBeNull();
  expect(submitBox).not.toBeNull();
  expect(cancelBox).not.toBeNull();
  expect(submitBox!.width).toBeGreaterThanOrEqual(120);
  expect(submitBox!.height).toBeLessThanOrEqual(72);
  expect(cancelBox!.x + cancelBox!.width).toBeLessThanOrEqual(
    cardBox!.x + cardBox!.width,
  );
  await page.screenshot({
    path: testInfo.outputPath("precision-desktop-feedback.png"),
  });

  // Return to upload and test M3 ready thumbnail, processing segments, and centered preview reading width
  await page.getByRole("button", { name: /back/i }).click();
  await selectRecording(page);
  await expect(page.locator(".product-video-thumb")).toBeVisible();
  await expect(page.locator(".product-meta-chip")).toHaveCount(3);
  await page.screenshot({
    path: testInfo.outputPath("m3-desktop-upload-ready.png"),
  });
  await page
    .getByRole("button", { name: "Create screenshot", exact: true })
    .click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "64",
  );
  await expect(page.locator(".product-seg-pill")).toHaveCount(4);
  const procBox = await page.getByTestId("processing-stage-card").boundingBox();
  expect(procBox).not.toBeNull();
  expect(procBox!.height).toBeLessThanOrEqual(360);
  await page.screenshot({
    path: testInfo.outputPath("m3-desktop-processing.png"),
  });
  const image = page.getByRole("img", { name: "Generated long screenshot" });
  await expect(image).toBeVisible();
  const fitted = await image.boundingBox();
  expect(fitted).not.toBeNull();
  expect(fitted!.width).toBeLessThanOrEqual(520);
  await page.screenshot({
    path: testInfo.outputPath("m3-desktop-preview.png"),
  });
  await page.getByRole("button", { name: "Zoom to 2×", exact: true }).click();
  await expect
    .poll(async () => (await image.boundingBox())!.width)
    .toBeCloseTo(fitted!.width * 2, 0);
  await page.getByRole("button", { name: "Fit width", exact: true }).click();
  await expect
    .poll(async () => (await image.boundingBox())!.width)
    .toBeCloseTo(fitted!.width, 0);
});

test("upload rejection alerts, empty-MIME video acceptance, processing cancel, and typed failure feedback link", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  let callCount = 0;
  await page.route("**/src/lib/picsew.ts*", (route) => {
    callCount += 1;
    return route.fulfill({
      contentType: "application/javascript",
      body: `let runs = 0;
      export async function processVideo(video, log, canvas, progress, algorithm, onFailureReason, signal) {
        runs += 1;
        progress(35);
        if (runs === 1) {
          return await new Promise((resolve) => {
            const onAbort = () => resolve("cancelled");
            if (signal?.aborted) return resolve("cancelled");
            signal?.addEventListener("abort", onAbort, { once: true });
          });
        }
        return "no_scrolling_motion";
      }`,
    });
  });

  await page.goto("/");

  // 1. Unsupported file triggers inline alert
  await page.locator('input[type="file"]').setInputFiles({
    name: "screenshot.png",
    mimeType: "image/png",
    buffer: Buffer.from("not a video"),
  });
  await expect(page.getByRole("alert")).toContainText("Unsupported file type");
  await page.screenshot({
    path: testInfo.outputPath("upload-unsupported-alert.png"),
  });

  // 2. Empty-MIME .mp4 is accepted and clears the alert
  await page.locator('input[type="file"]').setInputFiles({
    name: "empty-mime-recording.mp4",
    mimeType: "",
    buffer: Buffer.from("empty mime video fixture"),
  });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByText("empty-mime-recording.mp4", { exact: true }),
  ).toBeVisible();

  // 3. Cancel during processing returns to upload without an error banner
  await page
    .getByRole("button", { name: "Create screenshot", exact: true })
    .click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "35",
  );
  const cancelBtn = page.getByRole("button", { name: "Cancel", exact: true });
  await expect(cancelBtn).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("processing-with-cancel.png"),
  });
  await cancelBtn.click();
  await expect(page.getByTestId("upload-stage-card")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  // 4. Retry hits no_scrolling_motion -> typed error banner + inline Report issue button
  await page
    .getByRole("button", { name: "Create screenshot", exact: true })
    .click();
  const banner = page.getByTestId("upload-error-banner");
  await expect(banner).toContainText("No scrolling motion detected");
  const reportBtn = page.getByTestId("upload-report-issue");
  await expect(reportBtn).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("upload-typed-failure-alert.png"),
  });

  // 5. Clicking Report issue opens FeedbackPage
  await reportBtn.click();
  await expect(page.getByTestId("feedback-page")).toBeVisible();
  expect(callCount).toBeGreaterThanOrEqual(1);
});

test("typed stitching failure shows inline recovery banner, opens feedback with logs, and clears on reset", async ({
  page,
}, testInfo) => {
  await prepareJourney(page);
  await page.route("**/src/lib/picsew.ts*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export async function processVideo(video, log) {
        log("Extracting frames using seek method...");
        log("No consistent scrolling window detected.");
        return "no_scrolling_motion";
      }`,
    }),
  );
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/");
  await selectRecording(page);
  await page
    .getByRole("button", { name: "Create screenshot", exact: true })
    .click();

  const banner = page.getByTestId("upload-error-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute(
    "data-failure-code",
    "no_scrolling_motion",
  );
  await expect(banner).toContainText("No scrolling motion detected");
  await expect(banner).toContainText(
    "Record a steady vertical scroll with visible overlap, then try again.",
  );
  await expect(
    page.getByText("weekend-recording.mov", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Try again", exact: true }),
  ).toBeEnabled();
  await page.screenshot({
    path: testInfo.outputPath("typed-error-banner-light.png"),
  });

  await page.getByTestId("upload-report-issue").click();
  const feedbackPage = page.getByTestId("feedback-page");
  await expect(feedbackPage).toBeVisible();
  await expect(feedbackPage).toContainText("Logs: 2");
  await expect(feedbackPage.getByLabel("Error details")).toHaveValue(
    /no_scrolling_motion/,
  );

  await page.getByRole("button", { name: "Back" }).click();
  await expect(banner).toBeVisible();
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await page.screenshot({
    path: testInfo.outputPath("typed-error-banner-dark.png"),
  });
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByTestId("upload-error-banner")).toHaveCount(0);
});
