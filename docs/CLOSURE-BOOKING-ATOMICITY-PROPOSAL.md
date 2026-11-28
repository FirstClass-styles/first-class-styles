# Closure-vs-booking race: atomic coordination proposal

**Status:** design-only; not an executable migration. Do not apply this document as SQL.

## Goal
Prevent a booking from being accepted for a date after an admin closure is committed, even if the booking request passed its earlier REST closure check.

## Current behavior observed
- Booking API reads `salon_closed_dates` before inserting the appointment.
- The existing daily-cap appointment trigger takes a PostgreSQL advisory transaction lock keyed by a stable namespace and the salon-local date.
- Closure POST currently upserts `salon_closed_dates` without a matching advisory lock.
- Therefore the closure read and appointment insert are not atomic with respect to closure changes.

## Proposed synchronization protocol
1. Use the same advisory-lock key for all mutations and booking attempts for a Maryland-local salon date. Keep key namespace and key derivation consistent; avoid hash-key changes between functions.
2. Appointment trigger: acquire the per-date transaction advisory lock before capacity/closure decisions; then query `salon_closed_dates` for the appointment's America/New_York date. Reject new active pending/confirmed appointments if closed. Preserve existing overlap and daily-cap protections.
3. Closure-date mutation: before insert/upsert or delete of a closure row, acquire the same per-date advisory lock in a database trigger. This ensures it serializes against appointment inserts for that date.
4. Booking API's earlier closure check may remain for a friendlier response, but database trigger check is authoritative. A stale API check cannot bypass the trigger.
5. Closure changes should not cancel or alter existing appointments; the admin UI's existing warning remains important.

## Race outcomes
- If booking acquires the lock first, it may be accepted before the closure commits. The closure operation then proceeds after the booking transaction ends; the existing appointment remains and is surfaced to the admin as an already-booked date.
- If closure acquires the lock first, the closure commits; the waiting booking trigger subsequently sees the closed date and rejects.
- A lock is held until transaction end, so both paths must use transaction-scoped advisory locks.

## Migration safety / implementation notes
- Inspect the exact closure-table schema, unique constraint on `closed_date`, and all current triggers before implementing.
- Prefer trigger functions over a client-side-only lock because the booking API uses REST requests.
- Ensure the closure trigger covers both insert/upsert and delete/reopen; consider updates if date can change.
- Locking order must be documented and consistent with existing appointment triggers to avoid deadlocks.
- Confirm permissions and service-role behavior; do not expose elevated database functions to public callers.
- Do not deploy this proposal or apply a migration without a staging database and regression tests.

## Required regression scenarios
- Closure insert concurrent with a booking for the same date: booking is rejected if closure wins the lock.
- Booking concurrent with closure: if booking wins, closure succeeds only after booking completes and admin sees the pre-existing appointment; booking is not silently cancelled.
- Reopen concurrent with booking: after reopen commits, a waiting booking may proceed if all other constraints pass.
- Different dates: independent locks should not block each other.
- Repeated closure upsert and reopen should remain idempotent.
- Existing four-per-day cap, active overlap exclusion, cancellation release, 24-hour lead time, opening-hours, and closed weekdays still pass.
- Database failure must fail closed.
- Confirm lock key matches the current daily-cap trigger key exactly.

## Release gates
- Add a staging-only migration and automated concurrency tests.
- Run build, typecheck, and full regression suite.
- Verify actual Vercel client-IP headers for rate limiting.
- Verify Supabase migration status and service permissions.
- Keep the existing release PR draft until all gates pass.
