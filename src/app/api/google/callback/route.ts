import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { GoogleError, exchangeCode, primaryCalendarId } from "@/lib/google";

export async function GET(request: NextRequest) {
  const { origin, searchParams } = request.nextUrl;
  const fail = (reason: string, err?: unknown) => {
    if (err) console.error(`Google OAuth (${reason}):`, err);
    const res = NextResponse.redirect(`${origin}/calendario?gcal=${reason}`);
    res.cookies.delete({ name: "g_oauth_state", path: "/api/google" });
    return res;
  };

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (searchParams.get("error") || !code) return fail("cancelado");
  if (!state || state !== request.cookies.get("g_oauth_state")?.value) return fail("estado");

  // 1. Canjear el código por tokens (falla si el client id/secret no cuadran).
  let tokens: Awaited<ReturnType<typeof exchangeCode>>;
  try {
    tokens = await exchangeCode(code, origin);
  } catch (err) {
    return fail("token", err);
  }
  if (!tokens.refresh_token) return fail("sin_refresh");

  // 2. Leer el calendario principal (falla si la API está deshabilitada o faltan permisos).
  let email: string;
  try {
    email = await primaryCalendarId(tokens.access_token);
  } catch (err) {
    return fail(err instanceof GoogleError && (err.status === 401 || err.status === 403) ? "api" : "error", err);
  }

  // 3. Guardar la cuenta en Supabase.
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login`);
  const { error } = await supabase.from("google_accounts").upsert({
    user_id: user.id,
    email,
    refresh_token: tokens.refresh_token,
    calendar_id: "primary",
  });
  if (error) return fail("db", error);

  const res = NextResponse.redirect(`${origin}/calendario?gcal=conectado`);
  res.cookies.delete({ name: "g_oauth_state", path: "/api/google" });
  return res;
}
