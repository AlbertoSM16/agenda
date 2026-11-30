-- Gastos pagados con lo ahorrado (regalos, viajes…).
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0001–0008).
-- Siguen contando como gasto, pero en los saldos se descuentan de lo ahorrado y no de la cuenta.
alter table public.transactions
  add column from_savings boolean not null default false;
