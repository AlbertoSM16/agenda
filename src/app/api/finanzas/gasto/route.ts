import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { addDays, eur, todayISO } from "@/lib/format";
import { guessCategory, parseAmount, parseExpenseText } from "@/lib/expense-text";
import { isPluxee, matchCategory } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Apunta un gasto desde un Atajo del iPhone (Siri), sin sesión: se identifica con ?token=…
 * (la misma clave que el Atajo de la compra). Acepta GET con parámetros o POST con JSON / formulario:
 * - texto: lo dictado a Siri ("12,50 en gasolina", "ayer 8 € café"), o bien
 * - cantidad + concepto; opcionales: categoria, metodo, fecha (AAAA-MM-DD).
 * Responde { ok, mensaje } para que el Atajo lo enseñe en una notificación.
 */
export async function GET(request: NextRequest) {
  return handle(request, Object.fromEntries(request.nextUrl.searchParams));
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown> = {};
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) body = await request.json();
    else if (type.includes("form")) body = Object.fromEntries(await request.formData());
  } catch {
    return json({ ok: false, mensaje: "No entendí lo que envió el Atajo." }, 400);
  }
  return handle(request, { ...Object.fromEntries(request.nextUrl.searchParams), ...body });
}

async function handle(request: NextRequest, input: Record<string, unknown>) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (token.length < 32) return json({ ok: false, mensaje: "Falta la clave. Copia la dirección de nuevo desde Finanzas." }, 401);

  const get = (k: string) => {
    const v = input[k];
    return typeof v === "string" || typeof v === "number" ? String(v).trim() || null : null;
  };
  const texto = get("texto");
  const parsed = texto ? parseExpenseText(texto) : { amount: null, description: null, yesterday: false, method: null };
  const amount = get("cantidad") ? parseAmount(get("cantidad")!) : parsed.amount;
  const description = get("concepto") ?? parsed.description;
  if (!amount) {
    return json({ ok: false, mensaje: texto ? `No encontré el importe en «${texto}». Prueba con «12,50 en gasolina».` : "Falta el importe." }, 400);
  }

  const today = todayISO();
  const fecha = get("fecha");
  const date = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : parsed.yesterday ? addDays(today, -1) : today;

  const metodo = get("metodo");
  const method = isPluxee(metodo) ? "Pluxee" : metodo ?? parsed.method;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("shortcut_add_expense", {
    p_token: token,
    p_amount: amount,
    p_description: description,
    // Solo categorías de la lista fija; si no cuadra, la función usa la del último gasto igual o la adivinada.
    p_category: matchCategory("gasto", get("categoria")),
    p_guess: guessCategory(description),
    p_date: date,
    p_payment_method: method,
  });
  if (error) {
    console.error("Atajo gasto:", error);
    return json({ ok: false, mensaje: "No se pudo apuntar el gasto. ¿Ejecutaste la migración 0013?" }, 500);
  }
  if (!data) return json({ ok: false, mensaje: "Clave no válida. Copia la dirección de nuevo desde Finanzas." }, 401);

  const saved = data as { amount: number; category: string; description: string | null; date: string };
  const when = saved.date === today ? "" : saved.date === addDays(today, -1) ? " (ayer)" : ` (${saved.date})`;
  return json({
    ok: true,
    mensaje: `Apuntado: −${eur(saved.amount)} · ${saved.description ?? saved.category} (${saved.category})${method === "Pluxee" ? " con Pluxee" : ""}${when}`,
    importe: Number(saved.amount),
    concepto: saved.description,
    categoria: saved.category,
    fecha: saved.date,
  });
}

function json(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
