-- Calendario de vacaciones.
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0011).
--
-- vacations: periodos de días libres (de start_date a end_date, ambos incluidos).
--   kind: 'vacaciones' (cuentan para el cupo anual), 'asuntos' (asuntos propios),
--         'festivo' (no cuenta como día gastado) u 'otro' (puente, baja, viaje…).
-- vacation_allowance: días de vacaciones (laborables) que tienes cada año.

create table if not exists public.vacations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  title      text not null,
  kind       text not null default 'vacaciones' check (kind in ('vacaciones', 'asuntos', 'festivo', 'otro')),
  start_date date not null,
  end_date   date not null,
  notes      text,
  created_at timestamptz not null default now(),
  constraint vacations_range check (end_date >= start_date)
);

create index if not exists vacations_user_dates_idx on public.vacations (user_id, start_date, end_date);

alter table public.vacations enable row level security;
drop policy if exists "solo propietario" on public.vacations;
create policy "solo propietario" on public.vacations
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.vacations to authenticated;

create table if not exists public.vacation_allowance (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  year       smallint not null check (year between 2000 and 2100),
  days       numeric(5, 1) not null check (days >= 0),
  created_at timestamptz not null default now(),
  constraint vacation_allowance_user_year unique (user_id, year)
);

alter table public.vacation_allowance enable row level security;
drop policy if exists "solo propietario" on public.vacation_allowance;
create policy "solo propietario" on public.vacation_allowance
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.vacation_allowance to authenticated;
