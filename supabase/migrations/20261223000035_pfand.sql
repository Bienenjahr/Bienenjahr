-- Pfand je Glas. Beim Verkauf wählt man mit oder ohne Pfand; es steht getrennt von den Einnahmen aus Honig.
alter table public.honey_jars add column deposit numeric(6, 2) not null default 0 check (deposit >= 0 and deposit <= 100);
alter table public.honey_sales add column deposit numeric(10, 2) not null default 0 check (deposit >= 0 and (kind = 'verkauf' or deposit = 0));
alter table public.honey_sale_items add column deposit numeric(10, 2) not null default 0;
grant insert (deposit), update (deposit) on public.honey_jars to authenticated;

-- Beide Funktionen bekommen eine Angabe mehr. Aufrufe ohne sie, etwa aus einer noch nicht aktualisierten App, gelten weiter als ohne Pfand.
drop function public.fill_honey(uuid, uuid, int, int, int, numeric, date, date, boolean);
create function public.fill_honey(_id uuid, _lot uuid, _containers int, _jar_g int, _jars int, _price numeric, _best_before date, _on date, _keep_rest boolean, _deposit numeric default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  l public.honey_lots;
  kg numeric;
  rest numeric;
  rest_id uuid;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into l from public.honey_lots where id = _lot and owner_id = me for update;
  if not found then raise exception 'HONEY_KG'; end if;
  if exists (select 1 from public.honey_jars where id = _id and owner_id = me) then return; end if;
  if _containers is null or _containers < 1 or _containers > l.containers then raise exception 'HONEY_KG'; end if;
  kg := _containers * l.kg_each;
  rest := kg - _jars * _jar_g / 1000.0;
  if rest is null or rest < 0 then raise exception 'HONEY_KG'; end if;
  if coalesce(_keep_rest, false) and rest > 0 then
    insert into public.honey_lots (owner_id, honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, rest_of)
      values (me, l.honey_type, l.harvest_year, 1, rest, l.water_content, l.state, _on, l.id) returning id into rest_id;
    kg := kg - rest;
  end if;
  update public.honey_lots set containers = containers - _containers, taken_kg = taken_kg + kg where id = l.id;
  insert into public.honey_jars (id, owner_id, lot_id, rest_lot_id, honey_type, harvest_year, water_content, jar_g, filled, stock, price, best_before, filled_on, containers, taken_kg, deposit)
    values (_id, me, l.id, rest_id, l.honey_type, l.harvest_year, l.water_content, _jar_g, _jars, _jars, coalesce(_price, 0), _best_before, _on, _containers, kg, coalesce(_deposit, 0));
end $$;

drop function public.sell_honey(uuid, text, text, date, numeric, jsonb);
-- _amount ist der Betrag für den Honig ohne Pfand
create function public.sell_honey(_id uuid, _kind text, _place text, _on date, _amount numeric, _items jsonb, _deposit boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  total constant numeric := case when _kind = 'verkauf' then round(coalesce(_amount, 0), 2) else 0 end;
  r record;
  listed numeric := 0;
  pieces int := 0;
  part numeric;
  open numeric := total;
  n int := 0;
  with_deposit constant boolean := _kind = 'verkauf' and coalesce(_deposit, false);
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(727004, hashtext(me::text));
  if exists (select 1 from public.honey_sales where id = _id and owner_id = me) then return; end if;
  if jsonb_typeof(_items) is distinct from 'array' or jsonb_array_length(_items) not between 1 and 200 then raise exception 'HONEY_STOCK'; end if;
  for r in select * from jsonb_to_recordset(_items) as x(id uuid, quantity int) loop
    update public.honey_jars set stock = stock - r.quantity where id = r.id and owner_id = me and r.quantity > 0 and stock >= r.quantity;
    if not found then raise exception 'HONEY_STOCK'; end if;
  end loop;
  insert into public.honey_sales (id, owner_id, kind, place, sold_on, amount)
    values (_id, me, _kind, case when _kind = 'verkauf' then _place end, _on, total);
  select sum(x.quantity * j.price), sum(x.quantity) into listed, pieces
    from jsonb_to_recordset(_items) as x(id uuid, quantity int) join public.honey_jars j on j.id = x.id;
  for r in select j.*, x.quantity from jsonb_to_recordset(_items) as x(id uuid, quantity int) join public.honey_jars j on j.id = x.id order by j.id loop
    n := n + 1;
    part := case when n = jsonb_array_length(_items) then open
      when listed > 0 then least(open, round(total * r.quantity * r.price / listed, 2))
      else least(open, round(total * r.quantity / pieces, 2)) end;
    open := open - part;
    insert into public.honey_sale_items (sale_id, owner_id, jars_id, honey_type, harvest_year, jar_g, quantity, amount, deposit)
      values (_id, me, r.id, r.honey_type, r.harvest_year, r.jar_g, r.quantity, part, case when with_deposit then r.quantity * r.deposit else 0 end);
  end loop;
  update public.honey_sales set deposit = (select sum(i.deposit) from public.honey_sale_items i where i.sale_id = _id) where id = _id and with_deposit;
end $$;

do $$ declare f text; begin
  foreach f in array array['fill_honey(uuid, uuid, int, int, int, numeric, date, date, boolean, numeric)', 'sell_honey(uuid, text, text, date, numeric, jsonb, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
