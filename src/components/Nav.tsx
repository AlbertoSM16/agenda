"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays, CheckSquare, Dumbbell, LayoutGrid, MoreHorizontal, NotebookPen, ShoppingCart, Wallet, type LucideIcon,
} from "lucide-react";

type Counts = { events: number; tasks: number };
type Item = { href: string; label: string; icon: LucideIcon; badge?: keyof Counts; main?: boolean };

const LINKS: Item[] = [
  { href: "/", label: "Resumen", icon: LayoutGrid, main: true },
  { href: "/calendario", label: "Agenda", icon: CalendarDays, badge: "events", main: true },
  { href: "/tareas", label: "Tareas", icon: CheckSquare, badge: "tasks" },
  { href: "/finanzas", label: "Finanzas", icon: Wallet, main: true },
  { href: "/entrenos", label: "Entrenos", icon: Dumbbell, main: true },
  { href: "/notas", label: "Notas", icon: NotebookPen },
  { href: "/compras", label: "Compras", icon: ShoppingCart },
];

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

/** Pestañas de la barra superior (tablet y ordenador). */
export default function Nav({ counts }: { counts: Counts }) {
  const path = usePathname();
  return (
    <nav className="hidden items-center rounded-xl border border-gray-200 bg-surface p-1 md:flex" aria-label="Navegación principal">
      {LINKS.map(({ href, label, badge }) => {
        const active = isActive(path, href);
        const count = badge ? counts[badge] : 0;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
              active ? "bg-white text-gray-900 shadow-minimal" : "text-gray-500 hover:text-gray-900"
            }`}
          >
            {label}
            {count > 0 && <span className="rounded bg-gray-900 px-1 font-mono text-[10px] leading-4 text-white">{count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/** Barra inferior en móvil: 4 secciones principales + "Más". */
export function BottomNav({ counts }: { counts: Counts }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const extra = LINKS.filter((l) => !l.main);
  const extraActive = extra.some((l) => isActive(path, l.href));

  const cell = (active: boolean) =>
    `flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition-colors ${active ? "text-gray-900" : "text-gray-400"}`;

  return (
    <>
      {open && <button className="fixed inset-0 z-30 bg-gray-900/5 md:hidden" aria-label="Cerrar menú" onClick={() => setOpen(false)} />}
      {open && (
        <div className="fade-in fixed inset-x-4 bottom-20 z-40 rounded-2xl border border-gray-200 bg-white p-1.5 shadow-modal md:hidden">
          {extra.map(({ href, label, icon: Icon, badge }) => {
            const count = badge ? counts[badge] : 0;
            return (
              <Link key={href} href={href}
                className={`flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium ${isActive(path, href) ? "bg-surface text-gray-900" : "text-gray-600"}`}>
                <span className="flex items-center gap-3"><Icon className="h-4 w-4" aria-hidden />{label}</span>
                {count > 0 && <span className="rounded bg-gray-900 px-1.5 font-mono text-[11px] text-white">{count}</span>}
              </Link>
            );
          })}
        </div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-gray-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Navegación principal">
        {LINKS.filter((l) => l.main).map(({ href, label, icon: Icon, badge }) => {
          const count = badge ? counts[badge] : 0;
          return (
            <Link key={href} href={href} className={cell(isActive(path, href))} aria-current={isActive(path, href) ? "page" : undefined}>
              <span className="relative">
                <Icon className="h-5 w-5" aria-hidden />
                {count > 0 && <span className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-gray-900 ring-2 ring-white" />}
              </span>
              {label}
            </Link>
          );
        })}
        <button type="button" onClick={() => setOpen((o) => !o)} className={cell(open || extraActive)} aria-expanded={open}>
          <span className="relative">
            <MoreHorizontal className="h-5 w-5" aria-hidden />
            {counts.tasks > 0 && <span className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-gray-900 ring-2 ring-white" />}
          </span>
          Más
        </button>
      </nav>
    </>
  );
}
