import Link from "next/link";
import { CalendarDays, Luggage, PiggyBank, Wallet } from "lucide-react";
import { dbError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { asUTC, eur, fmtDate, todayISO } from "@/lib/format";
import { loadBalances } from "@/lib/balances";
import { loadPlans, type PlanStatus } from "@/lib/plans";
import { PLAN_KINDS, type PlanKind } from "@/lib/types";
import { movePlanMoney, savePlan, togglePlanDone } from "@/lib/actions";
import { CardTitle, DbError, Empty, Field, Kpi, PageHeader } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";
import { Sheet } from "@/components/mobile";

type SP = Promise<{ edit?: string; nuevo?: string }>;

const BASE = "/planes";
const FORM_ID = "plan-form";

const daysUntil = (today: string, d: string) => Math.round((asUTC(d).getTime() - asUTC(today).getTime()) / 86_400_000);

/** "en 45 días", "mañana", "hoy", "hace 3 días". */
function whenLabel(today: string, d: string) {
  const n = daysUntil(today, d);
  if (n === 0) return "hoy";
  if (n === 1) return "mañana";
  if (n > 1) return `en ${n} días`;
  return n === -1 ? "ayer" : `hace ${-n} días`;
}

export default async function PlansPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const today = todayISO();
  const supabase = await createClient();

  const [bal, pl] = await Promise.all([loadBalances(supabase), loadPlans(supabase)]);
  const editing = sp.edit ? pl.plans.find((p) => p.id === sp.edit) ?? null : null;

  const savings = bal.current?.savings ?? null;
  const free = savings === null ? null : savings - pl.reserved;
  const next = pl.active.filter((p) => p.start_date && p.start_date >= today).sort((a, b) => a.start_date!.localeCompare(b.start_date!))[0];

  // Barra de reparto: cada plan activo con dinero apartado + lo libre.
  const segments = pl.active.filter((p) => p.available > 0);
  const barTotal = Math.max(savings ?? 0, pl.reserved);

  return (
    <div>
      <DbError message={dbError(pl.res, pl.spentRes, bal.res, bal.movRes ?? {})} />
      <PageHeader title="Planes" subtitle="Reparte lo que tienes ahorrado entre viajes, escapadas y otros planes" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Ahorro total" value={savings === null ? "—" : eur(savings)} icon={<PiggyBank />}
          hint={savings === null ? <Link href="/finanzas?vista=saldos&saldos=1" className="tap inline-block underline">Cuadra tus saldos</Link> : "Lo que tienes en la hucha"} />
        <Kpi label="En planes" value={eur(pl.reserved)} icon={<Luggage />}
          hint={pl.active.length === 0 ? "Ningún plan activo" : `${pl.active.length} ${pl.active.length === 1 ? "plan activo" : "planes activos"}`} />
        <Kpi label="Libre" value={free === null ? "—" : <span className={free < 0 ? "text-red-700" : ""}>{eur(free)}</span>} icon={<Wallet />}
          hint={free !== null && free < 0 ? "Has repartido más de lo que tienes" : "Sin asignar a ningún plan"} />
        <Kpi label="Próximo plan" value={next ? whenLabel(today, next.start_date!).replace(/^./, (c) => c.toUpperCase()) : "—"} icon={<CalendarDays />}
          hint={next ? `${next.name} · ${fmtDate(next.start_date!)}` : "Sin fecha todavía"} />
      </div>

      {savings !== null && savings > 0 && (
        <section className="card mt-6">
          <CardTitle title="Cómo está repartido tu ahorro" />
          <div className="flex h-3 overflow-hidden rounded-full bg-gray-100">
            {segments.map((p) => (
              <div key={p.id} className={`${PLAN_KINDS[p.kind].bar} border-r-2 border-white last:border-r-0`}
                style={{ width: `${(p.available / barTotal) * 100}%` }} title={`${p.name}: ${eur(p.available)}`} />
            ))}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-gray-600">
            {segments.map((p) => (
              <li key={p.id} className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${PLAN_KINDS[p.kind].bar}`} />{p.name}
                <span className="font-mono text-gray-900">{eur(p.available)}</span>
              </li>
            ))}
            <li className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-gray-300" />Libre
              <span className={`font-mono ${free! < 0 ? "text-red-700" : "text-gray-900"}`}>{eur(free)}</span>
            </li>
          </ul>
        </section>
      )}

      <div className="mt-6 grid gap-6 max-md:contents lg:grid-cols-3">
        <section className="flex flex-col gap-4 max-md:mt-6 lg:col-span-2">
          {pl.active.length === 0 ? (
            <div className="card"><Empty>Crea un plan (por ejemplo, «Praga en marzo») y aparta para él parte de tu ahorro</Empty></div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {pl.active.map((p) => <PlanCard key={p.id} plan={p} today={today} />)}
            </div>
          )}

          {pl.done.length > 0 && (
            <section className="card">
              <CardTitle title="Planes hechos" />
              <ul className="divide-y divide-gray-100">
                {pl.done.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
                    <span className="w-full min-w-0 truncate font-medium text-gray-600 sm:w-auto sm:flex-1">{p.name}</span>
                    <span className={`badge ${PLAN_KINDS[p.kind].badge}`}>{PLAN_KINDS[p.kind].label}</span>
                    <span className="font-mono text-xs text-gray-500">{p.spent > 0 ? `gastado ${eur(p.spent)}` : ""}</span>
                    <form action={togglePlanDone}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="done" value="0" />
                      <input type="hidden" name="back" value={BASE} />
                      <SubmitButton className="btn btn-sm">Reactivar</SubmitButton>
                    </form>
                    <DeleteButton table="plans" id={p.id} back={BASE} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>

        <div className="flex flex-col gap-6 max-md:contents">
          <Sheet key={editing?.id ?? "nuevo-plan"} trigger="fab" title={editing ? "Editar plan" : "Nuevo plan"}
            defaultOpen={!!editing || sp.nuevo === "1"} closeHref={editing || sp.nuevo ? BASE : undefined}>
            <form id={FORM_ID} action={savePlan} className="card flex scroll-mt-6 flex-col gap-3 max-md:border-0 max-md:p-0 max-md:shadow-none">
              <h2 className="h2 max-md:hidden">{editing ? "Editar plan" : "Nuevo plan"}</h2>
              {editing && <input type="hidden" name="id" value={editing.id} />}
              <input type="hidden" name="back" value={BASE} />
              <Field label="Nombre *">
                <input className="input" name="name" required defaultValue={editing?.name} placeholder="Praga, escapada a la sierra…" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Tipo">
                  <select className="input" name="kind" defaultValue={editing?.kind ?? "viaje"}>
                    {(Object.entries(PLAN_KINDS) as [PlanKind, { label: string }][]).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </Field>
                <Field label="Fecha">
                  <input className="input font-mono" type="date" name="start_date" defaultValue={editing?.start_date ?? ""} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Objetivo (€)">
                  <input className="input font-mono" name="target" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?"
                    defaultValue={editing?.target ?? ""} placeholder="Lo que costará" />
                </Field>
                <Field label="Apartado (€)">
                  <input className="input font-mono" name="allocated" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?"
                    defaultValue={editing ? editing.allocated : ""} placeholder="0,00" />
                </Field>
              </div>
              {free !== null && (
                <p className="text-xs text-gray-500">
                  Tienes <b className={`font-mono ${free < 0 ? "text-red-700" : "text-gray-900"}`}>{eur(free)}</b> de ahorro libre para repartir.
                </p>
              )}
              <Field label="Notas">
                <textarea className="input" name="notes" rows={2} defaultValue={editing?.notes ?? ""} placeholder="Con quién, vuelos, alojamiento…" />
              </Field>
              <div className="flex gap-2">
                <SubmitButton>{editing ? "Guardar cambios" : "Crear plan"}</SubmitButton>
                {editing && <Link href={BASE} className="btn max-md:hidden">Cancelar</Link>}
              </div>
            </form>
            {editing && (
              <div className="mt-3 flex justify-center md:hidden">
                <DeleteButton table="plans" id={editing.id} back={BASE} />
              </div>
            )}
          </Sheet>

          <section className="card text-xs text-gray-500 max-md:mt-6">
            <h2 className="mb-2 text-sm font-semibold text-gray-900">Cómo funciona</h2>
            <ul className="flex flex-col gap-1.5">
              <li>El <b className="text-gray-900">ahorro total</b> es el de Finanzas: lo que apuntas como ahorro menos lo que pagas con lo ahorrado.</li>
              <li>En cada plan <b className="text-gray-900">apartas</b> una parte. Lo que no está en ningún plan es tu ahorro <b className="text-gray-900">libre</b>.</li>
              <li>Cuando pagues algo del plan, apúntalo en Finanzas como gasto <b className="text-gray-900">pagado con lo ahorrado</b> y elige el plan: se descuenta de lo apartado.</li>
              <li>Al terminar, marca el plan como <b className="text-gray-900">hecho</b>: lo que sobre vuelve a lo libre.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function PlanCard({ plan: p, today }: { plan: PlanStatus; today: string }) {
  const k = PLAN_KINDS[p.kind];
  const missing = p.target !== null ? Math.max(0, p.target - p.allocated) : null;
  return (
    <article className="card flex flex-col gap-3">
      <div className="flex items-start gap-2">
        {/* En el móvil, tocar el nombre abre la edición. */}
        <Link href={`${BASE}?edit=${p.id}#${FORM_ID}`} scroll={false} className="min-w-0 flex-1">
          <h2 className="truncate font-semibold text-gray-900">{p.name}</h2>
          <p className="text-xs text-gray-500">
            {p.start_date ? <>{fmtDate(p.start_date)} · {whenLabel(today, p.start_date)}</> : "Sin fecha"}
          </p>
        </Link>
        <span className={`badge ${k.badge}`}>{k.label}</span>
      </div>

      <div>
        <p className="flex items-baseline gap-1.5">
          <span className="font-mono text-2xl font-semibold text-gray-900">{eur(p.available)}</span>
          <span className="text-xs text-gray-500">{p.spent > 0 ? "disponibles" : "apartados"}</span>
        </p>
        {p.target !== null && (
          <>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-100">
              <div className={`h-full rounded-full ${k.bar}`} style={{ width: `${p.progress}%` }} />
            </div>
            <p className="mt-1.5 flex justify-between text-xs text-gray-500">
              <span>{eur(p.allocated)} de {eur(p.target)}</span>
              <span className={missing === 0 ? "font-medium text-teal-700" : ""}>{missing === 0 ? "¡Conseguido!" : `faltan ${eur(missing)}`}</span>
            </p>
          </>
        )}
        {p.spent > 0 && (
          <p className="mt-1 text-xs text-gray-500">Gastado: <span className="font-mono text-gray-900">{eur(p.spent)}</span> de {eur(p.allocated)} apartados</p>
        )}
      </div>

      <form action={movePlanMoney} className="flex gap-2">
        <input type="hidden" name="id" value={p.id} />
        <input type="hidden" name="back" value={BASE} />
        <input className="input min-w-0 flex-1 font-mono" name="amount" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" required
          placeholder="0,00 €" aria-label={`Cantidad para ${p.name}`} />
        <SubmitButton name="op" value="add" className="btn btn-primary shrink-0">Apartar</SubmitButton>
        <SubmitButton name="op" value="remove" className="btn shrink-0">Quitar</SubmitButton>
      </form>

      {p.notes && <p className="whitespace-pre-wrap text-xs text-gray-600">{p.notes}</p>}

      <div className="flex items-center gap-2 border-t border-gray-100 pt-3">
        <form action={togglePlanDone}>
          <input type="hidden" name="id" value={p.id} />
          <input type="hidden" name="done" value="1" />
          <input type="hidden" name="back" value={BASE} />
          <SubmitButton className="btn btn-sm" confirmText={p.available > 0 ? `Lo que queda apartado (${eur(p.available)}) volverá a tu ahorro libre. ¿Marcar como hecho?` : undefined}>
            Marcar como hecho
          </SubmitButton>
        </form>
        <span className="ml-auto flex gap-2 max-md:hidden">
          <Link href={`${BASE}?edit=${p.id}#${FORM_ID}`} className="btn btn-sm">Editar</Link>
          <DeleteButton table="plans" id={p.id} back={BASE} />
        </span>
      </div>
    </article>
  );
}
