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

  it("aborts immediately when passed an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      processVideo(
        {} as HTMLVideoElement,
        vi.fn(),
        {} as HTMLCanvasElement,
        vi.fn(),
        "v1",
        undefined,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(getCV).not.toHaveBeenCalled();
  });

  it("stops within one frame seek and deletes all allocated OpenCV Mats when aborted mid-extraction", async () => {
    const controller = new AbortController();
    const allocatedMats: Array<{ deleted: boolean; delete: () => void }> = [];
    const makeMat = () => {
      const mat = {
        deleted: false,
        delete: vi.fn(() => {
          mat.deleted = true;
        }),
      };
      allocatedMats.push(mat);
      return mat;
    };

    getCV.mockResolvedValue({
      Mat: vi.fn(() => makeMat()),
      Size: vi.fn(),
      INTER_AREA: 3,
      COLOR_RGBA2GRAY: 6,
      matFromImageData: vi.fn(() => makeMat()),
      resize: vi.fn(),
      cvtColor: vi.fn(),
      imshow: vi.fn(),
    });
    vi.stubGlobal("HTMLMediaElement", { HAVE_METADATA: 1 });
    vi.stubGlobal("document", {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          clearRect: vi.fn(),
          drawImage: vi.fn(),
          getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255]) }),
        }),
      }),
    });

    let seekCount = 0;
    const listeners = new Map<string, Set<EventListener>>();
    const video = {
      readyState: 1,
      duration: 5, // 30 target frames at 6 fps
      videoWidth: 10,
      videoHeight: 10,
      muted: false,
      pause: vi.fn(),
      addEventListener: vi.fn((type: string, cb: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(cb);
      }),
      removeEventListener: vi.fn((type: string, cb: EventListener) => {
        listeners.get(type)?.delete(cb);
      }),
      set currentTime(_value: number) {
        seekCount += 1;
        if (seekCount === 2) {
          // Abort while the 2nd seek is in flight
          queueMicrotask(() => controller.abort());
          return;
        }
        queueMicrotask(() => {
          for (const cb of [...(listeners.get("seeked") ?? [])]) {
            listeners.get("seeked")?.delete(cb);
            cb(new Event("seeked"));
          }
        });
      },
    } as unknown as HTMLVideoElement;

    const progressUpdates: number[] = [];
    await expect(
      processVideo(
        video,
        vi.fn(),
        {} as HTMLCanvasElement,
        (p) => progressUpdates.push(p),
        "v1",
        undefined,
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });

    // Stopped immediately on the 2nd seek instead of running all 30 frames
    expect(seekCount).toBe(2);
    // All Mats created during the 1st frame must be freed
    expect(allocatedMats.length).toBeGreaterThan(0);
    expect(allocatedMats.every((mat) => mat.deleted)).toBe(true);
    // Seek listeners must be cleaned up on abort
    expect(listeners.get("seeked")?.size ?? 0).toBe(0);
  });
});
