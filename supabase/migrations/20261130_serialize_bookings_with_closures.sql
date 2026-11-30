-- First Class Styles: serialize booking creation against closure-date changes.
-- Uses the same advisory-lock key as enforce_salon_daily_appointment_limit().
-- Existing appointments are preserved when a date is closed; only new active
-- bookings are rejected on closed dates.
create or replace function public.lock_salon_day_for_closure(p_salon_day date)
returns void
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(
    hashtext('first_class_styles_daily_limit'),
    hashtext(p_salon_day::text)
  );
end;
$$;

create or replace function public.guard_booking_against_closed_salon_day()
returns trigger
language plpgsql
as $$
declare
  salon_day date;
begin
  if new.status not in ('pending_payment', 'confirmed') then
    return new;
  end if;

  salon_day := (new.starts_at at time zone 'America/New_York')::date;
  perform public.lock_salon_day_for_closure(salon_day);

  if exists (
    select 1 from public.salon_closed_dates c
    where c.closed_date = salon_day
  ) then
    raise exception using
      errcode = '23514',
      message = 'salon_closed_date',
      detail = 'The salon is closed on that date.';
  end if;

  return new;
end;
$$;

create or replace function public.serialize_salon_closure_changes()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    perform public.lock_salon_day_for_closure(old.closed_date);
    return old;
  elsif tg_op = 'UPDATE' then
    if new.closed_date <> old.closed_date then
      -- Lock both days in ascending order to avoid cross-date deadlocks.
      if old.closed_date < new.closed_date then
        perform public.lock_salon_day_for_closure(old.closed_date);
        perform public.lock_salon_day_for_closure(new.closed_date);
      else
        perform public.lock_salon_day_for_closure(new.closed_date);
        perform public.lock_salon_day_for_closure(old.closed_date);
      end if;
    else
      perform public.lock_salon_day_for_closure(new.closed_date);
    end if;
    return new;
  else
    perform public.lock_salon_day_for_closure(new.closed_date);
    return new;
  end if;
end;
$$;

drop trigger if exists appointments_closed_date_guard on public.appointments;
create trigger appointments_closed_date_guard
before insert or update of starts_at, status on public.appointments
for each row execute function public.guard_booking_against_closed_salon_day();

drop trigger if exists salon_closed_dates_day_lock on public.salon_closed_dates;
create trigger salon_closed_dates_day_lock
before insert or update or delete on public.salon_closed_dates
for each row execute function public.serialize_salon_closure_changes();

revoke all on function public.lock_salon_day_for_closure(date) from public, anon, authenticated;
revoke all on function public.guard_booking_against_closed_salon_day() from public, anon, authenticated;
revoke all on function public.serialize_salon_closure_changes() from public, anon, authenticated;
-- Trigger functions execute as the booking/closure request role; allow the
-- service role to invoke the lock helper from those triggers.
grant execute on function public.lock_salon_day_for_closure(date) to service_role;
grant execute on function public.guard_booking_against_closed_salon_day() to service_role;
grant execute on function public.serialize_salon_closure_changes() to service_role;
