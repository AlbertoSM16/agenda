-- Permisos de la tarea programada (/api/cron), que usa la clave de servicio (service_role).
-- La migración 0014 solo dio permisos a "authenticated", así que la tarea fallaba con
-- "permission denied for table push_subscriptions". Solo se concede lo que usa cada tabla.
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0017).

grant usage on schema public to service_role;

grant select, delete on public.push_subscriptions to service_role;
grant select, insert on public.notification_log   to service_role;

grant select on
  public.notification_prefs,
  public.tasks,
  public.budgets,
  public.transactions,
  public.vacations,
  public.vacation_allowance
to service_role;
