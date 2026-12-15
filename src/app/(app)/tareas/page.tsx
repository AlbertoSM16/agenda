import { dbError } from "@/lib/db";
import Link from "next/link";
import { BellPlus } from "lucide-react";
import { reminderUrl } from "@/lib/reminders";
import { createClient } from "@/lib/supabase/server";
import { fmtDate, todayISO } from "@/lib/format";
import { PRIORITIES, REMINDER_OPTIONS, type Task } from "@/lib/types";
import { disconnectGoogle, saveTask, syncAllTasks, toggleTask } from "@/lib/actions";
import { googleConfigured } from "@/lib/google";
import { DbError, Empty, Field, PageHeader, Tabs } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";
import { Sheet } from "@/components/mobile";

type SP = Promise<{ ver?: string; edit?: string; gcal?: string; nuevo?: string }>;

const GCAL_MESSAGES: Record<string, { text: string; ok: boolean }> = {
  conectado: { text: "Google Calendar conectado. Las tareas con fecha y hora tendrán aviso en el móvil.", ok: true },
  sincronizado: { text: "Tareas pendientes sincronizadas con Google Calendar.", ok: true },
  desconectado: { text: "Google Calendar desconectado.", ok: true },
  cancelado: { text: "Conexión con Google cancelada.", ok: false },
  error: { text: "No se pudo conectar con Google. Inténtalo de nuevo.", ok: false },
  estado: { text: "No se pudo conectar: la sesión de conexión caducó o cambió de dominio. Abre la agenda siempre desde el mismo dominio y vuelve a intentarlo.", ok: false },
  token: { text: "Google rechazó las credenciales de la app. Revisa GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Vercel (deben ser del mismo cliente OAuth) y redespliega.", ok: false },
  sin_refresh: { text: "Google no devolvió el permiso permanente. Quita el acceso de la app en myaccount.google.com/permissions y vuelve a conectar.", ok: false },
  api: { text: "Google no deja leer tu calendario. Activa «Google Calendar API» en Google Cloud Console y, al conectar, marca todas las casillas de permisos.", ok: false },
  db: { text: "Google respondió bien, pero no se pudo guardar la cuenta. Ejecuta las migraciones 0002 y 0004 en el SQL Editor de Supabase.", ok: false },
  error_sync: { text: "La tarea se guardó, pero falló el aviso en Google Calendar. Prueba a reconectar la cuenta.", ok: false },
  noconfig: { text: "Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en las variables de entorno.", ok: false },
};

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
  const googleAccount = googleRes.data as { email: string | null } | null;
  const google = !!googleAccount;
  const gcalMsg = sp.gcal ? GCAL_MESSAGES[sp.gcal] : undefined;
  const tasks = (mainRes.data ?? []) as Task[];
  if (ver !== "hechas") {
    tasks.sort((a, b) =>
      (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || PRIORITIES[a.priority].order - PRIORITIES[b.priority].order,
    );
  }
  const editing = editRes.data as Task | null;
  const back = `/tareas?ver=${ver}`;

  return (
    <div className="flex flex-col">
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

      {gcalMsg && <p className={`mb-4 ${gcalMsg.ok ? "notice-ok" : "notice-error"}`}>{gcalMsg.text}</p>}

      <div className="card mb-6 flex flex-wrap items-center gap-3 py-3 max-md:order-last max-md:mb-0 max-md:mt-6">
        <span className="text-sm">
          <b>Google Calendar:</b>{" "}
          {googleAccount ? <>conectado{googleAccount.email ? ` (${googleAccount.email})` : ""}</> : "no conectado"}
          <span className="block text-xs text-gray-500 max-md:hidden">Las tareas con fecha y hora se copian a Google con aviso en el móvil.</span>
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {googleAccount ? (
            <>
              <form action={syncAllTasks}>
                <SubmitButton className="btn btn-sm">Sincronizar tareas</SubmitButton>
              </form>
              <form action={disconnectGoogle}>
                <SubmitButton className="btn btn-sm text-red-700" confirmText="¿Desconectar Google Calendar? Los avisos ya creados en Google se quedarán allí.">
                  Desconectar
                </SubmitButton>
              </form>
            </>
          ) : googleConfigured() ? (
            <a href="/api/google/connect" className="btn-primary btn-sm">Conectar Google Calendar</a>
          ) : (
            <span className="text-xs text-gray-500">Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET (ver README)</span>
          )}
        </div>
      </div>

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
                        className={`tap mt-0.5 flex h-5 w-5 items-center justify-center rounded border text-xs max-md:h-6 max-md:w-6 ${
                          done ? "border-emerald-700 bg-emerald-700 text-white" : "border-gray-300 hover:bg-emerald-50"
                        }`}
                        title={done ? "Marcar como pendiente" : "Marcar como hecha"}
                      >
                        {done && "✓"}
                      </button>
                    </form>
                    {/* En el móvil, tocar la tarea la abre para editarla; en el ordenador están los botones. */}
                    <Link href={`${back}&edit=${t.id}`} scroll={false} className="min-w-0 flex-1 md:pointer-events-none">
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
                    </Link>
                    <div className="flex gap-1">
                      {!done && (
                        <a href={reminderUrl(t)} className="btn btn-sm" title="Crear en Recordatorios del iPhone" aria-label="Crear en Recordatorios del iPhone">
                          <BellPlus className="h-3.5 w-3.5 text-sky-700" /><span className="hidden sm:inline">Recordatorio</span>
                        </a>
                      )}
                      <span className="flex gap-1 max-md:hidden">
                        <Link href={`${back}&edit=${t.id}`} className="btn btn-sm">Editar</Link>
                        <DeleteButton table="tasks" id={t.id} back={back} />
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <Sheet key={editing?.id ?? "new"} trigger="fab" title={editing ? "Editar tarea" : "Nueva tarea"}
          defaultOpen={!!editing || sp.nuevo === "1"} closeHref={editing || sp.nuevo ? back : undefined}>
        <form action={saveTask} className="card h-fit flex flex-col gap-3 lg:sticky lg:top-8 max-md:border-0 max-md:p-0 max-md:shadow-none">
          <h2 className="h2 max-md:hidden">{editing ? "Editar tarea" : "Nueva tarea"}</h2>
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
          <Field label={google ? "Aviso en el móvil (con fecha y hora)" : "Aviso (se aplica al conectar Google Calendar)"}>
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
            {editing && <Link href={back} className="btn max-md:hidden">Cancelar</Link>}
          </div>
        </form>
        {editing && (
          <div className="mt-3 flex justify-center md:hidden">
            <DeleteButton table="tasks" id={editing.id} back={back} />
          </div>
        )}
        </Sheet>
      </div>
    </div>
  );
}
