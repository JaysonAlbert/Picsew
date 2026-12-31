import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  createFeedbackHandler,
  DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  parseAllowedOrigins,
  parsePositiveInt,
  type FeedbackRecordInsert,
  type FeedbackStore,
  type RateLimitResult,
} from "./handler.ts";

type RateLimitRpcRow = {
  allowed?: unknown;
  remaining?: unknown;
  retry_after_seconds?: unknown;
};

const createSupabaseFeedbackStore = (
  supabaseUrl: string,
  serviceRoleKey: string,
): FeedbackStore => {
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
    },
  });

  return {
    async checkRateLimit(
      clientHash: string,
      maxRequests: number,
      windowSeconds: number,
    ): Promise<RateLimitResult> {
      const { data, error } = await supabase.rpc("check_feedback_rate_limit", {
        p_client_hash: clientHash,
        p_max_requests: maxRequests,
        p_window_seconds: windowSeconds,
      });

      if (error) {
        throw error;
      }

      const row = (Array.isArray(data) ? data[0] : data) as
        | RateLimitRpcRow
        | null
        | undefined;
      if (!row || typeof row.allowed !== "boolean") {
        throw new Error("Invalid rate-limit RPC response");
      }

      return {
        allowed: row.allowed,
        remaining: typeof row.remaining === "number" ? row.remaining : 0,
        retryAfterSeconds:
          typeof row.retry_after_seconds === "number"
            ? row.retry_after_seconds
            : windowSeconds,
      };
    },

    async insertFeedback(record: FeedbackRecordInsert): Promise<void> {
      const { error } = await supabase
        .from("feedback_submissions")
        .insert(record);

      if (error) {
        throw error;
      }
    },
  };
};

const handler = createFeedbackHandler({
  allowedOrigins: parseAllowedOrigins(Deno.env.get("FEEDBACK_ALLOWED_ORIGINS")),
  rateLimitSalt:
    Deno.env.get("FEEDBACK_RATE_LIMIT_SALT") ||
    Deno.env.get("SUPABASE_URL") ||
    "picsew-feedback-rate-limit",
  maxRequests: parsePositiveInt(
    Deno.env.get("FEEDBACK_RATE_LIMIT_MAX_REQUESTS"),
    DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  ),
  windowSeconds: parsePositiveInt(
    Deno.env.get("FEEDBACK_RATE_LIMIT_WINDOW_SECONDS"),
    DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  ),
  getStore: () => {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return null;
    }

    return createSupabaseFeedbackStore(supabaseUrl, serviceRoleKey);
  },
});

Deno.serve(handler);
