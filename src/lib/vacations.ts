// Cálculos del calendario de vacaciones (lógica pura, sin Supabase).
import { addDays, weekdayOf } from "./format";
import { VACATION_KINDS, type Vacation } from "./types";

/** Cupo por defecto si no has guardado uno para el año: 22 días laborables (30 naturales). */
export const DEFAULT_ALLOWANCE = 22;

/** Días (YYYY-MM-DD) de `from` a `to`, ambos incluidos. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 3700; d = addDays(d, 1)) out.push(d);
  return out;
}

export const isWeekend = (iso: string) => weekdayOf(iso) >= 5;

/** Día → periodo que lo ocupa (si dos coinciden, gana el de menor `order`: festivo > vacaciones > asuntos > otro). */
export function dayMap(vacations: Vacation[], from: string, to: string): Map<string, Vacation> {
  const map = new Map<string, Vacation>();
  for (const v of vacations) {
    const start = v.start_date > from ? v.start_date : from;
    const end = v.end_date < to ? v.end_date : to;
    for (const d of eachDay(start, end)) {
      const prev = map.get(d);
      if (!prev || VACATION_KINDS[v.kind].order < VACATION_KINDS[prev.kind].order) map.set(d, v);
    }
  }
  return map;
}

/** Festivos que caen entre `from` y `to`. */
function holidaySet(vacations: Vacation[], from: string, to: string) {
  const set = new Set<string>();
  for (const v of vacations) {
    if (v.kind !== "festivo") continue;
    for (const d of eachDay(v.start_date > from ? v.start_date : from, v.end_date < to ? v.end_date : to)) set.add(d);
  }
  return set;
}

/**
 * Días laborables (lunes a viernes, sin festivos) de un periodo, limitados a [from, to].
 * Es lo que "gasta" del cupo un periodo de vacaciones.
 */
export function workingDays(v: Vacation, all: Vacation[], from = v.start_date, to = v.end_date): number {
  const start = v.start_date > from ? v.start_date : from;
  const end = v.end_date < to ? v.end_date : to;
  if (start > end) return 0;
  const holidays = v.kind === "festivo" ? new Set<string>() : holidaySet(all, start, end);
  return eachDay(start, end).filter((d) => !isWeekend(d) && !holidays.has(d)).length;
}

/** Resumen del año: días de vacaciones disfrutados y planificados, asuntos propios y festivos laborables. */
export function yearSummary(vacations: Vacation[], year: number, today: string) {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  let taken = 0;
  let planned = 0;
  let personal = 0;
  let holidays = 0;
  for (const v of vacations) {
    if (v.kind === "vacaciones") {
      // Lo anterior a hoy ya está disfrutado; de hoy en adelante, planificado.
      taken += workingDays(v, vacations, from, today < to ? addDays(today, -1) : to);
      planned += workingDays(v, vacations, today > from ? today : from, to);
    } else if (v.kind === "asuntos") {
      personal += workingDays(v, vacations, from, to);
    } else if (v.kind === "festivo") {
      holidays += workingDays(v, vacations, from, to);
    }
  }
  return { taken, planned, used: taken + planned, personal, holidays };
}

/** Número de días naturales de un periodo. */
export const naturalDays = (v: Pick<Vacation, "start_date" | "end_date">) => eachDay(v.start_date, v.end_date).length;
