import Link from "next/link";
import { CheckSquare, Dumbbell, Flame, ListTodo, Plus, ShoppingCart, TreePalm, TrendingUp } from "lucide-react";
import { dbError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, asUTC, eur, fmtDate, fmtDuration, fmtKm, fmtNum, mondayOf, todayISO, weekdayOf } from "@/lib/format";
import {
  KINDS, PRIORITIES, SPORTS, WEEKDAYS, paidFromAccount,
  type PlanDay, type PlanSession, type ShoppingItem, type Task, type Transaction, type Vacation, type Workout,
} from "@/lib/types";
import { DEFAULT_ALLOWANCE, workingDays, yearSummary } from "@/lib/vacations";
import { planFor, planSummary } from "@/lib/plan";
import { toggleTask } from "@/lib/actions";
import { ensureRecurring } from "@/lib/recurring";
import { loadBalances } from "@/lib/balances";
import { currentPeriodYm, loadPaydays, period, periodLabel } from "@/lib/periods";
import { CardTitle, DbError, Empty, Kpi, PageHeader } from "@/components/ui";

const DAY_LETTERS = ["L", "M", "X", "J", "V", "S", "D"];

export default async function Dashboard() {
  const supabase = await createClient();
  const today = todayISO();
  const ym = today.slice(0, 7);
  const monthStart = `${ym}-01`;
  const week0 = mondayOf(today);
  const since = week0 < monthStart ? week0 : monthStart;

  const [{ paydays, res: payRes }, { res: recRes }] = await Promise.all([
    loadPaydays(supabase, addMonths(ym, -1), addMonths(ym, 1)),
    ensureRecurring(supabase, today), // apunta los gastos fijos que ya tocan
  ]);
  const pay = period(currentPeriodYm(paydays, today), paydays, today);

  const year = today.slice(0, 4);
  const [tasks, txs, lastTxs, shopping, trainings, plan, planSessions, bal, nextVac, yearVacs, allowance] = await Promise.all([
    supabase.from("tasks").select("*").not("due_date", "is", null).lte("due_date", addDays(today, 7)).order("due_date"),
    supabase.from("transactions").select("kind,amount,from_savings,payment_method").gte("date", pay.start).lt("date", pay.end),
    supabase.from("transactions").select("*").order("date", { ascending: false }).order("created_at", { ascending: false }).limit(5),
    supabase.from("shopping_items").select("estimated_price,list").eq("status", "pendiente"),
    supabase.from("workouts").select("id,sport,title,started_at,duration_s,distance_m").gte("started_at", since).order("started_at"),
    supabase.from("training_plan").select("*"),
    supabase.from("training_sessions").select("date,sport,title,details,note").gte("date", week0).lte("date", addDays(week0, 6)),
    loadBalances(supabase),
    supabase.from("vacations").select("*").eq("kind", "vacaciones").gte("end_date", today).order("start_date").limit(1),
    supabase.from("vacations").select("*").lte("start_date", `${year}-12-31`).gte("end_date", `${year}-01-01`),
    supabase.from("vacation_allowance").select("days").eq("year", Number(year)).maybeSingle(),
  ]);

  // Tareas
  const allTasks = (tasks.data ?? []) as Task[];
  const todayTasks = allTasks.filter((t) => t.due_date === today);
  const openTasks = allTasks.filter((t) => t.status !== "hecha" && t.due_date !== today);
  const pendingToday = todayTasks.filter((t) => t.status !== "hecha");
  const dayItems = todayTasks.length;
  const dayDone = dayItems - pendingToday.length;
  const dayProgress = dayItems ? Math.round((dayDone / dayItems) * 100) : 0;

  // Finanzas
  const month = (txs.data ?? []) as Transaction[];
  const sum = (k: Transaction["kind"]) => month.filter((t) => t.kind === k).reduce((s, t) => s + Number(t.amount), 0);
  const income = sum("ingreso");
  const expense = sum("gasto");
  const savings = sum("ahorro");
  const invested = sum("inversion");
  // Ahorro e inversión no son gasto, pero sí salen de la cuenta.
  // Los gastos pagados con lo ahorrado o con Pluxee no salen de la cuenta.
  const fromAccount = month.filter(paidFromAccount).reduce((s, t) => s + Number(t.amount), 0);
  const available = income - fromAccount - savings - invested;
  const savingRate = income > 0 ? Math.round(((savings + invested) / income) * 100) : null;
  const shopAll = (shopping.data ?? []) as Pick<ShoppingItem, "estimated_price" | "list">[];
  const shop = shopAll.filter((i) => i.list !== "super");
  const superCount = shopAll.length - shop.length;
  const shopTotal = shop.reduce((s, i) => s + Number(i.estimated_price ?? 0), 0);

  // Entrenos
  const ws = (trainings.data ?? []) as Pick<Workout, "id" | "sport" | "title" | "started_at" | "duration_s" | "distance_m">[];
  const weekWs = ws.filter((w) => w.started_at.slice(0, 10) >= week0);
  const monthWs = ws.filter((w) => w.started_at.slice(0, 10) >= monthStart);
  const planDays = (plan.data ?? []) as PlanDay[];
  const todayIdx = weekdayOf(today);
  const ownDays = (planSessions.data ?? []) as PlanSession[];
  const todayPlan = planFor(today, planDays, ownDays);
  const todayDone = weekWs.filter((w) => w.started_at.slice(0, 10) === today);
  const plannedSessions = Array.from({ length: 7 }, (_, d) => planFor(addDays(week0, d), planDays, ownDays))
    .filter((p) => p && p.sport !== "descanso").length;
  const runKm = monthWs.filter((w) => w.sport === "carrera").reduce((s, w) => s + Number(w.distance_m ?? 0), 0);
  const rideKm = monthWs.filter((w) => w.sport === "bici").reduce((s, w) => s + Number(w.distance_m ?? 0), 0);
  const gymCount = monthWs.filter((w) => w.sport === "gimnasio").length;
  const weekHours = weekWs.reduce((s, w) => s + Number(w.duration_s ?? 0), 0);

  // Vacaciones (si aún no se ha ejecutado la migración 0012, la tarjeta no se muestra)
  const vacOk = !nextVac.error && !yearVacs.error;
  const vacs = (yearVacs.data ?? []) as Vacation[];
  const nextV = ((nextVac.data ?? []) as Vacation[])[0];
  const vacAllowance = allowance.data ? Number((allowance.data as { days: number }).days) : DEFAULT_ALLOWANCE;
  const vacUsed = yearSummary(vacs, Number(year), today).used;
  const vacLeft = vacAllowance - vacUsed;
  const vacPct = vacAllowance > 0 ? Math.min(100, Math.round((vacUsed / vacAllowance) * 100)) : 0;
  const daysTo = nextV ? Math.round((asUTC(nextV.start_date).getTime() - asUTC(today).getTime()) / 86_400_000) : 0;
  const nextVDays = nextV ? workingDays(nextV, vacs) : 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      <DbError message={dbError(payRes, recRes, tasks, txs, lastTxs, shopping, trainings, plan, planSessions, bal.res, bal.movRes ?? {})} />
      <PageHeader title="Resumen general">
        {/* En el móvil, una fila deslizable; cada botón abre directamente el formulario. */}
        <div className="no-scrollbar flex gap-2 max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:overflow-x-auto max-md:px-4">
          <QuickAction href="/finanzas?nuevo=1#nuevo" color="emerald" label="Movimiento €" />
          <QuickAction href="/tareas?nuevo=1" color="sky" label="Tarea" />
          <QuickAction href="/entrenos?deporte=gimnasio&vista=historial#registro" color="amber" label="Entreno" />
          <QuickAction href="/vacaciones?nuevo=1#vacacion-form" color="sky" label="Vacaciones" />
        </div>
      </PageHeader>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:gap-6">
        <div className="col-span-2 md:col-span-1 [&>*]:h-full">
        <Kpi
          href="/finanzas" accent="emerald" label="Balance de la nómina" icon={<TrendingUp className="h-4 w-4" />}
          value={eur(available)} extra={savingRate ? `${savingRate}% ahorrado` : undefined}
          hint={bal.current
            ? `En cuenta ${eur(bal.current.cash)} · ahorrado ${eur(bal.current.savings)} · invertido ${eur(bal.current.investment)}`
            : `${periodLabel(pay)} · ingresos ${eur(income)} · gastos ${eur(expense)}${savings + invested ? ` · ahorro e inversión ${eur(savings + invested)}` : ""}`}
        />
        </div>
        <Kpi
          href="/tareas" accent="indigo" label="Tareas hoy" icon={<CheckSquare className="h-4 w-4" />}
          value={`${pendingToday.length} pendiente${pendingToday.length === 1 ? "" : "s"}`} extra={`de ${todayTasks.length} hoy`}
          hint={pendingToday[0] ? `Siguiente: ${pendingToday[0].due_time ? `${pendingToday[0].due_time.slice(0, 5)} · ` : ""}${pendingToday[0].title}` : "Nada pendiente para hoy"}
        />
        <Kpi
          href="/entrenos" accent="amber" label="Entrenamiento hoy" icon={<Flame className="h-4 w-4" />}
          value={<span className="font-sans text-base sm:text-xl">{todayDone[0]?.title ?? todayPlan?.title ?? "Sin plan"}</span>}
          extra={todayDone.length ? "✓ hecho" : WEEKDAYS[todayIdx]}
          hint={<><span className="font-mono text-gray-600">{weekWs.length}{plannedSessions ? `/${plannedSessions}` : ""}</span> esta semana · {todayPlan ? planSummary(todayPlan.details) || todayPlan.note || "Sin detalles" : planDays.length ? "Día libre" : "Define tu plan semanal en Entrenamiento"}</>}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        {/* Hoy */}
        <section className="card flex flex-col justify-between lg:col-span-5">
          <div>
            <CardTitle title="Hoy" accent="indigo" href="/tareas" />
            {dayItems === 0 ? (
              <Empty>No tienes tareas para hoy</Empty>
            ) : (
              <div className="space-y-2.5">
                {todayTasks.map((t) => {
                  const done = t.status === "hecha";
                  return (
                    <form key={t.id} action={toggleTask}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="done" value={done ? "0" : "1"} />
                      <input type="hidden" name="back" value="/" />
                      <button className={`flex w-full items-center justify-between gap-2.5 rounded-xl border p-2.5 text-left transition-colors ${done ? "border-gray-200 bg-surface opacity-60" : "border-gray-200 bg-surface hover:border-gray-200"}`}>
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-3xs max-md:h-6 max-md:w-6 ${done ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300"}`}>{done && "✓"}</span>
                          <span className={`truncate text-xs ${done ? "text-gray-400 line-through" : "text-gray-900"}`}>{t.title}</span>
                        </span>
                        <span className={`badge shrink-0 ${PRIORITIES[t.priority].color}`}>{t.due_time ? t.due_time.slice(0, 5) : PRIORITIES[t.priority].label}</span>
                      </button>
                    </form>
                  );
                })}
              </div>
            )}
          </div>
          <div className="mt-4 border-t border-gray-200 pt-3">
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>Progreso del día</span>
              <span className="font-mono text-gray-900">{dayProgress}%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-gray-900" style={{ width: `${dayProgress}%` }} />
            </div>
          </div>
        </section>

        {/* Últimos movimientos */}
        <section className="card flex flex-col justify-between lg:col-span-4">
          <div>
            <CardTitle title="Últimos movimientos" accent="emerald" href="/finanzas" linkLabel="Cuaderno" />
            {(lastTxs.data ?? []).length === 0 ? (
              <Empty>Sin movimientos</Empty>
            ) : (
              <div className="space-y-2.5">
                {((lastTxs.data ?? []) as Transaction[]).map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-xl border border-gray-200 bg-surface px-3 py-2">
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-xs font-medium text-gray-900">{t.description || t.category}</p>
                      <span className="text-3xs capitalize text-gray-500">{t.category} · {fmtDate(t.date, { day: "2-digit", month: "short" })}</span>
                    </div>
                    <span className={`shrink-0 font-mono text-xs font-semibold ${KINDS[t.kind].color}`}>{KINDS[t.kind].sign}{eur(t.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-3 text-xs">
            <span className="text-gray-500">Gasto desde la nómina</span>
            <span className="font-mono font-medium text-red-700">−{eur(expense)}</span>
          </div>
        </section>

        {/* Semana activa */}
        <section className="card flex flex-col justify-between lg:col-span-3">
          <div>
            <CardTitle title="Semana activa" accent="amber" href="/entrenos" linkLabel="Abrir" />
            <div className="mb-4 grid grid-cols-7 gap-1 text-center">
              {DAY_LETTERS.map((letter, i) => {
                const date = addDays(week0, i);
                const done = weekWs.filter((w) => w.started_at.slice(0, 10) === date);
                const p = planFor(date, planDays, ownDays);
                const isToday = date === today;
                const cls = done.length
                  ? isToday ? "bg-gray-900 font-bold text-white  " : "border border-gray-200 bg-gray-100 text-gray-900"
                  : isToday ? "border border-gray-200 bg-gray-100 text-gray-900"
                  : date < today ? "border border-gray-200 bg-surface text-gray-400" : "border border-gray-200 bg-gray-100 text-gray-500";
                const icon = done.length ? "✓" : p ? (p.sport === "descanso" ? "–" : SPORTS[p.sport].icon) : isToday ? "●" : "–";
                return (
                  <div key={letter} className={`rounded-lg p-1.5 ${cls}`} title={done.map((w) => w.title).join(", ") || p?.title || WEEKDAYS[i]}>
                    <div className="font-mono text-3xs">{letter}</div>
                    <div className="mt-0.5 text-xs">{icon}</div>
                  </div>
                );
              })}
            </div>
            <div className="space-y-2.5">
              <div className="card-inner p-3">
                <div className="text-2xs capitalize text-gray-500">Running · {fmtDate(today, { month: "long" })}</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-gray-600">{runKm ? fmtKm(runKm) : "0 km"}</div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="card-inner p-3">
                  <div className="text-2xs text-gray-500">Fuerza (mes)</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-gray-900">{gymCount}</div>
                </div>
                <div className="card-inner p-3">
                  <div className="text-2xs text-gray-500">Bici (mes)</div>
                  <div className="mt-0.5 font-mono text-lg font-bold text-gray-900">{rideKm ? fmtNum(rideKm / 1000) : 0}<span className="text-xs text-gray-500"> km</span></div>
                </div>
              </div>
            </div>
          </div>
          <p className="mt-4 text-2xs text-gray-400">
            {weekHours ? fmtDuration(weekHours) : "0 min"} esta semana{plannedSessions ? ` · objetivo ${plannedSessions} sesiones` : ""}
          </p>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        <section className="card">
          <CardTitle title="Tareas pendientes" accent="sky" href="/tareas" />
          {openTasks.length === 0 ? (
            <Empty>Nada urgente esta semana 🎉</Empty>
          ) : (
            <ul className="space-y-2">
              {openTasks.slice(0, 6).map((t) => {
                const overdue = t.due_date! < today;
                return (
                  <li key={t.id} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-surface p-2.5">
                    <form action={toggleTask}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="done" value="1" />
                      <input type="hidden" name="back" value="/" />
                      <button className="tap block h-4 w-4 rounded border border-gray-300 hover:border-gray-900 max-md:h-6 max-md:w-6" title="Marcar como hecha" aria-label="Marcar como hecha" />
                    </form>
                    <span className="flex-1 truncate text-xs text-gray-900">{t.title}</span>
                    <span className={`font-mono text-2xs ${overdue ? "font-semibold text-red-700" : "text-gray-500"}`}>
                      {overdue ? "Vencida" : fmtDate(t.due_date!, { weekday: "short", day: "numeric" })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card flex flex-col justify-between">
          <CardTitle title="Lista de compras" accent="rose" href="/compras" linkLabel="Abrir" />
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-gray-200 bg-surface text-gray-500">
              <ShoppingCart className="h-5 w-5" />
            </div>
            <div>
              <p className="font-mono text-2xl font-bold text-gray-900">{eur(shopTotal)}</p>
              <p className="text-xs text-gray-500">{shop.length} deseo{shop.length === 1 ? "" : "s"} pendiente{shop.length === 1 ? "" : "s"}</p>
              <Link href="/compras" className="tap text-xs text-gray-500 hover:text-gray-900">{superCount} cosa{superCount === 1 ? "" : "s"} en la lista del súper</Link>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-gray-200 pt-3 text-center text-2xs text-gray-500">
            <Link href="/vacaciones" className="flex flex-col items-center gap-1 rounded-lg p-1.5 hover:bg-gray-100 hover:text-gray-900"><TreePalm className="h-4 w-4 text-gray-600" />Vacaciones</Link>
            <Link href="/tareas" className="flex flex-col items-center gap-1 rounded-lg p-1.5 hover:bg-gray-100 hover:text-gray-900"><ListTodo className="h-4 w-4 text-gray-600" />Tarea</Link>
            <Link href="/entrenos?deporte=gimnasio#registro" className="flex flex-col items-center gap-1 rounded-lg p-1.5 hover:bg-gray-100 hover:text-gray-900"><Dumbbell className="h-4 w-4 text-gray-600" />Serie</Link>
          </div>
        </section>

        {vacOk && (
          <section className="card flex flex-col justify-between">
            <CardTitle title="Próximas vacaciones" href="/vacaciones" linkLabel="Calendario" />
            <div className="flex flex-col gap-5">
              <Link href={nextV ? `/vacaciones?year=${nextV.start_date.slice(0, 4)}&edit=${nextV.id}` : "/vacaciones"} className="flex min-w-0 flex-1 items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 text-teal-700">
                  <TreePalm className="h-5 w-5" />
                </div>
                {nextV ? (
                  <div className="min-w-0">
                    <p className="text-2xl font-bold text-gray-900">
                      {daysTo <= 0 ? "¡De vacaciones!" : daysTo === 1 ? "Mañana" : `En ${daysTo} días`}
                    </p>
                    <p className="truncate text-xs text-gray-500">
                      {nextV.title} · {fmtDate(nextV.start_date)}{nextV.end_date !== nextV.start_date && <> → {fmtDate(nextV.end_date)}</>}
                      {nextVDays > 0 && <> · {nextVDays} laborable{nextVDays === 1 ? "" : "s"}</>}
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-medium text-gray-900">Nada planificado</p>
                    <p className="text-xs text-gray-500">Pulsa para elegir tus próximas vacaciones</p>
                  </div>
                )}
              </Link>
              <div className="border-t border-gray-200 pt-3">
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>Te quedan en {year}</span>
                  <span className={`font-mono ${vacLeft < 0 ? "text-red-700" : "text-gray-900"}`}>{fmtNum(vacLeft, 1)} de {fmtNum(vacAllowance, 1)} días</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-teal-500" style={{ width: `${vacPct}%` }} />
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function QuickAction({ href, label }: { href: string; color?: string; label: string }) {
  return (
    <Link href={href} className="btn shrink-0 whitespace-nowrap text-xs">
      <Plus className="h-3.5 w-3.5" aria-hidden /> {label}
    </Link>
  );
}
