import { beforeEach, describe, expect, it, vi } from "vitest";
import { validateFeedbackSubmission } from "./feedback";
import {
  buildGitHubFeedbackUrl,
  FeedbackValidationError,
  getQueuedFeedbackRecords,
  GITHUB_FEEDBACK_MAX_URL_LENGTH,
  submitFeedback,
} from "./feedback-client";

type LocalStorageMock = {
  clear: () => void;
  getItem: (key: string) => string | null;
  removeItem: (key: string) => void;
  setItem: (key: string, value: string) => void;
};

const createLocalStorageMock = (): LocalStorageMock => {
  const store = new Map<string, string>();

  return {
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    removeItem: (key: string) => store.delete(key),
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
};

describe("feedback-client", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.stubEnv("VITE_FEEDBACK_ENDPOINT", "");
    Object.defineProperty(globalThis, "localStorage", {
      value: createLocalStorageMock(),
      configurable: true,
      writable: true,
    });
  });

  it("stores feedback locally when no endpoint is configured", async () => {
    const result = await submitFeedback({
      category: "bug_report",
      platform: "web",
      appVersion: "1.0.0",
      locale: "en",
      message: "Export failed after processing finished.",
    });

    expect(result.mode).toBe("local_queue");
    expect(getQueuedFeedbackRecords()).toHaveLength(1);
  });

  it("returns structured field errors instead of raw ZodError JSON on short input", async () => {
    const validation = validateFeedbackSubmission({
      category: "bug_report",
      platform: "web",
      appVersion: "1.0.0",
      locale: "en",
      message: "bad",
      email: "invalid-email",
    });

    expect(validation.success).toBe(false);
    if (!validation.success) {
      expect(validation.fieldErrors.message?.code).toBe("message_too_short");
      expect(validation.fieldErrors.email?.code).toBe("email_invalid");
      expect(validation.message).not.toContain("[");
      expect(validation.message).not.toContain("ZodError");
    }

    await expect(
      submitFeedback({
        category: "bug_report",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "bad",
      }),
    ).rejects.toBeInstanceOf(FeedbackValidationError);
  });

  it("validates feature request fields and preserves willingToTestBeta: false", async () => {
    const invalid = validateFeedbackSubmission({
      category: "feature_request",
      platform: "web",
      appVersion: "1.0.0",
      locale: "en",
      useCase: "abc",
      requestedFeature: "xyz",
      message: "short",
      willingToTestBeta: false,
    });

    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.fieldErrors.useCase?.code).toBe("use_case_too_short");
      expect(invalid.fieldErrors.requestedFeature?.code).toBe(
        "requested_feature_too_short",
      );
      expect(invalid.fieldErrors.message?.code).toBe("message_too_short");
    }

    const valid = await submitFeedback({
      category: "feature_request",
      platform: "web",
      appVersion: "1.0.0",
      locale: "en",
      useCase: "Capturing long receipts",
      requestedFeature: "Batch stitching queue",
      message: "Would love to queue multiple recordings in a row.",
      willingToTestBeta: false,
    });

    expect(valid.record.category).toBe("feature_request");
    if (valid.record.category === "feature_request") {
      expect(valid.record.willingToTestBeta).toBe(false);
    }
  });

  it("builds a prefilled GitHub issue URL and truncates long logs under 6000 chars", () => {
    const simple = buildGitHubFeedbackUrl({
      category: "bug_report",
      stage: "export",
      severity: "major",
      message: "PNG download silently fails on Safari iOS.",
      appVersion: "1.0.0",
      locale: "en",
    });

    expect(simple.truncated).toBe(false);
    const simpleUrl = new URL(simple.url);
    expect(simpleUrl.origin + simpleUrl.pathname).toBe(
      "https://github.com/JaysonAlbert/Picsew/issues/new",
    );
    expect(simpleUrl.searchParams.get("title")).toContain("PNG download");
    expect(simpleUrl.searchParams.get("body")).toContain(
      "PNG download silently fails on Safari iOS.",
    );

    const longLog = Array.from(
      { length: 400 },
      (_, idx) => `[frame ${idx}] template matching offset=42 confidence=0.98`,
    ).join("\n");
    const longResult = buildGitHubFeedbackUrl({
      category: "processing_failure",
      stage: "processing",
      errorMessage: "Out of memory during stitching",
      message: "Crashed halfway through a 45-second recording.",
      videoDurationSeconds: 45.2,
      videoWidth: 1179,
      videoHeight: 2556,
      logExcerpt: longLog,
    });

    expect(longResult.truncated).toBe(true);
    expect(longResult.url.length).toBeLessThanOrEqual(
      GITHUB_FEEDBACK_MAX_URL_LENGTH,
    );
    expect(longResult.url.length).toBeLessThan(6000);
    expect(longResult.fullReport).toContain("[frame 399]");
  });

  it("posts to VITE_FEEDBACK_ENDPOINT when configured", async () => {
    vi.stubEnv("VITE_FEEDBACK_ENDPOINT", "https://feedback.example.com/submit");
    vi.stubEnv("VITE_FEEDBACK_ANON_KEY", "test-anon-key");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);

    const result = await submitFeedback({
      category: "bug_report",
      platform: "web",
      appVersion: "1.0.0",
      locale: "en",
      message: "Remote endpoint test submission payload.",
    });

    expect(result.mode).toBe("remote");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://feedback.example.com/submit");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer test-anon-key",
    );
  });
});
