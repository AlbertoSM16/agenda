import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { addMinutesLocal, nowLocalISO } from "@/lib/format";

export const dynamic = "force-dynamic";

type SuperList = {
  items: string[];
  reminder: { title: string; due_date: string | null; due_time: string | null } | null;
};

/**
 * Lista del súper para el Atajo del iPhone (sin sesión: se identifica con ?token=…).
 * Devuelve { titulo, lista, productos, fecha } para crear un recordatorio con la lista en las notas.
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (token.length < 32) return json({ error: "Falta la clave o no es válida" }, 401);

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("shortcut_super_list", { p_token: token });
  if (error) {
    console.error("Atajo compra:", error);
    return json({ error: "No se pudo leer la lista. ¿Ejecutaste la migración 0011?" }, 500);
  }
  if (!data) return json({ error: "Clave no válida. Copia la dirección de nuevo desde Compras." }, 401);

  const { items, reminder } = data as SuperList;
  // Fecha del aviso, en hora local (Europe/Madrid) como la guarda la agenda: la del recordatorio
  // "Hacer la compra" si está por llegar; si no hay o ya pasó, dentro de 5 minutos, para que el
  // Atajo siempre tenga una fecha válida.
  const now = `${nowLocalISO()}:00`;
  const planned = reminder?.due_date
    ? `${reminder.due_date.slice(0, 10)}T${(reminder.due_time ?? "09:00").slice(0, 5)}:00`
    : null;
  const fromApp = !!planned && planned > now;
  return json({
    titulo: reminder?.title || "Hacer la compra",
    lista: items.length ? items.map((i) => `• ${i}`).join("\n") : "Lista del súper vacía.",
    productos: items.length,
    fecha: fromApp ? planned : addMinutesLocal(now, 5),
    fecha_de_la_app: fromApp,
  });
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
