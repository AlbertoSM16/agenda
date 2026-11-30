-- Saldos de partida (cuadre) y nuevo tipo de movimiento "inversion".
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0001–0007).

-- 1) "inversion" como cuarto tipo de movimiento (separado de "ahorro").
alter table public.transactions drop constraint if exists transactions_kind_check;
alter table public.transactions
  add constraint transactions_kind_check check (kind in ('gasto', 'ingreso', 'ahorro', 'inversion'));

alter table public.recurring_transactions drop constraint if exists recurring_transactions_kind_check;
alter table public.recurring_transactions
  add constraint recurring_transactions_kind_check check (kind in ('gasto', 'ingreso', 'ahorro', 'inversion'));

-- 2) Lo que estaba apuntado como ahorro con categoría "Inversión" pasa a ser inversión.
update public.transactions           set kind = 'inversion' where kind = 'ahorro' and category ilike 'inversi%';
update public.recurring_transactions set kind = 'inversion' where kind = 'ahorro' and category ilike 'inversi%';

-- 3) Saldos de partida: lo que había en cuenta, ahorrado e invertido al empezar el día "as_of".
--    La app calcula el saldo actual sumando los movimientos desde esa fecha (incluida).
create table public.finance_balances (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  as_of      date not null default current_date,
  cash       numeric(12, 2) not null default 0,
  savings    numeric(12, 2) not null default 0,
  investment numeric(12, 2) not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.finance_balances enable row level security;
create policy "solo propietario" on public.finance_balances
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.finance_balances to authenticated;
