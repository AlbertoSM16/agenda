import Link from "next/link";
import { headers } from "next/headers";
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Gauge, Landmark, Mic, LineChart, PiggyBank, Receipt, Repeat, Scale, Wallet } from "lucide-react";
import { dbError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, eur, fmtDate, isYearMonth, monthLabel, todayISO } from "@/lib/format";
import { currentPeriodYm, loadPaydays, period, periodDays, periodLabel } from "@/lib/periods";
import {
  CATEGORIES, EXPENSE_CATEGORIES, KIND_LIST, KINDS, PAYMENT_METHODS, isKind, isPluxee, paidFromAccount, type Budget, type Transaction,
} from "@/lib/types";
import { regenerateShortcutToken, saveBalances, saveBudget, saveRecurring, saveTransaction } from "@/lib/actions";
import { loadBalances } from "@/lib/balances";
import { ensureRecurring } from "@/lib/recurring";
import { CardTitle, DbError, Empty, Field, Kpi, PageHeader, Tabs } from "@/components/ui";
import Donut from "@/components/Donut";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";
import { SectionTabs, Sheet } from "@/components/mobile";

type SP = Promise<{ month?: string; cat?: string; tipo?: string; edit?: string; fijo?: string; saldos?: string; vista?: string; nuevo?: string; presupuesto?: string }>;

/** Apartados de Finanzas en el móvil (en el ordenador se ve todo junto). */
const VISTAS = [
  { id: "resumen", label: "Resumen" },
  { id: "movimientos", label: "Movimientos" },
  { id: "fijos", label: "Fijos" },
  { id: "saldos", label: "Saldos" },
];

const KIND_STYLE = {
  gasto: "peer-checked:border-red-200 peer-checked:bg-red-50 peer-checked:text-red-700",
  ingreso: "peer-checked:border-emerald-200 peer-checked:bg-emerald-50 peer-checked:text-emerald-700",
  ahorro: "peer-checked:border-sky-200 peer-checked:bg-sky-50 peer-checked:text-sky-700",
  inversion: "peer-checked:border-violet-200 peer-checked:bg-violet-50 peer-checked:text-violet-700",
};

/** Tipos que se pueden poner como movimiento fijo mensual. */
const FIXED_KINDS = ["gasto", "ahorro", "inversion"] as const;

// Cada desplegable de categoría solo se ve con su tipo marcado (sin JavaScript, con :has).
const SHOW_FOR_KIND: Record<Transaction["kind"], string> = {
  gasto: "group-has-[[name=kind][value=gasto]:checked]:block",
  ingreso: "group-has-[[name=kind][value=ingreso]:checked]:block",
  ahorro: "group-has-[[name=kind][value=ahorro]:checked]:block",
  inversion: "group-has-[[name=kind][value=inversion]:checked]:block",
};

/** Opciones de un desplegable de categoría; si la categoría guardada ya no está en la lista, se añade al final para no perderla. */
function CategoryOptions({ list, current }: { list: string[]; current?: string | null }) {
  return (
    <>
      {list.map((c) => <option key={c} value={c}>{c}</option>)}
      {current && !list.includes(current) && <option value={current}>{current} (antigua)</option>}
    </>
  );
}

/** Un desplegable por tipo de movimiento (category_gasto, category_ingreso…); el formulario debe tener la clase `group`. */
function CategorySelects({ kinds, kind, current }: { kinds: readonly Transaction["kind"][]; kind: Transaction["kind"]; current?: string | null }) {
  return (
    <>
      {kinds.map((k) => (
        <select key={k} name={`category_${k}`} className={`input hidden ${SHOW_FOR_KIND[k]}`}
          defaultValue={k === kind && current ? current : ""}>
          <option value="" disabled>Elige una…</option>
          <CategoryOptions list={CATEGORIES[k]} current={k === kind ? current : null} />
        </select>
      ))}
    </>
  );
}

export default async function FinancePage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const today = todayISO();
  const ym0 = isYearMonth(sp.month) ? sp.month : today.slice(0, 7);
  const supabase = await createClient();

  // Periodos de nómina: hace falta conocer las nóminas antes de pedir los movimientos.
  // Primero se apuntan los gastos fijos que ya tocan, para que salgan en los totales.
  const [{ paydays, res: payRes }, editRes, { res: recRes, items: fixed }] = await Promise.all([
    loadPaydays(supabase, addMonths(ym0, -7), addMonths(ym0, 1)),
    sp.edit ? supabase.from("transactions").select("*").eq("id", sp.edit).maybeSingle() : Promise.resolve({ data: null }),
    ensureRecurring(supabase, today),
  ]);
  const editingFixed = fixed.find((r) => r.id === sp.fijo) ?? null;
  const fixedTotal = fixed.filter((r) => r.kind === "gasto").reduce((s, r) => s + r.amount, 0);
  const ym = isYearMonth(sp.month) ? sp.month : currentPeriodYm(paydays, today);
  const cur = period(ym, paydays, today);
  const months = Array.from({ length: 6 }, (_, i) => addMonths(ym, i - 5));
  const periods = months.map((m) => period(m, paydays, today));

  const [mainRes, histRes, bal, tokenRes, budgetRes, plansRes] = await Promise.all([
    supabase.from("transactions").select("*").gte("date", cur.start).lt("date", cur.end)
      .order("date", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("transactions").select("kind,amount,date").gte("date", periods[0].start).lt("date", cur.end),
    loadBalances(supabase),
    supabase.from("shortcut_tokens").select("token").maybeSingle(),
    supabase.from("budgets").select("id,category,amount").order("category"),
    // Planes (sección Planes) para ir contra uno al pagar con lo ahorrado. Son opcionales: si la tabla
    // aún no existe, el desplegable no sale y el resto de Finanzas funciona igual.
    supabase.from("plans").select("id,name,done").order("start_date", { nullsFirst: false }),
  ]);
  const plans = (plansRes.data ?? []) as { id: string; name: string; done: boolean }[];
  const planName = new Map(plans.map((p) => [p.id, p.name]));
  const budgets = ((budgetRes.data ?? []) as Budget[]).map((b) => ({ ...b, amount: Number(b.amount) }));
  // Dirección privada para el Atajo de Siri que apunta gastos (misma clave que el de la compra).
  const token = (tokenRes.data as { token: string } | null)?.token;
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const siriUrl = token ? `${origin}/api/finanzas/gasto?token=${token}` : null;
  const all = ((mainRes.data ?? []) as Transaction[]).map((t) => ({ ...t, amount: Number(t.amount) }));
  const editing = editRes.data as Transaction | null;

  const sum = (k: Transaction["kind"]) => all.filter((t) => t.kind === k).reduce((s, t) => s + t.amount, 0);
  const income = sum("ingreso");
  const expense = sum("gasto");
  const savings = sum("ahorro");
  const invested = sum("inversion");
  // Gastos pagados con lo ahorrado: son gasto, pero no salen de la cuenta sino del ahorro.
  const fromSavings = all.filter((t) => t.kind === "gasto" && t.from_savings).reduce((s, t) => s + t.amount, 0);
  // Gastos con la tarjeta comedor: son gasto, pero ese dinero ya se descontó de la nómina.
  const pluxee = all.filter((t) => t.kind === "gasto" && isPluxee(t.payment_method)).reduce((s, t) => s + t.amount, 0);
  // Ahorro e inversión no son gasto, pero sí salen de la cuenta.
  const available = income - all.filter(paidFromAccount).reduce((s, t) => s + t.amount, 0) - savings - invested;

  const byCat = new Map<string, number>();
  for (const t of all) if (t.kind === "gasto") byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amount);
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);

  // Evolución de los últimos 6 periodos de nómina
  const evo = new Map(months.map((m) => [m, { ingreso: 0, gasto: 0, ahorro: 0, inversion: 0 }]));
  for (const t of (histRes.data ?? []) as Pick<Transaction, "kind" | "amount" | "date">[]) {
    const p = periods.find((p) => t.date >= p.start && t.date < p.end);
    const e = p && evo.get(p.ym);
    if (e) e[t.kind] += Number(t.amount);
  }
  const maxEvo = Math.max(1, ...[...evo.values()].flatMap((e) => [e.ingreso, e.gasto]));

  const tipo = isKind(sp.tipo) ? sp.tipo : null;
  const list = all.filter((t) => (!sp.cat || t.category === sp.cat) && (!tipo || t.kind === tipo));

  const base = `/finanzas?month=${ym}`;
  const catParam = sp.cat ? `&cat=${encodeURIComponent(sp.cat)}` : "";
  const back = `${base}${tipo ? `&tipo=${tipo}` : ""}${catParam}`;
  // Apartado abierto en el móvil: el de lo que se está editando, o el de ?vista=.
  const vista = sp.fijo ? "fijos" : sp.saldos === "1" ? "saldos" : sp.edit ? "movimientos" : sp.presupuesto ? "resumen"
    : VISTAS.some((v) => v.id === sp.vista) ? sp.vista! : "resumen";
  const inVista = (v: string, path = back) => `${path}&vista=${v}`;
  const isCurrent = cur.start <= today && today < cur.end;
  const daysElapsed = isCurrent ? periodDays({ ...cur, end: addDays(today, 1) }) : periodDays(cur);

  return (
    <div>
      <DbError message={dbError(payRes, recRes, mainRes, histRes, editRes, bal.res, bal.movRes ?? {}, budgetRes)} />
      <PageHeader title="Gastos e ingresos">
        <Link href={`/finanzas?month=${addMonths(ym, -1)}`} className="btn" aria-label="Nómina anterior"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-36 rounded-xl border border-gray-200 bg-surface px-3 py-1.5 text-center leading-tight" title="Periodo de nómina a nómina">
          <span className="block text-[10px] text-gray-500">Nómina de {monthLabel(ym)}</span>
          <span className="block font-mono text-xs font-medium text-gray-900">{periodLabel(cur)}</span>
        </span>
        <Link href={`/finanzas?month=${addMonths(ym, 1)}`} className="btn" aria-label="Nómina siguiente"><ChevronRight className="h-4 w-4" /></Link>
      </PageHeader>

      <SectionTabs id="finanzas" tabs={VISTAS} initial={vista}>
      <div data-panel="resumen" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="col-span-2 lg:col-span-1 [&>*]:h-full">
          <Kpi label="Disponible" icon={<Wallet />} value={<span className={available >= 0 ? "" : "text-red-600"}>{eur(available)}</span>}
            hint="Neto del periodo" />
        </div>
        <Kpi label="Ingresos" accent="emerald" icon={<ArrowUpRight className="h-4 w-4" />} value={<span className="text-emerald-600">{eur(income)}</span>} />
        <Kpi label="Gastos" accent="rose" icon={<ArrowDownRight className="h-4 w-4" />} value={<span className="text-red-600">{eur(expense)}</span>}
          hint={fromSavings > 0 || pluxee > 0
            ? [fromSavings > 0 && `${eur(fromSavings)} del ahorro`, pluxee > 0 && `${eur(pluxee)} con Pluxee`].filter(Boolean).join(" · ")
            : `Media diaria ${eur(expense / Math.max(daysElapsed, 1))}`} />
        <Kpi label="Ahorrado" accent="sky" icon={<PiggyBank className="h-4 w-4" />} value={<span className="text-sky-600">{eur(savings)}</span>}
          extra={income > 0 ? `${Math.round((savings / income) * 100)}% ingresos` : undefined}
          hint={fromSavings > 0 ? `−${eur(fromSavings)} en gastos` : undefined} />
        <Kpi label="Invertido" accent="violet" icon={<LineChart className="h-4 w-4" />} value={<span className="text-violet-600">{eur(invested)}</span>}
          extra={income > 0 ? `${Math.round((invested / income) * 100)}% ingresos` : undefined} />
      </div>

      <Budgets
        budgets={budgets}
        spent={byCat}
        editingId={sp.presupuesto}
        back={inVista("resumen")}
        daysLeft={isCurrent ? periodDays({ start: today, end: cur.end, ym }) : null}
      />

      <section id="saldos" data-panel="saldos" className="card">
        <CardTitle title="Saldos" accent="emerald">
          {bal.base && <span className="text-xs text-gray-500">cuadrado el <span className="font-mono">{fmtDate(bal.base.as_of, { day: "numeric", month: "short", year: "numeric" })}</span></span>}
        </CardTitle>
        {bal.current ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Balance label="En cuenta" icon={<Wallet className="h-4 w-4 text-emerald-600" />} value={bal.current.cash} color={bal.current.cash >= 0 ? "text-gray-900" : "text-red-600"} />
            <Balance label="Ahorrado" icon={<PiggyBank className="h-4 w-4 text-sky-600" />} value={bal.current.savings} color="text-sky-600" />
            <Balance label="Invertido" icon={<LineChart className="h-4 w-4 text-violet-600" />} value={bal.current.investment} color="text-violet-600" />
            <Balance label="Patrimonio total" icon={<Landmark className="h-4 w-4 text-emerald-600" />} value={bal.current.total} color="text-emerald-600" />
          </div>
        ) : (
          <p className="notice-ok">Fija tus saldos de partida (lo que tienes hoy en el banco, ahorrado e invertido) y la app los irá actualizando con cada movimiento.</p>
        )}
        {sp.saldos === "1" || !bal.base ? (
          <Sheet title="Cuadrar saldos" defaultOpen={sp.saldos === "1"} closeHref={inVista("saldos")}
            trigger={!bal.base && sp.saldos !== "1" ? "Fijar saldos de partida" : undefined}>
          <form action={saveBalances} className="card-inner mt-4 flex flex-col gap-3 rounded-xl border border-gray-200 p-4 max-md:mt-0 max-md:border-0 max-md:bg-transparent max-md:p-0">
            <input type="hidden" name="back" value={`${inVista("saldos")}#saldos`} />
            <p className="text-xs text-gray-500">
              Pon lo que había <strong className="text-gray-700">al empezar el día</strong> que elijas. Se suman los movimientos de ese día en adelante;
              los anteriores siguen en el historial pero no cambian los saldos. Puedes volver a cuadrar cuando quieras.
            </p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Field label="Fecha del cuadre">
                <input className="input font-mono" type="date" name="as_of" defaultValue={bal.base?.as_of ?? today} />
              </Field>
              <Field label="En cuenta (€)">
                <input className="input font-mono" name="cash" type="text" inputMode="decimal" pattern="-?[0-9]+([.,][0-9]+)?" defaultValue={bal.base?.cash ?? ""} placeholder="0,00" />
              </Field>
              <Field label="Ahorrado (€)">
                <input className="input font-mono" name="savings" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" defaultValue={bal.base?.savings ?? ""} placeholder="0,00" />
              </Field>
              <Field label="Invertido (€)">
                <input className="input font-mono" name="investment" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" defaultValue={bal.base?.investment ?? ""} placeholder="0,00" />
              </Field>
            </div>
            <div className="flex gap-2">
              <SubmitButton className="btn border-gray-900 bg-gray-900 text-white hover:bg-gray-800">Guardar saldos</SubmitButton>
              {bal.base && <Link href={`${inVista("saldos")}#saldos`} className="btn max-md:hidden">Cancelar</Link>}
            </div>
          </form>
          </Sheet>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3">
            <p className="text-xs text-gray-400">
              Partida: cuenta {eur(bal.base.cash)} · ahorro {eur(bal.base.savings)} · inversión {eur(bal.base.investment)}
            </p>
            <Link href={`${back}&saldos=1#saldos`} scroll={false} className="btn btn-sm"><Scale className="h-3.5 w-3.5" /> Cuadrar saldos</Link>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 max-md:contents lg:grid-cols-12">
        <Sheet key={editing?.id ?? "new"} trigger="fab" title={editing ? "Editar movimiento" : "Nuevo movimiento"}
          defaultOpen={!!editing || sp.nuevo === "1"} closeHref={editing ? inVista("movimientos") : sp.nuevo ? inVista(vista) : undefined}>
        <form id="nuevo" action={saveTransaction} className="group card h-fit flex flex-col gap-4 lg:col-span-5 max-md:border-0 max-md:p-0 max-md:shadow-none">
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900 max-md:hidden">
            <Receipt className="h-4 w-4 text-gray-400" /> {editing ? "Editar movimiento" : "Registrar movimiento"}
          </h2>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <input type="hidden" name="back" value={editing ? inVista("movimientos") : inVista(vista)} />
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1 sm:grid-cols-4">
            {KIND_LIST.map((k) => (
              <label key={k} className="cursor-pointer">
                <input type="radio" name="kind" value={k} defaultChecked={(editing?.kind ?? tipo ?? "gasto") === k} className="peer sr-only" />
                <div className={`rounded-lg border border-transparent py-2 text-center text-xs font-semibold text-gray-500 transition-all ${KIND_STYLE[k]}`}>
                  {KINDS[k].sign} {KINDS[k].label}
                </div>
              </label>
            ))}
          </div>
          {/* Solo se ve con "Gasto" marcado (sin JavaScript, con :has). */}
          <label className="hidden cursor-pointer items-start gap-3 rounded-xl border border-gray-200 bg-surface p-3 group-has-[[name=kind][value=gasto]:checked]:flex">
            <input type="checkbox" name="from_savings" defaultChecked={!!editing?.from_savings} className="check mt-0.5" />
            <span className="text-sm">
              <span className="flex items-center gap-1.5 font-medium text-gray-900"><PiggyBank className="h-4 w-4 text-sky-600" /> Pagado con lo ahorrado</span>
              <span className="mt-0.5 block text-xs text-gray-500">Cuenta como gasto, pero se descuenta de lo ahorrado y no de la cuenta. Para regalos, viajes…</span>
            </span>
          </label>
          {/* Solo con "Gasto" y "Pagado con lo ahorrado" marcados: el gasto se descuenta de lo apartado para ese plan. */}
          {plans.some((p) => !p.done || p.id === editing?.plan_id) && (
            <Field label="¿De qué plan?" className="hidden group-has-[[name=kind][value=gasto]:checked]:group-has-[[name=from\_savings]:checked]:block">
              <select className="input" name="plan_id" defaultValue={editing?.plan_id ?? ""}>
                <option value="">Ninguno (ahorro libre)</option>
                {plans.filter((p) => !p.done || p.id === editing?.plan_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Concepto">
            <input className="input" name="description" defaultValue={editing?.description ?? ""} placeholder="Ej. Compra Mercadona, Spotify…" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cantidad (€) *">
              <input className="input font-mono" name="amount" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" required defaultValue={editing?.amount} placeholder="0,00" />
            </Field>
            <Field label="Fecha">
              <input className="input font-mono" type="date" name="date" defaultValue={editing?.date ?? today} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Categoría">
              <CategorySelects kinds={KIND_LIST} kind={editing?.kind ?? tipo ?? "gasto"} current={editing?.category ?? sp.cat} />
            </Field>
            <Field label="Método de pago">
              <select className="input" name="payment_method" defaultValue={editing?.payment_method ?? ""}>
                <option value="">—</option>
                {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
          </div>
          <div className="flex gap-2">
            <SubmitButton className="btn w-full border-gray-900 bg-gray-900 text-white hover:bg-gray-800">
              {editing ? "Guardar cambios" : "Guardar en el cuaderno"}
            </SubmitButton>
            {editing && <Link href={back} className="btn max-md:hidden">Cancelar</Link>}
          </div>
        </form>
        {editing && (
          <div className="mt-3 flex justify-center md:hidden">
            <DeleteButton table="transactions" id={editing.id} back={inVista("movimientos")} />
          </div>
        )}
        </Sheet>

        <section data-panel="resumen" className="card lg:col-span-7">
          <CardTitle title="Gastos por categoría" accent="emerald">
            {sp.cat && <Link href={base} className="btn btn-sm">Quitar filtro</Link>}
          </CardTitle>
          {cats.length === 0 ? (
            <Empty>Sin gastos en este periodo</Empty>
          ) : (
            <Donut items={cats} centerLabel="Gastado" selected={sp.cat} hrefFor={(c) => `${base}&cat=${encodeURIComponent(c)}&vista=movimientos`} />
          )}
        </section>
      </div>

      <section id="fijos" data-panel="fijos" className="card">
        <CardTitle title="Movimientos fijos mensuales" accent="emerald">
          {fixedTotal > 0 && <span className="font-mono text-xs text-red-600">−{eur(fixedTotal)}/mes</span>}
        </CardTitle>
        <p className="-mt-2 mb-4 text-xs text-gray-500">Se apuntan solos en el historial el día de cobro de cada mes. Si borras uno de esos movimientos, no se vuelve a crear. También sirven para aportaciones fijas a ahorro o inversión (no cuentan como gasto).</p>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-2 lg:col-span-7">
            {fixed.length === 0 ? (
              <Empty>No tienes movimientos fijos</Empty>
            ) : (
              fixed.sort((a, b) => a.day_of_month - b.day_of_month || b.amount - a.amount).map((r) => (
                <div key={r.id} className="card-inner flex items-center gap-3 rounded-xl border border-gray-200 p-3">
                  {/* En el móvil, tocar la fila abre la edición; en el ordenador están los botones. */}
                  <Link href={inVista("fijos", `${back}&fijo=${r.id}`)} scroll={false} className="flex min-w-0 flex-1 items-center gap-3 md:pointer-events-none">
                    <Repeat className="h-4 w-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900">{r.description}</p>
                      <p className="truncate text-xs text-gray-400">
                        Día {r.day_of_month} · {r.category}{r.payment_method ? ` · ${r.payment_method}` : ""}<span className="max-md:hidden"> · desde {monthLabel(r.start_month.slice(0, 7)).toLowerCase()}</span>
                      </p>
                    </div>
                    <span className={`shrink-0 font-mono text-sm font-semibold ${KINDS[r.kind].color}`}>{KINDS[r.kind].sign}{eur(r.amount)}</span>
                  </Link>
                  <div className="flex shrink-0 gap-1 max-md:hidden">
                    <Link href={`${back}&fijo=${r.id}#fijos`} className="btn btn-sm">Editar</Link>
                    <DeleteButton table="recurring_transactions" id={r.id} back={`${back}#fijos`} />
                  </div>
                </div>
              ))
            )}
          </div>
          <Sheet key={editingFixed?.id ?? "nuevo-fijo"} trigger="Añadir movimiento fijo"
            title={editingFixed ? "Editar movimiento fijo" : "Nuevo movimiento fijo"}
            defaultOpen={!!editingFixed} closeHref={editingFixed ? inVista("fijos") : undefined}>
          <form action={saveRecurring} className="group flex flex-col gap-3 lg:col-span-5">
            <h3 className="text-sm font-semibold text-gray-900 max-md:hidden">{editingFixed ? "Editar movimiento fijo" : "Añadir movimiento fijo"}</h3>
            {editingFixed && <input type="hidden" name="id" value={editingFixed.id} />}
            <input type="hidden" name="back" value={`${inVista("fijos")}#fijos`} />
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-gray-200 bg-white p-1">
              {FIXED_KINDS.map((k) => (
                <label key={k} className="cursor-pointer">
                  <input type="radio" name="kind" value={k} defaultChecked={(editingFixed?.kind ?? "gasto") === k} className="peer sr-only" />
                  <div className={`rounded-lg border border-transparent py-1.5 text-center text-xs font-semibold text-gray-500 transition-all ${KIND_STYLE[k]}`}>
                    {KINDS[k].sign} {KINDS[k].label}
                  </div>
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Concepto *">
                <input className="input" name="description" required defaultValue={editingFixed?.description ?? ""} placeholder="Alquiler, Netflix…" />
              </Field>
              <Field label="Cantidad (€) *">
                <input className="input font-mono" name="amount" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" required defaultValue={editingFixed?.amount ?? ""} placeholder="0,00" />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Día del mes">
                <input className="input font-mono" name="day_of_month" type="text" inputMode="numeric" pattern="([1-9]|[12][0-9]|3[01])" defaultValue={editingFixed?.day_of_month ?? 1} />
              </Field>
              <Field label="Desde">
                <input className="input font-mono" name="start_month" type="month" defaultValue={editingFixed?.start_month.slice(0, 7) ?? today.slice(0, 7)} />
              </Field>
              <Field label="Categoría">
                <CategorySelects kinds={FIXED_KINDS} kind={editingFixed?.kind ?? "gasto"} current={editingFixed?.category} />
              </Field>
            </div>
            <Field label="Método de pago">
              <select className="input" name="payment_method" defaultValue={editingFixed?.payment_method ?? "Domiciliación"}>
                <option value="">—</option>
                {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <div className="flex gap-2">
              <SubmitButton className="btn w-full border-gray-900 bg-gray-900 text-white hover:bg-gray-800">
                {editingFixed ? "Guardar cambios" : "Añadir fijo"}
              </SubmitButton>
              {editingFixed && <Link href={`${back}#fijos`} className="btn max-md:hidden">Cancelar</Link>}
            </div>
          </form>
          {editingFixed && (
            <div className="mt-3 flex justify-center md:hidden">
              <DeleteButton table="recurring_transactions" id={editingFixed.id} back={inVista("fijos")} />
            </div>
          )}
          </Sheet>
        </div>
      </section>

      <section data-panel="resumen" className="card">
        <CardTitle title="Evolución de las últimas 6 nóminas" accent="emerald">
          <span className="flex flex-wrap gap-3 text-[11px] text-gray-500">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-400" />Ingresos</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-red-400" />Gastos</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-sky-400" />Ahorro</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-violet-400" />Inversión</span>
          </span>
        </CardTitle>
        <div className="flex h-44 items-end gap-3">
          {months.map((m, i) => {
            const e = evo.get(m)!;
            return (
              <Link key={m} href={`/finanzas?month=${m}`} scroll={false} title={periodLabel(periods[i])} className={`flex h-full flex-1 flex-col justify-end gap-1 rounded-lg p-1 ${m === ym ? "bg-surface" : "hover:bg-surface"}`}>
                <div className="flex h-full items-end justify-center gap-0.5">
                  <div className="w-1/5 rounded-t bg-emerald-500" style={{ height: `${(e.ingreso / maxEvo) * 100}%` }} title={`Ingresos ${eur(e.ingreso)}`} />
                  <div className="w-1/5 rounded-t bg-red-400" style={{ height: `${(e.gasto / maxEvo) * 100}%` }} title={`Gastos ${eur(e.gasto)}`} />
                  <div className="w-1/5 rounded-t bg-sky-500" style={{ height: `${(e.ahorro / maxEvo) * 100}%` }} title={`Ahorro ${eur(e.ahorro)}`} />
                  <div className="w-1/5 rounded-t bg-violet-500" style={{ height: `${(e.inversion / maxEvo) * 100}%` }} title={`Inversión ${eur(e.inversion)}`} />
                </div>
                <span className={`text-center font-mono text-[10px] capitalize ${m === ym ? "text-gray-900" : "text-gray-500"}`}>
                  {fmtDate(`${m}-01`, { month: "short" })}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section data-panel="movimientos" className="card">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold text-gray-900">Historial de movimientos{sp.cat ? ` · ${sp.cat}` : ""}</h2>
          <Tabs
            items={[
              { href: `${base}${catParam}&vista=movimientos`, label: "Todos", active: !tipo },
              { href: `${base}&tipo=gasto${catParam}&vista=movimientos`, label: "Gastos", active: tipo === "gasto" },
              { href: `${base}&tipo=ingreso&vista=movimientos`, label: "Ingresos", active: tipo === "ingreso" },
              { href: `${base}&tipo=ahorro&vista=movimientos`, label: "Ahorro", active: tipo === "ahorro" },
              { href: `${base}&tipo=inversion&vista=movimientos`, label: "Inversión", active: tipo === "inversion" },
            ]}
          />
        </div>
        {list.length === 0 ? (
          <Empty>No hay movimientos</Empty>
        ) : (
          <>
          {/* Móvil: lista; tocar un movimiento lo abre para editarlo o borrarlo. */}
          <ul className="-mx-1 divide-y divide-gray-100 md:hidden">
            {list.map((t) => (
              <li key={t.id}>
                <Link href={inVista("movimientos", `${back}&edit=${t.id}`)} scroll={false} className="flex items-center gap-3 rounded-lg px-1 py-3 active:bg-surface">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium text-gray-900">
                      {t.recurring_id && <Repeat className="h-3 w-3 shrink-0 text-emerald-600" aria-label="Gasto fijo" />}
                      {t.from_savings && <PiggyBank className="h-3.5 w-3.5 shrink-0 text-sky-600" aria-label="Pagado con lo ahorrado" />}
                      <span className="truncate">{t.description || t.category}</span>
                    </p>
                    <p className="truncate text-xs text-gray-500">
                      <span className="font-mono">{fmtDate(t.date, { day: "numeric", month: "short" })}</span> · {t.category}{isPluxee(t.payment_method) && " · Pluxee"}{t.plan_id && planName.has(t.plan_id) && ` · ${planName.get(t.plan_id)}`}
                    </p>
                  </div>
                  <span className={`shrink-0 font-mono text-sm font-semibold ${KINDS[t.kind].color}`}>{KINDS[t.kind].sign}{eur(t.amount)}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <div className="-mx-2 overflow-x-auto max-md:hidden">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 font-mono text-[11px] uppercase text-gray-500">
                  <th className="px-2 py-3">Fecha</th>
                  <th className="px-2 py-3">Concepto</th>
                  <th className="hidden px-2 py-3 sm:table-cell">Categoría</th>
                  <th className="hidden px-2 py-3 md:table-cell">Tipo</th>
                  <th className="px-2 py-3 text-right">Importe</th>
                  <th className="px-2 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-surface">
                    <td className="whitespace-nowrap px-2 py-3 font-mono text-xs capitalize text-gray-500">{fmtDate(t.date, { day: "2-digit", month: "short" })}</td>
                    <td className="px-2 py-3">
                      <p className="flex items-center gap-1.5 font-medium text-gray-900">
                        {t.recurring_id && <Repeat className="h-3 w-3 shrink-0 text-emerald-600" aria-label="Gasto fijo" />}
                        {t.from_savings && <PiggyBank className="h-3.5 w-3.5 shrink-0 text-sky-600" aria-label="Pagado con lo ahorrado" />}
                        {t.description || t.category}
                      </p>
                      <p className="text-xs text-gray-400 sm:hidden">{t.category}</p>
                      {t.payment_method && <p className="hidden text-xs text-gray-400 sm:block">{t.payment_method}</p>}
                    </td>
                    <td className="hidden px-2 py-3 sm:table-cell">
                      <Link href={`${base}&cat=${encodeURIComponent(t.category)}&vista=movimientos`} className="rounded-md border border-gray-200 bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700 hover:text-gray-900">{t.category}</Link>
                    </td>
                    <td className={`hidden px-2 py-3 font-mono text-xs md:table-cell ${KINDS[t.kind].color}`}>{KINDS[t.kind].label}{t.from_savings && <span className="block text-[10px] text-sky-600">con ahorro{t.plan_id && planName.has(t.plan_id) && ` · ${planName.get(t.plan_id)}`}</span>}</td>
                    <td className={`whitespace-nowrap px-2 py-3 text-right font-mono font-semibold ${KINDS[t.kind].color}`}>{KINDS[t.kind].sign}{eur(t.amount)}</td>
                    <td className="px-2 py-3">
                      <div className="flex justify-end gap-1">
                        <Link href={`${back}&edit=${t.id}#nuevo`} className="btn btn-sm">Editar</Link>
                        <DeleteButton table="transactions" id={t.id} back={back} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      <SiriCard url={siriUrl} back={inVista("movimientos")} />
      </SectionTabs>
    </div>
  );
}

function Balance({ label, icon, value, color }: { label: string; icon: React.ReactNode; value: number; color: string }) {
  return (
    <div className="card-inner rounded-xl border border-gray-200 p-3">
      <div className="mb-1 flex items-center justify-between">
        <span className="kpi-label">{label}</span>
        {icon}
      </div>
      <p className={`font-mono text-lg font-bold ${color}`}>{eur(value)}</p>
    </div>
  );
}

/** Instrucciones del Atajo «Apuntar gasto»: le dictas a Siri «12,50 en gasolina» y se guarda como gasto. */
function SiriCard({ url, back }: { url: string | null; back: string }) {
  return (
    <section data-panel="movimientos" className="card flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
        <Mic className="h-4 w-4 text-gray-400" /> Apuntar gastos con Siri
      </h2>
      <p className="text-xs text-gray-500">
        Di «Oye Siri, apuntar gasto» y luego, por ejemplo, «12,50 en gasolina», «Mercadona 34 euros» o «ayer 8 € café».
        La categoría se pone sola: la del último gasto con ese concepto o la que corresponda (gasolina → Transporte).
        Si lo pagas con la tarjeta comedor, añade «con Pluxee» («9,90 menú con Pluxee»).
      </p>
      {url ? (
        <>
          <Field label="Dirección para el Atajo (cópiala)">
            <input className="input font-mono text-xs" readOnly value={url} />
          </Field>
          <p className="text-xs text-gray-500">
            Es privada y es la misma que la del Atajo de la compra: quien la tenga puede apuntarte gastos y ver tu lista del súper.
            Si la cambias en Compras, pega la nueva en los dos Atajos.
          </p>
          <details className="text-xs text-gray-700">
            <summary className="cursor-pointer font-medium text-gray-900">Cómo crear el Atajo (una vez)</summary>
            <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-4">
              <li>En la app <b>Atajos</b>, pulsa <b>+</b> y llámalo «Apuntar gasto» (es lo que le dirás a Siri).</li>
              <li>Añade <b>Dictar texto</b> (idioma: español).</li>
              <li>Añade <b>Obtener contenido de URL</b> y pega la dirección. En «Mostrar más»: método <b>POST</b>, cuerpo <b>JSON</b>, y añade un campo de texto con la clave <code>texto</code> y el valor <b>Texto dictado</b>.</li>
              <li>Añade <b>Obtener valor del diccionario</b> con la clave <code>mensaje</code>, sobre «Contenido de la URL».</li>
              <li>Añade <b>Mostrar notificación</b> con ese valor, para ver qué se ha apuntado.</li>
            </ol>
            <p className="mt-2 text-gray-500">Si algo sale mal (por ejemplo, no se entiende el importe), la notificación te lo dice y no se apunta nada.</p>
          </details>
        </>
      ) : (
        <form action={regenerateShortcutToken}>
          <input type="hidden" name="back" value={back} />
          <SubmitButton className="btn btn-sm">Crear dirección para el Atajo</SubmitButton>
        </form>
      )}
    </section>
  );
}

/** Presupuestos por categoría: barra de lo gastado en este periodo de nómina y formulario para crearlos. */
function Budgets({ budgets, spent, editingId, back, daysLeft }: {
  budgets: Budget[]; spent: Map<string, number>; editingId?: string; back: string; daysLeft: number | null;
}) {
  const editing = budgets.find((b) => b.id === editingId) ?? null;
  const rows = budgets
    .map((b) => ({ ...b, spent: spent.get(b.category) ?? 0 }))
    .map((b) => ({ ...b, pct: b.spent / b.amount }))
    .sort((a, b) => b.pct - a.pct);
  return (
    <section id="presupuestos" data-panel="resumen" className="card">
      <CardTitle title="Presupuestos">
        {daysLeft !== null && rows.length > 0 && <span className="text-xs text-gray-500">quedan {daysLeft} {daysLeft === 1 ? "día" : "días"} de nómina</span>}
      </CardTitle>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-3 lg:col-span-7">
          {rows.length === 0 ? (
            <Empty>Ponle un límite a una categoría (por ejemplo, Bares y restaurantes 200 €) y verás cuánto llevas y te avisaré al acercarte.</Empty>
          ) : rows.map((b) => {
            const bar = b.pct >= 1 ? "bg-red-500" : b.pct >= 0.8 ? "bg-amber-500" : "bg-gray-900";
            const left = b.amount - b.spent;
            return (
              <Link key={b.id} href={`${back}&presupuesto=${b.id}#presupuestos`} scroll={false} className="group block rounded-xl p-1 -m-1 hover:bg-surface">
                <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium text-gray-900">{b.category}</span>
                  <span className="shrink-0 font-mono text-xs text-gray-500">
                    <span className={b.pct >= 1 ? "font-semibold text-red-600" : "text-gray-900"}>{eur(b.spent)}</span> de {eur(b.amount)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                  <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, Math.round(b.pct * 100))}%` }} />
                </div>
                <p className={`mt-1 text-[11px] ${b.pct >= 1 ? "text-red-600" : b.pct >= 0.8 ? "text-amber-700" : "text-gray-500"}`}>
                  {left >= 0 ? `Quedan ${eur(left)} · ${Math.round(b.pct * 100)} %` : `Te has pasado ${eur(-left)}`}
                </p>
              </Link>
            );
          })}
        </div>
        <Sheet key={editing?.id ?? "nuevo-presupuesto"} trigger="Añadir presupuesto" title={editing ? "Editar presupuesto" : "Nuevo presupuesto"}
          defaultOpen={!!editing} closeHref={editing ? back : undefined}>
          <form action={saveBudget} className="flex flex-col gap-3 lg:col-span-5">
            <h3 className="text-sm font-semibold text-gray-900 max-md:hidden">{editing ? `Editar presupuesto · ${editing.category}` : "Añadir presupuesto"}</h3>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <input type="hidden" name="back" value={`${back}#presupuestos`} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Categoría *">
                <select className="input" name="category" required defaultValue={editing?.category ?? ""}>
                  <option value="" disabled>Elige una…</option>
                  <CategoryOptions list={EXPENSE_CATEGORIES} current={editing?.category} />
                </select>
              </Field>
              <Field label="Límite por nómina (€) *">
                <input className="input font-mono" name="amount" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" required defaultValue={editing?.amount ?? ""} placeholder="150" />
              </Field>
            </div>
            <p className="text-xs text-gray-500">Te aviso en el móvil al llegar al 80 % y al pasarte (si tienes los avisos activados).</p>
            <div className="flex gap-2">
              <SubmitButton className="btn w-full border-gray-900 bg-gray-900 text-white hover:bg-gray-800">{editing ? "Guardar cambios" : "Añadir presupuesto"}</SubmitButton>
              {editing && <Link href={back} className="btn max-md:hidden">Cancelar</Link>}
            </div>
          </form>
          {editing && (
            <div className="mt-3 flex justify-center">
              <DeleteButton table="budgets" id={editing.id} back={back} />
            </div>
          )}
        </Sheet>
      </div>
    </section>
  );
}
