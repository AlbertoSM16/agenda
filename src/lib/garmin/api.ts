import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "./crypto";
import { API_UA, GarminError, renewTokens, retryAfterOf, type GarminTokens } from "./sso";

const API = "https://connectapi.garmin.com";

/** Pausa tras un 429/403 si Garmin no dice cuánto esperar, y máximo que se le hace caso. */
const PAUSE_S = 6 * 3600;
const MAX_PAUSE_S = 24 * 3600;

async function rawGet(tokens: GarminTokens, path: string) {
  return fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${tokens.oauth2.access_token}`, "User-Agent": API_UA },
    cache: "no-store",
  });
}

/** Nombre visible del perfil de Garmin (para mostrar "Conectado como…"). */
export async function profileName(tokens: GarminTokens): Promise<string | null> {
  try {
    const res = await rawGet(tokens, "/userprofile-service/socialProfile");
    if (!res.ok) return null;
    const p = await res.json();
    return p.fullName || p.displayName || p.userName || null;
  } catch {
    return null;
  }
}

/** Valida y completa tokens pegados a mano (plan B). Acepta JSON o JSON en base64. */
export async function parsePastedTokens(text: string): Promise<GarminTokens> {
  let obj: unknown;
  try {
    const t = text.trim();
    obj = JSON.parse(t.startsWith("{") ? t : Buffer.from(t, "base64").toString("utf8"));
  } catch {
    throw new GarminError("El texto pegado no son tokens válidos.");
  }
  const o = obj as Partial<GarminTokens>;
  if (!o?.oauth2?.access_token || !o.oauth2.refresh_token) throw new GarminError("Al texto pegado le faltan datos. Cópialo entero.");
  const tokens: GarminTokens = { oauth2: o.oauth2, ...(o.oauth1?.oauth_token && o.oauth1.oauth_token_secret ? { oauth1: o.oauth1 } : {}) };
  return tokens.oauth2.expires_at > Date.now() / 1000 + 60 ? tokens : renewTokens(tokens);
}

/** "… La app volverá a probar a partir del 15/12, 22:10." (si hay que reconectar, sobra la hora). */
function blockedMessage(b: NonNullable<GarminTokens["blocked"]>) {
  if (b.code === "expired") return b.message;
  const at = new Date(b.until * 1000).toLocaleString("es-ES", {
    timeZone: process.env.NEXT_PUBLIC_TZ || "Europe/Madrid", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit",
  });
  return `${b.message} Tus entrenos guardados siguen aquí. La app volverá a probar a partir del ${at}.`;
}

/** Cliente de la API de Garmin para el usuario actual, o null si no hay cuenta conectada. */
export async function garminClient(supabase: SupabaseClient) {
  const { data: acc, error } = await supabase.from("garmin_accounts").select("user_id, tokens_enc").maybeSingle();
  if (error) throw new Error(error.message);
  if (!acc?.tokens_enc) return null;

  let tokens = JSON.parse(decrypt(acc.tokens_enc)) as GarminTokens;

  async function save() {
    const { error: saveError } = await supabase.from("garmin_accounts").update({ tokens_enc: encrypt(JSON.stringify(tokens)) }).eq("user_id", acc!.user_id);
    if (saveError) throw new Error(saveError.message);
  }

  /** Deja de llamar a Garmin una temporada, para no alargar el bloqueo insistiendo. */
  async function pause(err: GarminError): Promise<never> {
    const seconds = err.code === "expired" ? MAX_PAUSE_S : Math.min(err.retryAfter ?? PAUSE_S, MAX_PAUSE_S);
    tokens = { ...tokens, blocked: { until: Math.floor(Date.now() / 1000) + seconds, code: err.code, message: err.message } };
    await save();
    throw new GarminError(blockedMessage(tokens.blocked!), err.code);
  }

  /** Otra petición puede haber renovado ya (el refresh_token solo sirve una vez): usa lo último guardado. */
  async function reload() {
    const { data } = await supabase.from("garmin_accounts").select("tokens_enc").eq("user_id", acc!.user_id).maybeSingle();
    if (!data?.tokens_enc) return false;
    const latest = JSON.parse(decrypt(data.tokens_enc)) as GarminTokens;
    if (latest.oauth2.access_token === tokens.oauth2.access_token) return false;
    tokens = latest;
    return true;
  }

  async function refresh() {
    if (await reload()) return;
    try {
      tokens = { ...(await renewTokens(tokens)), blocked: undefined };
    } catch (err) {
      if (!(err instanceof GarminError)) throw err;
      console.error("Garmin, renovar acceso:", err.code, err.message);
      if (err.code === "expired" && (await reload())) return;
      if (err.code === "expired" || err.code === "rate_limited" || err.code === "blocked") return pause(err);
      throw err;
    }
    await save();
  }

  async function get<T>(path: string): Promise<T | null> {
    if (tokens.blocked && tokens.blocked.until > Date.now() / 1000) {
      throw new GarminError(blockedMessage(tokens.blocked), tokens.blocked.code);
    }
    if (tokens.oauth2.expires_at - 60 < Date.now() / 1000) await refresh();
    let res = await rawGet(tokens, path);
    if (res.status === 401) {
      await refresh();
      res = await rawGet(tokens, path);
    }
    if (res.status === 204 || res.status === 404) return null;
    if (res.status === 429) return pause(new GarminError("Garmin está limitando las peticiones (429).", "rate_limited", retryAfterOf(res)));
    if (!res.ok) throw new GarminError(`La API de Garmin respondió ${res.status} en ${path.split("?")[0]}`);
    return (await res.json()) as T;
  }

  return { userId: acc.user_id as string, get };
}
