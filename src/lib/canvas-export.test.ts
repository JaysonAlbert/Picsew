import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPreEncodedPng,
  encodeOutputCanvasToPng,
  exportOutputCanvasToImageUrl,
  setPreEncodedPng,
} from "./canvas-export";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("canvas-export", () => {
  it("consumes a worker-encoded PNG data URL without calling canvas.toBlob or canvas.toDataURL", async () => {
    const toBlob = vi.fn();
    const toDataURL = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      toBlob,
      toDataURL,
    } as unknown as HTMLCanvasElement;

    setPreEncodedPng(canvas, "data:image/png;base64,PREENCODED");

    const first = await encodeOutputCanvasToPng(canvas);
    expect(first).toBe("data:image/png;base64,PREENCODED");
    expect(toBlob).not.toHaveBeenCalled();
    expect(toDataURL).not.toHaveBeenCalled();

    // Consumed once; empty canvas returns null on second call.
    const second = await encodeOutputCanvasToPng(canvas);
    expect(second).toBeNull();
  });

  it("encodes asynchronously via canvas.toBlob when no pre-encoded PNG is present", async () => {
    class MockFileReader {
      result: string | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.result = "data:image/png;base64,ASYNCBLOB";
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("FileReader", MockFileReader);

    const toDataURL = vi.fn();
    const toBlob = vi.fn((cb: (blob: Blob | null) => void) => {
      cb(new Blob(["png"], { type: "image/png" }));
    });
    const canvas = {
      width: 100,
      height: 200,
      toBlob,
      toDataURL,
    } as unknown as HTMLCanvasElement;

    clearPreEncodedPng(canvas);
    const result = await encodeOutputCanvasToPng(canvas);
    expect(result).toBe("data:image/png;base64,ASYNCBLOB");
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
    expect(toDataURL).not.toHaveBeenCalled();
  });

  it("returns null for an empty canvas", async () => {
    const canvas = {
      width: 0,
      height: 0,
      toBlob: vi.fn(),
      toDataURL: vi.fn(() => "data:,"),
    } as unknown as HTMLCanvasElement;

    expect(await encodeOutputCanvasToPng(canvas)).toBeNull();
  });

  it("returns worker-reported dimensions when exporting a pre-encoded PNG", async () => {
    const canvas = {
      width: 0,
      height: 0,
      toBlob: vi.fn(),
      toDataURL: vi.fn(),
    } as unknown as HTMLCanvasElement;

    setPreEncodedPng(canvas, "data:image/png;base64,WORKERPNG", {
      width: 1080,
      height: 6400,
    });

    const exported = await exportOutputCanvasToImageUrl(canvas);
    expect(exported).toEqual({
      url: "data:image/png;base64,WORKERPNG",
      objectUrl: null,
      dimensions: { width: 1080, height: 6400 },
    });
  });
});
