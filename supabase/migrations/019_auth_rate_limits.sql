-- Persistent, atomic database-backed rate limiting for login and store screen unlock.
-- Survives Vercel serverless cold starts and enforces limits across all concurrent instances.

create table if not exists public.auth_rate_limits (
  rate_key text primary key check (char_length(rate_key) between 3 and 160),
  failures integer not null default 0 check (failures >= 0),
  window_started_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists auth_rate_limits_updated_at_idx
  on public.auth_rate_limits (updated_at);

alter table public.auth_rate_limits enable row level security;

-- Intentionally zero RLS policies: table is completely inaccessible to anon/authenticated
-- and only reachable via server-side service_role API routes.

create or replace function public.record_auth_rate_limit_failure(
  p_rate_key text,
  p_max_attempts integer,
  p_window_seconds integer,
  p_cooldown_seconds integer
)
returns table (
  locked boolean,
  retry_after_seconds integer,
  attempts_remaining integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_window interval := make_interval(secs => greatest(1, p_window_seconds));
  v_cooldown interval := make_interval(secs => greatest(1, p_cooldown_seconds));
  v_failures integer;
  v_locked_until timestamptz;
begin
  insert into public.auth_rate_limits as rl (
    rate_key,
    failures,
    window_started_at,
    locked_until,
    updated_at
  )
  values (
    p_rate_key,
    1,
    v_now,
    case when 1 >= p_max_attempts then v_now + v_cooldown else null end,
    v_now
  )
  on conflict (rate_key) do update
  set
    failures = case
      when (rl.locked_until is not null and rl.locked_until <= v_now)
        or (v_now - rl.window_started_at >= v_window)
      then 1
      else rl.failures + 1
    end,
    window_started_at = case
      when (rl.locked_until is not null and rl.locked_until <= v_now)
        or (v_now - rl.window_started_at >= v_window)
      then v_now
      else rl.window_started_at
    end,
    locked_until = case
      when (
        case
          when (rl.locked_until is not null and rl.locked_until <= v_now)
            or (v_now - rl.window_started_at >= v_window)
          then 1
          else rl.failures + 1
        end
      ) >= p_max_attempts
      then v_now + v_cooldown
      else null
    end,
    updated_at = v_now
  returning rl.failures, rl.locked_until
  into v_failures, v_locked_until;

  if v_locked_until is not null and v_locked_until > v_now then
    return query select
      true,
      greatest(1, ceil(extract(epoch from (v_locked_until - v_now)))::integer),
      0;
  else
    return query select
      false,
      0,
      greatest(0, p_max_attempts - v_failures);
  end if;
end;
$$;

revoke execute on function public.record_auth_rate_limit_failure(text, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_auth_rate_limit_failure(text, integer, integer, integer)
  to service_role;
