-- Planes: reparte lo ahorrado entre viajes, escapadas u otros planes.
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0016).
--
-- plans: cada plan tiene lo que has apartado para él (allocated) y, si quieres, un objetivo (target) y una fecha.
--   El ahorro libre = ahorro total − lo apartado en planes activos (menos lo que ya gastaste de cada uno).
--   done = plan terminado: lo que quedaba apartado vuelve al ahorro libre.
-- transactions.plan_id: un gasto pagado con lo ahorrado puede ir contra un plan (se descuenta de lo apartado).

create table if not exists public.plans (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  name       text not null,
  kind       text not null default 'viaje' check (kind in ('viaje', 'escapada', 'otro')),
  target     numeric(12, 2) check (target is null or target > 0),
  allocated  numeric(12, 2) not null default 0 check (allocated >= 0),
  start_date date,
  notes      text,
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists plans_user_idx on public.plans (user_id, done, start_date);

alter table public.plans enable row level security;
drop policy if exists "solo propietario" on public.plans;
create policy "solo propietario" on public.plans
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.plans to authenticated;

alter table public.transactions add column if not exists plan_id uuid references public.plans on delete set null;
create index if not exists transactions_plan_idx on public.transactions (plan_id) where plan_id is not null;
