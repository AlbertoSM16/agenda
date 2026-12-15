import { ArrowRight } from "lucide-react";
import Link from "next/link";

/** Título de página con subtítulo opcional y acciones a la derecha. */
export function PageHeader({ title, subtitle, eyebrow, children }: {
  title: string; subtitle?: React.ReactNode; eyebrow?: string; children?: React.ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-col justify-between gap-3 sm:mb-8 sm:flex-row sm:items-end sm:gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-medium uppercase tracking-wider text-gray-500">{eyebrow}</p>}
        <h1 className="text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-xs text-gray-500">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-sm text-gray-400">{children}</p>;
}

export function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

/** Selector de pestañas (filtros) con el estilo de "pastilla" del menú. */
export function Tabs({ items }: { items: { href: string; label: React.ReactNode; active: boolean }[] }) {
  return (
    <div className="no-scrollbar flex gap-0.5 overflow-x-auto rounded-xl border border-gray-200 bg-surface p-1 text-xs">
      {items.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "true" : undefined}
          className={`flex items-center whitespace-nowrap rounded-lg px-3 py-1.5 font-medium max-md:min-h-11 transition-all ${
            t.active ? "bg-white text-gray-900 shadow-minimal" : "text-gray-500 hover:text-gray-900"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}

/**
 * Colores de acento. La interfaz es monocroma: los acentos de sección (indigo, amber) son tinta,
 * y solo los que informan (ingreso, gasto, ahorro, inversión) llevan color, como un punto discreto.
 */
export const ACCENTS = {
  indigo: { dot: "", text: "text-gray-500", pill: "border border-gray-200 bg-white text-gray-600" },
  amber: { dot: "", text: "text-gray-500", pill: "border border-gray-200 bg-white text-gray-600" },
  emerald: { dot: "bg-emerald-500", text: "text-gray-500", pill: "border border-emerald-200 bg-emerald-50 text-emerald-700" },
  rose: { dot: "bg-red-500", text: "text-gray-500", pill: "border border-red-200 bg-red-50 text-red-700" },
  sky: { dot: "bg-sky-500", text: "text-gray-500", pill: "border border-sky-200 bg-sky-50 text-sky-700" },
  violet: { dot: "bg-violet-500", text: "text-gray-500", pill: "border border-violet-200 bg-violet-50 text-violet-700" },
} as const;

/** Tarjeta de cifra (KPI), sobre fondo gris claro como en el modelo. */
export function Kpi({
  label, value, hint, icon, accent = "indigo", href, extra,
}: {
  label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode;
  accent?: keyof typeof ACCENTS; href?: string; extra?: React.ReactNode;
}) {
  const a = ACCENTS[accent];
  const body = (
    <>
      <div className="mb-1 flex items-center justify-between gap-2 sm:mb-2">
        <span className="truncate text-xs text-gray-500 max-md:whitespace-normal sm:text-sm">{label}</span>
        {a.dot ? <span className={`h-2 w-2 shrink-0 rounded-full ${a.dot}`} /> : icon && <span className="shrink-0 text-gray-400 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>}
      </div>
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-mono text-lg font-semibold tracking-tight text-gray-900 sm:text-[1.7rem]">{value}</span>
        {extra && <span className={`rounded-md px-1.5 py-0.5 font-mono text-2xs ${a.pill}`}>{extra}</span>}
      </div>
      {hint && <p className="mt-1 truncate max-md:line-clamp-2 max-md:whitespace-normal text-2xs text-gray-500 sm:mt-2 sm:text-xs">{hint}</p>}
    </>
  );
  const cls = "block rounded-2xl border border-gray-200 bg-surface p-3.5 transition-colors sm:p-5";
  return href ? <Link href={href} className={`${cls} hover:border-gray-300`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Cabecera de tarjeta con enlace opcional ("Ver todo →"). */
export function CardTitle({ title, href, linkLabel = "Ver todo", children }: {
  title: string; accent?: keyof typeof ACCENTS; href?: string; linkLabel?: string; children?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
      {children}
      {href && (
        <Link href={href} className="tap flex shrink-0 items-center gap-1 text-xs text-gray-500 transition-colors hover:text-gray-900">
          {linkLabel} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      )}
    </div>
  );
}

export function DbError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="notice-error mb-4">⚠️ {message}</p>;
}
