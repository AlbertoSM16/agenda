import { dbError } from "@/lib/db";
import Link from "next/link";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { eur, fmtDate } from "@/lib/format";
import { PRIORITIES, type ShoppingItem, type Task } from "@/lib/types";
import {
  addSuperItem, buyShoppingItem, clearSuperBought, regenerateShortcutToken, saveShoppingItem, saveTask, setShoppingStatus,
  toggleSuperItem,
} from "@/lib/actions";
import { DbError, Empty, Field, PageHeader, Tabs } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import DeleteButton from "@/components/DeleteButton";
import { Sheet } from "@/components/mobile";

type SP = Promise<{ edit?: string; lista?: string; gcal?: string }>;

export default async function ShoppingPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const lista = sp.lista === "deseos" ? "deseos" : "super";
  const supabase = await createClient();
  const [mainRes, reminderRes, tokenRes] = await Promise.all([
    supabase.from("shopping_items").select("*").eq("list", lista).order("created_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("kind", "compra").neq("status", "hecha").order("due_date").limit(1).maybeSingle(),
    lista === "super" ? supabase.from("shortcut_tokens").select("token").maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  const items = (mainRes.data ?? []) as ShoppingItem[];

  const tabs = (
    <Tabs
      items={[
        { href: "/compras", label: "Súper", active: lista === "super" },
        { href: "/compras?lista=deseos", label: "Deseos", active: lista === "deseos" },
      ]}
    />
  );
  const notice = sp.gcal === "error_sync" && (
    <p className="notice-error mb-4">Se guardó, pero falló la sincronización con Google Calendar. Prueba a reconectar la cuenta en Tareas.</p>
  );

  if (lista === "super") {
    const token = (tokenRes.data as { token: string } | null)?.token;
    const h = await headers();
    const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
    return (
      <SuperList
        items={items}
        reminder={reminderRes.data as Task | null}
        shortcutUrl={token ? `${origin}/api/compras/lista?token=${token}` : null}
        header={<PageHeader title="Compras">{tabs}</PageHeader>}
        notice={notice}
        error={dbError(mainRes, reminderRes, tokenRes)}
      />
    );
  }

  const back = "/compras?lista=deseos";
  const editing = sp.edit ? items.find((i) => i.id === sp.edit) ?? null : null;

  const pending = items
    .filter((i) => i.status === "pendiente")
    .sort((a, b) => PRIORITIES[a.priority].order - PRIORITIES[b.priority].order);
  const bought = items.filter((i) => i.status === "comprado").sort((a, b) => (b.purchased_at ?? "").localeCompare(a.purchased_at ?? ""));
  const discarded = items.filter((i) => i.status === "descartado");
  const total = pending.reduce((s, i) => s + Number(i.estimated_price ?? 0), 0);

  return (
    <div>
      <DbError message={dbError(mainRes)} />
      <PageHeader title="Compras">
        <span className="text-sm text-gray-700">{pending.length} pendientes · <b>{eur(total)}</b> estimado</span>
        {tabs}
      </PageHeader>
      {notice}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card">
            <h2 className="h2">Quiero comprar</h2>
            {pending.length === 0 ? (
              <Empty>Tu lista está vacía</Empty>
            ) : (
              <ul className="divide-y divide-gray-100">
                {pending.map((i) => (
                  <li key={i.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`badge ${PRIORITIES[i.priority].color}`}>{PRIORITIES[i.priority].label}</span>
                      <span className="flex-1 font-medium">
                        {i.url ? <a href={i.url} target="_blank" rel="noopener noreferrer" className="hover:text-gray-900 hover:underline">{i.name} ↗</a> : i.name}
                      </span>
                      {i.estimated_price !== null && <span className="text-sm text-gray-700">{eur(i.estimated_price)}</span>}
                    </div>
                    {i.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-gray-500">{i.notes}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <form action={buyShoppingItem} className="flex flex-wrap items-center gap-2 rounded-lg bg-surface p-1">
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="back" value={back} />
                        <input className="input w-24 py-1 max-md:min-h-11" name="price" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" placeholder="Precio" defaultValue={i.estimated_price ?? ""} aria-label="Precio pagado" />
                        <label className="flex items-center gap-1 text-xs text-gray-700 max-md:min-h-11 max-md:gap-2">
                          <input type="checkbox" name="register" defaultChecked className="max-md:h-5 max-md:w-5" /> Apuntar gasto
                        </label>
                        <SubmitButton className="btn btn-sm border-gray-900 text-emerald-700">✓ Comprado</SubmitButton>
                      </form>
                      <Link href={`${back}&edit=${i.id}`} scroll={false} className="btn btn-sm">Editar</Link>
                      <form action={setShoppingStatus}>
                        <input type="hidden" name="id" value={i.id} />
                        <input type="hidden" name="status" value="descartado" />
                        <input type="hidden" name="back" value={back} />
                        <SubmitButton className="btn btn-sm">Descartar</SubmitButton>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {bought.length > 0 && (
            <details className="card">
              <summary className="cursor-pointer font-semibold text-gray-900">Comprado ({bought.length})</summary>
              <ul className="mt-3 divide-y divide-gray-100">
                {bought.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="flex-1 text-gray-500 line-through">{i.name}</span>
                    {i.estimated_price !== null && <span className="text-gray-500">{eur(i.estimated_price)}</span>}
                    {i.purchased_at && <span className="text-xs text-gray-400">{fmtDate(i.purchased_at)}</span>}
                    <DeleteButton table="shopping_items" id={i.id} back={back} />
                  </li>
                ))}
              </ul>
            </details>
          )}

          {discarded.length > 0 && (
            <details className="card">
              <summary className="cursor-pointer font-semibold text-gray-900">Descartado ({discarded.length})</summary>
              <ul className="mt-3 divide-y divide-gray-100">
                {discarded.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <span className="flex-1 text-gray-500">{i.name}</span>
                    <form action={setShoppingStatus}>
                      <input type="hidden" name="id" value={i.id} />
                      <input type="hidden" name="status" value="pendiente" />
                      <input type="hidden" name="back" value={back} />
                      <SubmitButton className="btn btn-sm">Recuperar</SubmitButton>
                    </form>
                    <DeleteButton table="shopping_items" id={i.id} back={back} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <Sheet key={editing?.id ?? "new"} trigger="fab" title={editing ? "Editar artículo" : "Añadir a la lista"}
          defaultOpen={!!editing} closeHref={editing ? back : undefined}>
        <form action={saveShoppingItem} className="card h-fit flex flex-col gap-3 lg:sticky lg:top-8 max-md:border-0 max-md:p-0 max-md:shadow-none">
          <h2 className="h2 max-md:hidden">{editing ? "Editar artículo" : "Añadir a la lista"}</h2>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <input type="hidden" name="back" value={back} />
          <Field label="¿Qué quieres comprar? *">
            <input className="input" name="name" required defaultValue={editing?.name} placeholder="Auriculares, libro…" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Precio estimado (€)">
              <input className="input" name="estimated_price" type="text" inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" defaultValue={editing?.estimated_price ?? ""} />
            </Field>
            <Field label="Prioridad">
              <select className="input" name="priority" defaultValue={editing?.priority ?? "media"}>
                {Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Enlace">
            <input className="input" name="url" type="url" defaultValue={editing?.url ?? ""} placeholder="https://…" />
          </Field>
          <Field label="Notas">
            <textarea className="input" name="notes" rows={2} defaultValue={editing?.notes ?? ""} placeholder="Talla, color, tienda…" />
          </Field>
          <div className="flex gap-2">
            <SubmitButton>{editing ? "Guardar cambios" : "Añadir"}</SubmitButton>
            {editing && <Link href={back} className="btn max-md:hidden">Cancelar</Link>}
          </div>
        </form>
        </Sheet>
      </div>
    </div>
  );
}

/** Lista rápida del súper: añadir con una línea, tachar con un toque y recordatorio para hacer la compra. */
function SuperList({ items, reminder, shortcutUrl, header, notice, error }: {
  items: ShoppingItem[];
  reminder: Task | null;
  shortcutUrl: string | null;
  header: React.ReactNode;
  notice: React.ReactNode;
  error: string | null;
}) {
  const back = "/compras";
  const pending = items.filter((i) => i.status === "pendiente").reverse(); // en el orden en que se apuntaron
  const bought = items.filter((i) => i.status === "comprado");

  const row = (i: ShoppingItem, done: boolean) => (
    <li key={i.id} className="flex items-center gap-3 py-2.5 max-md:py-3">
      <form action={toggleSuperItem}>
        <input type="hidden" name="id" value={i.id} />
        <input type="hidden" name="done" value={done ? "0" : "1"} />
        <input type="hidden" name="back" value={back} />
        <button
          className={`tap flex h-5 w-5 items-center justify-center rounded border text-xs max-md:h-6 max-md:w-6 ${
            done ? "border-emerald-700 bg-emerald-700 text-white" : "border-gray-300 hover:border-gray-900"
          }`}
          title={done ? "Volver a la lista" : "Marcar como comprado"}
          aria-label={done ? `Volver a poner ${i.name} en la lista` : `Marcar ${i.name} como comprado`}
        >
          {done && "✓"}
        </button>
      </form>
      <span className={`min-w-0 flex-1 text-sm ${done ? "text-gray-400 line-through" : "font-medium text-gray-900"}`}>
        {i.name}
        {i.notes && <span className="ml-2 text-xs font-normal text-gray-500">{i.notes}</span>}
      </span>
      <DeleteButton table="shopping_items" id={i.id} back={back} />
    </li>
  );

  return (
    <div>
      <DbError message={error} />
      {header}
      {notice}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <form action={addSuperItem} className="flex flex-wrap gap-2">
            <input type="hidden" name="back" value={back} />
            <input className="input min-w-0 flex-1" name="name" required placeholder="Leche, pan, huevos…" aria-label="Qué hay que comprar" autoComplete="off" />
            <input className="input w-24 sm:w-32" name="notes" placeholder="Cantidad" aria-label="Cantidad o nota" autoComplete="off" />
            <SubmitButton>Añadir</SubmitButton>
          </form>

          {pending.length === 0 ? (
            <Empty>No falta nada en la lista del súper</Empty>
          ) : (
            <ul className="mt-3 divide-y divide-gray-100">{pending.map((i) => row(i, false))}</ul>
          )}

          {bought.length > 0 && (
            <div className="mt-4 border-t border-gray-200 pt-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-gray-500">En el carro ({bought.length})</p>
                <form action={clearSuperBought}>
                  <input type="hidden" name="back" value={back} />
                  <SubmitButton className="btn btn-sm">Vaciar comprados</SubmitButton>
                </form>
              </div>
              <ul className="divide-y divide-gray-100">{bought.map((i) => row(i, true))}</ul>
            </div>
          )}
        </section>

        <div className="flex h-fit flex-col gap-6 lg:sticky lg:top-8">
        <form action={saveTask} className="card flex flex-col gap-3" key={reminder?.id ?? "new"}>
          <h2 className="h2">Recordarme hacer la compra</h2>
          {reminder && <input type="hidden" name="id" value={reminder.id} />}
          <input type="hidden" name="kind" value="compra" />
          <input type="hidden" name="title" value={reminder?.title ?? "Hacer la compra"} />
          <input type="hidden" name="priority" value={reminder?.priority ?? "media"} />
          <input type="hidden" name="back" value={back} />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Día">
              <input className="input" type="date" name="due_date" required defaultValue={reminder?.due_date ?? ""} />
            </Field>
            <Field label="Hora">
              <input className="input" type="time" name="due_time" required defaultValue={reminder?.due_time?.slice(0, 5) ?? "18:00"} />
            </Field>
          </div>
          <input type="hidden" name="reminder_minutes" value="0" />
          <p className="text-xs text-gray-500">
            El Atajo del iPhone usa este día y hora para el aviso en Recordatorios. También lo verás en Tareas.
          </p>
          {reminder?.due_date && <span className="badge w-fit">Para el {fmtDate(reminder.due_date)}</span>}
          <div className="flex flex-wrap gap-2">
            <SubmitButton>{reminder ? "Cambiar recordatorio" : "Crear recordatorio"}</SubmitButton>
            {reminder && <DeleteButton table="tasks" id={reminder.id} back={back} />}
          </div>
        </form>

        <section className="card flex flex-col gap-3">
          <h2 className="h2 mb-0">Recordatorio en el iPhone</h2>
          {shortcutUrl ? (
            <>
              <Field label="Dirección para el Atajo (cópiala)">
                <input className="input font-mono text-xs" readOnly value={shortcutUrl} />
              </Field>
              <p className="text-xs text-gray-500">
                Es privada: quien la tenga puede ver tu lista del súper. Si se filtra, cámbiala.
              </p>
              <details className="text-xs text-gray-700">
                <summary className="cursor-pointer font-medium text-gray-900">Cómo crear el Atajo</summary>
                <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-4">
                  <li>En la app <b>Atajos</b>, pulsa <b>+</b> y llámalo «Hacer la compra».</li>
                  <li>Añade <b>Obtener contenido de URL</b> y pega la dirección.</li>
                  <li>Añade <b>Obtener valor del diccionario</b> tres veces, sobre «Contenido de la URL», con las claves <code>titulo</code>, <code>lista</code> y <code>fecha</code>.</li>
                  <li>Añade <b>Añadir recordatorio nuevo</b>: título = <code>titulo</code>; en «Mostrar más», notas = <code>lista</code> y alerta en la fecha = <code>fecha</code>.</li>
                  <li>Ejecútalo cuando quieras, o ponlo en <b>Automatización</b> (por ejemplo, cada sábado).</li>
                </ol>
              </details>
            </>
          ) : (
            <p className="text-xs text-gray-500">
              Crea una dirección privada para que un Atajo del iPhone lea esta lista y la guarde en Recordatorios.
            </p>
          )}
          <form action={regenerateShortcutToken}>
            <input type="hidden" name="back" value={back} />
            <SubmitButton
              className={shortcutUrl ? "btn btn-sm" : undefined}
              confirmText={shortcutUrl ? "La dirección actual dejará de funcionar y tendrás que pegar la nueva en el Atajo. ¿Seguir?" : undefined}
            >{shortcutUrl ? "Cambiar dirección" : "Crear dirección"}</SubmitButton>
          </form>
        </section>
        </div>
      </div>
    </div>
  );
}
