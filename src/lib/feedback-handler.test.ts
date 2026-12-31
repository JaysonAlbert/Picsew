import { describe, expect, it, vi } from "vitest";
import {
  createFeedbackHandler,
  DEFAULT_ALLOWED_ORIGINS,
  extractClientIp,
  hashClientIp,
  parseAllowedOrigins,
  parsePositiveInt,
  resolveCors,
  type FeedbackRecordInsert,
  type FeedbackStore,
  type RateLimitResult,
} from "../../supabase/functions/feedback/handler";

const validPayload = {
  id: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-12-29T00:00:00.000Z",
  status: "new",
  source: "web_form",
  category: "bug_report",
  platform: "web",
  appVersion: "0.1.0",
  locale: "en",
  email: "user@example.com",
  message: "Stitching misaligned on long recording",
  severity: "major",
};

const createInMemoryStore = () => {
  const hits = new Map<string, number>();
  const inserted: FeedbackRecordInsert[] = [];
  const rateLimitCalls: Array<{
    clientHash: string;
    maxRequests: number;
    windowSeconds: number;
  }> = [];

  const store: FeedbackStore = {
    async checkRateLimit(
      clientHash: string,
      maxRequests: number,
      windowSeconds: number,
    ): Promise<RateLimitResult> {
      rateLimitCalls.push({ clientHash, maxRequests, windowSeconds });
      const count = hits.get(clientHash) ?? 0;
      if (count >= maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: windowSeconds,
        };
      }

      hits.set(clientHash, count + 1);
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - count - 1),
        retryAfterSeconds: 0,
      };
    },
    async insertFeedback(record: FeedbackRecordInsert): Promise<void> {
      inserted.push(record);
    },
  };

  return { store, inserted, rateLimitCalls };
};

describe("feedback Edge Function CORS and rate limiting", () => {
  it("parses FEEDBACK_ALLOWED_ORIGINS with safe defaults and ignores wildcards", () => {
    expect(parseAllowedOrigins(undefined)).toEqual([
      ...DEFAULT_ALLOWED_ORIGINS,
    ]);
    expect(parseAllowedOrigins("   ")).toEqual([...DEFAULT_ALLOWED_ORIGINS]);
    expect(parseAllowedOrigins("*")).toEqual([...DEFAULT_ALLOWED_ORIGINS]);
    expect(
      parseAllowedOrigins(
        "https://picsew.ibotcloud.top/, capacitor://localhost, http://localhost:5173, *",
      ),
    ).toEqual([
      "https://picsew.ibotcloud.top",
      "capacitor://localhost",
      "http://localhost:5173",
    ]);
  });

  it("parses positive integers safely", () => {
    expect(parsePositiveInt("10", 5)).toBe(10);
    expect(parsePositiveInt("0", 5)).toBe(5);
    expect(parsePositiveInt("-4", 5)).toBe(5);
    expect(parsePositiveInt("invalid", 5)).toBe(5);
    expect(parsePositiveInt(undefined, 5)).toBe(5);
  });

  it("resolves CORS headers for allowed origins, native clients, and untrusted origins", () => {
    const prod = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "https://picsew.ibotcloud.top" },
      }),
    );
    expect(prod.allowed).toBe(true);
    expect(prod.headers["Access-Control-Allow-Origin"]).toBe(
      "https://picsew.ibotcloud.top",
    );
    expect(prod.headers.Vary).toBe("Origin");

    const capacitor = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "capacitor://localhost" },
      }),
    );
    expect(capacitor.allowed).toBe(true);
    expect(capacitor.headers["Access-Control-Allow-Origin"]).toBe(
      "capacitor://localhost",
    );

    const nativeClient = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback"),
    );
    expect(nativeClient.allowed).toBe(true);
    expect(nativeClient.headers["Access-Control-Allow-Origin"]).toBeUndefined();

    const untrusted = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "https://evil.example" },
      }),
    );
    expect(untrusted.allowed).toBe(false);
    expect(untrusted.headers["Access-Control-Allow-Origin"]).toBeUndefined();

    const nullOrigin = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "null" },
      }),
    );
    expect(nullOrigin.allowed).toBe(false);
    expect(nullOrigin.headers["Access-Control-Allow-Origin"]).toBeUndefined();
  });

  it("extracts client IP from cf-connecting-ip or rightmost x-forwarded-for hop", () => {
    expect(
      extractClientIp(
        new Headers({
          "cf-connecting-ip": "198.51.100.10",
          "x-forwarded-for": "1.2.3.4, 203.0.113.5",
        }),
      ),
    ).toBe("198.51.100.10");

    expect(
      extractClientIp(
        new Headers({
          "x-forwarded-for": "1.2.3.4, 203.0.113.5",
        }),
      ),
    ).toBe("203.0.113.5");

    expect(
      extractClientIp(
        new Headers({
          "x-real-ip": "203.0.113.9",
        }),
      ),
    ).toBe("203.0.113.9");

    expect(extractClientIp(new Headers())).toBe("unknown");
  });

  it("hashes client IP with a salt using SHA-256", async () => {
    const hashA = await hashClientIp("203.0.113.5", "salt-a");
    const hashB = await hashClientIp("203.0.113.5", "salt-b");
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
    expect(hashA).not.toBe(hashB);
    expect(hashA).not.toContain("203.0.113.5");
  });

  it("handles OPTIONS and POST for allowed origins, configured dev origins, and native clients", async () => {
    const { store, inserted } = createInMemoryStore();
    const handler = createFeedbackHandler({
      allowedOrigins: parseAllowedOrigins(
        "https://picsew.ibotcloud.top,capacitor://localhost,http://localhost:5173",
      ),
      rateLimitSalt: "test-salt",
      getStore: () => store,
    });

    const preflight = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "OPTIONS",
        headers: { Origin: "http://localhost:5173" },
      }),
    );
    expect(preflight.status).toBe(200);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(
      "http://localhost:5173",
    );
    expect(preflight.headers.get("Vary")).toBe("Origin");

    const allowedPost = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://picsew.ibotcloud.top",
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.1",
        },
        body: JSON.stringify(validPayload),
      }),
    );
    expect(allowedPost.status).toBe(201);
    expect(allowedPost.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://picsew.ibotcloud.top",
    );
    expect(allowedPost.headers.get("Vary")).toBe("Origin");

    const nativePost = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.2",
        },
        body: JSON.stringify(validPayload),
      }),
    );
    expect(nativePost.status).toBe(201);
    expect(nativePost.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(inserted).toHaveLength(2);
    expect(inserted[0]?.metadata).toEqual({ severity: "major" });
  });

  it("rejects untrusted origins with 403 without Access-Control-Allow-Origin and skips DB calls", async () => {
    const { store, inserted, rateLimitCalls } = createInMemoryStore();
    const handler = createFeedbackHandler({
      rateLimitSalt: "test-salt",
      getStore: () => store,
    });

    const preflightDenied = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "OPTIONS",
        headers: { Origin: "https://attacker.example" },
      }),
    );
    expect(preflightDenied.status).toBe(403);
    expect(
      preflightDenied.headers.get("Access-Control-Allow-Origin"),
    ).toBeNull();
    expect(preflightDenied.headers.get("Vary")).toBe("Origin");

    const postDenied = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://attacker.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validPayload),
      }),
    );
    expect(postDenied.status).toBe(403);
    expect(postDenied.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(rateLimitCalls).toHaveLength(0);
    expect(inserted).toHaveLength(0);
  });

  it("returns 429 with Retry-After after exceeding the per-IP rolling window", async () => {
    const { store, inserted, rateLimitCalls } = createInMemoryStore();
    const handler = createFeedbackHandler({
      rateLimitSalt: "secret-salt",
      maxRequests: 3,
      windowSeconds: 600,
      getStore: () => store,
    });

    const sendFrom = (ip: string) =>
      handler(
        new Request("https://example.supabase.co/functions/v1/feedback", {
          method: "POST",
          headers: {
            Origin: "https://picsew.ibotcloud.top",
            "Content-Type": "application/json",
            "x-forwarded-for": `10.0.0.1, ${ip}`,
          },
          body: JSON.stringify(validPayload),
        }),
      );

    expect((await sendFrom("203.0.113.20")).status).toBe(201);
    expect((await sendFrom("203.0.113.20")).status).toBe(201);
    expect((await sendFrom("203.0.113.20")).status).toBe(201);

    const blocked = await sendFrom("203.0.113.20");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("600");
    expect(blocked.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://picsew.ibotcloud.top",
    );
    expect(inserted).toHaveLength(3);

    const expectedHash = await hashClientIp("203.0.113.20", "secret-salt");
    expect(rateLimitCalls[0]?.clientHash).toBe(expectedHash);

    // Another client IP is unaffected
    expect((await sendFrom("203.0.113.21")).status).toBe(201);
    expect(inserted).toHaveLength(4);
  });

  it("fails closed with 503 when the rate-limit RPC throws", async () => {
    const errorLogger = vi.fn();
    const insertFeedback = vi.fn();
    const handler = createFeedbackHandler({
      rateLimitSalt: "secret-salt",
      logger: { error: errorLogger },
      getStore: () => ({
        async checkRateLimit() {
          throw new Error("RPC connection failed");
        },
        insertFeedback,
      }),
    });

    const response = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://picsew.ibotcloud.top",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validPayload),
      }),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://picsew.ibotcloud.top",
    );
    expect(insertFeedback).not.toHaveBeenCalled();
    expect(errorLogger).toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON or missing fields and 405 for unsupported methods", async () => {
    const { store } = createInMemoryStore();
    const handler = createFeedbackHandler({
      rateLimitSalt: "secret-salt",
      getStore: () => store,
    });

    const badMethod = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "GET",
        headers: { Origin: "https://picsew.ibotcloud.top" },
      }),
    );
    expect(badMethod.status).toBe(405);

    const badJson = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://picsew.ibotcloud.top",
          "Content-Type": "application/json",
        },
        body: "{not-json",
      }),
    );
    expect(badJson.status).toBe(400);

    const missingField = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://picsew.ibotcloud.top",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: "only-id" }),
      }),
    );
    expect(missingField.status).toBe(400);
  });
});
