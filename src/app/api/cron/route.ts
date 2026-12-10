import { NextResponse, type NextRequest } from "next/server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { runNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Tarea programada de Vercel (vercel.json → schedules, cada 15 minutos). Vercel la llama con
 * "Authorization: Bearer <CRON_SECRET>"; sin esa cabecera no hace nada.
 * Manda los avisos en el móvil (tareas, presupuestos, vacaciones). Garmin NO se sincroniza aquí:
 * el usuario prefiere que solo se actualice al abrir Entrenos (<AutoSync />).
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }
  if (!adminConfigured()) {
    return NextResponse.json({ ok: false, error: "Falta SUPABASE_SERVICE_ROLE_KEY en Vercel" }, { status: 500 });
  }
  try {
    const avisos = await runNotifications(createAdminClient());
    return NextResponse.json({ ok: true, avisos }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("Cron avisos:", err);
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
