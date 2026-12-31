create table if not exists public.feedback_rate_limits (
  id bigserial primary key,
  client_hash text not null,
  created_at timestamptz not null default timezone('utc'::text, now())
);

create index if not exists feedback_rate_limits_client_hash_created_at_idx
  on public.feedback_rate_limits (client_hash, created_at desc);

create index if not exists feedback_rate_limits_created_at_idx
  on public.feedback_rate_limits (created_at);

alter table public.feedback_rate_limits
  enable row level security;

create policy "feedback_rate_limits_no_direct_client_access"
  on public.feedback_rate_limits
  for all
  using (false)
  with check (false);

comment on table public.feedback_rate_limits is
  'Rolling-window rate-limit records keyed by salted SHA-256 client IP hashes for the feedback Edge Function.';

create or replace function public.check_feedback_rate_limit(
  p_client_hash text,
  p_max_requests integer default 5,
  p_window_seconds integer default 600
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc'::text, now());
  v_window_start timestamptz;
  v_count integer;
  v_oldest timestamptz;
  v_retry_after integer;
begin
  if p_client_hash is null or length(trim(p_client_hash)) = 0 then
    raise exception 'p_client_hash must be non-empty';
  end if;

  if p_max_requests is null or p_max_requests < 1 then
    raise exception 'p_max_requests must be >= 1';
  end if;

  if p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'p_window_seconds must be >= 1';
  end if;

  v_window_start := v_now - make_interval(secs => p_window_seconds);

  perform pg_advisory_xact_lock(hashtext(p_client_hash));

  delete from public.feedback_rate_limits
  where client_hash = p_client_hash
    and created_at <= v_window_start;

  select count(*)::integer, min(created_at)
  into v_count, v_oldest
  from public.feedback_rate_limits
  where client_hash = p_client_hash
    and created_at > v_window_start;

  if v_count >= p_max_requests then
    v_retry_after := greatest(
      1,
      ceil(
        extract(
          epoch from (v_oldest + make_interval(secs => p_window_seconds) - v_now)
        )
      )::integer
    );

    return query select false, 0, v_retry_after;
    return;
  end if;

  insert into public.feedback_rate_limits (client_hash, created_at)
  values (p_client_hash, v_now);

  return query select true, greatest(0, p_max_requests - v_count - 1), 0;
end;
$$;

revoke all on function public.check_feedback_rate_limit(text, integer, integer)
  from public, anon, authenticated;

grant execute on function public.check_feedback_rate_limit(text, integer, integer)
  to service_role;

comment on function public.check_feedback_rate_limit(text, integer, integer) is
  'Atomically checks and records a rolling-window rate limit hit for a salted client IP hash.';
