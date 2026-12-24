import { test, versions, startMeasurement } from "./video-comparison";
import { verifyDocument } from "./document-coverage";
import { expect, type Locator } from "@playwright/test";
import { existsSync, writeFileSync } from "node:fs";
import { recordingPath } from "./video-fixtures";

const runRecordings = process.env.PICSEW_VIDEO_E2E === "1";

// Scroll distances measured independently in the source at stationary pauses.
// The two paused chat recordings use overlapping bands through the footer.
// The smaller desktop recordings use landmarks between fast flicks.
type ScrollSample = [seconds: number, offset: number];
const scrollSamples: Record<string, ScrollSample[]> = {
  "demo1.mp4": [
    [0.5, 0],
    [4.65, 515],
    [7.05, 1426],
    [9.8, 2576],
    [10.5, 3195],
    [12.1, 3940],
    [14, 5231],
    [15.6, 5657],
  ],
  "demo2.mp4": [
    [0.5, 0],
    [3, 652],
    [4.6, 1798],
    [5.4, 2460],
    [6.7, 3691],
    [9.1, 4862],
    [9.8, 5197],
    [12.85, 7312],
    [17.1, 10600],
    [18.8, 10898],
  ],
  "fixtures/recordings/scroll-2026-12-24-08-26-48.mp4": [
    [0.5, 0],
    [2, 602],
    [3.5, 1250],
    [4.75, 1831],
    [5.75, 2268],
    [6.75, 2858],
    [8, 3296],
  ],
  "fixtures/recordings/scroll-2026-12-24-08-28-04.mp4": [
    [0.5, 0],
    [3, 690],
    [5, 1455],
    [8, 2223],
    [10, 2968],
    [12.25, 3256],
  ],
};

// Native dimensions plus travel measured over consecutive original frames.
const documentSizes: Record<string, [number, number]> = {
  "demo.MP4": [1206, 5004],
  "demo1.mp4": [1018, 6601],
  "demo2.mp4": [880, 11842],
  "demo3.mp4": [1206, 7568],
  "demo4.mp4": [1206, 30707],
  "demo5.mp4": [1206, 12027],
  "test-video.mp4": [756, 1885],
  "fixtures/recordings/floating-arrow-2026-10-01.mp4": [1206, 8108],
};

test.describe("existing real recording outputs [video]", () => {
  // Local codec recordings are explicitly opt-in and include ignored user samples.
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(
    !runRecordings,
    "Opt in with PICSEW_VIDEO_E2E=1 and a codec-capable browser.",
  );
  for (const version of versions)
    for (const fileName of [
      ...Object.keys(documentSizes),
      ...Object.keys(scrollSamples).filter((name) => !documentSizes[name]),
    ]) {
      const samples = scrollSamples[fileName];
      const check = samples
        ? "preserves continuous text through the footer"
        : "preserves the measured document extent";

      test(`${version} ${fileName} ${check}`, async ({ page }, testInfo) => {
        const videoPath = recordingPath(fileName);
        testInfo.annotations.push({ type: version, description: fileName });
        await page.route("**/__recording_reference", (route) =>
          route.fulfill({ path: videoPath }),
        );
        expect(
          existsSync(videoPath),
          `Required local recording missing: ${fileName}`,
        ).toBe(true);
        await page.addInitScript(() => {
          localStorage.setItem("picsew:onboarding-seen:v1", "1");
        });
        await page.route("https://picsew.ibotcloud.top/**", (route) =>
          route.fulfill({ status: 204, body: "" }),
        );
        const logs: string[] = [];
        page.on("console", (message) => {
          if (message.type() === "log") logs.push(message.text());
        });
        await page.goto(version === "v2" ? "/?algorithm=v2" : "/");
        await page.locator('input[type="file"]').setInputFiles(videoPath);
        await expect(
          page.getByRole("button", { name: "Create screenshot", exact: true }),
        ).toBeEnabled({ timeout: 180_000 });
        const finish = startMeasurement(page, version, fileName);
        await page
          .getByRole("button", { name: "Create screenshot", exact: true })
          .click();
        await expect(
          page.getByRole("heading", { name: "Your screenshot" }),
        ).toBeVisible({ timeout: 300_000 });
        const result = page.getByRole("img", {
          name: "Generated long screenshot",
        });
        await expect(result).toBeVisible();
        finish();
        const output = await result.evaluate(async (image, fileName) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 1;
          const context = canvas.getContext("2d")!;
          context.drawImage(image as HTMLImageElement, 0, 0, 1, 1);
          let arrowRows: number[] = [];
          if (fileName.endsWith("floating-arrow-2026-10-01.mp4")) {
            // The original button's fixed position is measured in the input clip.
            // Match its upper glyph too: a cropped duplicate is still a defect.
            const source = document.createElement("video");
            source.muted = true;
            source.src = URL.createObjectURL(
              await (await fetch("/__recording_reference")).blob(),
            );
            await new Promise<void>((resolve, reject) => {
              source.onloadeddata = () => resolve();
              source.onerror = () =>
                reject(new Error("Cannot decode arrow oracle"));
              source.load();
            });
            await new Promise<void>((resolve) => {
              source.onseeked = () => resolve();
              source.currentTime = 0.5;
            });
            const glyph = document.createElement("canvas");
            glyph.width = 50;
            glyph.height = 34;
            const glyphContext = glyph.getContext("2d")!;
            glyphContext.drawImage(source, 578, 2100, 50, 34, 0, 0, 50, 34);
            const template = glyphContext.getImageData(0, 0, 50, 34).data;
            const dark: number[] = [],
              light: number[] = [];
            for (let i = 0; i < 50 * 34; i++)
              (template[i * 4]! < 60 ? dark : light).push(i);
            if (dark.length < 200 || dark.length > 600)
              throw new Error("Original arrow oracle is missing");
            canvas.width = (image as HTMLImageElement).naturalWidth;
            canvas.height = (image as HTMLImageElement).naturalHeight;
            context.drawImage(image as HTMLImageElement, 0, 0);
            const strip = context.getImageData(578, 0, 50, canvas.height).data;
            const hits: number[] = [];
            for (let y = 0; y <= canvas.height - 34; y++) {
              const start = y * 50;
              const blackMatches = dark.filter(
                (i) => strip[(start + i) * 4]! < 60,
              ).length;
              const whiteErrors = light.filter(
                (i) => strip[(start + i) * 4]! < 60,
              ).length;
              if (
                blackMatches / dark.length > 0.92 &&
                whiteErrors / light.length < 0.055
              )
                hits.push(y);
            }
            arrowRows = hits.filter((y, i) => i === 0 || y > hits[i - 1]! + 2);
            URL.revokeObjectURL(source.src);
            source.removeAttribute("src");
            source.load();
          }
          return {
            arrowRows,
            width: (image as HTMLImageElement).naturalWidth,
            height: (image as HTMLImageElement).naturalHeight,
            src: (image as HTMLImageElement).src,
            hasPixels: context.getImageData(0, 0, 1, 1).data[3]! > 0,
          };
        }, fileName);
        expect(output.hasPixels).toBe(true);
        expect(output.width).toBeGreaterThan(100);
        expect(output.height).toBeGreaterThan(100);
        expect(
          logs.filter((line) =>
            /Error processing video|Frame extraction failed|Error: No/.test(
              line,
            ),
          ),
        ).toEqual([]);
        writeFileSync(
          testInfo.outputPath("stitched.png"),
          Buffer.from(output.src.split(",")[1]!, "base64"),
        );
        writeFileSync(
          testInfo.outputPath("diagnostics.json"),
          JSON.stringify(
            {
              fileName,
              width: output.width,
              height: output.height,
              arrowRows: output.arrowRows,
              logs,
            },
            null,
            2,
          ),
        );
        const expected = documentSizes[fileName] ?? [
          1206,
          2622 + samples!.at(-1)![1],
        ];
        expect([output.width, output.height]).toEqual(expected);
        expect(logs.includes("Web algorithm V2")).toBe(version === "v2");
        await checkScrollSamples(result, samples);
        const coverage = await verifyDocument(result, fileName);
        writeFileSync(
          testInfo.outputPath("coverage.json"),
          JSON.stringify(coverage),
        );
        // Only this source has a measured fixed-arrow oracle. Its final footer
        // control lacks a clean source; repeated body controls must be absent.
        expect(output.arrowRows).toHaveLength(
          fileName.endsWith("floating-arrow-2026-10-01.mp4") ? 1 : 0,
        );
        expect(output.arrowRows.every((y) => y > output.height - 600)).toBe(
          true,
        );
      });
    }
});

async function checkScrollSamples(
  result: Locator,
  samples: ScrollSample[] | undefined,
) {
  if (!samples) return;

  const errors = await result.evaluate(async (image, samples) => {
    const source = document.createElement("video");
    source.muted = true;
    const blob = await (await fetch("/__recording_reference")).blob();
    source.src = URL.createObjectURL(blob);
    const canvas = document.createElement("canvas");
    const desktop = (image as HTMLImageElement).naturalWidth < 1100;
    const top = desktop ? 290 : 700;
    canvas.width = (image as HTMLImageElement).naturalWidth - 146;
    canvas.height = 2000;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const errors = [];
    for (const [time, offset] of samples) {
      await new Promise<void>((resolve, reject) => {
        source.onseeked = () => resolve();
        source.onerror = () => reject(new Error("Cannot decode scroll sample"));
        source.currentTime = time;
      });
      // Avoid viewport chrome and the moving scroll indicator. Include
      // the fixed footer only at the final resting position.
      const height = desktop ? 340 : time === samples.at(-1)![0] ? 1900 : 1200;
      ctx.drawImage(source, -73, -top);
      const expected = ctx.getImageData(0, 0, canvas.width, height).data;
      // Desktop recordings have fractional-pixel text motion. Allow two
      // rows of sampling variation, keeping the exact total-height check.
      const margin = desktop ? 2 : 0;
      ctx.drawImage(image as HTMLImageElement, -73, -top - offset + margin);
      const actual = ctx.getImageData(
        0,
        0,
        canvas.width,
        height + margin * 2,
      ).data;
      let best = Infinity;
      for (let row = 0; row <= margin * 2; row++) {
        let error = 0;
        const start = row * canvas.width * 4;
        for (let i = 0; i < expected.length; i += 4)
          error += Math.abs(actual[start + i]! - expected[i]!);
        best = Math.min(best, error / (expected.length / 4));
      }
      errors.push(best);
    }
    URL.revokeObjectURL(source.src);
    return errors;
  }, samples);
  for (const [i, error] of errors.entries())
    expect(error, `Source band at ${samples[i]![0]}s`).toBeLessThan(7);
}

test("media orientation [video] decodes red above blue", async ({
  page,
}, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- enabled by the required video gate
  test.skip(!runRecordings, "Requires an MP4-capable browser.");
  const file = "fixtures/media-orientation/red-top-blue-bottom.mp4";
  testInfo.annotations.push({ type: "orientation", description: file });
  await page.goto("/");
  const verified = await page.evaluate(async (file) => {
    const video = document.createElement("video");
    video.muted = true;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () =>
        reject(new Error("Cannot decode orientation fixture"));
      video.src = "/" + file;
    });
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    if (canvas.width !== 32 || canvas.height !== 48) return false;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    for (let frame = 0; frame < 6; frame++) {
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        video.currentTime = (frame + 0.5) / 6;
      });
      ctx.drawImage(video, 0, 0);
      const data = ctx.getImageData(0, 0, 32, 48).data;
      for (let i = 0; i < data.length; i += 4) {
        const row = Math.floor(i / (32 * 4));
        const red = row < 32;
        const main = data[i + (red ? 0 : 2)]!;
        const other = data[i + (red ? 2 : 0)]!;
        // 4:2:0 decoding blends chroma on the two rows straddling the
        // transition. The boundary must still be exactly at row 32.
        const boundary = row === 31 || row === 32;
        if (data[i + 1]! >= 30 || data[i + 3] !== 255) return false;
        if (boundary ? main - other < 100 : main <= 220 || other >= 30)
          return false;
      }
    }
    return true;
  }, file);
  expect(verified).toBe(true);
});
