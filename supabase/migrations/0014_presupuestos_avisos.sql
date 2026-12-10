-- Presupuestos por categoría y notificaciones en el móvil.
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0013).

-- Presupuesto de gasto por categoría, para cada periodo de nómina ("Restaurantes: 150 € al mes").
create table if not exists public.budgets (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  category   text not null,
  amount     numeric(12, 2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  constraint budgets_user_category unique (user_id, category)
);

-- Dispositivos que reciben avisos (Web Push). Uno por iPhone/navegador.
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- Qué avisos quiere recibir (una fila por usuario; si no hay, todos activados).
create table if not exists public.notification_prefs (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  tasks      boolean not null default true,
  budgets    boolean not null default true,
  vacations  boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Avisos ya enviados, para no repetirlos (la tarea programada pasa cada 15 minutos).
create table if not exists public.notification_log (
  id      uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key     text not null,
  title   text not null,
  body    text,
  sent_at timestamptz not null default now(),
  constraint notification_log_user_key unique (user_id, key)
);
create index if not exists notification_log_user_sent_idx on public.notification_log (user_id, sent_at desc);

do $$
declare t text;
begin
  foreach t in array array['budgets', 'push_subscriptions', 'notification_prefs', 'notification_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "solo propietario" on public.%I', t);
    execute format('create policy "solo propietario" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
