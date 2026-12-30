import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getBase64Payload,
  isLikelyUserCancellation,
  pickNativeMedia,
  resolveDataUrl,
} from "./native-media";

const mockPickMedia = vi.fn();
const mockPickImages = vi.fn();
const mockPickFiles = vi.fn();

vi.mock("@capawesome/capacitor-file-picker", () => ({
  FilePicker: {
    pickMedia: (...args: unknown[]) => mockPickMedia(...args),
    pickImages: (...args: unknown[]) => mockPickImages(...args),
    pickFiles: (...args: unknown[]) => mockPickFiles(...args),
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("native-media helpers", () => {
  beforeEach(() => {
    mockPickMedia.mockReset();
    mockPickImages.mockReset();
    mockPickFiles.mockReset();
  });

  it("strips data url prefixes from base64 payloads", () => {
    expect(getBase64Payload("data:image/png;base64,QUJD")).toBe("QUJD");
  });

  it("returns the original string when no data url prefix exists", () => {
    expect(getBase64Payload("QUJD")).toBe("QUJD");
  });

  it("detects common cancellation errors", () => {
    expect(isLikelyUserCancellation(new Error("User cancelled picker"))).toBe(
      true,
    );
    expect(isLikelyUserCancellation("Picker dismissed")).toBe(true);
    expect(isLikelyUserCancellation(new Error("Permission denied"))).toBe(
      false,
    );
  });

  it("picks multiple images from Photos via FilePicker.pickMedia", async () => {
    mockPickMedia.mockResolvedValue({
      files: [
        {
          name: "shot-1.png",
          mimeType: "image/png",
          blob: new Blob(["img1"], { type: "image/png" }),
        },
        {
          name: "shot-2.jpg",
          mimeType: "image/jpeg",
          blob: new Blob(["img2"], { type: "image/jpeg" }),
        },
      ],
    });

    const files = await pickNativeMedia("photos");
    expect(mockPickMedia).toHaveBeenCalledWith({ limit: 50 });
    expect(files).toHaveLength(2);
    expect(files[0]?.name).toBe("shot-1.png");
    expect(files[1]?.type).toBe("image/jpeg");
  });

  it("uses pickImages when imagesOnly is requested for Photos", async () => {
    mockPickImages.mockResolvedValue({
      files: [
        {
          name: "shot-3.webp",
          mimeType: "image/webp",
          blob: new Blob(["img3"], { type: "image/webp" }),
        },
      ],
    });

    const files = await pickNativeMedia("photos", { imagesOnly: true });
    expect(mockPickImages).toHaveBeenCalledWith({ limit: 50 });
    expect(files).toHaveLength(1);
    expect(files[0]?.type).toBe("image/webp");
  });

  it("picks videos or images from Files with image and video MIME types", async () => {
    mockPickFiles.mockResolvedValue({
      files: [
        {
          name: "recording.mov",
          mimeType: "video/quicktime",
          blob: new Blob(["vid"], { type: "video/quicktime" }),
        },
      ],
    });

    const files = await pickNativeMedia("files");
    expect(mockPickFiles).toHaveBeenCalledWith({
      types: ["video/*", "image/png", "image/jpeg", "image/webp"],
      limit: 50,
    });
    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe("recording.mov");
  });

  it("returns data URLs unchanged without fetching", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(resolveDataUrl("data:image/png;base64,QUJD")).resolves.toBe(
      "data:image/png;base64,QUJD",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("converts blob URLs to data URLs for native bridges", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([65, 66, 67]), {
        status: 200,
        headers: { "content-type": "image/png" },
      }),
    );
    vi.stubGlobal(
      "FileReader",
      class {
        result: string | null = null;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        error: Error | null = null;
        readAsDataURL() {
          this.result = "data:image/png;base64,QUJD";
          this.onload?.();
        }
      },
    );
    await expect(resolveDataUrl("blob:https://example.com/123")).resolves.toBe(
      "data:image/png;base64,QUJD",
    );
  });
});
