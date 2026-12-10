import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, addMinutesLocal, addMonths, eur, fmtDate, mondayOf, nowLocalISO, todayISO, weekdayOf } from "./format";
import { currentPeriodYm, loadPaydays, period } from "./periods";
import { sendPush, type PushPayload } from "./push";
import { DEFAULT_ALLOWANCE, yearSummary } from "./vacations";
import type { Vacation } from "./types";

/**
 * Lo que revisa la tarea programada (cada 15 minutos) para cada usuario con avisos activados:
 * - Tareas: avisa a su hora (menos el "Aviso" elegido); las que no tienen hora, a las 9:00 del día.
 * - Presupuestos: al llegar al 80 % y al pasarse, una vez por periodo de nómina (de 9:00 a 22:00).
 * - Vacaciones: en noviembre y diciembre, los lunes desde las 10:00, si quedan días sin planificar.
 * Cada aviso se apunta en notification_log con una clave única, así no se repite.
 */

type Prefs = { tasks: boolean; budgets: boolean; vacations: boolean };
const DEFAULT_PREFS: Prefs = { tasks: true, budgets: true, vacations: true };

/** Margen hacia delante: la tarea se ejecuta cada 15 min con hasta 15 min de retraso, así que se avisa un poco antes. */
const LEAD_MIN = 7;
/** No se avisa de cosas de hace más de 3 horas (por si la tarea programada estuvo parada). */
const MAX_LATE_MIN = 180;

export async function runNotifications(admin: SupabaseClient, now = nowLocalISO(), today = todayISO()) {
  const { data: subs, error } = await admin.from("push_subscriptions").select("user_id");
  if (error) throw new Error(error.message);
  const users = [...new Set((subs ?? []).map((s) => s.user_id as string))];
  const out: Record<string, number> = { usuarios: users.length, tareas: 0, presupuestos: 0, vacaciones: 0 };

  for (const userId of users) {
    const { data: prefsRow } = await admin.from("notification_prefs").select("tasks,budgets,vacations").eq("user_id", userId).maybeSingle();
    const prefs: Prefs = { ...DEFAULT_PREFS, ...(prefsRow ?? {}) };

    /** Apunta el aviso y lo manda solo si no se había mandado ya (la clave es única). */
    const notifyOnce = async (key: string, payload: PushPayload) => {
      const { data: inserted, error: logError } = await admin
        .from("notification_log")
        .upsert({ user_id: userId, key, title: payload.title, body: payload.body ?? null }, { onConflict: "user_id,key", ignoreDuplicates: true })
        .select("id");
      if (logError) throw new Error(logError.message);
      if (!inserted?.length) return false;
      await sendPush(admin, userId, payload);
      return true;
    };

    if (prefs.tasks) out.tareas += await taskReminders(admin, userId, now, notifyOnce);
    const hour = Number(now.slice(11, 13));
    if (prefs.budgets && hour >= 9 && hour < 22) out.presupuestos += await budgetAlerts(admin, userId, today, notifyOnce);
    if (prefs.vacations) out.vacaciones += await vacationReminder(admin, userId, now, today, notifyOnce);
  }
  return out;
}

type Notify = (key: string, payload: PushPayload) => Promise<boolean>;

async function taskReminders(admin: SupabaseClient, userId: string, now: string, notifyOnce: Notify) {
  const today = now.slice(0, 10);
  const { data, error } = await admin
    .from("tasks")
    .select("id,title,due_date,due_time,reminder_minutes,status,kind")
    .eq("user_id", userId)
    .neq("status", "hecha")
    .gte("due_date", addDays(today, -1))
    .lte("due_date", addDays(today, 1));
  if (error) throw new Error(error.message);

  const from = addMinutesLocal(now, -MAX_LATE_MIN);
  const until = addMinutesLocal(now, LEAD_MIN);
  let n = 0;
  for (const t of data ?? []) {
    if (t.reminder_minutes === -1) continue; // "Sin aviso"
    const time = t.due_time ? String(t.due_time).slice(0, 5) : null;
    const due = `${t.due_date}T${time ?? "09:00"}:00`;
    const at = time && t.reminder_minutes ? addMinutesLocal(due, -t.reminder_minutes) : due;
    if (at < from || at > until) continue;

    const day = t.due_date === today ? "Hoy" : t.due_date > today ? "Mañana" : "Ayer";
    const when = !time ? "Para hoy" : t.reminder_minutes ? `${day} a las ${time} (en ${t.reminder_minutes} min)` : `${day} a las ${time}`;
    const sent = await notifyOnce(`tarea:${t.id}:${at}`, {
      title: t.kind === "compra" ? "Hacer la compra" : t.title,
      body: t.kind === "compra" ? `${when}. Tienes la lista en Compras.` : when,
      url: t.kind === "compra" ? "/compras" : `/tareas?edit=${t.id}`,
      tag: `tarea-${t.id}`,
    });
    if (sent) n++;
  }
  return n;
}

async function budgetAlerts(admin: SupabaseClient, userId: string, today: string, notifyOnce: Notify) {
  const { data: budgets, error } = await admin.from("budgets").select("category,amount").eq("user_id", userId);
  if (error) throw new Error(error.message);
  if (!budgets?.length) return 0;

  // Periodo de nómina actual (la app es de un solo usuario: las nóminas son las suyas).
  const ym = today.slice(0, 7);
  const { paydays } = await loadPaydays(admin as never, addMonths(ym, -1), addMonths(ym, 1));
  const p = period(currentPeriodYm(paydays, today), paydays, today);
  const { data: txs, error: txError } = await admin
    .from("transactions").select("category,amount").eq("user_id", userId).eq("kind", "gasto").gte("date", p.start).lt("date", p.end);
  if (txError) throw new Error(txError.message);
  const spent = new Map<string, number>();
  for (const t of txs ?? []) spent.set(t.category, (spent.get(t.category) ?? 0) + Number(t.amount));

  let n = 0;
  for (const b of budgets) {
    const limit = Number(b.amount);
    const used = spent.get(b.category) ?? 0;
    const pct = used / limit;
    const until = fmtDate(addDays(p.end, -1), { day: "numeric", month: "short" });
    if (pct >= 1) {
      if (await notifyOnce(`presupuesto:${b.category}:${p.start}:100`, {
        title: `Te has pasado en ${b.category}`,
        body: `Llevas ${eur(used)} de ${eur(limit)} en esta nómina (${Math.round(pct * 100)} %).`,
        url: "/finanzas?vista=resumen#presupuestos",
        tag: `presupuesto-${b.category}`,
      })) n++;
    } else if (pct >= 0.8) {
      if (await notifyOnce(`presupuesto:${b.category}:${p.start}:80`, {
        title: `${b.category}: llevas el ${Math.round(pct * 100)} %`,
        body: `${eur(used)} de ${eur(limit)}. Te quedan ${eur(limit - used)} hasta el ${until}.`,
        url: "/finanzas?vista=resumen#presupuestos",
        tag: `presupuesto-${b.category}`,
      })) n++;
    }
  }
  return n;
}

async function vacationReminder(admin: SupabaseClient, userId: string, now: string, today: string, notifyOnce: Notify) {
  const month = Number(today.slice(5, 7));
  if (month < 11 || weekdayOf(today) !== 0 || Number(now.slice(11, 13)) < 10) return 0;

  const year = Number(today.slice(0, 4));
  const [vacRes, allowRes] = await Promise.all([
    admin.from("vacations").select("*").eq("user_id", userId).lte("start_date", `${year}-12-31`).gte("end_date", `${year}-01-01`),
    admin.from("vacation_allowance").select("days").eq("user_id", userId).eq("year", year).maybeSingle(),
  ]);
  if (vacRes.error) throw new Error(vacRes.error.message);
  const allowance = allowRes.data ? Number(allowRes.data.days) : DEFAULT_ALLOWANCE;
  const left = allowance - yearSummary((vacRes.data ?? []) as Vacation[], year, today).used;
  if (left <= 0) return 0;

  const days = left === 1 ? "1 día" : `${left.toLocaleString("es-ES")} días`;
  const sent = await notifyOnce(`vacaciones:${year}:${mondayOf(today)}`, {
    title: `Te quedan ${days} de vacaciones`,
    body: `Aún no has planificado ${days} de ${year}. ¿Los coges antes de fin de año?`,
    url: `/vacaciones?year=${year}`,
    tag: "vacaciones",
  });
  return sent ? 1 : 0;
}
