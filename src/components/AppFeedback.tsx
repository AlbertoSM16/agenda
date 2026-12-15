"use client";

// Respuesta inmediata a lo que haces, en toda la app: pantalla de carga al cambiar de sección, barra de carga al
// cambiar algo dentro de una (otro mes, un filtro…) y aviso sin conexión.
// OJO: no lo cambies por un loading.tsx. Con Next 15.5, los enlaces que solo cambian ?parámetros (otra nómina,
// otro año) se quedaban colgados.
// También registra public/sw.js, que enseña offline.html si abres la app sin internet.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { WifiOff } from "lucide-react";

export default function AppFeedback() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const [loading, setLoading] = useState<"pagina" | "barra" | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => {});

    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);

    // Sin conexión no se envía ningún formulario: así no se pierde lo escrito. Va en window y en captura
    // para llegar antes que React (que enviaría la acción y cerraría la hoja).
    const onSubmit = (e: Event) => {
      if (navigator.onLine) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      window.alert("Sin conexión: no se ha guardado. Lo que has escrito sigue aquí; vuelve a intentarlo cuando tengas internet.");
    };
    window.addEventListener("submit", onSubmit, true);

    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a?.href || a.target === "_blank" || a.hasAttribute("download")) return;
      const to = new URL(a.href, window.location.href);
      const here = window.location;
      if (to.origin !== here.origin || to.pathname + to.search === here.pathname + here.search) return;
      // Si la página llega enseguida, no se enseña nada (evita el parpadeo).
      clearTimeout(wait.current);
      wait.current = setTimeout(() => setLoading(to.pathname === here.pathname ? "barra" : "pagina"), 100);
    };
    document.addEventListener("click", onClick);

    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      window.removeEventListener("submit", onSubmit, true);
      document.removeEventListener("click", onClick);
      clearTimeout(wait.current);
    };
  }, []);

  // Por si la navegación no llega a completarse.
  useEffect(() => {
    if (!loading) return;
    if (loading === "pagina") window.scrollTo({ top: 0 });
    const t = setTimeout(() => setLoading(null), 12_000);
    return () => clearTimeout(t);
  }, [loading]);

  // Ha llegado la página nueva.
  useLayoutEffect(() => {
    clearTimeout(wait.current);
    setLoading(null);
  }, [path, search]);

  return (
    <>
      {loading && <div className="nav-progress fixed inset-x-0 top-[env(safe-area-inset-top)] z-[60] h-[3px] bg-gray-900" aria-hidden />}
      {loading === "pagina" && <Skeleton />}
      <div role="status">
        {loading && <span className="sr-only">Cargando…</span>}
        {offline && (
          <p className="fixed inset-x-4 top-[calc(env(safe-area-inset-top)+0.5rem)] z-[60] mx-auto flex max-w-md items-center gap-2.5 rounded-xl bg-gray-900 px-4 py-3 text-sm text-white shadow-modal">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden /> Sin conexión: puedes mirar esta pantalla, pero no guardar.
          </p>
        )}
      </div>
    </>
  );
}

function Skeleton() {
  const block = "animate-pulse rounded-2xl bg-gray-100";
  return (
    <div aria-hidden className="absolute -inset-x-4 inset-y-0 z-[35] flex flex-col gap-4 overflow-hidden bg-white px-4 pt-5 sm:-inset-x-8 sm:gap-6 sm:px-8 sm:pt-10">
      <div className={`${block} h-8 w-44 shrink-0 rounded-lg`} />
      <div className={`${block} h-12 shrink-0`} />
      <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className={`${block} h-24`} />)}
      </div>
      <div className={`${block} h-64 shrink-0`} />
    </div>
  );
}
