import type { Task } from "./types";

/** Nombre exacto del atajo de iOS que crea el recordatorio (ver README → "Recordatorios del iPhone"). */
export const SHORTCUT_NAME = "Agenda a Recordatorios";

/** Hora del aviso si la tarea no tiene hora. */
const DEFAULT_TIME = "09:00";

/** Enlace que abre el atajo en el iPhone con los datos de la tarea en JSON. */
export function reminderUrl(t: Pick<Task, "title" | "description" | "due_date" | "due_time" | "priority">) {
  const data = {
    titulo: t.title,
    notas: t.description ?? "",
    fecha: t.due_date ? `${t.due_date.slice(0, 10)} ${t.due_time?.slice(0, 5) ?? DEFAULT_TIME}` : "",
    prioridad: t.priority,
  };
  const params = new URLSearchParams({ name: SHORTCUT_NAME, input: "text", text: JSON.stringify(data) });
  // Atajos espera %20 en lugar de "+" para los espacios.
  return `shortcuts://run-shortcut?${params.toString().replace(/\+/g, "%20")}`;
}
