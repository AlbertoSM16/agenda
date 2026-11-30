-- Recordatorios en tareas (vía Google Calendar) y lista del súper en Compras.
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0009).

-- Tareas: hora y aviso. Si tienen fecha y hora, se copian a Google Calendar con un aviso.
--   reminder_minutes: null = aviso predeterminado de Google, -1 = sin aviso, n >= 0 = n minutos antes.
--   kind = 'compra': recordatorio de "Hacer la compra" (lleva la lista del súper en el aviso).
alter table public.tasks
  add column if not exists due_time         time,
  add column if not exists reminder_minutes integer check (reminder_minutes >= -1),
  add column if not exists google_event_id  text,
  add column if not exists kind             text not null default 'tarea' check (kind in ('tarea', 'compra'));

-- Compras: 'deseos' = lista de deseos de siempre; 'super' = lista rápida del súper.
alter table public.shopping_items
  add column if not exists list text not null default 'deseos' check (list in ('deseos', 'super'));

create index if not exists shopping_user_list_idx on public.shopping_items (user_id, list, status);
