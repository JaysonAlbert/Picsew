import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getBase64Payload,
  isLikelyUserCancellation,
  resolveDataUrl,
} from "./native-media";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("native-media helpers", () => {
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
