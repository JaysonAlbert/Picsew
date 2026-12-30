import { describe, expect, it } from "vitest";
import {
  classifyIncomingFiles,
  isSupportedImageFile,
  isSupportedVideoFile,
  MAX_WEB_SCREENSHOTS,
  reorderItems,
  type SelectedScreenshot,
  validateScreenshotBatch,
} from "./static-images";

const makeFile = (name: string, type: string) =>
  new File(["payload"], name, { type });

const makeSelected = (
  id: string,
  name: string,
  type: string,
  width: number | null,
  height: number | null,
  status: SelectedScreenshot["status"] = "ready",
): SelectedScreenshot => ({
  id,
  file: makeFile(name, type),
  previewUrl: `blob:${id}`,
  width,
  height,
  status,
});

describe("static-images helpers", () => {
  it("recognizes supported image and video files by MIME type and extension fallback", () => {
    expect(isSupportedImageFile(makeFile("a.png", "image/png"))).toBe(true);
    expect(isSupportedImageFile(makeFile("b.jpg", "image/jpeg"))).toBe(true);
    expect(isSupportedImageFile(makeFile("c.webp", "image/webp"))).toBe(true);
    expect(isSupportedImageFile(makeFile("d.PNG", ""))).toBe(true);
    expect(isSupportedImageFile(makeFile("e.gif", "image/gif"))).toBe(false);
    expect(isSupportedImageFile(makeFile("f.txt", "text/plain"))).toBe(false);

    expect(isSupportedVideoFile(makeFile("clip.mp4", "video/mp4"))).toBe(true);
    expect(isSupportedVideoFile(makeFile("clip.mov", ""))).toBe(true);
    expect(isSupportedVideoFile(makeFile("doc.pdf", "application/pdf"))).toBe(
      false,
    );
  });

  it("classifies single video, multi-image, mixed-media, and unsupported batches", () => {
    const videoOnly = classifyIncomingFiles([
      makeFile("scroll.mov", "video/quicktime"),
      makeFile("notes.txt", "text/plain"),
    ]);
    expect(videoOnly).toMatchObject({
      kind: "video",
      ignoredUnsupportedCount: 1,
    });

    const imagesOnly = classifyIncomingFiles([
      makeFile("1.png", "image/png"),
      makeFile("2.jpg", "image/jpeg"),
      makeFile("3.webp", "image/webp"),
      makeFile("readme.md", "text/markdown"),
    ]);
    expect(imagesOnly).toMatchObject({
      kind: "images",
      ignoredUnsupportedCount: 1,
      truncatedCount: 0,
    });
    if (imagesOnly.kind === "images") {
      expect(imagesOnly.files).toHaveLength(3);
    }

    const mixed = classifyIncomingFiles([
      makeFile("scroll.mp4", "video/mp4"),
      makeFile("1.png", "image/png"),
    ]);
    expect(mixed).toEqual({ kind: "invalid", reason: "mixed_media" });

    const unsupported = classifyIncomingFiles([
      makeFile("doc.pdf", "application/pdf"),
    ]);
    expect(unsupported).toEqual({ kind: "invalid", reason: "unsupported" });
  });

  it("enforces the maximum web screenshot batch limit when appending", () => {
    const batch = Array.from({ length: 10 }, (_, index) =>
      makeFile(`shot-${index}.png`, "image/png"),
    );
    const result = classifyIncomingFiles(batch, {
      imagesOnly: true,
      existingImageCount: MAX_WEB_SCREENSHOTS - 3,
    });
    expect(result).toMatchObject({
      kind: "images",
      truncatedCount: 7,
    });
    if (result.kind === "images") {
      expect(result.files).toHaveLength(3);
    }
  });

  it("reorders items without mutating the original array", () => {
    const input = ["a", "b", "c", "d"];
    expect(reorderItems(input, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(reorderItems(input, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(reorderItems(input, -1, 2)).toEqual(["a", "b", "c", "d"]);
    expect(input).toEqual(["a", "b", "c", "d"]);
  });

  it("validates minimum count, uniform dimensions, width outliers, and unreadable items", () => {
    const single = validateScreenshotBatch([
      makeSelected("1", "1.png", "image/png", 1170, 2532),
    ]);
    expect(single.hasTooFew).toBe(true);
    expect(single.canStitch).toBe(false);

    const ready = validateScreenshotBatch([
      makeSelected("1", "1.png", "image/png", 1170, 2532),
      makeSelected("2", "2.png", "image/png", 1170, 2532),
      makeSelected("3", "3.png", "image/png", 1170, 2532),
    ]);
    expect(ready.canStitch).toBe(true);
    expect(ready.uniformDimensions).toEqual({ width: 1170, height: 2532 });
    expect(ready.formatLabel).toBe("PNG");

    const mismatched = validateScreenshotBatch([
      makeSelected("1", "1.png", "image/png", 1170, 2532),
      makeSelected("2", "2.png", "image/png", 1170, 2532),
      makeSelected("3", "3.png", "image/png", 800, 1600),
    ]);
    expect(mismatched.hasMismatchedWidth).toBe(true);
    expect(mismatched.expectedWidth).toBe(1170);
    expect([...mismatched.mismatchedIds]).toEqual(["3"]);
    expect(mismatched.canStitch).toBe(false);

    const unreadable = validateScreenshotBatch([
      makeSelected("1", "1.png", "image/png", 1170, 2532),
      makeSelected("2", "2.png", "image/png", null, null, "unreadable"),
    ]);
    expect(unreadable.hasUnreadable).toBe(true);
    expect(unreadable.canStitch).toBe(false);
  });
});
