-- Apuntar gastos desde un Atajo del iPhone (Siri), sin abrir la app.
-- Ejecuta este fichero en Supabase → SQL Editor (después de 0012).
--
-- Usa la misma clave privada que el Atajo de la compra (tabla shortcut_tokens, migración 0011).
-- La función solo puede AÑADIR un gasto al dueño de la clave: no lee ni borra nada más.

create or replace function public.shortcut_add_expense(
  p_token          text,
  p_amount         numeric,
  p_description    text default null,
  p_category       text default null,  -- la que diga el Atajo (gana a todo)
  p_guess          text default null,  -- la que adivina la app por palabras clave (gasolina → Transporte…)
  p_date           date default null,
  p_payment_method text default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_desc text := nullif(btrim(p_description), '');
  v_cat  text := nullif(btrim(p_category), '');
  v_row  public.transactions;
begin
  select user_id into v_user from public.shortcut_tokens where token = p_token and length(p_token) >= 32;
  if v_user is null then
    return null;
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'Importe no válido' using errcode = '22023';
  end if;

  -- Sin categoría: la del último gasto con el mismo concepto ("Mercadona" → Supermercado)…
  if v_cat is null and v_desc is not null then
    select t.category into v_cat
    from public.transactions t
    where t.user_id = v_user and t.kind = 'gasto' and lower(t.description) = lower(v_desc)
    order by t.date desc, t.created_at desc
    limit 1;
  end if;
  -- …y si no hay ninguno, la que adivina la app; si tampoco, "Otros".
  v_cat := coalesce(v_cat, nullif(btrim(p_guess), ''), 'Otros');

  insert into public.transactions (user_id, kind, amount, category, description, date, payment_method)
  values (v_user, 'gasto', round(p_amount, 2), left(v_cat, 60), left(v_desc, 200),
          coalesce(p_date, current_date), nullif(btrim(p_payment_method), ''))
  returning * into v_row;

  return json_build_object(
    'id', v_row.id, 'amount', v_row.amount, 'category', v_row.category,
    'description', v_row.description, 'date', v_row.date
  );
end;
$$;

revoke all on function public.shortcut_add_expense(text, numeric, text, text, text, date, text) from public;
grant execute on function public.shortcut_add_expense(text, numeric, text, text, text, date, text) to anon, authenticated;
