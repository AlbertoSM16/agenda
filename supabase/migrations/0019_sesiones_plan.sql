-- Plan semanal: cambios para un día concreto (la serie de este martes, la tirada de este domingo, una semana de descarga…).
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0018).
--
-- training_plan sigue siendo la rutina tipo (un día de la semana = una sesión).
-- training_sessions manda sobre ella en su fecha. Lo que se deja a null se toma de la rutina:
--   así, una semana de descarga solo necesita la nota, y los pesos se cambian en un único sitio.

create table if not exists public.training_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  date       date not null,
  sport      text check (sport in ('bici', 'carrera', 'gimnasio', 'natacion', 'otro', 'descanso')),
  title      text,
  details    text,
  note       text,
  created_at timestamptz not null default now(),
  constraint training_sessions_user_date unique (user_id, date)
);

alter table public.training_sessions enable row level security;
drop policy if exists "solo propietario" on public.training_sessions;
create policy "solo propietario" on public.training_sessions
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.training_sessions to authenticated;
