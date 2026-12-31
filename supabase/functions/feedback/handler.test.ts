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
} from "./handler.ts";

const assertEquals = (actual: unknown, expected: unknown, message?: string) => {
  if (actual !== expected) {
    throw new Error(
      `${message ?? "Assertion failed"}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
};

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
};

const createInMemoryStore = (maxRequests = 5) => {
  const hits = new Map<string, number>();
  const inserted: FeedbackRecordInsert[] = [];
  const rateLimitCalls: string[] = [];

  const store: FeedbackStore = {
    async checkRateLimit(
      clientHash: string,
      limit: number,
      windowSeconds: number,
    ): Promise<RateLimitResult> {
      rateLimitCalls.push(clientHash);
      const count = hits.get(clientHash) ?? 0;
      if (count >= limit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: windowSeconds,
        };
      }

      hits.set(clientHash, count + 1);
      return {
        allowed: true,
        remaining: Math.max(0, limit - count - 1),
        retryAfterSeconds: 0,
      };
    },
    async insertFeedback(record: FeedbackRecordInsert): Promise<void> {
      inserted.push(record);
    },
  };

  return { store, inserted, rateLimitCalls, maxRequests };
};

Deno.test(
  "parseAllowedOrigins falls back to defaults and ignores wildcards",
  () => {
    assertEquals(
      JSON.stringify(parseAllowedOrigins(undefined)),
      JSON.stringify(DEFAULT_ALLOWED_ORIGINS),
    );
    assertEquals(
      JSON.stringify(
        parseAllowedOrigins(
          "*, https://picsew.ibotcloud.top/ , http://localhost:5173",
        ),
      ),
      JSON.stringify(["https://picsew.ibotcloud.top", "http://localhost:5173"]),
    );
    assertEquals(
      JSON.stringify(parseAllowedOrigins("*")),
      JSON.stringify(DEFAULT_ALLOWED_ORIGINS),
    );
  },
);

Deno.test("parsePositiveInt returns fallback on invalid values", () => {
  assertEquals(parsePositiveInt("10", 5), 10);
  assertEquals(parsePositiveInt("0", 5), 5);
  assertEquals(parsePositiveInt("-3", 5), 5);
  assertEquals(parsePositiveInt("abc", 5), 5);
  assertEquals(parsePositiveInt(undefined, 5), 5);
});

Deno.test(
  "resolveCors allows trusted origins, omits ACAO for native clients, and rejects untrusted origins",
  () => {
    const allowedWeb = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "https://picsew.ibotcloud.top" },
      }),
    );
    assertEquals(allowedWeb.allowed, true);
    assertEquals(
      allowedWeb.headers["Access-Control-Allow-Origin"],
      "https://picsew.ibotcloud.top",
    );
    assertEquals(allowedWeb.headers.Vary, "Origin");

    const allowedCapacitor = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "capacitor://localhost" },
      }),
    );
    assertEquals(allowedCapacitor.allowed, true);
    assertEquals(
      allowedCapacitor.headers["Access-Control-Allow-Origin"],
      "capacitor://localhost",
    );

    const nativeReq = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback"),
    );
    assertEquals(nativeReq.allowed, true);
    assertEquals(nativeReq.headers["Access-Control-Allow-Origin"], undefined);

    const rejected = resolveCors(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        headers: { Origin: "https://evil.example" },
      }),
    );
    assertEquals(rejected.allowed, false);
    assertEquals(rejected.headers["Access-Control-Allow-Origin"], undefined);
  },
);

Deno.test(
  "extractClientIp prefers cf-connecting-ip and rightmost x-forwarded-for hop",
  () => {
    assertEquals(
      extractClientIp(
        new Headers({
          "cf-connecting-ip": "198.51.100.10",
          "x-forwarded-for": "1.2.3.4, 203.0.113.5",
        }),
      ),
      "198.51.100.10",
    );
    assertEquals(
      extractClientIp(
        new Headers({
          "x-forwarded-for": "1.2.3.4, 203.0.113.5",
        }),
      ),
      "203.0.113.5",
    );
    assertEquals(extractClientIp(new Headers()), "unknown");
  },
);

Deno.test(
  "handler allows trusted origins, rejects untrusted origins with 403, and permits native requests",
  async () => {
    const { store, inserted } = createInMemoryStore();
    const handler = createFeedbackHandler({
      rateLimitSalt: "test-salt",
      getStore: () => store,
    });

    const preflightOk = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "OPTIONS",
        headers: { Origin: "https://picsew.ibotcloud.top" },
      }),
    );
    assertEquals(preflightOk.status, 200);
    assertEquals(
      preflightOk.headers.get("Access-Control-Allow-Origin"),
      "https://picsew.ibotcloud.top",
    );
    assertEquals(preflightOk.headers.get("Vary"), "Origin");

    const preflightDenied = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "OPTIONS",
        headers: { Origin: "https://untrusted.example" },
      }),
    );
    assertEquals(preflightDenied.status, 403);
    assertEquals(
      preflightDenied.headers.get("Access-Control-Allow-Origin"),
      null,
    );

    const postDenied = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://untrusted.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validPayload),
      }),
    );
    assertEquals(postDenied.status, 403);
    assertEquals(postDenied.headers.get("Access-Control-Allow-Origin"), null);
    assertEquals(inserted.length, 0);

    const nativePost = await handler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.42",
        },
        body: JSON.stringify(validPayload),
      }),
    );
    assertEquals(nativePost.status, 201);
    assertEquals(nativePost.headers.get("Access-Control-Allow-Origin"), null);
    assertEquals(inserted.length, 1);
  },
);

Deno.test(
  "handler returns 429 with Retry-After when per-IP limit is exceeded and fails closed on RPC error",
  async () => {
    const { store, inserted, rateLimitCalls } = createInMemoryStore(2);
    const handler = createFeedbackHandler({
      rateLimitSalt: "test-salt",
      maxRequests: 2,
      windowSeconds: 600,
      getStore: () => store,
    });

    const makePost = (ip: string) =>
      handler(
        new Request("https://example.supabase.co/functions/v1/feedback", {
          method: "POST",
          headers: {
            Origin: "https://picsew.ibotcloud.top",
            "Content-Type": "application/json",
            "cf-connecting-ip": ip,
          },
          body: JSON.stringify(validPayload),
        }),
      );

    assertEquals((await makePost("198.51.100.7")).status, 201);
    assertEquals((await makePost("198.51.100.7")).status, 201);

    const limited = await makePost("198.51.100.7");
    assertEquals(limited.status, 429);
    assertEquals(limited.headers.get("Retry-After"), "600");
    assertEquals(
      limited.headers.get("Access-Control-Allow-Origin"),
      "https://picsew.ibotcloud.top",
    );
    assertEquals(inserted.length, 2);

    const expectedHash = await hashClientIp("198.51.100.7", "test-salt");
    assertEquals(rateLimitCalls[0], expectedHash);

    const otherIp = await makePost("198.51.100.8");
    assertEquals(otherIp.status, 201);
    assertEquals(inserted.length, 3);

    const failingHandler = createFeedbackHandler({
      rateLimitSalt: "test-salt",
      logger: { error: () => {} },
      getStore: () => ({
        async checkRateLimit() {
          throw new Error("db unavailable");
        },
        async insertFeedback() {
          throw new Error("should not insert");
        },
      }),
    });

    const failedRes = await failingHandler(
      new Request("https://example.supabase.co/functions/v1/feedback", {
        method: "POST",
        headers: {
          Origin: "https://picsew.ibotcloud.top",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(validPayload),
      }),
    );
    assertEquals(failedRes.status, 503);
  },
);
