-- Recordatorio de la compra en el iPhone (app Atajos).
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0010).
--
-- El Atajo no puede iniciar sesión, así que lee la lista del súper con una clave secreta
-- (token) que se genera en Compras. La función solo devuelve la lista del dueño de esa clave.

create table if not exists public.shortcut_tokens (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  token      text not null unique,
  created_at timestamptz not null default now()
);

alter table public.shortcut_tokens enable row level security;
drop policy if exists "solo propietario" on public.shortcut_tokens;
create policy "solo propietario" on public.shortcut_tokens
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.shortcut_tokens to authenticated;

-- Lista del súper pendiente + recordatorio "Hacer la compra" del dueño de la clave.
-- Devuelve null si la clave no existe. security definer: se salta RLS, pero filtra por el dueño.
create or replace function public.shortcut_super_list(p_token text)
returns json
language sql
stable
security definer
set search_path = public
as $$
  with owner as (
    select user_id from public.shortcut_tokens
    where token = p_token and length(p_token) >= 32
  )
  select case when not exists (select 1 from owner) then null else json_build_object(
    'items', coalesce((
      select json_agg(
        case when coalesce(s.notes, '') = '' then s.name else s.name || ' (' || s.notes || ')' end
        order by s.created_at)
      from public.shopping_items s
      where s.user_id = (select user_id from owner) and s.list = 'super' and s.status = 'pendiente'
    ), '[]'::json),
    'reminder', (
      select json_build_object('title', t.title, 'due_date', t.due_date, 'due_time', t.due_time)
      from public.tasks t
      where t.user_id = (select user_id from owner) and t.kind = 'compra' and t.status <> 'hecha'
      order by t.due_date nulls last
      limit 1
    )
  ) end;
$$;

revoke all on function public.shortcut_super_list(text) from public;
grant usage on schema public to anon;
grant execute on function public.shortcut_super_list(text) to anon, authenticated;
