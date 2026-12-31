# Supabase Feedback Setup

Last updated: 2026-12-29

This project keeps the frontend integration intentionally simple:

- The web app submits feedback to `VITE_FEEDBACK_ENDPOINT`
- The backend endpoint stores feedback in Supabase
- The frontend does **not** use the Supabase SDK directly

That keeps the current implementation easy to migrate later.

## What is included in this repo

- SQL migrations:
  - [20260329070000_create_feedback_submissions.sql](../supabase/migrations/20260329070000_create_feedback_submissions.sql)
  - [20261229000000_add_feedback_submissions_constraints.sql](../supabase/migrations/20261229000000_add_feedback_submissions_constraints.sql)
  - [20261229000100_add_feedback_rate_limiting.sql](../supabase/migrations/20261229000100_add_feedback_rate_limiting.sql)
- Edge Function:
  - [feedback/index.ts](../supabase/functions/feedback/index.ts)
  - [feedback/handler.ts](../supabase/functions/feedback/handler.ts)
- Client contract: [feedback-backend-contract.md](./feedback-backend-contract.md)

## Recommended Supabase setup

1. Create a new Supabase project
2. Run the SQL migration
3. Deploy the `feedback` Edge Function
4. Expose the function without JWT verification
5. Point `VITE_FEEDBACK_ENDPOINT` to the function URL

## SQL schema

The schema stores common fields in top-level columns and category-specific fields inside `metadata`:

- `id`
- `created_at`
- `status`
- `source`
- `category`
- `platform`
- `app_version`
- `locale`
- `email`
- `message`
- `metadata`

This structure keeps the client payload close to the current web types while still making the key operational fields easy to query.

## Deploy steps

Assuming you have the Supabase CLI installed and authenticated:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
supabase functions deploy feedback --no-verify-jwt
```

Why `--no-verify-jwt`:

- the current web app calls a plain HTTPS endpoint
- we are not yet issuing logged-in user tokens
- this keeps the frontend integration lightweight

## Environment variables

In the frontend `.env`:

```bash
VITE_FEEDBACK_ENDPOINT=https://YOUR_PROJECT_REF.supabase.co/functions/v1/feedback
VITE_FEEDBACK_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_APP_VERSION=0.1.0
```

The function itself uses Supabase-managed environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

Optional Edge Function security secrets (configure with `supabase secrets set`):

- `FEEDBACK_ALLOWED_ORIGINS`: comma-separated list of trusted browser origins. Defaults to `https://picsew.ibotcloud.top,capacitor://localhost`. Include local dev origins such as `http://localhost:5173` only in non-production environments. Wildcard `*` entries are ignored.
- `FEEDBACK_RATE_LIMIT_SALT`: secret salt mixed into the SHA-256 hash of the client IP before querying the rate-limit table.
- `FEEDBACK_RATE_LIMIT_MAX_REQUESTS`: maximum requests allowed per IP hash within the rolling window (default `5`).
- `FEEDBACK_RATE_LIMIT_WINDOW_SECONDS`: rolling window length in seconds (default `600`, i.e., 10 minutes).

These are available inside Supabase Edge Functions and should not be exposed to the browser.

## Origin checks and rate limiting

Because the endpoint is deployed with `--no-verify-jwt`, the Edge Function enforces two protections alongside payload validation (`32 KiB` body limit, strict allowlists, and `24 KiB` metadata limit) before writing to `public.feedback_submissions`:

1. **Origin allowlist**: Requests with a disallowed `Origin` header receive `403 Forbidden` without `Access-Control-Allow-Origin`. Allowed origins receive the matched origin with `Vary: Origin`. Native clients that do not send an `Origin` header are permitted and receive responses without `Access-Control-Allow-Origin`.
2. **Durable per-client rate limiting**: After payload validation and before inserting feedback, the function hashes the client IP (`cf-connecting-ip`, rightmost `x-forwarded-for` hop, or `x-real-ip`) with `FEEDBACK_RATE_LIMIT_SALT` and calls `public.check_feedback_rate_limit`. Exceeding the window returns `429 Too Many Requests` with a `Retry-After` header; RPC failures fail closed with `503 Service Unavailable`.

The browser only needs the public `anon` key so it can call the JWT-protected function endpoint.

## Query examples

Newest feedback first:

```sql
select id, created_at, category, platform, status, message
from public.feedback_submissions
order by created_at desc
limit 100;
```

Processing failures only:

```sql
select
  id,
  created_at,
  message,
  metadata->>'errorMessage' as error_message,
  metadata->>'stage' as stage
from public.feedback_submissions
where category = 'processing_failure'
order by created_at desc;
```

## Why this is migration-friendly

- The frontend only knows about `VITE_FEEDBACK_ENDPOINT`
- The payload shape is defined in app code, not in a vendor SDK
- Supabase is acting as a storage provider, not as the app boundary

If you later move away from Supabase, you can keep:

- the same frontend feedback form
- the same payload schema
- the same endpoint contract

and only replace the backend implementation.
