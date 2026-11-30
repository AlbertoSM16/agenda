import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Landmark, LineChart, PiggyBank, Receipt, Repeat, Scale, Wallet } from "lucide-react";
import { dbError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { addDays, addMonths, eur, fmtDate, isYearMonth, monthLabel, todayISO } from "@/lib/format";
import { currentPeriodYm, loadPaydays, period, periodDays, periodLabel } from "@/lib/periods";
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, INVESTMENT_CATEGORIES, KIND_LIST, KINDS, SAVINGS_CATEGORIES, isKind, type Transaction,
} from "@/lib/types";
import { saveBalances, saveRecurring, saveTransaction } from "@/lib/actions";
import { loadBalances } from "@/lib/balances";
import { ensureRecurring } from "@/lib/recurring";
import { CardTitle, DbError, Empty, Field, Kpi, PageHeader, Tabs } from "@/components/ui";
import Donut from "@/components/Donut";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";

type SP = Promise<{ month?: string; cat?: string; tipo?: string; edit?: string; fijo?: string; saldos?: string }>;

const KIND_STYLE = {
  gasto: "peer-checked:border-rose-500/40 peer-checked:bg-rose-500/20 peer-checked:text-rose-300",
  ingreso: "peer-checked:border-emerald-500/40 peer-checked:bg-emerald-500/20 peer-checked:text-emerald-300",
  ahorro: "peer-checked:border-sky-500/40 peer-checked:bg-sky-500/20 peer-checked:text-sky-300",
  inversion: "peer-checked:border-violet-500/40 peer-checked:bg-violet-500/20 peer-checked:text-violet-300",
};

/** Tipos que se pueden poner como movimiento fijo mensual. */
const FIXED_KINDS = ["gasto", "ahorro", "inversion"] as const;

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

  const [mainRes, histRes, bal] = await Promise.all([
    supabase.from("transactions").select("*").gte("date", cur.start).lt("date", cur.end)
      .order("date", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("transactions").select("kind,amount,date").gte("date", periods[0].start).lt("date", cur.end),
    loadBalances(supabase),
  ]);
  const all = ((mainRes.data ?? []) as Transaction[]).map((t) => ({ ...t, amount: Number(t.amount) }));
  const editing = editRes.data as Transaction | null;

  const sum = (k: Transaction["kind"]) => all.filter((t) => t.kind === k).reduce((s, t) => s + t.amount, 0);
  const income = sum("ingreso");
  const expense = sum("gasto");
  const savings = sum("ahorro");
  const invested = sum("inversion");
  // Ahorro e inversión no son gasto, pero sí salen de la cuenta.
  const available = income - expense - savings - invested;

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
  const isCurrent = cur.start <= today && today < cur.end;
  const daysElapsed = isCurrent ? periodDays({ ...cur, end: addDays(today, 1) }) : periodDays(cur);

  return (
    <div className="space-y-6">
      <DbError message={dbError(payRes, recRes, mainRes, histRes, editRes, bal.res, bal.movRes ?? {})} />
      <PageHeader title="Gastos e ingresos">
        <Link href={`/finanzas?month=${addMonths(ym, -1)}`} className="btn" aria-label="Nómina anterior"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-36 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-center leading-tight" title="Periodo de nómina a nómina">
          <span className="block text-[10px] text-emerald-300/80">Nómina de {monthLabel(ym)}</span>
          <span className="block font-mono text-xs text-emerald-400">{periodLabel(cur)}</span>
        </span>
        <Link href={`/finanzas?month=${addMonths(ym, 1)}`} className="btn" aria-label="Nómina siguiente"><ChevronRight className="h-4 w-4" /></Link>
      </PageHeader>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Ingresos del periodo" accent="emerald" icon={<ArrowUpRight className="h-4 w-4" />} value={<span className="text-emerald-400">{eur(income)}</span>} />
        <Kpi label="Gastos del periodo" accent="rose" icon={<ArrowDownRight className="h-4 w-4" />} value={<span className="text-rose-400">{eur(expense)}</span>}
          hint={`Media diaria ${eur(expense / Math.max(daysElapsed, 1))}`} />
        <Kpi label="Ahorrado" accent="sky" icon={<PiggyBank className="h-4 w-4" />} value={<span className="text-sky-400">{eur(savings)}</span>}
          extra={income > 0 ? `${Math.round((savings / income) * 100)}% ingresos` : undefined} />
        <Kpi label="Invertido" accent="violet" icon={<LineChart className="h-4 w-4" />} value={<span className="text-violet-400">{eur(invested)}</span>}
          extra={income > 0 ? `${Math.round((invested / income) * 100)}% ingresos` : undefined} />
        <div className="card border-emerald-500/30 bg-gradient-to-br from-slate-900 to-emerald-950/30 sm:col-span-2 xl:col-span-1">
          <div className="mb-3 flex items-center justify-between">
            <span className="kpi-label text-slate-300">Disponible neto</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <p className={`font-mono text-2xl font-bold ${available >= 0 ? "text-white" : "text-rose-400"}`}>{eur(available)}</p>
          <p className="mt-2 text-xs text-slate-400">ingresos − gastos − ahorro − inversión</p>
        </div>
      </div>

      <section id="saldos" className="card">
        <CardTitle title="Saldos" accent="emerald">
          {bal.base && <span className="text-xs text-slate-400">cuadrado el <span className="font-mono">{fmtDate(bal.base.as_of, { day: "numeric", month: "short", year: "numeric" })}</span></span>}
        </CardTitle>
        {bal.current ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Balance label="En cuenta" icon={<Wallet className="h-4 w-4 text-emerald-400" />} value={bal.current.cash} color={bal.current.cash >= 0 ? "text-white" : "text-rose-400"} />
            <Balance label="Ahorrado" icon={<PiggyBank className="h-4 w-4 text-sky-400" />} value={bal.current.savings} color="text-sky-400" />
            <Balance label="Invertido" icon={<LineChart className="h-4 w-4 text-violet-400" />} value={bal.current.investment} color="text-violet-400" />
            <Balance label="Patrimonio total" icon={<Landmark className="h-4 w-4 text-emerald-400" />} value={bal.current.total} color="text-emerald-400" />
          </div>
        ) : (
          <p className="notice-ok">Fija tus saldos de partida (lo que tienes hoy en el banco, ahorrado e invertido) y la app los irá actualizando con cada movimiento.</p>
        )}
        {sp.saldos === "1" || !bal.base ? (
          <form action={saveBalances} className="card-inner mt-4 flex flex-col gap-3 rounded-xl border border-slate-800 p-4">
            <input type="hidden" name="back" value={`${back}#saldos`} />
            <p className="text-xs text-slate-400">
              Pon lo que había <strong className="text-slate-300">al empezar el día</strong> que elijas. Se suman los movimientos de ese día en adelante;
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
              <SubmitButton className="btn border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-500">Guardar saldos</SubmitButton>
              {bal.base && <Link href={`${back}#saldos`} className="btn">Cancelar</Link>}
            </div>
          </form>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
            <p className="text-xs text-slate-500">
              Partida: cuenta {eur(bal.base.cash)} · ahorro {eur(bal.base.savings)} · inversión {eur(bal.base.investment)}
            </p>
            <Link href={`${back}&saldos=1#saldos`} className="btn btn-sm"><Scale className="h-3.5 w-3.5" /> Cuadrar saldos</Link>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form id="nuevo" action={saveTransaction} className="card h-fit flex flex-col gap-4 lg:col-span-5" key={editing?.id ?? "new"}>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Receipt className="h-4 w-4 text-emerald-400" /> {editing ? "Editar movimiento" : "Registrar movimiento"}
          </h2>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <input type="hidden" name="back" value={back} />
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1 sm:grid-cols-4">
            {KIND_LIST.map((k) => (
              <label key={k} className="cursor-pointer">
                <input type="radio" name="kind" value={k} defaultChecked={(editing?.kind ?? tipo ?? "gasto") === k} className="peer sr-only" />
                <div className={`rounded-lg border border-transparent py-2 text-center text-xs font-semibold text-slate-400 transition-all ${KIND_STYLE[k]}`}>
                  {KINDS[k].sign} {KINDS[k].label}
                </div>
              </label>
            ))}
          </div>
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
              <input className="input" name="category" list="categorias" defaultValue={editing?.category ?? sp.cat ?? ""} placeholder="Supermercado…" />
              <datalist id="categorias">
                {[...new Set([...cats.map(([c]) => c), ...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, ...SAVINGS_CATEGORIES, ...INVESTMENT_CATEGORIES])].map((c) => <option key={c} value={c} />)}
              </datalist>
            </Field>
            <Field label="Método de pago">
              <select className="input" name="payment_method" defaultValue={editing?.payment_method ?? ""}>
                <option value="">—</option>
                <option>Tarjeta</option>
                <option>Efectivo</option>
                <option>Bizum</option>
                <option>Transferencia</option>
                <option>Domiciliación</option>
              </select>
            </Field>
          </div>
          <div className="flex gap-2">
            <SubmitButton className="btn w-full border-emerald-600 bg-emerald-600 text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500">
              {editing ? "Guardar cambios" : "Guardar en el cuaderno"}
            </SubmitButton>
            {editing && <Link href={back} className="btn">Cancelar</Link>}
          </div>
        </form>

        <section className="card lg:col-span-7">
          <CardTitle title="Gastos por categoría" accent="emerald">
            {sp.cat && <Link href={base} className="btn btn-sm">Quitar filtro</Link>}
          </CardTitle>
          {cats.length === 0 ? (
            <Empty>Sin gastos en este periodo</Empty>
          ) : (
            <Donut items={cats} centerLabel="Gastado" selected={sp.cat} hrefFor={(c) => `${base}&cat=${encodeURIComponent(c)}`} />
          )}
        </section>
      </div>

      <section id="fijos" className="card">
        <CardTitle title="Movimientos fijos mensuales" accent="emerald">
          {fixedTotal > 0 && <span className="font-mono text-xs text-rose-400">−{eur(fixedTotal)}/mes</span>}
        </CardTitle>
        <p className="-mt-2 mb-4 text-xs text-slate-400">Se apuntan solos en el historial el día de cobro de cada mes. Si borras uno de esos movimientos, no se vuelve a crear. También sirven para aportaciones fijas a ahorro o inversión (no cuentan como gasto).</p>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-2 lg:col-span-7">
            {fixed.length === 0 ? (
              <Empty>No tienes movimientos fijos</Empty>
            ) : (
              fixed.sort((a, b) => a.day_of_month - b.day_of_month || b.amount - a.amount).map((r) => (
                <div key={r.id} className="card-inner flex items-center gap-3 rounded-xl border border-slate-800 p-3">
                  <Repeat className="h-4 w-4 shrink-0 text-emerald-400" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-200">{r.description}</p>
                    <p className="text-xs text-slate-500">
                      Día {r.day_of_month} · {r.category}{r.payment_method ? ` · ${r.payment_method}` : ""} · desde {monthLabel(r.start_month.slice(0, 7)).toLowerCase()}
                    </p>
                  </div>
                  <span className={`shrink-0 font-mono text-sm font-semibold ${KINDS[r.kind].color}`}>{KINDS[r.kind].sign}{eur(r.amount)}</span>
                  <div className="flex shrink-0 gap-1">
                    <Link href={`${back}&fijo=${r.id}#fijos`} className="btn btn-sm">Editar</Link>
                    <DeleteButton table="recurring_transactions" id={r.id} back={`${back}#fijos`} />
                  </div>
                </div>
              ))
            )}
          </div>
          <form action={saveRecurring} className="flex flex-col gap-3 lg:col-span-5" key={editingFixed?.id ?? "nuevo-fijo"}>
            <h3 className="text-sm font-semibold text-white">{editingFixed ? "Editar movimiento fijo" : "Añadir movimiento fijo"}</h3>
            {editingFixed && <input type="hidden" name="id" value={editingFixed.id} />}
            <input type="hidden" name="back" value={`${back}#fijos`} />
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
              {FIXED_KINDS.map((k) => (
                <label key={k} className="cursor-pointer">
                  <input type="radio" name="kind" value={k} defaultChecked={(editingFixed?.kind ?? "gasto") === k} className="peer sr-only" />
                  <div className={`rounded-lg border border-transparent py-1.5 text-center text-xs font-semibold text-slate-400 transition-all ${KIND_STYLE[k]}`}>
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
                <input className="input" name="category" list="categorias" defaultValue={editingFixed?.category ?? ""} placeholder="Vivienda…" />
              </Field>
            </div>
            <Field label="Método de pago">
              <select className="input" name="payment_method" defaultValue={editingFixed?.payment_method ?? "Domiciliación"}>
                <option value="">—</option>
                <option>Tarjeta</option>
                <option>Efectivo</option>
                <option>Bizum</option>
                <option>Transferencia</option>
                <option>Domiciliación</option>
              </select>
            </Field>
            <div className="flex gap-2">
              <SubmitButton className="btn w-full border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-500">
                {editingFixed ? "Guardar cambios" : "Añadir fijo"}
              </SubmitButton>
              {editingFixed && <Link href={`${back}#fijos`} className="btn">Cancelar</Link>}
            </div>
          </form>
        </div>
      </section>

      <section className="card">
        <CardTitle title="Evolución de las últimas 6 nóminas" accent="emerald">
          <span className="flex flex-wrap gap-3 text-[11px] text-slate-400">
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-400" />Ingresos</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-rose-400" />Gastos</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-sky-400" />Ahorro</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-violet-400" />Inversión</span>
          </span>
        </CardTitle>
        <div className="flex h-44 items-end gap-3">
          {months.map((m, i) => {
            const e = evo.get(m)!;
            return (
              <Link key={m} href={`/finanzas?month=${m}`} title={periodLabel(periods[i])} className={`flex h-full flex-1 flex-col justify-end gap-1 rounded-lg p-1 ${m === ym ? "bg-slate-800/50" : "hover:bg-slate-800/30"}`}>
                <div className="flex h-full items-end justify-center gap-0.5">
                  <div className="w-1/5 rounded-t bg-emerald-400/90" style={{ height: `${(e.ingreso / maxEvo) * 100}%` }} title={`Ingresos ${eur(e.ingreso)}`} />
                  <div className="w-1/5 rounded-t bg-rose-400/90" style={{ height: `${(e.gasto / maxEvo) * 100}%` }} title={`Gastos ${eur(e.gasto)}`} />
                  <div className="w-1/5 rounded-t bg-sky-400/90" style={{ height: `${(e.ahorro / maxEvo) * 100}%` }} title={`Ahorro ${eur(e.ahorro)}`} />
                  <div className="w-1/5 rounded-t bg-violet-400/90" style={{ height: `${(e.inversion / maxEvo) * 100}%` }} title={`Inversión ${eur(e.inversion)}`} />
                </div>
                <span className={`text-center font-mono text-[10px] capitalize ${m === ym ? "text-white" : "text-slate-400"}`}>
                  {fmtDate(`${m}-01`, { month: "short" })}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold text-white">Historial de movimientos{sp.cat ? ` · ${sp.cat}` : ""}</h2>
          <Tabs
            items={[
              { href: `${base}${catParam}`, label: "Todos", active: !tipo },
              { href: `${base}&tipo=gasto${catParam}`, label: "Gastos", active: tipo === "gasto" },
              { href: `${base}&tipo=ingreso`, label: "Ingresos", active: tipo === "ingreso" },
              { href: `${base}&tipo=ahorro`, label: "Ahorro", active: tipo === "ahorro" },
              { href: `${base}&tipo=inversion`, label: "Inversión", active: tipo === "inversion" },
            ]}
          />
        </div>
        {list.length === 0 ? (
          <Empty>No hay movimientos</Empty>
        ) : (
          <div className="-mx-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[11px] uppercase text-slate-400">
                  <th className="px-2 py-3">Fecha</th>
                  <th className="px-2 py-3">Concepto</th>
                  <th className="hidden px-2 py-3 sm:table-cell">Categoría</th>
                  <th className="hidden px-2 py-3 md:table-cell">Tipo</th>
                  <th className="px-2 py-3 text-right">Importe</th>
                  <th className="px-2 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {list.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-slate-850/70">
                    <td className="whitespace-nowrap px-2 py-3 font-mono text-xs capitalize text-slate-400">{fmtDate(t.date, { day: "2-digit", month: "short" })}</td>
                    <td className="px-2 py-3">
                      <p className="flex items-center gap-1.5 font-medium text-slate-200">
                        {t.recurring_id && <Repeat className="h-3 w-3 shrink-0 text-emerald-400" aria-label="Gasto fijo" />}
                        {t.description || t.category}
                      </p>
                      <p className="text-xs text-slate-500 sm:hidden">{t.category}</p>
                      {t.payment_method && <p className="hidden text-xs text-slate-500 sm:block">{t.payment_method}</p>}
                    </td>
                    <td className="hidden px-2 py-3 sm:table-cell">
                      <Link href={`${base}&cat=${encodeURIComponent(t.category)}`} className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-0.5 text-xs text-slate-300 hover:text-white">{t.category}</Link>
                    </td>
                    <td className={`hidden px-2 py-3 font-mono text-xs md:table-cell ${KINDS[t.kind].color}`}>{KINDS[t.kind].label}</td>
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
        )}
      </section>
    </div>
  );
}

function Balance({ label, icon, value, color }: { label: string; icon: React.ReactNode; value: number; color: string }) {
  return (
    <div className="card-inner rounded-xl border border-slate-800 p-3">
      <div className="mb-1 flex items-center justify-between">
        <span className="kpi-label">{label}</span>
        {icon}
      </div>
      <p className={`font-mono text-lg font-bold ${color}`}>{eur(value)}</p>
    </div>
  );
}
