-- Persistent, atomic admin-login rate limiting.
-- Apply before deploying code that calls these RPC functions.
create table if not exists public.admin_login_attempt_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);
alter table public.admin_login_attempt_limits enable row level security;
revoke all on public.admin_login_attempt_limits from anon, authenticated, public;
grant all on public.admin_login_attempt_limits to service_role;

create or replace function public.consume_admin_login_attempt(
  p_key text,
  p_max_attempts integer default 5,
  p_window_seconds integer default 900
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
begin
  -- Opportunistically prune expired buckets to keep the table bounded.
  delete from public.admin_login_attempt_limits
  where window_started_at < now() - interval '1 day';

  if p_key !~ '^[0-9a-f]{64}$' or p_max_attempts < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.admin_login_attempt_limits(key_hash, window_started_at, attempts)
  values (p_key, now(), 1)
  on conflict (key_hash) do update
    set window_started_at = case
          when public.admin_login_attempt_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then now()
          else public.admin_login_attempt_limits.window_started_at
        end,
        attempts = case
          when public.admin_login_attempt_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then 1
          else public.admin_login_attempt_limits.attempts + 1
        end
  returning attempts into v_attempts;

  return v_attempts <= p_max_attempts;
end;
$$;

create or replace function public.reset_admin_login_attempts(p_key text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.admin_login_attempt_limits
  where key_hash = p_key and p_key ~ '^[0-9a-f]{64}$';
$$;

revoke all on function public.consume_admin_login_attempt(text, integer, integer) from public, anon, authenticated;
revoke all on function public.reset_admin_login_attempts(text) from public, anon, authenticated;
grant execute on function public.consume_admin_login_attempt(text, integer, integer) to service_role;
grant execute on function public.reset_admin_login_attempts(text) to service_role;
