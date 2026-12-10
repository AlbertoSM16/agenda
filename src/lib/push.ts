import "server-only";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PushPayload = { title: string; body?: string; url?: string; tag?: string };

/** ¿Están las claves VAPID? Sin ellas no se pueden mandar avisos. */
export const pushConfigured = () => !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

let ready = false;
function setup() {
  if (ready) return;
  // Apple exige un "subject" válido: un mailto: o la dirección https de la web.
  const subject = process.env.VAPID_SUBJECT
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "mailto:avisos@mi-agenda.app");
  webpush.setVapidDetails(subject, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  ready = true;
}

/**
 * Manda un aviso a todos los dispositivos del usuario (o a todos, si userId es null y el cliente es de servicio).
 * Borra los dispositivos que ya no existen (el iPhone dio de baja la suscripción). Nunca lanza.
 */
export async function sendPush(supabase: SupabaseClient, userId: string | null, payload: PushPayload) {
  if (!pushConfigured()) return { sent: 0, failed: 0, error: "Faltan las claves VAPID" };
  setup();
  let q = supabase.from("push_subscriptions").select("id,endpoint,p256dh,auth");
  if (userId) q = q.eq("user_id", userId);
  const { data: subs, error } = await q;
  if (error) return { sent: 0, failed: 0, error: error.message };

  let sent = 0;
  let failed = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60 * 12, urgency: "normal" },
      );
      sent++;
    } catch (err) {
      failed++;
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await supabase.from("push_subscriptions").delete().eq("id", s.id);
      else console.error("Web Push:", status, (err as Error).message);
    }
  }
  return { sent, failed, error: null };
}
