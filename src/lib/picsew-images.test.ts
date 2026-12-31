import { describe, expect, it, vi } from "vitest";
import { getOpenCV } from "./opencv";
import { stitchStaticImageFrames } from "./picsew";

// Vitest wraps the package's exported Promise as a module namespace.
vi.mock("./opencv", async () => {
  const { createRequire } = await import("node:module");
  const ready = createRequire(import.meta.url)("@techstark/opencv-js");
  return { getOpenCV: () => ready };
});

type SyntheticPageOptions = {
  width: number;
  viewportHeight: number;
  headerHeight: number;
  footerHeight: number;
  scrollOffsets: number[];
};

/**
 * Generates RGBA frames simulating a fixed header, a richly textured scrollable
 * middle region, and a fixed footer at the requested vertical scroll offsets.
 */
function buildSyntheticFrames(
  cv: Awaited<ReturnType<typeof getOpenCV>>,
  options: SyntheticPageOptions,
) {
  const { width, viewportHeight, headerHeight, footerHeight, scrollOffsets } =
    options;
  const scrollBandHeight = viewportHeight - headerHeight - footerHeight;
  const maxOffset = Math.max(...scrollOffsets, 0);
  const contentHeight = scrollBandHeight + maxOffset + 40;

  // Precompute a deterministic, non-repeating patterned content buffer.
  const contentRgba = new Uint8ClampedArray(width * contentHeight * 4);
  for (let y = 0; y < contentHeight; y++) {
    const band = Math.floor(y / 14);
    const isRule = y % 14 === 0 || y % 14 === 1;
    const isStripe = y % 29 < 6;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const hash = ((x * 37 + y * 97 + band * 53) ^ (x * y)) & 255;
      const block = (x + band * 19) % 44 < 20;
      const r = isRule
        ? 30
        : isStripe && block
          ? 40 + ((band * 41) % 180)
          : 180 + (hash % 70);
      const g = isRule
        ? 60
        : block
          ? 50 + ((y * 3 + x) % 170)
          : 190 + (hash % 60);
      const b = isRule
        ? 110
        : ((band * 73 + x * 5) % 210) + (isStripe ? 25 : 0);
      contentRgba[idx] = Math.min(255, r);
      contentRgba[idx + 1] = Math.min(255, g);
      contentRgba[idx + 2] = Math.min(255, b);
      contentRgba[idx + 3] = 255;
    }
  }

  return scrollOffsets.map((offset) => {
    const frame = new Uint8ClampedArray(width * viewportHeight * 4);

    // Fixed header
    for (let y = 0; y < headerHeight; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        frame[idx] = 18;
        frame[idx + 1] = 96;
        frame[idx + 2] = 92;
        frame[idx + 3] = 255;
      }
    }

    // Scrollable region
    for (let y = 0; y < scrollBandHeight; y++) {
      const srcRow = (offset + y) * width * 4;
      const dstRow = (headerHeight + y) * width * 4;
      frame.set(contentRgba.subarray(srcRow, srcRow + width * 4), dstRow);
    }

    // Fixed footer
    for (let y = viewportHeight - footerHeight; y < viewportHeight; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        frame[idx] = 24;
        frame[idx + 1] = 28;
        frame[idx + 2] = 36;
        frame[idx + 3] = 255;
      }
    }

    return () => {
      const mat = new cv.Mat(viewportHeight, width, cv.CV_8UC4);
      mat.data.set(frame);
      return mat;
    };
  });
}

describe("stitchStaticImageFrames", () => {
  it("stitches 3 overlapping screenshots into the expected full height", async () => {
    const cv = await getOpenCV();
    const width = 180;
    const viewportHeight = 320;
    const scrollOffsets = [0, 90, 180];
    const factories = buildSyntheticFrames(cv, {
      width,
      viewportHeight,
      headerHeight: 36,
      footerHeight: 36,
      scrollOffsets,
    });

    const progressValues: number[] = [];
    const outcome = await stitchStaticImageFrames(
      cv,
      async (index) => factories[index]!(),
      factories.length,
      () => undefined,
      (value) => progressValues.push(value),
    );

    expect(outcome.status).toBe("success");
    expect(outcome.stitchedImage).not.toBeNull();
    const stitchedImage = outcome.stitchedImage;
    if (!stitchedImage) {
      throw new Error("Expected stitched image");
    }
    try {
      expect(stitchedImage.cols).toBe(width);
      // 320 base height + 90 + 90 = 500
      expect(stitchedImage.rows).toBe(viewportHeight + 180);
      expect(progressValues.length).toBeGreaterThan(0);
    } finally {
      stitchedImage.delete();
    }
  });

  it("stitches 2 overlapping screenshots using the safe fallback scrollable band", async () => {
    const cv = await getOpenCV();
    const width = 180;
    const viewportHeight = 320;
    const scrollOffsets = [0, 80];
    const factories = buildSyntheticFrames(cv, {
      width,
      viewportHeight,
      headerHeight: 30,
      footerHeight: 30,
      scrollOffsets,
    });

    const logs: string[] = [];
    const outcome = await stitchStaticImageFrames(
      cv,
      async (index) => factories[index]!(),
      factories.length,
      (message) => logs.push(message),
      () => undefined,
    );

    expect(outcome.status).toBe("success");
    expect(outcome.stitchedImage).not.toBeNull();
    expect(
      logs.some((line) => line.includes("safe fallback scrollable band")),
    ).toBe(true);
    const stitchedImage = outcome.stitchedImage;
    if (!stitchedImage) {
      throw new Error("Expected stitched image");
    }
    try {
      expect(stitchedImage.cols).toBe(width);
      expect(stitchedImage.rows).toBe(viewportHeight + 80);
    } finally {
      stitchedImage.delete();
    }
  });

  it("rejects fewer than 2 screenshots", async () => {
    const cv = await getOpenCV();
    const outcome = await stitchStaticImageFrames(
      cv,
      async () => new cv.Mat(200, 120, cv.CV_8UC4),
      1,
      () => undefined,
      () => undefined,
    );
    expect(outcome).toEqual({ status: "too_few_images", stitchedImage: null });
  });

  it("rejects screenshots with mismatched widths", async () => {
    const cv = await getOpenCV();
    const widths = [160, 200];
    const outcome = await stitchStaticImageFrames(
      cv,
      async (index) => new cv.Mat(240, widths[index]!, cv.CV_8UC4),
      2,
      () => undefined,
      () => undefined,
    );
    expect(outcome).toEqual({
      status: "mismatched_dimensions",
      stitchedImage: null,
    });
  });

  it("rejects screenshots with no reliable overlap", async () => {
    const cv = await getOpenCV();
    const factories = [0, 1].map((frameIndex) => () => {
      const mat = new cv.Mat(240, 160, cv.CV_8UC4);
      const data = mat.data;
      for (let i = 0; i < data.length; i += 4) {
        const pixel = i / 4;
        const val =
          frameIndex === 0
            ? (pixel * 17) & 255
            : ((pixel * 73 + 101) ^ (pixel >> 3)) & 255;
        data[i] = val;
        data[i + 1] = frameIndex === 0 ? val : 255 - val;
        data[i + 2] = frameIndex === 0 ? 40 : 210;
        data[i + 3] = 255;
      }
      return mat;
    });

    const outcome = await stitchStaticImageFrames(
      cv,
      async (index) => factories[index]!(),
      2,
      () => undefined,
      () => undefined,
    );
    expect(outcome).toEqual({
      status: "unreliable_overlap",
      stitchedImage: null,
    });
  });
});
