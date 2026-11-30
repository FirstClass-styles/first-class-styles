import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261130_serialize_bookings_with_closures.sql", import.meta.url), "utf8");
const dailyLimit = readFileSync(new URL("../supabase/migrations/20261122_limit_four_active_appointments_per_day.sql", import.meta.url), "utf8");

test("booking closure guard shares the same per-salon-day advisory lock key as daily limit", () => {
  const lockKey = /hashtext\('first_class_styles_daily_limit'\),\s*hashtext\(p_salon_day::text\)/;
  assert.match(migration, lockKey);
  assert.match(dailyLimit, /pg_advisory_xact_lock\(hashtext\('first_class_styles_daily_limit'\), hashtext\(salon_day::text\)\)/);
});

test("active booking insert/update locks the salon-local date and rejects a closed day", () => {
  assert.match(migration, /new\.starts_at at time zone 'America\/New_York'\)::date/);
  assert.match(migration, /perform public\.lock_salon_day_for_closure\(salon_day\)/);
  assert.match(migration, /select 1 from public\.salon_closed_dates c\s+where c\.closed_date = salon_day/);
  assert.match(migration, /message = 'salon_closed_date'/);
  assert.match(migration, /before insert or update of starts_at, status on public\.appointments/);
});

test("closure insert, update, and delete are serialized with bookings", () => {
  assert.match(migration, /before insert or update or delete on public\.salon_closed_dates/);
  assert.match(migration, /if tg_op = 'DELETE' then[\s\S]*?old\.closed_date/);
  assert.match(migration, /Lock both days in ascending order to avoid cross-date deadlocks/);
});

test("database concurrency guard leaves existing bookings unaffected when dates are closed", () => {
  assert.match(migration, /only new active\s*--\s*bookings are rejected on closed dates/);
  assert.match(migration, /if new\.status not in \('pending_payment', 'confirmed'\) then\s+return new/);
  assert.doesNotMatch(migration, /delete from public\.appointments|update public\.appointments\s+set status = 'cancelled'/i);
});
