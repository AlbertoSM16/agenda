-- Categorías de comer fuera:
--   · "Bares" y "Restaurantes" se juntan en "Bares y restaurantes".
--   · Nueva categoría "Desayunos y comida para llevar" (desayunos, cafés, churros, kebab, pizza, Glovo…).
-- Se puede ejecutar más de una vez sin problema.

-- 1) Desayunos y comida para llevar: se mueven por el concepto.
update transactions set category = 'Desayunos y comida para llevar'
  where kind = 'gasto'
    and category in ('Bares', 'Restaurantes')
    and (
      description ~* '(desayuno|^yuno$|churro|tostada|napolitana|cookie|kebab|pizza|hamburguesa|burger|sushi|glovo|just eat|uber eats|para llevar)'
      or description ~* '^caf[eé]$'
    );

-- 2) El resto de Bares y Restaurantes pasa a la categoría unida.
update transactions set category = 'Bares y restaurantes'
  where kind = 'gasto' and category in ('Bares', 'Restaurantes');
update recurring_transactions set category = 'Bares y restaurantes'
  where kind = 'gasto' and category in ('Bares', 'Restaurantes');

-- 3) Presupuestos: los de Bares y Restaurantes se suman en uno solo.
insert into budgets (user_id, category, amount)
  select user_id, 'Bares y restaurantes', sum(amount)
  from budgets where category in ('Bares', 'Restaurantes')
  group by user_id
on conflict (user_id, category) do update set amount = budgets.amount + excluded.amount;

delete from budgets where category in ('Bares', 'Restaurantes');
