import Link from "next/link";
import { CalendarCheck, ChevronLeft, ChevronRight, Hourglass, Plane, TreePalm } from "lucide-react";
import { dbError } from "@/lib/db";
import { createClient } from "@/lib/supabase/server";
import { asUTC, fmtDate, fmtNum, todayISO } from "@/lib/format";
import { VACATION_KINDS, type Vacation, type VacationKind } from "@/lib/types";
import { DEFAULT_ALLOWANCE, dayMap, eachDay, isWeekend, naturalDays, workingDays, yearSummary } from "@/lib/vacations";
import { saveVacation, saveVacationAllowance } from "@/lib/actions";
import { CardTitle, DbError, Empty, Field, Kpi, PageHeader } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";
import { MonthPager, SectionTabs, Sheet } from "@/components/mobile";

const LETTERS = ["L", "M", "X", "J", "V", "S", "D"];
const FORM_ID = "vacacion-form";

type SP = Promise<{ year?: string; edit?: string; desde?: string; hasta?: string; nuevo?: string; vista?: string; mes?: string }>;

/** Apartados de Vacaciones en el móvil (en el ordenador se ve todo junto). */
const VISTAS = [
  { id: "calendario", label: "Calendario" },
  { id: "periodos", label: "Periodos y cupo" },
];

const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const daysBetween = (a: string, b: string) => Math.round((asUTC(b).getTime() - asUTC(a).getTime()) / 86_400_000);

const monthName = (ym: string) => {
  const t = new Intl.DateTimeFormat("es-ES", { month: "long", timeZone: "UTC" }).format(asUTC(`${ym}-01`));
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** "lun, 3 ago" o "lun, 3 ago → vie, 14 ago". */
const rangeLabel = (from: string, to: string) => (from === to ? fmtDate(from) : `${fmtDate(from)} → ${fmtDate(to)}`);

export default async function VacationsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const today = todayISO();
  const n = Number(sp.year);
  const year = Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : Number(today.slice(0, 4));
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const supabase = await createClient();

  const [vacRes, allowRes, nextRes, editRes] = await Promise.all([
    supabase.from("vacations").select("*").lte("start_date", to).gte("end_date", from).order("start_date"),
    supabase.from("vacation_allowance").select("days").eq("year", year).maybeSingle(),
    supabase.from("vacations").select("*").eq("kind", "vacaciones").gte("end_date", today).order("start_date").limit(1),
    sp.edit ? supabase.from("vacations").select("*").eq("id", sp.edit).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const vacations = (vacRes.data ?? []) as Vacation[];
  const editing = editRes.data as Vacation | null;
  const next = ((nextRes.data ?? []) as Vacation[])[0];
  const savedAllowance = allowRes.data ? Number((allowRes.data as { days: number }).days) : null;
  const allowance = savedAllowance ?? DEFAULT_ALLOWANCE;

  const sum = yearSummary(vacations, year, today);
  const left = allowance - sum.used;
  const byDay = dayMap(vacations, from, to);

  // Selección de rango con dos toques en el calendario: ?desde= y luego ?hasta=.
  const desde = !editing && isDate(sp.desde) ? sp.desde : null;
  const hasta = desde && isDate(sp.hasta) && sp.hasta >= desde ? sp.hasta : null;
  const pending = desde && !hasta ? desde : null;
  const selEnd = hasta ?? desde;
  const base = `/vacaciones?year=${year}`;
  const vista = VISTAS.some((v) => v.id === sp.vista) ? sp.vista! : "calendario";

  // Mes que se ve en el móvil: el pedido, el de la selección, el del periodo que editas o el de hoy.
  const currentMonth = today.startsWith(`${year}-`) ? Number(today.slice(5, 7)) - 1 : null;
  const mes = Number(sp.mes);
  const focus = [desde, editing?.start_date].find((d) => d?.startsWith(`${year}-`));
  const month = Number.isInteger(mes) && mes >= 1 && mes <= 12 ? mes - 1 : focus ? Number(focus.slice(5, 7)) - 1 : currentMonth ?? 0;
  const keep = pending ? `&desde=${pending}` : "";

  const dayHref = (d: string) => {
    if (pending && d >= pending) return `${base}&desde=${pending}&hasta=${d}#${FORM_ID}`;
    const v = byDay.get(d);
    if (!pending && v) return `${base}&edit=${v.id}#${FORM_ID}`;
    return `${base}&desde=${d}`;
  };

  // Formulario: si estás editando, sus fechas; si no, lo seleccionado en el calendario.
  const formStart = editing?.start_date ?? desde ?? "";
  const formEnd = editing?.end_date ?? selEnd ?? "";
  const preview: Vacation | null = formStart && formEnd
    ? { id: "", title: "", kind: editing?.kind ?? "vacaciones", start_date: formStart, end_date: formEnd, notes: null }
    : null;

  // Próximas vacaciones
  let nextValue = "—";
  let nextHint: React.ReactNode = "Nada planificado todavía";
  if (next) {
    const diff = daysBetween(today, next.start_date);
    nextValue = diff <= 0 ? "Ahora" : diff === 1 ? "Mañana" : `${diff} días`;
    nextHint = `${next.title} · ${rangeLabel(next.start_date, next.end_date)}`;
  }

  return (
    <div>
      <DbError message={dbError(vacRes, allowRes, nextRes, editRes)} />
      <PageHeader title="Vacaciones" subtitle="Tus días libres del año: vacaciones, festivos y asuntos propios">
        <Link href={`/vacaciones?year=${year - 1}`} className="btn" aria-label="Año anterior"><ChevronLeft className="h-4 w-4" /></Link>
        <span className="min-w-16 text-center font-mono font-medium">{year}</span>
        <Link href={`/vacaciones?year=${year + 1}`} className="btn" aria-label="Año siguiente"><ChevronRight className="h-4 w-4" /></Link>
        <Link href="/vacaciones" className="btn">Este año</Link>
      </PageHeader>

      <SectionTabs id="vacaciones" tabs={VISTAS} initial={vista}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Días de vacaciones" value={fmtNum(allowance, 1)} icon={<TreePalm />}
          hint={savedAllowance === null ? "Por defecto: cámbialo abajo" : `Laborables en ${year}`} />
        <Kpi label="Usados" value={fmtNum(sum.used, 1)} icon={<CalendarCheck />}
          hint={`${fmtNum(sum.taken)} disfrutados · ${fmtNum(sum.planned)} planificados`} />
        <Kpi label="Quedan" value={fmtNum(left, 1)} icon={<Hourglass />}
          hint={left < 0 ? "Te has pasado del cupo" : left === 0 ? "Todo planificado" : "Por planificar"} />
        <Kpi label="Próximas vacaciones" value={nextValue} icon={<Plane />} hint={nextHint} />
      </div>

      <section data-panel="calendario" className="card max-md:[&_h2]:sr-only">
        <CardTitle title={`Calendario ${year}`}>
          <div className="ml-auto flex flex-wrap items-center justify-end max-md:ml-0 max-md:justify-start gap-x-3 gap-y-1 text-2xs text-gray-500">
            {(Object.entries(VACATION_KINDS) as [VacationKind, (typeof VACATION_KINDS)[VacationKind]][]).map(([k, v]) => (
              <span key={k} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${v.dot}`} />{v.label}</span>
            ))}
          </div>
        </CardTitle>
        <p className="mb-4 text-xs text-gray-500">
          {pending ? (
            <>Inicio: <b className="text-gray-900">{fmtDate(pending)}</b>. Ahora pulsa el último día. <Link href={base} scroll={false} className="underline">Cancelar</Link></>
          ) : (
            <>Pulsa el primer día y luego el último para añadir un periodo. Pulsa un día marcado para editarlo.</>
          )}
        </p>
        <MonthPager
          key={year}
          initial={month}
          current={currentMonth}
          todayHref={`/vacaciones?mes=${Number(today.slice(5, 7))}${keep}`}
          prevHref={`/vacaciones?year=${year - 1}&mes=12${keep}`}
          nextHref={`/vacaciones?year=${year + 1}&mes=1${keep}`}
          months={Array.from({ length: 12 }, (_, i) => {
            const ym = `${year}-${String(i + 1).padStart(2, "0")}`;
            const offset = (asUTC(`${ym}-01`).getUTCDay() + 6) % 7;
            const days = eachDay(`${ym}-01`, `${ym}-${new Date(Date.UTC(year, i + 1, 0)).getUTCDate()}`);
            const free = days.filter((d) => byDay.get(d)?.kind === "vacaciones" && !isWeekend(d)).length;
            return { title: `${monthName(ym)} ${year}`, note: free > 0 ? `${free} ${free === 1 ? "día" : "días"} de vacaciones` : undefined, content: (
              <>
                <div className="mb-1.5 flex max-md:hidden items-baseline justify-between">
                  <h3 className="text-xs font-semibold text-gray-900">{monthName(ym)}</h3>
                  {free > 0 && <span className="font-mono text-3xs text-teal-700">{free} d</span>}
                </div>
                <div className="grid grid-cols-7 gap-0.5 text-center text-3xs text-gray-400 max-md:gap-1">
                  {LETTERS.map((l) => <span key={l}>{l}</span>)}
                  {Array.from({ length: offset }, (_, j) => <span key={`x${j}`} />)}
                  {days.map((d) => {
                    const v = byDay.get(d);
                    const selected = !!desde && !!selEnd && d >= desde && d <= selEnd;
                    const cls = selected
                      ? "bg-gray-900 text-white"
                      : v
                        ? VACATION_KINDS[v.kind].cell
                        : isWeekend(d)
                          ? "text-gray-400 hover:bg-gray-100"
                          : "text-gray-700 hover:bg-gray-100";
                    const href = dayHref(d);
                    const label = `${fmtDate(d, { weekday: "long", day: "numeric", month: "long" })}${v ? `: ${v.title} (${VACATION_KINDS[v.kind].label})` : ""}`;
                    return (
                      <Link
                        key={d}
                        href={href}
                        scroll={href.includes("#")}
                        prefetch={false}
                        title={label}
                        aria-label={label}
                        aria-current={d === today ? "date" : undefined}
                        className={`flex aspect-square items-center justify-center rounded font-mono text-3xs max-md:rounded-lg max-md:text-sm sm:text-2xs ${cls} ${
                          d === today && !selected ? "font-semibold ring-1 ring-inset ring-gray-900" : ""
                        }`}
                      >
                        {Number(d.slice(8))}
                      </Link>
                    );
                  })}
                </div>
              </>
            ) };
          })}
        />
      </section>

      <div className="grid gap-6 max-md:contents lg:grid-cols-3">
        <section data-panel="periodos" className="card h-fit lg:col-span-2">
          <CardTitle title={`Periodos de ${year}`} />
          {vacations.length === 0 ? (
            <Empty>No hay días libres apuntados en {year}</Empty>
          ) : (
            <ul className="divide-y divide-gray-100">
              {vacations.map((v) => {
                const k = VACATION_KINDS[v.kind];
                const wd = workingDays(v, vacations);
                const nat = naturalDays(v);
                return (
                  <li key={v.id} className={`flex flex-col gap-1 py-3 ${v.end_date < today ? "text-gray-500" : ""}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      {/* En el móvil, tocar el periodo lo abre para editarlo; en el ordenador están los botones. */}
                      <Link href={`${base}&edit=${v.id}&vista=periodos`} scroll={false} className="tap min-w-0 flex-1 font-medium md:pointer-events-none">{v.title}</Link>
                      <span className={`badge ${k.badge}`}>{k.label}</span>
                      <span className="flex gap-2 max-md:hidden">
                        <Link href={`${base}&edit=${v.id}#${FORM_ID}`} className="btn btn-sm">Editar</Link>
                        <DeleteButton table="vacations" id={v.id} back={base} />
                      </span>
                    </div>
                    <p className="text-xs text-gray-500">
                      {rangeLabel(v.start_date, v.end_date)} · {nat} {nat === 1 ? "día" : "días"}
                      {v.kind !== "festivo" && <> · <span className="font-mono">{wd}</span> {wd === 1 ? "laborable" : "laborables"}</>}
                    </p>
                    {v.notes && <p className="whitespace-pre-wrap text-xs text-gray-600">{v.notes}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          {(sum.personal > 0 || sum.holidays > 0) && (
            <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
              {sum.personal > 0 && <>Asuntos propios: <b className="font-mono text-gray-900">{sum.personal}</b> {sum.personal === 1 ? "día" : "días"}. </>}
              {sum.holidays > 0 && <>Festivos en día laborable: <b className="font-mono text-gray-900">{sum.holidays}</b>.</>}
            </p>
          )}
        </section>

        <div className="flex flex-col gap-6 max-md:contents">
          <Sheet key={editing?.id ?? `${formStart}_${formEnd}`} trigger="fab" title={editing ? "Editar periodo" : "Nuevo periodo"}
            defaultOpen={!!editing || !!hasta || sp.nuevo === "1"} closeHref={editing || desde || sp.nuevo ? `${base}&vista=${vista}` : undefined}>
          <form id={FORM_ID} action={saveVacation} className="card flex scroll-mt-6 flex-col gap-3 max-md:border-0 max-md:p-0 max-md:shadow-none">
            <h2 className="h2 max-md:hidden">{editing ? "Editar periodo" : "Nuevo periodo"}</h2>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <input type="hidden" name="back" value={`${base}&vista=${vista}`} />
            <Field label="Título">
              <input className="input" name="title" defaultValue={editing?.title} placeholder="Verano, Navidad, Feria…" />
            </Field>
            <Field label="Tipo">
              <select className="input" name="kind" defaultValue={editing?.kind ?? "vacaciones"}>
                {(Object.entries(VACATION_KINDS) as [VacationKind, { label: string }][]).map(([key, v]) => (
                  <option key={key} value={key}>{v.label}</option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Desde *">
                <input className="input" type="date" name="start_date" required defaultValue={formStart} />
              </Field>
              <Field label="Hasta">
                <input className="input" type="date" name="end_date" defaultValue={formEnd} />
              </Field>
            </div>
            {preview && (
              <p className="text-xs text-gray-500">
                {naturalDays(preview)} días naturales · <b className="font-mono text-gray-900">{workingDays(preview, vacations)}</b> laborables
              </p>
            )}
            <Field label="Notas">
              <textarea className="input" name="notes" rows={2} defaultValue={editing?.notes ?? ""} placeholder="Viaje, quién cubre, aprobado…" />
            </Field>
            <div className="flex gap-2">
              <SubmitButton>{editing ? "Guardar cambios" : "Añadir"}</SubmitButton>
              {(editing || desde) && <Link href={base} className="btn max-md:hidden">Cancelar</Link>}
            </div>
          </form>
          {editing && (
            <div className="mt-3 flex justify-center md:hidden">
              <DeleteButton table="vacations" id={editing.id} back={`${base}&vista=${vista}`} />
            </div>
          )}
          </Sheet>

          <form data-panel="periodos" action={saveVacationAllowance} className="card flex flex-col gap-3">
            <h2 className="h2">Días de vacaciones en {year}</h2>
            <input type="hidden" name="year" value={year} />
            <input type="hidden" name="back" value={`${base}&vista=periodos`} />
            <p className="text-xs text-gray-500">Días laborables que te da tu empresa este año (lo habitual son 22).</p>
            <div className="flex gap-2">
              <input className="input" type="number" name="days" min={0} max={365} step={0.5} required defaultValue={allowance} aria-label="Días de vacaciones" />
              <SubmitButton className="btn shrink-0">Guardar</SubmitButton>
            </div>
          </form>
        </div>
      </div>
      </SectionTabs>
    </div>
  );
}
