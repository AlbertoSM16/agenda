import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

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
  const r = reminder?.due_date ? reminder : null;
  return json({
    titulo: reminder?.title || "Hacer la compra",
    lista: items.length ? items.map((i) => `• ${i}`).join("\n") : "Lista del súper vacía.",
    productos: items.length,
    // Hora local (Europe/Madrid), como la guarda la agenda. Vacío si no hay recordatorio con fecha.
    fecha: r ? `${r.due_date!.slice(0, 10)}T${(r.due_time ?? "09:00").slice(0, 5)}:00` : "",
  });
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
