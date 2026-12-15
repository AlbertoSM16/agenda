"use client";

// Piezas para que la agenda se use como una app en el móvil. En el ordenador no cambian nada:
// la hoja enseña su contenido en su sitio (display: contents) y las pestañas no se ven.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";

const MOBILE = "(max-width: 767.98px)";

/** Cambia (o añade) un parámetro de una ruta interna, respetando el #ancla. */
function withQuery(path: string, key: string, value: string) {
  const [beforeHash, hash] = path.split("#");
  const [p, q = ""] = beforeHash.split("?");
  const params = new URLSearchParams(q);
  params.set(key, value);
  return `${p}?${params.toString()}${hash ? `#${hash}` : ""}`;
}

/**
 * Hoja que sube desde abajo en el móvil, para formularios. En el ordenador sus hijos se ven en su sitio, como siempre.
 * - trigger "fab": botón + flotante; un texto: botón normal en su sitio; sin trigger: solo se abre con `defaultOpen`.
 * - defaultOpen: abierta al cargar (al editar con ?edit=…). Pon `key` con el id que editas para que se reinicie.
 * - closeHref: al cerrarla, ir a esa dirección (para quitar ?edit=… y que el siguiente + sea un alta nueva).
 */
export function Sheet({ title, children, trigger, defaultOpen = false, closeHref }: {
  title: string; children: React.ReactNode; trigger?: "fab" | string; defaultOpen?: boolean; closeHref?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const router = useRouter();

  const close = () => {
    setOpen(false);
    if (closeHref) router.replace(closeHref, { scroll: false });
  };

  // Con la hoja abierta en el móvil: la página de detrás no se desplaza y Escape la cierra.
  useEffect(() => {
    if (!open || !window.matchMedia(MOBILE).matches) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      {trigger === "fab" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={title}
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+5rem)] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-gray-900 text-white shadow-modal transition-transform active:scale-95 md:hidden"
        >
          <Plus className="h-6 w-6" aria-hidden />
        </button>
      ) : trigger ? (
        <button type="button" onClick={() => setOpen(true)} className="btn w-full md:hidden">
          <Plus className="h-4 w-4" aria-hidden /> {trigger}
        </button>
      ) : null}

      {/* Al enviar el formulario se cierra; la página se recarga con los datos nuevos. */}
      <div
        onSubmitCapture={() => setOpen(false)}
        className={open
          ? "max-md:fixed max-md:inset-0 max-md:z-50 max-md:flex max-md:flex-col max-md:justify-end md:contents"
          : "max-md:hidden md:contents"}
      >
        <button type="button" aria-label="Cerrar" onClick={close} className="fade-in absolute inset-0 bg-gray-900/30 md:hidden" />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="max-md:sheet-up max-md:relative max-md:max-h-[92dvh] max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-t-3xl max-md:bg-white max-md:px-4 max-md:pb-[calc(env(safe-area-inset-bottom)+1.25rem)] max-md:shadow-modal md:contents"
        >
          <div className="sticky top-0 z-10 -mx-4 mb-1 bg-white px-4 pb-3 pt-2 md:hidden">
            <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-gray-200" />
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-gray-900">{title}</h2>
              <button type="button" onClick={close} aria-label="Cerrar" className="rounded-full bg-surface p-3.5 text-gray-500">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}

/**
 * Pestañas de sección solo para el móvil: cada bloque de la página lleva `data-panel="pestaña"` y en el móvil
 * solo se ve el de la pestaña activa. Los bloques sin data-panel se ven siempre. En el ordenador se ve todo.
 * La pestaña se guarda en ?vista=… y en los campos ocultos `back` de los formularios, para volver a ella al guardar.
 */
export function SectionTabs({ id, tabs, initial, children }: {
  id: string; tabs: { id: string; label: string }[]; initial: string; children: React.ReactNode;
}) {
  const [active, setActive] = useState(initial);

  const css = `@media ${MOBILE}{${tabs
    .map((t) => `[data-tabs="${id}"][data-active="${t.id}"] [data-panel]:not([data-panel~="${t.id}"]){display:none!important}`)
    .join("")}}`;

  const select = (tab: string) => {
    setActive(tab);
    const url = new URL(window.location.href);
    url.searchParams.set("vista", tab);
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
    document.querySelectorAll<HTMLInputElement>(`[data-tabs="${id}"] input[name="back"]`).forEach((el) => {
      el.value = withQuery(el.value, "vista", tab);
    });
    window.scrollTo({ top: 0 });
  };

  return (
    <div data-tabs={id} data-active={active} className="flex flex-col gap-4 sm:gap-6">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      <nav className="sticky top-0 z-20 -mx-4 -mt-1 bg-white/95 px-4 py-2 backdrop-blur md:hidden" aria-label="Apartados">
        <div className="flex gap-0.5 rounded-xl border border-gray-200 bg-surface p-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => select(t.id)}
              aria-current={active === t.id ? "page" : undefined}
              className={`min-h-11 flex-1 rounded-lg px-1 py-1.5 text-xs font-medium transition-all ${
                active === t.id ? "bg-white text-gray-900 shadow-minimal" : "text-gray-500"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>
      {children}
    </div>
  );
}

/**
 * Calendario del año: en el móvil se ve un solo mes en grande, con flechas; en el ordenador, los doce en cuadrícula.
 * Al pasar de enero o diciembre va al año anterior o siguiente (`prevHref` / `nextHref`).
 */
export function MonthPager({ months, initial, current, todayHref, prevHref, nextHref }: {
  months: { title: string; note?: string; content: React.ReactNode }[];
  initial: number;
  /** Índice del mes de hoy, o null si se está viendo otro año. */
  current: number | null;
  todayHref: string; prevHref: string; nextHref: string;
}) {
  const [active, setActive] = useState(initial);
  const arrow = "btn w-11 shrink-0 px-0";
  const left = <ChevronLeft className="h-5 w-5" aria-hidden />;
  const right = <ChevronRight className="h-5 w-5" aria-hidden />;

  return (
    <>
      <div className="mb-3 flex items-center gap-2 md:hidden">
        {active > 0
          ? <button type="button" onClick={() => setActive(active - 1)} className={arrow} aria-label="Mes anterior">{left}</button>
          : <Link href={prevHref} scroll={false} className={arrow} aria-label="Mes anterior">{left}</Link>}
        <p className="min-w-0 flex-1 text-center" aria-live="polite">
          <span className="block text-base font-semibold text-gray-900">{months[active].title}</span>
          {months[active].note && <span className="block text-xs text-teal-700">{months[active].note}</span>}
        </p>
        {active !== current && (current === null
          ? <Link href={todayHref} scroll={false} className="btn shrink-0">Hoy</Link>
          : <button type="button" onClick={() => setActive(current)} className="btn shrink-0">Hoy</button>)}
        {active < 11
          ? <button type="button" onClick={() => setActive(active + 1)} className={arrow} aria-label="Mes siguiente">{right}</button>
          : <Link href={nextHref} scroll={false} className={arrow} aria-label="Mes siguiente">{right}</Link>}
      </div>
      <div className="gap-x-4 gap-y-6 md:grid md:grid-cols-3 lg:grid-cols-4">
        {months.map((m, i) => <div key={m.title} className={i === active ? "" : "max-md:hidden"}>{m.content}</div>)}
      </div>
    </>
  );
}
