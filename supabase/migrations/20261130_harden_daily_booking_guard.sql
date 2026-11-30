-- First Class Styles: pin the daily booking guard search_path.
-- All application objects in this function are schema-qualified. Keeping
-- pg_catalog first and public second prevents object-shadowing attacks.
ALTER FUNCTION public.enforce_salon_daily_appointment_limit()
  SET search_path = pg_catalog, public;
