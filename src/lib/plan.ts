// Plan de entrenamiento: la rutina tipo (training_plan) y los cambios de un día concreto (training_sessions).

import type { PlanDay, PlanSession, PlanSport } from "./types";
import { weekdayOf } from "./format";

export interface DayPlan { sport: PlanSport; title: string; details: string | null; note: string | null }

/** Lo que toca en una fecha: la rutina de ese día de la semana con los cambios de esa fecha encima. */
export function planFor(date: string, plan: PlanDay[], sessions: PlanSession[]): DayPlan | null {
  const base = plan.find((p) => p.weekday === weekdayOf(date));
  const own = sessions.find((s) => s.date === date);
  const title = own?.title ?? base?.title;
  if (!title) return null;
  return {
    sport: own?.sport ?? base?.sport ?? "otro",
    title,
    // Si ese día pasa a ser de descanso, no se arrastran los ejercicios de la rutina.
    details: own?.details ?? (own?.sport === "descanso" ? null : base?.details ?? null),
    note: own?.note ?? null,
  };
}

/** Cada línea es un ejercicio: "Press banca · 4×6–8 · 60 kg · descanso 2 min" → nombre + el resto. */
export function planLines(details: string | null): { name: string; info: string[] }[] {
  return (details ?? "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, ...info] = l.split(" · ").map((x) => x.trim()).filter(Boolean);
    return { name, info };
  });
}

/** Resumen en una línea: nombre y series de cada ejercicio. */
export const planSummary = (details: string | null) =>
  planLines(details).map((l) => [l.name, l.info[0]].filter(Boolean).join(" ")).join(", ");
