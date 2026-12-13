-- Categorías fijas: pasa las categorías escritas a mano a la lista fija de la app
-- (src/lib/types.ts → EXPENSE_CATEGORIES, INCOME_CATEGORIES, SAVINGS_CATEGORIES, INVESTMENT_CATEGORIES).
-- Se puede ejecutar más de una vez sin problema.

drop table if exists pg_temp.cat_map;
create temporary table cat_map (kind text, old text, new text);

insert into cat_map (kind, old, new) values
  -- Gastos
  ('gasto', 'Fruteria', 'Supermercado'),
  ('gasto', 'Frutería', 'Supermercado'),
  ('gasto', 'Comida', 'Restaurantes'),
  ('gasto', 'Comida para llevar', 'Restaurantes'),
  ('gasto', 'Cervezas', 'Bares'),
  ('gasto', 'Alsa', 'Transporte'),
  ('gasto', 'Bus', 'Transporte'),
  ('gasto', 'Gym', 'Deporte'),
  ('gasto', 'Barberia', 'Cuidado personal'),
  ('gasto', 'Barbería', 'Cuidado personal'),
  ('gasto', 'Play', 'Ocio'),
  ('gasto', 'Consola', 'Ocio'),
  ('gasto', 'Viaje', 'Viajes'),
  ('gasto', 'Ordenador', 'Tecnología'),
  ('gasto', 'Financiados', 'Tecnología'),
  ('gasto', 'Claude', 'Suscripciones'),
  ('gasto', 'Móvil', 'Facturas'),
  -- Ingresos
  ('ingreso', 'Nomina', 'Nómina'),
  ('ingreso', 'Regalo', 'Regalos'),
  ('ingreso', 'Tricount', 'Devoluciones'),
  -- Ahorro
  ('ahorro', 'Ahorro', 'Ahorro personal');

-- Movimientos y gastos fijos
update transactions t set category = m.new from cat_map m where t.kind = m.kind and t.category = m.old;
update recurring_transactions r set category = m.new from cat_map m where r.kind = m.kind and r.category = m.old;

-- Casos sueltos mal clasificados
update transactions set category = 'Deporte'
  where kind = 'gasto' and category = 'Salud' and description ilike 'gimnasio%';
update transactions set category = 'Bares'
  where kind = 'gasto' and category = 'Restaurantes' and description ilike 'cerveza%';
update transactions set category = 'Viajes'
  where kind = 'gasto' and category = 'Ocio' and description ilike 'hotel%';

-- Presupuestos (uno por categoría): si al renombrar coincide con otro, se queda con el límite mayor.
with renamed as (
  select b.id, b.user_id, coalesce(m.new, b.category) as category, b.amount
  from budgets b left join cat_map m on m.kind = 'gasto' and m.old = b.category
), keep as (
  select distinct on (user_id, category) id from renamed order by user_id, category, amount desc
)
delete from budgets where id not in (select id from keep);

update budgets b set category = m.new from cat_map m where m.kind = 'gasto' and b.category = m.old;

drop table cat_map;
