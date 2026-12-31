# Feedback Backend Contract

Last updated: 2026-12-29

Picsew's web feedback form submits a validated JSON payload to the endpoint in `VITE_FEEDBACK_ENDPOINT`.

If `VITE_FEEDBACK_ENDPOINT` is not configured, the app stores submissions locally in `localStorage` under `picsew_feedback_queue`.

## Request

- Method: `POST`
- Header: `Content-Type: application/json`
- Max body size: `32 KiB` (`32768` bytes UTF-8). Requests exceeding this limit (via `Content-Length` or streamed body size) are rejected with `413 Payload Too Large` before JSON parsing.
- Body: one validated feedback submission

## Payload shape

The payload follows the union defined in [src/lib/feedback.ts](../src/lib/feedback.ts).

Server-validated common fields:

- `category` (`bug_report` | `feature_request` | `processing_failure`)
- `platform` (`web` | `ios`)
- `appVersion` (trimmed string, 1–64 chars)
- `locale` (trimmed string, 2–16 chars)
- `email` (optional valid email up to 320 chars, or `""` normalized to `null`)
- `message` (trimmed string, 10–4000 chars)

Server-assigned system fields (client-supplied values for `id`, `createdAt`, `status`, and `source` are ignored for backward compatibility with deployed clients):

- `id`: server-generated UUID
- `created_at`: server UTC timestamp
- `status`: always `"new"`
- `source`: derived from `platform` (`"web_form"` for `"web"`, `"ios_form"` for `"ios"`)

Category-specific fields are strictly allowlisted per category; unknown keys or invalid field values are rejected with `400 Bad Request`:

- `bug_report`
- `feature_request`
- `processing_failure`

## Response

Recommended:

- `201 Created` (or `200 OK`) for success with `{ "ok": true, "id": "<uuid>", "status": "new", "createdAt": "<iso>" }`
- `400 Bad Request` for malformed JSON, invalid field values, or unknown metadata keys
- `403 Forbidden` when the request `Origin` header is not in the configured allowlist (without `Access-Control-Allow-Origin`)
- `405 Method Not Allowed` for non-`POST` / non-`OPTIONS` requests
- `413 Payload Too Large` when the request body exceeds `32 KiB`
- `429 Too Many Requests` (with `Retry-After`) when the client IP hash exceeds the rolling-window rate limit
- `503 Service Unavailable` when the rate-limit check is unavailable (fail closed)

Any non-2xx response is treated as a submission failure by the client.

## Suggested first backend options

- Supabase Edge Function
- Firebase HTTPS Function
- Minimal Node/Express endpoint

For the current Picsew setup, the recommended first implementation is the Supabase Edge Function described in [supabase-feedback-setup.md](./supabase-feedback-setup.md).

## Environment variable

```bash
VITE_FEEDBACK_ENDPOINT=https://your-domain.example.com/api/feedback
```

Supabase example:

```bash
VITE_FEEDBACK_ENDPOINT=https://YOUR_PROJECT_REF.supabase.co/functions/v1/feedback
VITE_FEEDBACK_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```
