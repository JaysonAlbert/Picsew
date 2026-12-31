import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, createFeedbackHandler } from "./handler.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    return json(500, {
      ok: false,
      error: "Supabase environment variables are not configured",
    });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
    },
  });

  const handler = createFeedbackHandler({
    insertSubmission: (row) =>
      supabase.from("feedback_submissions").insert(row),
  });

  return handler(request);
});
