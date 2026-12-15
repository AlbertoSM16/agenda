// Login en Garmin Connect (API NO oficial). Mismo flujo que la librería "garminconnect" 0.3:
// SSO web → ticket → token OAuth2 de diauth.garmin.com (dura ~1 día), que se renueva con su refresh_token
// (dura ~30 días y cambia en cada renovación: hay que guardar siempre el último).
// Las sesiones antiguas (flujo de "garth") llevan además un OAuth1; solo se usa como último recurso al renovar.
// Sin dependencias: solo fetch y node:crypto, para poder usarlo también desde scripts/garmin-login.ts.
import { createHmac, randomBytes } from "node:crypto";

export type OAuth1Token = { oauth_token: string; oauth_token_secret: string; mfa_token?: string };
export type OAuth2Token = { access_token: string; refresh_token?: string; expires_in: number; expires_at: number; [k: string]: unknown };
export type GarminTokens = {
  /** Solo en sesiones antiguas (antes de diciembre de 2026). */
  oauth1?: OAuth1Token;
  oauth2: OAuth2Token;
  /** Garmin nos ha frenado: no se le vuelve a pedir nada hasta `until` (segundos Unix). */
  blocked?: { until: number; code: string; message: string };
};
export type MfaState = { cookies: Record<string, string>; csrf: string; referer: string };
export type LoginResult = { status: "ok"; tokens: GarminTokens } | { status: "mfa"; state: MfaState };

export class GarminError extends Error {
  code: string;
  /** Segundos que pide esperar Garmin (cabecera Retry-After), si lo dice. */
  retryAfter: number | null;
  constructor(message: string, code = "error", retryAfter: number | null = null) {
    super(message);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const SSO = "https://sso.garmin.com/sso";
const SSO_EMBED = `${SSO}/embed`;
const DI_TOKEN_URL = "https://diauth.garmin.com/di-oauth2-service/oauth/token";
const DI_TICKET_GRANT = "https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket";
const DI_CLIENT_IDS = [
  "GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2",
  "GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4",
  "GARMIN_CONNECT_MOBILE_ANDROID_DI",
];
const OAUTH = "https://connectapi.garmin.com/oauth-service/oauth";
const CONSUMER_URL = "https://thegarth.s3.amazonaws.com/oauth_consumer.json";
export const API_UA = "GCM-iOS-5.7.2.1";
const OAUTH_UA = "com.garmin.android.apps.connectmobile";

const EMBED_PARAMS = { id: "gauth-widget", embedWidget: "true", gauthHost: SSO };
const SIGNIN_PARAMS = {
  ...EMBED_PARAMS,
  gauthHost: SSO_EMBED,
  service: SSO_EMBED,
  source: SSO_EMBED,
  redirectAfterAccountLoginUrl: SSO_EMBED,
  redirectAfterAccountCreationUrl: SSO_EMBED,
};

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

// ---------- Cookies (tarro mínimo: todas las peticiones SSO van al mismo dominio) ----------

class Jar {
  cookies: Record<string, string>;
  constructor(init: Record<string, string> = {}) {
    this.cookies = { ...init };
  }
  header() {
    return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  }
  store(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const pair = c.split(";")[0];
      const i = pair.indexOf("=");
      if (i <= 0) continue;
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (value === "" || /max-age=0\b|expires=thu, 01[- ]jan[- ]1970/i.test(c)) delete this.cookies[name];
      else this.cookies[name] = value;
    }
  }
}

async function ssoFetch(jar: Jar, url: string, opts: { method?: string; body?: string; referer?: string } = {}) {
  let current = url;
  let method = opts.method ?? "GET";
  let body = opts.body;
  for (let hop = 0; hop < 10; hop++) {
    const headers: Record<string, string> = { "User-Agent": API_UA, Cookie: jar.header() };
    if (opts.referer) headers.Referer = opts.referer;
    if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
    const res = await fetch(current, { method, body, headers, redirect: "manual", cache: "no-store" });
    jar.store(res);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      method = "GET";
      body = undefined;
      continue;
    }
    checkLogin(res);
    return { text: await res.text(), url: current };
  }
  throw new GarminError("Demasiadas redirecciones en el login de Garmin");
}

export function retryAfterOf(res: Response): number | null {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s > 0 ? s : null;
}

/** Errores al iniciar sesión (con email y contraseña). */
function checkLogin(res: Response) {
  if (res.status === 429) {
    throw new GarminError(
      "Garmin ha bloqueado temporalmente el inicio de sesión (429). Espera un rato o usa el plan B: npm run garmin:login en tu ordenador.",
      "rate_limited",
      retryAfterOf(res),
    );
  }
  if (res.status === 403) {
    throw new GarminError(
      "Garmin ha rechazado la conexión desde este servidor (403). Usa el plan B: npm run garmin:login en tu ordenador.",
      "blocked",
    );
  }
  if (res.status >= 400) throw new GarminError(`Garmin respondió con un error ${res.status}`);
}

/** Errores al renovar el acceso de una cuenta que ya está conectada. */
function checkRenew(res: Response) {
  if (res.status === 429) {
    throw new GarminError("Garmin no deja renovar el acceso ahora mismo (429).", "rate_limited", retryAfterOf(res));
  }
  if (res.status === 403) throw new GarminError("Garmin ha rechazado la renovación desde este servidor (403).", "blocked");
  if (res.status >= 400) throw new GarminError(`Garmin respondió con un error ${res.status} al renovar el acceso`);
}

const csrfOf = (html: string) => {
  const m = html.match(/name="_csrf"\s+value="(.+?)"/);
  if (!m) throw new GarminError("No se encontró el token CSRF en la página de login de Garmin (¿ha cambiado el login?)");
  return m[1];
};
const titleOf = (html: string) => html.match(/<title>(.+?)<\/title>/)?.[1]?.trim() ?? "";

// ---------- Login ----------

export async function login(email: string, password: string): Promise<LoginResult> {
  const jar = new Jar();
  const embedUrl = `${SSO_EMBED}?${qs(EMBED_PARAMS)}`;
  const signinUrl = `${SSO}/signin?${qs(SIGNIN_PARAMS)}`;

  await ssoFetch(jar, embedUrl);
  const page = await ssoFetch(jar, signinUrl, { referer: embedUrl });
  const res = await ssoFetch(jar, signinUrl, {
    method: "POST",
    referer: signinUrl,
    body: qs({ username: email, password, embed: "true", _csrf: csrfOf(page.text) }),
  });

  if (titleOf(res.text).includes("MFA")) {
    return { status: "mfa", state: { cookies: jar.cookies, csrf: csrfOf(res.text), referer: res.url } };
  }
  return { status: "ok", tokens: await finishLogin(res.text) };
}

export async function resumeMfa(state: MfaState, code: string): Promise<GarminTokens> {
  const jar = new Jar(state.cookies);
  const res = await ssoFetch(jar, `${SSO}/verifyMFA/loginEnterMfaCode?${qs(SIGNIN_PARAMS)}`, {
    method: "POST",
    referer: state.referer,
    body: qs({ "mfa-code": code.trim(), embed: "true", _csrf: state.csrf, fromPage: "setupEnterMfaCode" }),
  });
  return finishLogin(res.text);
}

async function finishLogin(html: string): Promise<GarminTokens> {
  const title = titleOf(html);
  if (title !== "Success") {
    if (title.includes("MFA")) throw new GarminError("Código de verificación incorrecto o caducado.", "mfa_invalid");
    if (/locked/i.test(html)) throw new GarminError("Garmin ha bloqueado la cuenta temporalmente por demasiados intentos.", "locked");
    throw new GarminError("Email o contraseña de Garmin incorrectos.", "bad_credentials");
  }
  const ticket = html.match(/embed\?ticket=([^"]+)"/)?.[1];
  if (!ticket) throw new GarminError("Garmin no devolvió el ticket de sesión");
  return { oauth2: await exchangeTicket(ticket) };
}

// ---------- OAuth2 (diauth.garmin.com) ----------

function diPost(clientId: string, body: Record<string, string>) {
  return fetch(DI_TOKEN_URL, {
    method: "POST",
    headers: {
      "User-Agent": "GCM-Android-5.23",
      "X-Garmin-User-Agent":
        "com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0",
      "X-Garmin-Paired-App-Version": "10861",
      "X-Garmin-Client-Platform": "Android",
      "X-App-Ver": "10861",
      "X-Lang": "en",
      "X-GCExperience": "GC5",
      "Accept-Language": "en-US,en;q=0.9",
      Accept: "application/json",
      "Cache-Control": "no-cache",
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${clientId}:`).toString("base64")}`,
    },
    body: qs({ ...body, client_id: clientId }),
    cache: "no-store",
  });
}

async function readToken(res: Response, previousRefresh?: string): Promise<OAuth2Token> {
  const json = (await res.json()) as OAuth2Token;
  if (!json.access_token) throw new GarminError("Garmin no devolvió el token OAuth2");
  const refresh_token = json.refresh_token ?? previousRefresh;
  return {
    ...json,
    ...(refresh_token ? { refresh_token } : {}),
    expires_at: Math.floor(Date.now() / 1000) + Number(json.expires_in ?? 3600),
  };
}

/** Cambia el ticket del login por el primer OAuth2. */
async function exchangeTicket(ticket: string): Promise<OAuth2Token> {
  let status = 0;
  for (const clientId of DI_CLIENT_IDS) {
    const res = await diPost(clientId, { grant_type: DI_TICKET_GRANT, service_ticket: ticket, service_url: SSO_EMBED });
    if (res.ok) return readToken(res);
    if (res.status === 429 || res.status === 403) checkLogin(res);
    status = res.status;
  }
  throw new GarminError(`Garmin aceptó la contraseña, pero no dio acceso a los datos (${status}).`);
}

/** Cliente con el que se emitió el token (va dentro del JWT); hay que renovar con el mismo. */
function clientIdOf(accessToken: string): string {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url").toString("utf8"));
    if (typeof payload.client_id === "string" && payload.client_id) return payload.client_id;
  } catch {
    // Token sin formato JWT: se usa el cliente por defecto.
  }
  return DI_CLIENT_IDS[0];
}

async function refreshOAuth2(oauth2: OAuth2Token): Promise<OAuth2Token> {
  if (!oauth2.refresh_token) throw new GarminError(EXPIRED, "expired");
  const res = await diPost(clientIdOf(oauth2.access_token), { grant_type: "refresh_token", refresh_token: oauth2.refresh_token });
  if (res.status === 400 || res.status === 401) throw new GarminError(EXPIRED, "expired");
  checkRenew(res);
  return readToken(res, oauth2.refresh_token);
}

const EXPIRED = "La sesión de Garmin ha caducado. Vuelve a conectar tu cuenta.";

/** Renueva el acceso. Lanza GarminError "expired" si hay que volver a iniciar sesión. */
export async function renewTokens(tokens: GarminTokens): Promise<GarminTokens> {
  try {
    return { ...tokens, oauth2: await refreshOAuth2(tokens.oauth2) };
  } catch (err) {
    if (!(err instanceof GarminError) || err.code !== "expired" || !tokens.oauth1) throw err;
  }
  // Sesión antigua que diauth no acepta: último intento por la vía vieja. Si tampoco, hay que reconectar.
  try {
    return { ...tokens, oauth2: await exchangeOAuth2(tokens.oauth1) };
  } catch (err) {
    if (err instanceof GarminError && (err.code === "rate_limited" || err.code === "blocked")) throw new GarminError(EXPIRED, "expired");
    throw err;
  }
}

// ---------- OAuth1 (sesiones antiguas) ----------

type Consumer = { consumer_key: string; consumer_secret: string };
let consumerCache: Consumer | null = null;

async function getConsumer(): Promise<Consumer> {
  if (consumerCache) return consumerCache;
  const res = await fetch(CONSUMER_URL, { cache: "no-store" });
  if (!res.ok) throw new GarminError("No se pudo obtener la clave OAuth pública de Garmin");
  consumerCache = (await res.json()) as Consumer;
  return consumerCache;
}

const pct = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

/** Cabecera Authorization OAuth 1.0a (HMAC-SHA1). `extra` = parámetros del cuerpo form-urlencoded. */
export function oauth1Header(
  method: string,
  url: string,
  consumer: Consumer,
  token?: { key: string; secret: string },
  extra: Record<string, string> = {},
  fixed?: { nonce: string; timestamp: string },
) {
  const u = new URL(url);
  const oauth: Record<string, string> = {
    oauth_consumer_key: consumer.consumer_key,
    oauth_nonce: fixed?.nonce ?? randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: fixed?.timestamp ?? String(Math.floor(Date.now() / 1000)),
    oauth_version: "1.0",
  };
  if (token) oauth.oauth_token = token.key;

  const params = [...u.searchParams.entries(), ...Object.entries(extra), ...Object.entries(oauth)]
    .map(([k, v]) => [pct(k), pct(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const base = [method.toUpperCase(), pct(`${u.origin}${u.pathname}`), pct(params)].join("&");
  const signingKey = `${pct(consumer.consumer_secret)}&${pct(token?.secret ?? "")}`;
  oauth.oauth_signature = createHmac("sha1", signingKey).update(base).digest("base64");

  return "OAuth " + Object.entries(oauth).map(([k, v]) => `${pct(k)}="${pct(v)}"`).join(", ");
}

/** Vía antigua: OAuth2 nuevo a partir del OAuth1. Garmin suele responder 429 desde diciembre de 2026. */
async function exchangeOAuth2(oauth1: OAuth1Token): Promise<OAuth2Token> {
  const consumer = await getConsumer();
  const url = `${OAUTH}/exchange/user/2.0`;
  const body: Record<string, string> = oauth1.mfa_token ? { mfa_token: oauth1.mfa_token } : {};
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "User-Agent": OAUTH_UA,
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: oauth1Header("POST", url, consumer, { key: oauth1.oauth_token, secret: oauth1.oauth_token_secret }, body),
    },
    body: qs(body),
    cache: "no-store",
  });
  if (res.status === 401) throw new GarminError(EXPIRED, "expired");
  checkRenew(res);
  return readToken(res);
}
