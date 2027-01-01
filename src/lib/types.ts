export type Priority = "baja" | "media" | "alta";

export const REMINDER_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Predeterminado de Google" },
  { value: "-1", label: "Sin aviso" },
  { value: "0", label: "A la hora del evento" },
  { value: "5", label: "5 minutos antes" },
  { value: "10", label: "10 minutos antes" },
  { value: "15", label: "15 minutos antes" },
  { value: "30", label: "30 minutos antes" },
  { value: "60", label: "1 hora antes" },
  { value: "120", label: "2 horas antes" },
  { value: "1440", label: "1 día antes" },
  { value: "2880", label: "2 días antes" },
  { value: "10080", label: "1 semana antes" },
];

export interface Task {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: Priority;
  status: "pendiente" | "en_curso" | "hecha";
  completed_at: string | null;
  /** "HH:MM:SS" o null. Con fecha y hora, la tarea se copia a Google Calendar con aviso. */
  due_time: string | null;
  reminder_minutes: number | null;
  google_event_id: string | null;
  /** "compra" = recordatorio de hacer la compra (lleva la lista del súper). */
  kind: "tarea" | "compra";
}

/** Presupuesto de gasto de una categoría por periodo de nómina. */
export interface Budget {
  id: string;
  category: string;
  amount: number;
}

export interface Transaction {
  id: string;
  kind: "gasto" | "ingreso" | "ahorro" | "inversion";
  amount: number;
  category: string;
  description: string | null;
  date: string;
  payment_method: string | null;
  recurring_id?: string | null;
  /** Gasto pagado con lo ahorrado: cuenta como gasto pero sale del ahorro, no de la cuenta. */
  from_savings?: boolean;
  /** Plan (viaje, escapada…) contra el que va un gasto pagado con lo ahorrado. */
  plan_id?: string | null;
}

/** Gasto fijo mensual (alquiler, gimnasio…). */
export interface RecurringTransaction {
  id: string;
  kind: Transaction["kind"];
  amount: number;
  category: string;
  description: string;
  payment_method: string | null;
  day_of_month: number;
  start_month: string; // YYYY-MM-01
  last_month: string | null; // último mes generado (YYYY-MM-01)
}

export interface ShoppingItem {
  id: string;
  name: string;
  estimated_price: number | null;
  priority: Priority;
  url: string | null;
  notes: string | null;
  status: "pendiente" | "comprado" | "descartado";
  purchased_at: string | null;
  /** "deseos" = lista de deseos (con precio); "super" = lista rápida del súper. */
  list: "deseos" | "super";
}

export const PRIORITIES: Record<Priority, { label: string; color: string; order: number }> = {
  alta: { label: "Alta", color: "bg-red-50 text-red-700 border-red-200", order: 0 },
  media: { label: "Media", color: "bg-indigo-50 text-indigo-700 border-indigo-200", order: 1 },
  baja: { label: "Baja", color: "bg-gray-100 text-gray-700 border-gray-200", order: 2 },
};

/** Categorías fijas de cada tipo de movimiento (en los formularios salen en un desplegable). */
export const EXPENSE_CATEGORIES = [
  "Vivienda", "Facturas", "Supermercado", "Bares y restaurantes", "Desayunos y comida para llevar", "Transporte", "Deporte", "Salud",
  "Cuidado personal", "Ropa", "Ocio", "Viajes", "Tecnología", "Suscripciones", "Regalos", "Formación", "Compras", "Otros",
];
export const INCOME_CATEGORIES = ["Nómina", "Fight Connect", "Devoluciones", "Regalos", "Ventas", "Intereses", "Otros"];
export const SAVINGS_CATEGORIES = ["Ahorro común", "Ahorro personal", "Fondo de emergencia"];
export const INVESTMENT_CATEGORIES = ["Inversión", "ETF / fondos", "Acciones", "Plan de pensiones", "Cripto"];
export const CATEGORIES: Record<"gasto" | "ingreso" | "ahorro" | "inversion", string[]> = {
  gasto: EXPENSE_CATEGORIES,
  ingreso: INCOME_CATEGORIES,
  ahorro: SAVINGS_CATEGORIES,
  inversion: INVESTMENT_CATEGORIES,
};

/** Busca una categoría de la lista sin mirar mayúsculas ni tildes ("nomina" → "Nómina"). */
export function matchCategory(kind: keyof typeof CATEGORIES, value: string | null | undefined): string | null {
  if (!value) return null;
  const key = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  return CATEGORIES[kind].find((c) => key(c) === key(value)) ?? null;
}

/** Formas de pago. Pluxee es la tarjeta comedor: se paga con dinero que ya viene descontado de la nómina. */
export const PLUXEE = "Pluxee";
export const PAYMENT_METHODS = ["Tarjeta", "Efectivo", "Bizum", "Transferencia", "Domiciliación", PLUXEE];
export const isPluxee = (m: string | null | undefined) => !!m && m.trim().toLowerCase() === "pluxee";

/**
 * ¿Este gasto sale de la cuenta? No, si se pagó con lo ahorrado (sale del ahorro) o con Pluxee
 * (el dinero de la tarjeta comedor ya se quitó de la nómina y nunca llegó a la cuenta).
 */
export const paidFromAccount = (t: { kind: string; from_savings?: boolean | null; payment_method?: string | null }) =>
  t.kind === "gasto" && !t.from_savings && !isPluxee(t.payment_method);

/** Tipos de movimiento, en el orden en que se muestran. */
export const KIND_LIST = ["gasto", "ingreso", "ahorro", "inversion"] as const;
export const isKind = (s: string | null | undefined): s is Transaction["kind"] =>
  !!s && (KIND_LIST as readonly string[]).includes(s);

/** Saldos de partida (cuadre): lo que había al empezar el día `as_of`. */
export interface FinanceBalances {
  as_of: string;
  cash: number;
  savings: number;
  investment: number;
}

export const KINDS = {
  gasto: { label: "Gasto", plural: "Gastos", sign: "−", color: "text-red-700" },
  ingreso: { label: "Ingreso", plural: "Ingresos", sign: "+", color: "text-emerald-700" },
  ahorro: { label: "Ahorro", plural: "Ahorro", sign: "→", color: "text-sky-700" },
  inversion: { label: "Inversión", plural: "Inversión", sign: "↗", color: "text-violet-600" },
} as const;

// ---------- Planes (ahorro para viajes, escapadas…) ----------

export type PlanKind = "viaje" | "escapada" | "otro";

/** Un plan con dinero apartado del ahorro. `allocated` es lo apartado; `target`, lo que quieres juntar. */
export interface Plan {
  id: string;
  name: string;
  kind: PlanKind;
  target: number | null;
  allocated: number;
  start_date: string | null;
  notes: string | null;
  done: boolean;
}

export const PLAN_KINDS: Record<PlanKind, { label: string; badge: string; bar: string }> = {
  viaje: { label: "Viaje", badge: "bg-sky-50 text-sky-700 border-sky-200", bar: "bg-sky-500" },
  escapada: { label: "Escapada", badge: "bg-teal-50 text-teal-700 border-teal-200", bar: "bg-teal-500" },
  otro: { label: "Otro", badge: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-400" },
};

export const isPlanKind = (s: string | null | undefined): s is PlanKind => !!s && s in PLAN_KINDS;

// ---------- Vacaciones ----------

export type VacationKind = "vacaciones" | "asuntos" | "festivo" | "otro";

/** Periodo de días libres, de start_date a end_date (ambos incluidos, "YYYY-MM-DD"). */
export interface Vacation {
  id: string;
  title: string;
  kind: VacationKind;
  start_date: string;
  end_date: string;
  notes: string | null;
}

/** `cell` pinta el día en el calendario; `badge` es la insignia de la lista. `order` decide qué se ve si dos periodos coinciden. */
export const VACATION_KINDS: Record<VacationKind, { label: string; badge: string; cell: string; dot: string; order: number }> = {
  festivo: { label: "Festivo", badge: "bg-rose-50 text-rose-700 border-rose-200", cell: "bg-rose-100 text-rose-800", dot: "bg-rose-400", order: 0 },
  vacaciones: { label: "Vacaciones", badge: "bg-teal-50 text-teal-700 border-teal-200", cell: "bg-teal-100 text-teal-800", dot: "bg-teal-500", order: 1 },
  asuntos: { label: "Asuntos propios", badge: "bg-indigo-50 text-indigo-700 border-indigo-200", cell: "bg-indigo-100 text-indigo-800", dot: "bg-indigo-400", order: 2 },
  otro: { label: "Otro", badge: "bg-amber-50 text-amber-700 border-amber-200", cell: "bg-amber-100 text-amber-800", dot: "bg-amber-400", order: 3 },
};

export const isVacationKind = (s: string | null | undefined): s is VacationKind => !!s && s in VACATION_KINDS;

// ---------- Entrenamientos ----------

export type Sport = "bici" | "carrera" | "gimnasio" | "natacion" | "otro";

export type PlanSport = Sport | "descanso";

export interface PlanDay {
  id: string;
  weekday: number;
  sport: PlanSport;
  title: string;
  details: string | null;
}

/** Cambios de una fecha sobre la rutina tipo; null = lo que diga la rutina. */
export interface PlanSession {
  date: string;
  sport: PlanSport | null;
  title: string | null;
  details: string | null;
  note: string | null;
}
