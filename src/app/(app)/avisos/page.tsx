import { BellRing, CheckCircle2, CircleAlert, Send } from "lucide-react";
import { dbError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { adminConfigured } from "@/lib/supabase/admin";
import { pushConfigured } from "@/lib/push";
import { saveNotificationPrefs, sendTestPush } from "@/lib/actions-avisos";
import { CardTitle, DbError, Empty, PageHeader } from "@/components/ui";
import PushToggle from "@/components/PushToggle";
import SubmitButton from "@/components/SubmitButton";

type SP = Promise<{ prueba?: string; guardado?: string }>;

const PRUEBA: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: "Aviso de prueba enviado. Debería llegarte en unos segundos." },
  sin: { ok: false, text: "No hay ningún dispositivo con los avisos activados. Actívalos arriba primero." },
  config: { ok: false, text: "Faltan las claves de los avisos (VAPID) en Vercel." },
};

const fmtSent = (iso: string | null) => !iso || Number.isNaN(Date.parse(iso)) ? "" :
  new Intl.DateTimeFormat("es-ES", { timeZone: process.env.NEXT_PUBLIC_TZ || "Europe/Madrid", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    .format(new Date(iso));

export default async function AvisosPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [prefsRes, subsRes, logRes] = await Promise.all([
    supabase.from("notification_prefs").select("tasks,budgets,vacations").maybeSingle(),
    supabase.from("push_subscriptions").select("id,user_agent,created_at").order("created_at"),
    supabase.from("notification_log").select("id,title,body,sent_at").order("sent_at", { ascending: false }).limit(15),
  ]);
  const prefs = { tasks: true, budgets: true, vacations: true, ...(prefsRes.data ?? {}) };
  const subs = subsRes.data ?? [];
  const log = logRes.data ?? [];
  const prueba = sp.prueba ? PRUEBA[sp.prueba] : undefined;

  const checks = [
    { ok: pushConfigured(), text: "Claves de los avisos (VAPID_PRIVATE_KEY y NEXT_PUBLIC_VAPID_PUBLIC_KEY)" },
    { ok: !!process.env.CRON_SECRET, text: "Clave de la tarea programada (CRON_SECRET)" },
    { ok: adminConfigured(), text: "Clave de servicio de Supabase (SUPABASE_SERVICE_ROLE_KEY)" },
  ];

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <DbError message={dbError(prefsRes, subsRes, logRes)} />
      <PageHeader title="Avisos" subtitle="Notificaciones en el móvil de tareas, presupuestos y vacaciones" />

      {prueba && <p className={prueba.ok ? "notice-ok" : "notice-error"}>{prueba.text}</p>}
      {sp.guardado && <p className="notice-ok">Preferencias guardadas.</p>}

      <section className="card flex flex-col gap-4">
        <CardTitle title="Este dispositivo" />
        <PushToggle vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null} />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 pt-3">
          <p className="text-xs text-gray-500">
            {subs.length === 0 ? "Ningún dispositivo recibe avisos todavía." : `${subs.length} ${subs.length === 1 ? "dispositivo recibe" : "dispositivos reciben"} avisos.`}
          </p>
          {subs.length > 0 && (
            <form action={sendTestPush}>
              <SubmitButton className="btn btn-sm"><Send className="h-3.5 w-3.5" /> Enviar aviso de prueba</SubmitButton>
            </form>
          )}
        </div>
      </section>

      <form action={saveNotificationPrefs} className="card flex flex-col gap-3">
        <CardTitle title="Qué quieres que te avise" />
        <Toggle name="tasks" checked={prefs.tasks} title="Tareas"
          text="A la hora de la tarea, o antes si le pusiste un aviso. Las que no tienen hora, a las 9:00 del día." />
        <Toggle name="budgets" checked={prefs.budgets} title="Presupuestos"
          text="Al llegar al 80 % de un presupuesto y al pasarte, una vez por nómina (entre las 9:00 y las 22:00)." />
        <Toggle name="vacations" checked={prefs.vacations} title="Vacaciones sin usar"
          text="En noviembre y diciembre, los lunes por la mañana, si te quedan días de vacaciones sin planificar." />
        <SubmitButton className="btn-primary w-full sm:w-fit">Guardar</SubmitButton>
      </form>

      <section className="card">
        <CardTitle title="Últimos avisos" />
        {log.length === 0 ? (
          <Empty>Aún no se ha enviado ningún aviso</Empty>
        ) : (
          <ul className="divide-y divide-gray-100">
            {log.map((l) => (
              <li key={l.id} className="flex items-start gap-3 py-2.5">
                <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-gray-900">{l.title}</p>
                  {l.body && <p className="text-xs text-gray-500">{l.body}</p>}
                </div>
                <span className="shrink-0 font-mono text-[11px] text-gray-500">{fmtSent(l.sent_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <CardTitle title="Configuración" />
        <ul className="flex flex-col gap-2 text-sm">
          {checks.map((c) => (
            <li key={c.text} className="flex items-start gap-2">
              {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}
              <span className={c.ok ? "text-gray-700" : "text-red-700"}>{c.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-gray-500">
          Los avisos los revisa una tarea programada de Vercel cada 15 minutos.
          Si falta algo, añádelo en Vercel → Settings → Environment Variables y vuelve a desplegar.
        </p>
      </section>
    </div>
  );
}

function Toggle({ name, checked, title, text }: { name: string; checked: boolean; title: string; text: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 bg-surface p-3">
      <input type="checkbox" name={name} defaultChecked={checked} className="check mt-0.5" />
      <span className="text-sm">
        <span className="block font-medium text-gray-900">{title}</span>
        <span className="block text-xs text-gray-500">{text}</span>
      </span>
    </label>
  );
}
