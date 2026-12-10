import "server-only";
import { createClient } from "@supabase/supabase-js";

/** ¿Está la clave de servicio? La necesita la tarea programada (no hay sesión de usuario). */
export const adminConfigured = () => !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/**
 * Cliente con la clave de servicio: se salta RLS. Úsalo SOLO en la tarea programada (/api/cron),
 * y filtra siempre por user_id. Nunca en páginas ni acciones.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY en las variables de entorno.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
