-- First Class Styles: serialize salon closure changes with booking reservations.
-- DRAFT ONLY: review and test in isolated staging before applying anywhere.
-- Lock namespace/key matches enforce_salon_daily_appointment_limit:
--   hashtext('first_class_styles_daily_limit'), hashtext(salon_day::text)

create or replace function public.enforce_salon_daily_appointment_limit()
returns trigger
language plpgsql
as $$
declare
  salon_day date;
  previous_salon_day date;
  active_count integer;
  should_check_closed boolean := false;
begin
  if new.status not in ('pending_payment', 'confirmed') then
    return new;
  end if;

  salon_day := (new.starts_at at time zone 'America/New_York')::date;

  -- A date move frees capacity on the old date and consumes capacity on the new
  -- date. Lock both dates in a consistent order when moving an active booking.
  if tg_op = 'UPDATE'
     and old.status in ('pending_payment', 'confirmed')
     and old.starts_at is distinct from new.starts_at then
    previous_salon_day := (old.starts_at at time zone 'America/New_York')::date;
    if previous_salon_day <> salon_day then
      if previous_salon_day < salon_day then
        perform pg_advisory_xact_lock(
          hashtext('first_class_styles_daily_limit'), hashtext(previous_salon_day::text)
        );
        perform pg_advisory_xact_lock(
          hashtext('first_class_styles_daily_limit'), hashtext(salon_day::text)
        );
      else
        perform pg_advisory_xact_lock(
          hashtext('first_class_styles_daily_limit'), hashtext(salon_day::text)
        );
        perform pg_advisory_xact_lock(
          hashtext('first_class_styles_daily_limit'), hashtext(previous_salon_day::text)
        );
      end if;
    else
      perform pg_advisory_xact_lock(
        hashtext('first_class_styles_daily_limit'), hashtext(salon_day::text)
      );
    end if;
  else
    perform pg_advisory_xact_lock(
      hashtext('first_class_styles_daily_limit'), hashtext(salon_day::text)
    );
  end if;

  -- Determine explicitly by operation so INSERT never relies on OLD fields.
  if tg_op = 'INSERT' then
    should_check_closed := true;
  elsif tg_op = 'UPDATE' then
    should_check_closed :=
      new.starts_at is distinct from old.starts_at
      or old.status not in ('pending_payment', 'confirmed');
  end if;

  -- Confirming an already-active reservation after a closure is allowed.
  if should_check_closed and exists (
    select 1
    from public.salon_closed_dates c
    where c.closed_date = salon_day
  ) then
    raise exception using
      errcode = '23514',
      message = 'salon_closed_date',
      detail = 'The salon is closed on that date.';
  end if;

  select count(*) into active_count
  from public.appointments a
  where a.status in ('pending_payment', 'confirmed')
    and (a.starts_at at time zone 'America/New_York')::date = salon_day
    and (tg_op = 'INSERT' or a.id <> new.id);

  if active_count >= 4 then
    raise exception using
      errcode = '23514',
      message = 'salon_daily_booking_limit',
      detail = 'The salon already has four active appointments for this local date.';
  end if;

  return new;
end;
$$;

create or replace function public.lock_salon_closure_date_mutation()
returns trigger
language plpgsql
as $$
declare
  old_date date;
  new_date date;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    old_date := old.closed_date;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    new_date := new.closed_date;
  end if;

  -- For UPDATE touching two dates, acquire locks in ascending date order.
  -- Same-date upsert/update obtains only one lock.
  if old_date is not null and new_date is not null and old_date <> new_date then
    if old_date < new_date then
      perform pg_advisory_xact_lock(
        hashtext('first_class_styles_daily_limit'), hashtext(old_date::text)
      );
      perform pg_advisory_xact_lock(
        hashtext('first_class_styles_daily_limit'), hashtext(new_date::text)
      );
    else
      perform pg_advisory_xact_lock(
        hashtext('first_class_styles_daily_limit'), hashtext(new_date::text)
      );
      perform pg_advisory_xact_lock(
        hashtext('first_class_styles_daily_limit'), hashtext(old_date::text)
      );
    end if;
  else
    perform pg_advisory_xact_lock(
      hashtext('first_class_styles_daily_limit'),
      hashtext(coalesce(new_date, old_date)::text)
    );
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists salon_closed_dates_lock_mutation on public.salon_closed_dates;
create trigger salon_closed_dates_lock_mutation
before insert or update or delete on public.salon_closed_dates
for each row execute function public.lock_salon_closure_date_mutation();

-- Keep the existing appointments_salon_daily_limit trigger in place.
-- This migration only replaces its function body and adds the closure-date lock trigger.
