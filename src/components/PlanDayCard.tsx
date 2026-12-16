"use client";

// Un día de la planificación semanal. Al tocarlo se abre la sesión entera (hoja en el móvil, ventana en el ordenador),
// y desde ahí se puede cambiar solo ese día sin tocar la rutina.

import { useRef, useState } from "react";
import Link from "next/link";
import { Pencil, X } from "lucide-react";
import { saveSession } from "@/lib/actions-entrenos";
import { planLines, planSummary, type DayPlan } from "@/lib/plan";
import { SPORTS, type Sport } from "@/lib/types";
import SubmitButton from "@/components/SubmitButton";
import { Field } from "@/components/ui";

const icon = (p: DayPlan) => (p.sport === "descanso" ? "😴" : SPORTS[p.sport as Sport].icon);

export default function PlanDayCard({ date, label, heading, plan, changed, state, isToday, done, back }: {
  date: string;
  /** "MAR 22" en la tarjeta; "martes, 22 de diciembre" en la ventana. */
  label: string; heading: string;
  plan: DayPlan | null;
  /** Este día tiene cambios propios sobre la rutina. */
  changed: boolean;
  state: { text: string; cls: string };
  isToday: boolean;
  done: string | null;
  back: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const lines = planLines(plan?.details ?? null);
  const small = done ?? (planSummary(plan?.details ?? null) || plan?.note);

  return (
    <>
      <button
        type="button"
        onClick={() => { setEditing(false); dialog.current?.showModal(); }}
        aria-haspopup="dialog"
        className={`flex flex-col rounded-xl border border-gray-200 p-3 text-left transition-colors hover:border-gray-400 sm:p-3.5 ${isToday ? "bg-gray-100" : "bg-white"}`}
      >
        <span className={`mb-1 flex w-full flex-wrap items-center justify-between gap-x-1 whitespace-nowrap font-mono text-2xs ${state.cls}`}>
          <span>{label}</span>
          <span>{state.text}</span>
        </span>
        <span className="text-sm font-semibold text-gray-900">{plan ? `${icon(plan)} ${plan.title}` : "—"}</span>
        {small && <span className="mt-1 line-clamp-2 text-xs text-gray-500 md:line-clamp-4">{small}</span>}
      </button>

      <dialog
        ref={dialog}
        aria-label={heading}
        // Tocar fuera (el fondo es el propio <dialog>) la cierra.
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        className="plan-dialog w-full bg-white p-0 text-gray-900 shadow-modal backdrop:bg-gray-900/30 max-md:mb-0 max-md:max-h-[92dvh] max-md:max-w-none max-md:rounded-t-3xl md:max-w-lg md:rounded-2xl"
      >
        <div className="flex flex-col gap-4 px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-4 md:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-gray-500 first-letter:uppercase">{heading}</p>
              <h2 className="text-lg font-semibold">{plan ? `${icon(plan)} ${plan.title}` : "Día libre"}</h2>
            </div>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Cerrar" className="shrink-0 rounded-full bg-surface p-3.5 text-gray-500">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          {editing ? (
            <form action={saveSession} onSubmit={() => dialog.current?.close()} className="flex flex-col gap-3">
              <input type="hidden" name="date" value={date} />
              <input type="hidden" name="back" value={back} />
              <p className="text-xs text-gray-500">Solo cambia este día. Para cambiar todas las semanas, usa «Editar plan».</p>
              <Field label="Tipo">
                <select className="input" name="sport" defaultValue={plan?.sport ?? "gimnasio"}>
                  {(Object.keys(SPORTS) as Sport[]).map((s) => <option key={s} value={s}>{SPORTS[s].icon} {SPORTS[s].label}</option>)}
                  <option value="descanso">😴 Descanso</option>
                </select>
              </Field>
              <Field label="Título"><input className="input" name="title" required defaultValue={plan?.title ?? ""} /></Field>
              <Field label="Ejercicios (uno por línea)">
                <textarea className="input" name="details" rows={Math.min(9, Math.max(4, lines.length + 1))} defaultValue={plan?.details ?? ""} placeholder="Press banca · 4×6–8 · 60 kg" />
              </Field>
              <Field label="Nota"><input className="input" name="note" defaultValue={plan?.note ?? ""} placeholder="Descarga: una serie menos" /></Field>
              <div className="flex flex-wrap gap-2">
                <SubmitButton>Guardar este día</SubmitButton>
                <button type="button" onClick={() => setEditing(false)} className="btn">Cancelar</button>
                {changed && <button name="reset" value="1" formNoValidate className="btn text-red-700">Volver a la rutina</button>}
              </div>
            </form>
          ) : (
            <>
              {done && <p className="notice-ok">✓ Hecho: {done}</p>}
              {plan?.note && <p className="rounded-xl border border-gray-200 bg-surface px-3 py-2.5 text-sm">{plan.note}</p>}
              {lines.length > 0 && (
                <ul className="divide-y divide-gray-200">
                  {lines.map((l, i) => (
                    <li key={i} className="flex flex-col gap-0.5 py-2.5">
                      <span className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-medium">{l.name}</span>
                        {l.info[0] && <span className="shrink-0 text-right font-mono font-medium">{l.info[0]}</span>}
                      </span>
                      {l.info.length > 1 && <span className="text-xs text-gray-500">{l.info.slice(1).join(" · ")}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {!lines.length && !plan?.note && <p className="text-sm text-gray-500">{plan?.sport === "descanso" ? "Día de descanso." : "Sin detalles."}</p>}
              <div className="flex flex-wrap gap-2">
                {isToday && plan?.sport === "gimnasio" && <Link href="/entrenos?deporte=gimnasio&vista=historial#registro" onClick={() => dialog.current?.close()} className="btn-primary">Apuntar series</Link>}
                <button type="button" onClick={() => setEditing(true)} className="btn"><Pencil className="h-4 w-4" aria-hidden /> Cambiar este día</button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
