import { dbError } from "@/lib/db";
import Link from "next/link";
import { BellPlus } from "lucide-react";
import { reminderUrl } from "@/lib/reminders";
import { createClient } from "@/lib/supabase/server";
import { fmtDate, todayISO } from "@/lib/format";
import { PRIORITIES, REMINDER_OPTIONS, type Task } from "@/lib/types";
import { saveTask, toggleTask } from "@/lib/actions";
import { DbError, Empty, Field, PageHeader, Tabs } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";

type SP = Promise<{ ver?: string; edit?: string; gcal?: string }>;

const STATUS_LABEL: Record<Task["status"], string> = { pendiente: "Pendiente", en_curso: "En curso", hecha: "Hecha" };

export default async function TasksPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ver = sp.ver === "hechas" || sp.ver === "todas" ? sp.ver : "pendientes";
  const today = todayISO();
  const supabase = await createClient();

  let query = supabase.from("tasks").select("*");
  if (ver === "pendientes") query = query.neq("status", "hecha");
  if (ver === "hechas") query = query.eq("status", "hecha");
  query = ver === "hechas"
    ? query.order("completed_at", { ascending: false }).limit(200)
    : query.order("due_date", { ascending: true, nullsFirst: false });

  const [mainRes, editRes, googleRes] = await Promise.all([
    query,
    sp.edit ? supabase.from("tasks").select("*").eq("id", sp.edit).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("google_accounts").select("email").maybeSingle(),
  ]);
  const google = !!googleRes.data;
  const tasks = (mainRes.data ?? []) as Task[];
  if (ver !== "hechas") {
    tasks.sort((a, b) =>
      (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || PRIORITIES[a.priority].order - PRIORITIES[b.priority].order,
    );
  }
  const editing = editRes.data as Task | null;
  const back = `/tareas?ver=${ver}`;

  return (
    <div>
      <DbError message={dbError(mainRes, editRes)} />
      <PageHeader title="Tareas">
        <Tabs
          items={[
            { href: "/tareas?ver=pendientes", label: "Pendientes", active: ver === "pendientes" },
            { href: "/tareas?ver=hechas", label: "Hechas", active: ver === "hechas" },
            { href: "/tareas?ver=todas", label: "Todas", active: ver === "todas" },
          ]}
        />
      </PageHeader>

      {sp.gcal === "error_sync" && (
        <p className="notice-error mb-4">La tarea se guardó, pero falló el aviso en Google Calendar. Prueba a reconectar la cuenta en Agenda.</p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          {tasks.length === 0 ? (
            <Empty>No hay tareas aquí</Empty>
          ) : (
            <ul className="divide-y divide-gray-100">
              {tasks.map((t) => {
                const done = t.status === "hecha";
                const overdue = !done && t.due_date !== null && t.due_date < today;
                return (
                  <li key={t.id} className="flex flex-wrap items-start gap-3 py-3">
                    <form action={toggleTask}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="done" value={done ? "0" : "1"} />
                      <input type="hidden" name="back" value={back} />
                      <button
                        className={`mt-0.5 flex h-5 w-5 items-center justify-center rounded border text-xs ${
                          done ? "border-emerald-500 bg-emerald-500 text-white" : "border-gray-300 hover:bg-emerald-50"
                        }`}
                        title={done ? "Marcar como pendiente" : "Marcar como hecha"}
                      >
                        {done && "✓"}
                      </button>
                    </form>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm font-medium ${done ? "text-gray-400 line-through" : ""}`}>{t.title}</p>
                      {t.description && <p className="whitespace-pre-wrap text-xs text-gray-500">{t.description}</p>}
                      <div className="mt-1 flex flex-wrap gap-1">
                        <span className={`badge ${PRIORITIES[t.priority].color}`}>{PRIORITIES[t.priority].label}</span>
                        {t.status === "en_curso" && <span className="badge bg-sky-50 text-sky-700">En curso</span>}
                        {t.due_date && (
                          <span className={`badge ${overdue ? "bg-red-600 text-white" : "bg-gray-100 text-gray-700"}`}>
                            {overdue ? "Vencida · " : ""}{t.due_date === today ? "Hoy" : fmtDate(t.due_date)}
                            {t.due_time && ` · ${t.due_time.slice(0, 5)}`}
                          </span>
                        )}
                        {t.google_event_id && !done && (
                          <span className="badge bg-emerald-50 text-emerald-700" title="Con aviso en Google Calendar">Aviso ✓</span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      {!done && (
                        <a href={reminderUrl(t)} className="btn btn-sm" title="Crear en Recordatorios del iPhone" aria-label="Crear en Recordatorios del iPhone">
                          <BellPlus className="h-3.5 w-3.5 text-sky-600" /><span className="hidden sm:inline">Recordatorio</span>
                        </a>
                      )}
                      <Link href={`${back}&edit=${t.id}`} className="btn btn-sm">Editar</Link>
                      <DeleteButton table="tasks" id={t.id} back={back} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <form action={saveTask} className="card h-fit flex flex-col gap-3 lg:sticky lg:top-8" key={editing?.id ?? "new"}>
          <h2 className="h2">{editing ? "Editar tarea" : "Nueva tarea"}</h2>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          {editing && <input type="hidden" name="kind" value={editing.kind} />}
          <input type="hidden" name="back" value={back} />
          <Field label="Título *">
            <input className="input" name="title" required defaultValue={editing?.title} placeholder="¿Qué hay que hacer?" />
          </Field>
          <Field label="Descripción">
            <textarea className="input" name="description" rows={3} defaultValue={editing?.description ?? ""} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Fecha">
              <input className="input" type="date" name="due_date" defaultValue={editing?.due_date ?? ""} />
            </Field>
            <Field label="Hora">
              <input className="input" type="time" name="due_time" defaultValue={editing?.due_time?.slice(0, 5) ?? ""} />
            </Field>
          </div>
          <Field label={google ? "Aviso en el móvil (con fecha y hora)" : "Aviso (se aplica al conectar Google Calendar en Agenda)"}>
            <select className="input" name="reminder_minutes" defaultValue={editing ? (editing.reminder_minutes?.toString() ?? "") : "0"}>
              {REMINDER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.value === "0" ? "A la hora" : o.label}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Prioridad">
              <select className="input" name="priority" defaultValue={editing?.priority ?? "media"}>
                {Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
            <Field label="Estado">
              <select className="input" name="status" defaultValue={editing?.status ?? "pendiente"}>
                {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>
          <div className="flex gap-2">
            <SubmitButton>{editing ? "Guardar cambios" : "Añadir tarea"}</SubmitButton>
            {editing && <Link href={back} className="btn">Cancelar</Link>}
          </div>
        </form>
      </div>
    </div>
  );
}
