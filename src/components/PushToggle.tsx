"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellOff } from "lucide-react";
import { removePushSubscription, savePushSubscription } from "@/lib/actions-avisos";

type State = "cargando" | "no-instalada" | "sin-soporte" | "bloqueado" | "activo" | "inactivo";

/** La clave pública VAPID viene en base64url; el navegador la quiere en bytes. */
function keyBytes(base64url: string) {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Activa o desactiva los avisos en ESTE dispositivo. En el iPhone solo funciona con la app instalada. */
export default function PushToggle({ vapidKey }: { vapidKey: string | null }) {
  const router = useRouter();
  const [state, setState] = useState<State>("cargando");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(isIOS() && !isStandalone() ? "no-instalada" : "sin-soporte");
        return;
      }
      if (Notification.permission === "denied") return setState("bloqueado");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      setState(sub && Notification.permission === "granted" ? "activo" : "inactivo");
    })().catch(() => setState("sin-soporte"));
  }, []);

  async function enable() {
    if (!vapidKey) return;
    setBusy(true);
    setError(null);
    try {
      // El permiso se pide lo primero, dentro del toque: el iPhone no lo deja pedir más tarde.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "bloqueado" : "inactivo");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) }));
      await savePushSubscription(JSON.parse(JSON.stringify(sub)), navigator.userAgent);
      setState("activo");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("inactivo");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!vapidKey) {
    return <p className="notice-error">Faltan las claves de los avisos (VAPID) en Vercel. Mira «Configuración» más abajo.</p>;
  }
  if (state === "cargando") return <p className="text-sm text-gray-500">Comprobando este dispositivo…</p>;
  if (state === "no-instalada") {
    return (
      <p className="rounded-xl border border-gray-200 bg-surface p-3 text-sm text-gray-700">
        Para recibir avisos en el iPhone, primero instala la app: en Safari pulsa <b>Compartir</b> → <b>Añadir a pantalla de inicio</b>,
        ábrela desde ese icono y vuelve a esta página.
      </p>
    );
  }
  if (state === "sin-soporte") return <p className="text-sm text-gray-500">Este navegador no admite avisos.</p>;
  if (state === "bloqueado") {
    return (
      <p className="notice-error">
        Has bloqueado los avisos. En el iPhone, actívalos en <b>Ajustes → Notificaciones → Agenda</b> y vuelve aquí.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {state === "activo" ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-sm font-medium text-emerald-700"><Bell className="h-4 w-4" /> Avisos activados en este dispositivo</span>
          <button type="button" onClick={disable} disabled={busy} className="btn btn-sm"><BellOff className="h-3.5 w-3.5" /> Desactivar</button>
        </div>
      ) : (
        <button type="button" onClick={enable} disabled={busy} className="btn-primary w-full sm:w-fit">
          <Bell className="h-4 w-4" /> {busy ? "Activando…" : "Activar avisos en este dispositivo"}
        </button>
      )}
      {error && <p className="notice-error">No se pudieron activar: {error}</p>}
    </div>
  );
}
