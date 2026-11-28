-- Public booking abuse protection: hashed IP buckets and atomic 10-minute windows.
create table if not exists public.public_booking_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts >= 0)
);
alter table public.public_booking_rate_limits enable row level security;
revoke all on public.public_booking_rate_limits from anon, authenticated, public;
grant all on public.public_booking_rate_limits to service_role;

create or replace function public.consume_public_booking_attempt(
  p_key text,
  p_max_attempts integer default 8,
  p_window_seconds integer default 600
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
begin
  delete from public.public_booking_rate_limits
  where window_started_at < now() - interval '1 day';

  if p_key !~ '^[0-9a-f]{64}$' or p_max_attempts < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;

  insert into public.public_booking_rate_limits(key_hash, window_started_at, attempts)
  values (p_key, now(), 1)
  on conflict (key_hash) do update
    set window_started_at = case
          when public.public_booking_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then now() else public.public_booking_rate_limits.window_started_at end,
        attempts = case
          when public.public_booking_rate_limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then 1 else public.public_booking_rate_limits.attempts + 1 end
  returning attempts into v_attempts;

  return v_attempts <= p_max_attempts;
end;
$$;

revoke all on function public.consume_public_booking_attempt(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_public_booking_attempt(text, integer, integer) to service_role;
