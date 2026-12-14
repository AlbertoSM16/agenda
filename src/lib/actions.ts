"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { createClient } from "./supabase/server";
import { todayISO } from "./format";
import { deleteGoogleEvent, googleSession, revokeToken, taskHasSlot, upsertGoogleTask } from "./google";
import { isKind, isPlanKind, isVacationKind, matchCategory, VACATION_KINDS, type Task, type Transaction } from "./types";
import { back, num, required, str, withParam } from "./form";

const TABLES = ["tasks", "transactions", "recurring_transactions", "shopping_items", "workouts", "exercises", "vacations", "budgets", "plans"] as const;
type Table = (typeof TABLES)[number];

async function save(table: Table, fd: FormData, data: Record<string, unknown>, fallback: string) {
  const supabase = await createClient();
  const id = str(fd, "id");
  const { error } = id
    ? await supabase.from(table).update(data).eq("id", id)
    : await supabase.from(table).insert(data);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, fallback));
}

// ---------- Auth ----------

export async function login(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: str(fd, "email") ?? "",
    password: (fd.get("password") as string) ?? "",
  });
  if (error) redirect("/login?error=1");
  revalidatePath("/", "layout");
  redirect("/");
}

/**
 * Cambia la contraseña del usuario. Comprueba antes la actual (entrando con ella) y que la nueva
 * se haya escrito igual dos veces. El resultado va en ?clave=… para que la página lo muestre.
 */
export async function changePassword(fd: FormData) {
  const current = (fd.get("current") as string) ?? "";
  const next = (fd.get("password") as string) ?? "";
  const repeat = (fd.get("repeat") as string) ?? "";
  let result = "ok";
  if (next.length < 8) result = "corta";
  else if (next !== repeat) result = "distinta";
  else if (next === current) result = "igual";
  else {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    const email = data.user?.email;
    if (!email) redirect("/login");
    const check = await supabase.auth.signInWithPassword({ email, password: current });
    if (check.error) result = "actual";
    else {
      const { error } = await supabase.auth.updateUser({ password: next });
      if (error) result = error.code === "weak_password" ? "debil" : error.code === "same_password" ? "igual" : "error";
    }
  }
  redirect(`/cuenta?clave=${result}`);
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ---------- Google Calendar ----------

export async function disconnectGoogle() {
  const supabase = await createClient();
  const { data } = await supabase.from("google_accounts").select("refresh_token").maybeSingle();
  if (data) await revokeToken(data.refresh_token);
  await supabase.from("google_accounts").delete().not("user_id", "is", null);
  await supabase.from("tasks").update({ google_event_id: null }).not("google_event_id", "is", null);
  revalidatePath("/", "layout");
  redirect("/tareas?gcal=desconectado");
}

// ---------- Tareas ----------

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Minutos de aviso del formulario: null = predeterminado de Google, -1 = sin aviso. */
function reminderFrom(fd: FormData) {
  const r = str(fd, "reminder_minutes");
  return r === null ? null : Math.max(-1, Math.trunc(Number(r)) || 0);
}

/**
 * Lleva las tareas a Google Calendar: si tienen fecha y hora y no están hechas, crea o actualiza
 * su evento con aviso; si no, borra el que tuvieran. "Hacer la compra" (kind = compra) no va a Google:
 * va al iPhone con el Atajo (ver /api/compras/lista). Nunca lanza: devuelve el resultado.
 */
async function syncTasksToGoogle(supabase: Supabase, tasks: Task[]): Promise<"off" | "ok" | "error"> {
  try {
    const g = await googleSession(supabase);
    if (!g) return "off";
    for (const t of tasks) {
      if (t.status !== "hecha" && taskHasSlot(t) && t.kind !== "compra") {
        const googleId = await upsertGoogleTask(g, t);
        if (googleId !== t.google_event_id) await supabase.from("tasks").update({ google_event_id: googleId }).eq("id", t.id);
      } else if (t.google_event_id) {
        await deleteGoogleEvent(g, t.google_event_id);
        await supabase.from("tasks").update({ google_event_id: null }).eq("id", t.id);
      }
    }
    return "ok";
  } catch (err) {
    console.error("Google Calendar (tareas):", err);
    return "error";
  }
}

/** Sube a Google Calendar las tareas pendientes de hoy en adelante que tienen fecha y hora. */
export async function syncAllTasks() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").select("*").neq("status", "hecha").gte("due_date", todayISO()).not("due_time", "is", null);
  if (error) throw new Error(error.message);
  const result = await syncTasksToGoogle(supabase, (data ?? []) as Task[]);
  revalidatePath("/", "layout");
  redirect(`/tareas?gcal=${result === "ok" ? "sincronizado" : "error_sync"}`);
}

export async function saveTask(fd: FormData) {
  const supabase = await createClient();
  const id = str(fd, "id");
  const status = str(fd, "status") ?? "pendiente";
  const kind = str(fd, "kind") === "compra" ? "compra" : "tarea";
  const data = {
    title: required(str(fd, "title") ?? (kind === "compra" ? "Hacer la compra" : null), "título"),
    description: str(fd, "description"),
    due_date: str(fd, "due_date"),
    due_time: str(fd, "due_time"),
    reminder_minutes: reminderFrom(fd),
    priority: str(fd, "priority") ?? "media",
    status,
    kind,
    completed_at: status === "hecha" ? new Date().toISOString() : null,
  };
  const { data: saved, error } = id
    ? await supabase.from("tasks").update(data).eq("id", id).select().single()
    : await supabase.from("tasks").insert(data).select().single();
  if (error) throw new Error(error.message);

  const gcal = await syncTasksToGoogle(supabase, [saved as Task]);
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/tareas"), gcal === "error" ? "gcal=error_sync" : null));
}

export async function toggleTask(fd: FormData) {
  const supabase = await createClient();
  const done = str(fd, "done") === "1";
  const { data: saved, error } = await supabase
    .from("tasks")
    .update({ status: done ? "hecha" : "pendiente", completed_at: done ? new Date().toISOString() : null })
    .eq("id", required(str(fd, "id"), "id"))
    .select()
    .single();
  if (error) throw new Error(error.message);
  const gcal = await syncTasksToGoogle(supabase, [saved as Task]);
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/tareas"), gcal === "error" ? "gcal=error_sync" : null));
}

// ---------- Finanzas ----------

function kindOf(fd: FormData) {
  const k = str(fd, "kind");
  return isKind(k) ? k : "gasto";
}

/** Categoría del desplegable del tipo elegido (category_gasto…). Las antiguas que ya no están en la lista se respetan al editar. */
function categoryOf(fd: FormData, kind: Transaction["kind"]) {
  const raw = str(fd, `category_${kind}`) ?? str(fd, "category");
  return matchCategory(kind, raw) ?? raw ?? "Otros";
}

export async function saveTransaction(fd: FormData) {
  const amount = required(num(fd, "amount"), "importe");
  if (amount <= 0) throw new Error("El importe debe ser mayor que 0");
  const kind = kindOf(fd);
  const fromSavings = kind === "gasto" && fd.get("from_savings") === "on";
  await save("transactions", fd, {
    kind,
    amount,
    from_savings: fromSavings,
    // Solo un gasto pagado con lo ahorrado puede ir contra un plan.
    plan_id: fromSavings ? str(fd, "plan_id") : null,
    category: categoryOf(fd, kind),
    description: str(fd, "description"),
    date: str(fd, "date") ?? todayISO(),
    payment_method: str(fd, "payment_method"),
  }, "/finanzas");
}

export async function saveRecurring(fd: FormData) {
  const amount = required(num(fd, "amount"), "importe");
  if (amount <= 0) throw new Error("El importe debe ser mayor que 0");
  const day = Math.trunc(num(fd, "day_of_month") ?? 1);
  const start = str(fd, "start_month");
  const kind = kindOf(fd);
  await save("recurring_transactions", fd, {
    kind,
    amount,
    description: required(str(fd, "description"), "concepto"),
    category: categoryOf(fd, kind),
    payment_method: str(fd, "payment_method"),
    day_of_month: Math.min(31, Math.max(1, day)),
    ...(start && /^\d{4}-\d{2}$/.test(start) ? { start_month: `${start}-01` } : {}),
  }, "/finanzas");
}

/** Fija (o corrige) los saldos de partida: cuenta, ahorro e inversión al empezar el día `as_of`. */
export async function saveBalances(fd: FormData) {
  const asOf = str(fd, "as_of");
  const supabase = await createClient();
  const { error } = await supabase.from("finance_balances").upsert({
    as_of: asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : todayISO(),
    cash: num(fd, "cash") ?? 0,
    savings: num(fd, "savings") ?? 0,
    investment: num(fd, "investment") ?? 0,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/finanzas"));
}

// ---------- Planes ----------

/** Crea o edita un plan (viaje, escapada…) con lo que tiene apartado del ahorro. */
export async function savePlan(fd: FormData) {
  const kindRaw = str(fd, "kind");
  const target = num(fd, "target");
  const allocated = num(fd, "allocated") ?? 0;
  if (allocated < 0) throw new Error("Lo apartado no puede ser negativo");
  const date = str(fd, "start_date");
  await save("plans", fd, {
    name: required(str(fd, "name"), "nombre"),
    kind: isPlanKind(kindRaw) ? kindRaw : "viaje",
    target: target && target > 0 ? target : null,
    allocated: Math.round(allocated * 100) / 100,
    start_date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    notes: str(fd, "notes"),
  }, "/planes");
}

/** Aparta más dinero del ahorro para un plan ("add") o lo devuelve al ahorro libre ("remove"). */
export async function movePlanMoney(fd: FormData) {
  const id = required(str(fd, "id"), "plan");
  const amount = required(num(fd, "amount"), "cantidad");
  if (amount <= 0) throw new Error("La cantidad debe ser mayor que 0");
  const supabase = await createClient();
  const { data, error } = await supabase.from("plans").select("allocated").eq("id", id).single();
  if (error) throw new Error(error.message);
  const current = Number((data as { allocated: number }).allocated);
  const next = fd.get("op") === "remove" ? Math.max(0, current - amount) : current + amount;
  const upd = await supabase.from("plans").update({ allocated: Math.round(next * 100) / 100 }).eq("id", id);
  if (upd.error) throw new Error(upd.error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/planes"));
}

/** Marca un plan como hecho (lo que quedaba apartado vuelve al ahorro libre) o lo reactiva. */
export async function togglePlanDone(fd: FormData) {
  const id = required(str(fd, "id"), "plan");
  const supabase = await createClient();
  const { error } = await supabase.from("plans").update({ done: fd.get("done") === "1" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/planes"));
}

// ---------- Compras ----------

export async function saveShoppingItem(fd: FormData) {
  await save("shopping_items", fd, {
    name: required(str(fd, "name"), "nombre"),
    estimated_price: num(fd, "estimated_price"),
    priority: str(fd, "priority") ?? "media",
    url: str(fd, "url"),
    notes: str(fd, "notes"),
    list: "deseos",
  }, "/compras?lista=deseos");
}

/** Alta rápida en la lista del súper. */
export async function addSuperItem(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("shopping_items").insert({
    name: required(str(fd, "name"), "nombre"),
    notes: str(fd, "notes"),
    list: "super",
  });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/compras"));
}

/** Marca o desmarca un artículo del súper (sin apuntar gasto). */
export async function toggleSuperItem(fd: FormData) {
  const supabase = await createClient();
  const done = str(fd, "done") === "1";
  const { error } = await supabase
    .from("shopping_items")
    .update({ status: done ? "comprado" : "pendiente", purchased_at: done ? todayISO() : null })
    .eq("id", required(str(fd, "id"), "id"));
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/compras"));
}

/** Crea o cambia la clave con la que el Atajo del iPhone lee la lista del súper. */
export async function regenerateShortcutToken(fd: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { error } = await supabase
    .from("shortcut_tokens")
    .upsert({ user_id: user.id, token: randomBytes(24).toString("base64url"), created_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/compras"));
}

/** Borra lo ya comprado de la lista del súper. */
export async function clearSuperBought(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("shopping_items").delete().eq("list", "super").eq("status", "comprado");
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/compras"));
}

export async function buyShoppingItem(fd: FormData) {
  const supabase = await createClient();
  const id = required(str(fd, "id"), "id");
  const price = num(fd, "price");
  const today = todayISO();

  const { data: item, error } = await supabase
    .from("shopping_items")
    .update({ status: "comprado", purchased_at: today, ...(price !== null ? { estimated_price: price } : {}) })
    .eq("id", id)
    .select("name")
    .single();
  if (error) throw new Error(error.message);

  if (fd.get("register") === "on" && price !== null && price > 0) {
    const { error: txError } = await supabase.from("transactions").insert({
      kind: "gasto",
      amount: price,
      category: str(fd, "category") ?? "Compras",
      description: item.name,
      date: today,
    });
    if (txError) throw new Error(txError.message);
  }
  revalidatePath("/", "layout");
  redirect(back(fd, "/compras"));
}

export async function setShoppingStatus(fd: FormData) {
  const supabase = await createClient();
  const status = str(fd, "status");
  if (status !== "pendiente" && status !== "descartado") throw new Error("Estado no válido");
  const { error } = await supabase
    .from("shopping_items")
    .update({ status, purchased_at: null })
    .eq("id", required(str(fd, "id"), "id"));
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/compras"));
}

// ---------- Presupuestos ----------

/** Crea o cambia el presupuesto de una categoría (uno por categoría). */
export async function saveBudget(fd: FormData) {
  const raw = required(str(fd, "category"), "categoría");
  const category = matchCategory("gasto", raw) ?? raw;
  const amount = required(num(fd, "amount"), "importe");
  if (amount <= 0) throw new Error("El presupuesto debe ser mayor que 0");
  const supabase = await createClient();
  const id = str(fd, "id");
  // Si ya hay uno para esa categoría (y no es el que se edita), se actualiza ese en vez de duplicarlo.
  const { data: same } = await supabase.from("budgets").select("id").eq("category", category).maybeSingle();
  if (same && same.id !== id && id) await supabase.from("budgets").delete().eq("id", id);
  const target = same?.id ?? id;
  const { error } = target
    ? await supabase.from("budgets").update({ category, amount }).eq("id", target)
    : await supabase.from("budgets").insert({ category, amount });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, "/finanzas"));
}

// ---------- Vacaciones ----------

const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function saveVacation(fd: FormData) {
  const start = str(fd, "start_date");
  if (!isDate(start)) throw new Error("Falta el campo obligatorio: desde");
  const endRaw = str(fd, "end_date");
  const end = isDate(endRaw) ? endRaw : start;
  const kindRaw = str(fd, "kind");
  const kind = isVacationKind(kindRaw) ? kindRaw : "vacaciones";
  const [start_date, end_date] = start <= end ? [start, end] : [end, start];
  const year = start_date.slice(0, 4);
  await save("vacations", fd, {
    title: str(fd, "title") ?? VACATION_KINDS[kind].label,
    kind,
    start_date,
    end_date,
    notes: str(fd, "notes"),
  }, `/vacaciones?year=${year}`);
}

/** Guarda los días de vacaciones de un año (crea o actualiza la fila de ese año). */
export async function saveVacationAllowance(fd: FormData) {
  const year = Math.trunc(required(num(fd, "year"), "año"));
  const days = Math.max(0, required(num(fd, "days"), "días"));
  const supabase = await createClient();
  const { data: existing, error: readError } = await supabase.from("vacation_allowance").select("id").eq("year", year).maybeSingle();
  if (readError) throw new Error(readError.message);
  const { error } = existing
    ? await supabase.from("vacation_allowance").update({ days }).eq("id", existing.id)
    : await supabase.from("vacation_allowance").insert({ year, days });
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(back(fd, `/vacaciones?year=${year}`));
}

// ---------- Genérico ----------

export async function deleteRow(fd: FormData) {
  const table = str(fd, "table") as Table | null;
  if (!table || !TABLES.includes(table)) throw new Error("Tabla no válida");
  const supabase = await createClient();
  const id = required(str(fd, "id"), "id");
  let gcalError = false;

  if (table === "tasks") {
    const { data: ev } = await supabase.from(table).select("google_event_id").eq("id", id).maybeSingle();
    if (ev?.google_event_id) {
      try {
        const g = await googleSession(supabase);
        if (g) await deleteGoogleEvent(g, ev.google_event_id);
      } catch (err) {
        console.error("Google Calendar delete:", err);
        gcalError = true;
      }
    }
  }

  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/"), gcalError ? "gcal=error_sync" : null));
}
