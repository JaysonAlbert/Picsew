import { afterEach, describe, expect, it, vi } from "vitest";
const { getCV } = vi.hoisted(() => ({ getCV: vi.fn() }));
vi.mock("./opencv", () => ({ getOpenCV: getCV }));
import { processVideo } from "./picsew";
import {
  normalizeStitchingFailureCode,
  STITCHING_FAILURE_CODES,
} from "./stitching-errors";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  getCV.mockReset();
});

describe("processing result contract", () => {
  it("reports an internally caught unexpected failure as unexpected_stitching_failure", async () => {
    getCV.mockRejectedValue(new Error("private decoder details"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await processVideo(
      {} as HTMLVideoElement,
      vi.fn(),
      {} as HTMLCanvasElement,
      vi.fn(),
    );
    expect(result).toBe("unexpected_stitching_failure");
  });

  it("reports fewer than 2 frames as insufficient_frames without claiming canvas success", async () => {
    const imshow = vi.fn();
    getCV.mockResolvedValue({ imshow });
    vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1 });
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => ({}) }),
    });
    const video = {
      readyState: 1,
      duration: 0,
      videoWidth: 10,
      videoHeight: 10,
      pause: vi.fn(),
    } as unknown as HTMLVideoElement;
    const result = await processVideo(
      video,
      vi.fn(),
      {} as HTMLCanvasElement,
      vi.fn(),
    );
    expect(result).toBe("insufficient_frames");
    expect(imshow).not.toHaveBeenCalled();
  });
  it("returns cancelled immediately when given an aborted AbortSignal", async () => {
    const controller = new AbortController();
    controller.abort();
    const updateProgress = vi.fn();
    const result = await processVideo(
      {} as HTMLVideoElement,
      vi.fn(),
      {} as HTMLCanvasElement,
      updateProgress,
      "v1",
      undefined,
      controller.signal,
    );
    expect(result).toBe("cancelled");
    expect(getCV).not.toHaveBeenCalled();
    expect(updateProgress).not.toHaveBeenCalled();
  });

  it("stops cooperatively when aborted while waiting for OpenCV", async () => {
    const controller = new AbortController();
    const imshow = vi.fn();
    getCV.mockImplementation(async () => {
      controller.abort();
      return { imshow };
    });
    const updateProgress = vi.fn();
    const result = await processVideo(
      {} as HTMLVideoElement,
      vi.fn(),
      {} as HTMLCanvasElement,
      updateProgress,
      "v1",
      undefined,
      controller.signal,
    );
    expect(result).toBe("cancelled");
    expect(imshow).not.toHaveBeenCalled();
  });

  it("reports frame decode failures as media_decode_failed", async () => {
    const imshow = vi.fn();
    getCV.mockResolvedValue({ imshow });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1 });
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: () => null }),
    });
    const video = {
      readyState: 1,
      duration: 2,
      videoWidth: 10,
      videoHeight: 10,
      pause: vi.fn(),
    } as unknown as HTMLVideoElement;
    const result = await processVideo(
      video,
      vi.fn(),
      {} as HTMLCanvasElement,
      vi.fn(),
    );
    expect(result).toBe("media_decode_failed");
    expect(imshow).not.toHaveBeenCalled();
  });

  it("reports missing video metadata in V2 as media_decode_failed", async () => {
    const imshow = vi.fn();
    getCV.mockResolvedValue({ imshow });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const video = {
      duration: 0,
      videoWidth: 0,
      videoHeight: 0,
      pause: vi.fn(),
    } as unknown as HTMLVideoElement;
    const result = await processVideo(
      video,
      vi.fn(),
      {} as HTMLCanvasElement,
      vi.fn(),
      "v2",
    );
    expect(result).toBe("media_decode_failed");
    expect(imshow).not.toHaveBeenCalled();
  });

  it("normalizes typed failure codes and legacy fallback codes", () => {
    for (const code of STITCHING_FAILURE_CODES) {
      expect(normalizeStitchingFailureCode(code)).toBe(code);
    }
    expect(normalizeStitchingFailureCode("empty_output")).toBe(
      "unexpected_stitching_failure",
    );
    expect(normalizeStitchingFailureCode("processing_failed")).toBe(
      "unexpected_stitching_failure",
    );
    expect(normalizeStitchingFailureCode(null)).toBe(
      "unexpected_stitching_failure",
    );
  });
});
