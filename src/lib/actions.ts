"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { todayISO } from "./format";
import { deleteGoogleEvent, googleSession, revokeToken, taskHasSlot, upsertGoogleEvent, upsertGoogleTask } from "./google";
import { isKind, type AgendaEvent, type Task } from "./types";
import { back, num, required, str, withParam } from "./form";

const TABLES = ["events", "tasks", "notes", "transactions", "recurring_transactions", "shopping_items", "workouts", "exercises"] as const;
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

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ---------- Eventos ----------

export async function saveEvent(fd: FormData) {
  const supabase = await createClient();
  const id = str(fd, "id");
  const reminder = str(fd, "reminder_minutes");
  const reminderMinutes = reminder === null ? null : Math.max(-1, Math.trunc(Number(reminder)) || 0);
  const data = {
    title: required(str(fd, "title"), "título"),
    type: str(fd, "type") ?? "evento",
    starts_at: required(str(fd, "starts_at"), "inicio"),
    ends_at: str(fd, "ends_at"),
    location: str(fd, "location"),
    attendees: str(fd, "attendees"),
    description: str(fd, "description"),
    notes: str(fd, "notes"),
    reminder_minutes: reminderMinutes,
  };
  const { data: saved, error } = id
    ? await supabase.from("events").update(data).eq("id", id).select().single()
    : await supabase.from("events").insert(data).select().single();
  if (error) throw new Error(error.message);

  const gcal = await syncToGoogle(supabase, [saved as AgendaEvent]);
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/calendario"), gcal === "error" ? "gcal=error_sync" : null));
}

/** Sube eventos a Google Calendar si la cuenta está conectada. Nunca lanza: devuelve el resultado. */
async function syncToGoogle(
  supabase: Awaited<ReturnType<typeof createClient>>,
  events: AgendaEvent[],
): Promise<"off" | "ok" | "error"> {
  try {
    const g = await googleSession(supabase);
    if (!g) return "off";
    for (const e of events) {
      const googleId = await upsertGoogleEvent(g, e);
      if (googleId !== e.google_event_id) {
        await supabase.from("events").update({ google_event_id: googleId }).eq("id", e.id);
      }
    }
    return "ok";
  } catch (err) {
    console.error("Google Calendar sync:", err);
    return "error";
  }
}


export async function syncAllEvents() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("events").select("*").gte("starts_at", todayISO()).order("starts_at");
  if (error) throw new Error(error.message);
  const result = await syncToGoogle(supabase, (data ?? []) as AgendaEvent[]);
  revalidatePath("/", "layout");
  redirect(`/calendario?gcal=${result === "ok" ? `sincronizado&n=${data?.length ?? 0}` : "error_sync"}`);
}

export async function disconnectGoogle() {
  const supabase = await createClient();
  const { data } = await supabase.from("google_accounts").select("refresh_token").maybeSingle();
  if (data) await revokeToken(data.refresh_token);
  await supabase.from("google_accounts").delete().not("user_id", "is", null);
  await supabase.from("events").update({ google_event_id: null }).not("google_event_id", "is", null);
  await supabase.from("tasks").update({ google_event_id: null }).not("google_event_id", "is", null);
  revalidatePath("/", "layout");
  redirect("/calendario?gcal=desconectado");
}

// ---------- Tareas ----------

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Minutos de aviso del formulario: null = predeterminado de Google, -1 = sin aviso. */
function reminderFrom(fd: FormData) {
  const r = str(fd, "reminder_minutes");
  return r === null ? null : Math.max(-1, Math.trunc(Number(r)) || 0);
}

/** Lista del súper pendiente, para la descripción del recordatorio "Hacer la compra". */
async function superItems(supabase: Supabase) {
  const { data } = await supabase
    .from("shopping_items").select("name, notes").eq("list", "super").eq("status", "pendiente").order("created_at");
  return (data ?? []).map((i) => (i.notes ? `${i.name} (${i.notes})` : i.name) as string);
}

/**
 * Lleva las tareas a Google Calendar: si tienen fecha y hora y no están hechas, crea o actualiza
 * su evento con aviso; si no, borra el que tuvieran. Nunca lanza: devuelve el resultado.
 */
async function syncTasksToGoogle(supabase: Supabase, tasks: Task[]): Promise<"off" | "ok" | "error"> {
  try {
    const g = await googleSession(supabase);
    if (!g) return "off";
    let items: string[] | null = null;
    for (const t of tasks) {
      if (t.status !== "hecha" && taskHasSlot(t)) {
        if (t.kind === "compra") items ??= await superItems(supabase);
        const googleId = await upsertGoogleTask(g, t, items ?? []);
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

/** Actualiza la lista del súper en los recordatorios de "Hacer la compra" pendientes. */
async function refreshShoppingReminders(supabase: Supabase) {
  const { data } = await supabase
    .from("tasks").select("*").eq("kind", "compra").neq("status", "hecha").not("google_event_id", "is", null);
  if (data?.length) return syncTasksToGoogle(supabase, data as Task[]);
  return "off";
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

// ---------- Notas ----------

export async function saveNote(fd: FormData) {
  const tags = Array.from(new Set(
    (str(fd, "tags") ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean),
  ));
  await save("notes", fd, {
    title: required(str(fd, "title"), "título"),
    content: str(fd, "content"),
    tags,
    updated_at: new Date().toISOString(),
  }, "/notas");
}

// ---------- Finanzas ----------

function kindOf(fd: FormData) {
  const k = str(fd, "kind");
  return isKind(k) ? k : "gasto";
}

export async function saveTransaction(fd: FormData) {
  const amount = required(num(fd, "amount"), "importe");
  if (amount <= 0) throw new Error("El importe debe ser mayor que 0");
  const kind = kindOf(fd);
  await save("transactions", fd, {
    kind,
    amount,
    from_savings: kind === "gasto" && fd.get("from_savings") === "on",
    category: str(fd, "category") ?? "Otros",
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
  await save("recurring_transactions", fd, {
    kind: kindOf(fd),
    amount,
    description: required(str(fd, "description"), "concepto"),
    category: str(fd, "category") ?? "Otros",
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
  const gcal = await refreshShoppingReminders(supabase);
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/compras"), gcal === "error" ? "gcal=error_sync" : null));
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
  const gcal = await refreshShoppingReminders(supabase);
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/compras"), gcal === "error" ? "gcal=error_sync" : null));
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

// ---------- Genérico ----------

export async function deleteRow(fd: FormData) {
  const table = str(fd, "table") as Table | null;
  if (!table || !TABLES.includes(table)) throw new Error("Tabla no válida");
  const supabase = await createClient();
  const id = required(str(fd, "id"), "id");
  let gcalError = false;

  if (table === "events" || table === "tasks") {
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

  const { data: row } = table === "shopping_items"
    ? await supabase.from("shopping_items").select("list").eq("id", id).maybeSingle()
    : { data: null };
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) throw new Error(error.message);
  if (row?.list === "super" && (await refreshShoppingReminders(supabase)) === "error") gcalError = true;
  revalidatePath("/", "layout");
  redirect(withParam(back(fd, "/"), gcalError ? "gcal=error_sync" : null));
}
