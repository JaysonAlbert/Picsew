import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  createFeedbackHandler,
  MAX_FEEDBACK_BODY_BYTES,
  type FeedbackInsertRow,
} from "../../supabase/functions/feedback/handler";

const FIXED_ID = "11111111-2222-4333-8444-555555555555";
const FIXED_NOW = "2026-12-29T12:00:00.000Z";

const createTestHarness = () => {
  const insertedRows: FeedbackInsertRow[] = [];
  const insertSubmission = vi.fn(async (row: FeedbackInsertRow) => {
    insertedRows.push(row);
  });
  const checkRateLimit = vi.fn(async () => ({
    allowed: true,
    remaining: 4,
    retryAfterSeconds: 0,
  }));
  const logError = vi.fn();

  const handler = createFeedbackHandler({
    rateLimitSalt: "test-salt",
    getStore: () => ({
      checkRateLimit,
      insertFeedback: insertSubmission,
    }),
    generateId: () => FIXED_ID,
    now: () => FIXED_NOW,
    logger: { error: logError },
  });

  return { handler, insertedRows, insertSubmission, checkRateLimit, logError };
};

const postJson = (
  payload: unknown,
  headers?: Record<string, string>,
): Request =>
  new Request("https://example.supabase.co/functions/v1/feedback", {
    method: "POST",
    headers: {
      Origin: "https://picsew.ibotcloud.top",
      "Content-Type": "application/json",
      ...headers,
    },
    body: JSON.stringify(payload),
  });

describe("feedback Edge Function handler", () => {
  it("accepts a valid bug_report and assigns system fields server-side", async () => {
    const { handler, insertedRows } = createTestHarness();

    const response = await handler(
      postJson({
        category: "bug_report",
        platform: "web",
        appVersion: "1.2.3",
        locale: "en",
        email: "",
        message: "The exported screenshot is missing the bottom footer.",
        stage: "export",
        severity: "major",
        videoDurationSeconds: 12.5,
        videoWidth: 1170,
        videoHeight: 2532,
        screenshotUrl: "https://example.com/screen.png",
        sampleVideoConsent: true,
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://picsew.ibotcloud.top",
    );
    expect(response.headers.get("Vary")).toBe("Origin");
    expect(await response.json()).toEqual({
      ok: true,
      id: FIXED_ID,
      status: "new",
      createdAt: FIXED_NOW,
    });
    expect(insertedRows).toEqual([
      {
        id: FIXED_ID,
        created_at: FIXED_NOW,
        status: "new",
        source: "web_form",
        category: "bug_report",
        platform: "web",
        app_version: "1.2.3",
        locale: "en",
        email: null,
        message: "The exported screenshot is missing the bottom footer.",
        metadata: {
          stage: "export",
          severity: "major",
          videoDurationSeconds: 12.5,
          videoWidth: 1170,
          videoHeight: 2532,
          screenshotUrl: "https://example.com/screen.png",
          sampleVideoConsent: true,
        },
      },
    ]);
  });

  it("accepts a valid feature_request from ios and derives source=ios_form", async () => {
    const { handler, insertedRows } = createTestHarness();

    const response = await handler(
      postJson({
        category: "feature_request",
        platform: "ios",
        appVersion: "2.0.0",
        locale: "zh-CN",
        email: "user@example.com",
        message: "I often stitch long chat recordings and want saved presets.",
        useCase: "Turn long chat recordings into clean long screenshots.",
        requestedFeature: "Preset export styles for chat screenshots.",
        frequency: "often",
        willingToTestBeta: true,
      }),
    );

    expect(response.status).toBe(201);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      id: FIXED_ID,
      created_at: FIXED_NOW,
      status: "new",
      source: "ios_form",
      category: "feature_request",
      platform: "ios",
      email: "user@example.com",
      metadata: {
        useCase: "Turn long chat recordings into clean long screenshots.",
        requestedFeature: "Preset export styles for chat screenshots.",
        frequency: "often",
        willingToTestBeta: true,
      },
    });
  });

  it("accepts a valid processing_failure with max-length logExcerpt and message", async () => {
    const { handler, insertedRows } = createTestHarness();
    const maxMessage = "M".repeat(4000);
    const maxLog = "L".repeat(12000);

    const response = await handler(
      postJson({
        category: "processing_failure",
        platform: "web",
        appVersion: "1.2.3",
        locale: "en-US",
        message: maxMessage,
        stage: "processing",
        errorCode: "OOM_WASM",
        errorMessage: "OpenCV allocation failed during seam matching.",
        pipelineStep: "seam_match",
        memoryMode: "ios_safe",
        logExcerpt: maxLog,
      }),
    );

    expect(response.status).toBe(201);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]?.message).toHaveLength(4000);
    expect(insertedRows[0]?.metadata.logExcerpt).toBe(maxLog);
  });

  it("ignores forged client system fields for backward compatibility with deployed clients", async () => {
    const { handler, insertedRows } = createTestHarness();

    const response = await handler(
      postJson({
        id: "00000000-0000-4000-8000-000000000001",
        createdAt: "1999-01-01T00:00:00.000Z",
        status: "closed",
        source: "manual_import",
        category: "bug_report",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid bug report message from a deployed client.",
      }),
    );

    expect(response.status).toBe(201);
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      id: FIXED_ID,
      created_at: FIXED_NOW,
      status: "new",
      source: "web_form",
      metadata: {},
    });
  });

  it("rejects spoofPayload with forged fields, invalid email, short message, and unknown key", async () => {
    const { handler, insertSubmission } = createTestHarness();

    const spoofPayload = {
      id: "00000000-0000-4000-8000-000000000001",
      createdAt: "1999-01-01T00:00:00.000Z",
      status: "closed",
      source: "manual_import",
      category: "bug_report",
      platform: "web",
      appVersion: "test-version",
      locale: "en",
      email: "not-an-email",
      message: "x",
      injectedArbitraryKey: "UNEXPECTED_METADATA_MARKER",
    };

    const response = await handler(postJson(spoofPayload));

    expect(response.status).toBe(400);
    expect(insertSubmission).not.toHaveBeenCalled();
  });

  it("rejects unknown metadata keys even when all standard fields are valid", async () => {
    const { handler, insertSubmission } = createTestHarness();

    const response = await handler(
      postJson({
        category: "bug_report",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid bug report message with injected metadata key.",
        injectedArbitraryKey: "UNEXPECTED_METADATA_MARKER",
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      ok: false,
      error: expect.stringContaining("injectedArbitraryKey"),
    });
    expect(insertSubmission).not.toHaveBeenCalled();
  });

  it("rejects oversizedPayload (100 KB message + 100 KB metadata) with HTTP 413", async () => {
    const { handler, insertSubmission } = createTestHarness();

    const oversizedPayload = {
      category: "bug_report",
      platform: "web",
      appVersion: "1.0.0",
      locale: "en",
      message: "A".repeat(100_000),
      oversizedBlob: "B".repeat(100_000),
    };

    const response = await handler(postJson(oversizedPayload));

    expect(response.status).toBe(413);
    expect(insertSubmission).not.toHaveBeenCalled();
  });

  it("rejects chunked streaming requests exceeding 32 KiB without Content-Length", async () => {
    const { handler, insertSubmission } = createTestHarness();
    const encoder = new TextEncoder();
    const chunks = [
      encoder.encode(
        '{"category":"bug_report","platform":"web","appVersion":"1.0.0","locale":"en","message":"',
      ),
      encoder.encode("A".repeat(20_000)),
      encoder.encode("B".repeat(20_000)),
      encoder.encode('"}'),
    ];

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    });

    const request = new Request(
      "https://example.supabase.co/functions/v1/feedback",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: stream,
        // @ts-expect-error duplex is required by Node fetch for streaming request bodies
        duplex: "half",
      },
    );

    const response = await handler(request);

    expect(response.status).toBe(413);
    expect(insertSubmission).not.toHaveBeenCalled();
  });

  it("rejects requests with Content-Length header exceeding 32 KiB before reading body", async () => {
    const { handler, insertSubmission } = createTestHarness();

    const request = new Request(
      "https://example.supabase.co/functions/v1/feedback",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(MAX_FEEDBACK_BODY_BYTES + 1),
        },
        body: "{}",
      },
    );

    const response = await handler(request);

    expect(response.status).toBe(413);
    expect(insertSubmission).not.toHaveBeenCalled();
  });

  it("rejects invalid category, platform, email, numeric bounds, and malformed JSON", async () => {
    const { handler, insertSubmission } = createTestHarness();

    const invalidCases: unknown[] = [
      {
        category: "unknown_category",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid length message here.",
      },
      {
        category: "bug_report",
        platform: "android",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid length message here.",
      },
      {
        category: "bug_report",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        email: "not-an-email",
        message: "Valid length message here.",
      },
      {
        category: "bug_report",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid length message here.",
        videoWidth: 100.5,
      },
      {
        category: "bug_report",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid length message here.",
        screenshotUrl: "javascript:alert(1)",
      },
      {
        category: "processing_failure",
        platform: "web",
        appVersion: "1.0.0",
        locale: "en",
        message: "Valid length message here.",
        stage: "processing",
      },
    ];

    for (const payload of invalidCases) {
      const response = await handler(postJson(payload));
      expect(response.status).toBe(400);
    }

    const malformed = new Request(
      "https://example.supabase.co/functions/v1/feedback",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-valid-json",
      },
    );
    expect((await handler(malformed)).status).toBe(400);
    expect(insertSubmission).not.toHaveBeenCalled();
  });

  it("handles OPTIONS preflight and rejects non-POST methods", async () => {
    const { handler } = createTestHarness();

    const optionsRes = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "OPTIONS",
      }),
    );
    expect(optionsRes.status).toBe(200);

    const getRes = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "GET",
      }),
    );
    expect(getRes.status).toBe(405);
  });

  it("defines all defense-in-depth CHECK constraints in the Supabase migration", () => {
    const sql = readFileSync(
      resolve(
        process.cwd(),
        "supabase/migrations/20261229000000_add_feedback_submissions_constraints.sql",
      ),
      "utf8",
    );

    expect(sql).toContain("char_length(message) <= 4000");
    expect(sql).toContain("char_length(app_version) <= 64");
    expect(sql).toContain("char_length(locale) <= 16");
    expect(sql).toContain("char_length(email) <= 320");
    expect(sql).toContain(
      "source in ('web_form', 'ios_form', 'manual_import')",
    );
    expect(sql).toContain("pg_column_size(metadata) <= 24576");
  });
});
