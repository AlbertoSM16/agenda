"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { sendPush } from "./push";

type BrowserSubscription = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

/** Guarda el dispositivo que acaba de aceptar los avisos (lo llama PushToggle desde el navegador). */
export async function savePushSubscription(sub: BrowserSubscription, userAgent: string) {
  if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Suscripción no válida");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sin sesión");
  const { error } = await supabase.from("push_subscriptions").upsert(
    { user_id: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: userAgent.slice(0, 300) },
    { onConflict: "endpoint" },
  );
  if (error) throw new Error(error.message);
  revalidatePath("/avisos");
}

/** Da de baja este dispositivo. */
export async function removePushSubscription(endpoint: string) {
  const supabase = await createClient();
  await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  revalidatePath("/avisos");
}

/** Manda un aviso de prueba a todos tus dispositivos. */
export async function sendTestPush() {
  const supabase = await createClient();
  const r = await sendPush(supabase, null, {
    title: "Mi Agenda",
    body: "Los avisos funcionan. Te avisaré de tareas, presupuestos y vacaciones.",
    url: "/avisos",
    tag: "prueba",
  });
  revalidatePath("/avisos");
  redirect(`/avisos?prueba=${r.error ? "config" : r.sent > 0 ? "ok" : "sin"}`);
}

/** Qué avisos quieres recibir. */
export async function saveNotificationPrefs(fd: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await supabase.from("notification_prefs").upsert({
    user_id: user.id,
    tasks: fd.get("tasks") === "on",
    budgets: fd.get("budgets") === "on",
    vacations: fd.get("vacations") === "on",
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/avisos");
  redirect("/avisos?guardado=1");
}
