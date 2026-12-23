-- Honiglager: Gebinde, abgefüllte Gläser, Ausbuchungen und Einnahmen. Alles davon sieht nur, wem es gehört, auch Admins nicht.
create table public.honey_lots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  honey_type text not null check (char_length(btrim(honey_type)) between 1 and 100),
  harvest_year int not null check (harvest_year between 2000 and 2100),
  containers int not null check (containers between 0 and 1000),
  kg_each numeric(8, 3) not null check (kg_each > 0 and kg_each <= 5000),
  water_content numeric(4, 1) check (water_content between 5 and 40),
  state text not null check (state in ('fluessig', 'geruehrt', 'fest')),
  stored_on date not null default current_date,
  note text check (char_length(note) <= 1000),
  taken_kg numeric(10, 3) not null default 0 check (taken_kg >= 0), -- schon abgefüllt, führt nur fill_honey
  rest_of uuid references public.honey_lots (id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.honey_jars (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  lot_id uuid references public.honey_lots (id) on delete set null,
  rest_lot_id uuid references public.honey_lots (id) on delete set null,
  honey_type text not null check (char_length(btrim(honey_type)) between 1 and 100),
  harvest_year int not null check (harvest_year between 2000 and 2100),
  water_content numeric(4, 1) check (water_content between 5 and 40),
  jar_g int not null check (jar_g between 1 and 20000),
  filled int not null check (filled between 1 and 10000),
  stock int not null check (stock >= 0),
  price numeric(8, 2) not null default 0 check (price >= 0 and price <= 10000),
  best_before date,
  filled_on date not null default current_date,
  containers int not null default 0,
  taken_kg numeric(10, 3) not null default 0,
  created_at timestamptz not null default now(),
  check (stock <= filled)
);
create table public.honey_sales (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('verkauf', 'verschenkt', 'eigenbedarf', 'verlust')),
  place text check (place in ('hof', 'markt', 'laden', 'andere')),
  sold_on date not null check (sold_on >= '2000-01-01'),
  amount numeric(10, 2) not null default 0 check (amount >= 0 and amount <= 1000000),
  created_at timestamptz not null default now(),
  check (kind = 'verkauf' or (amount = 0 and place is null))
);
-- Sorte und Größe stehen noch einmal hier, damit die Einnahmen auch nach dem Löschen einer Abfüllung stimmen
create table public.honey_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.honey_sales (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  jars_id uuid references public.honey_jars (id) on delete set null,
  honey_type text not null,
  harvest_year int not null,
  jar_g int not null,
  quantity int not null check (quantity > 0),
  amount numeric(10, 2) not null default 0
);
create index on public.honey_lots (owner_id);
create index on public.honey_lots (rest_of);
create index on public.honey_jars (owner_id);
create index on public.honey_jars (lot_id);
create index on public.honey_jars (rest_lot_id);
create index on public.honey_sales (owner_id, sold_on desc);
create index on public.honey_sale_items (sale_id);
create index on public.honey_sale_items (owner_id);
create index on public.honey_sale_items (jars_id);

revoke all on public.honey_lots, public.honey_jars, public.honey_sales, public.honey_sale_items from anon, authenticated;
grant all on public.honey_lots, public.honey_jars, public.honey_sales, public.honey_sale_items to service_role;
grant select on public.honey_lots, public.honey_jars, public.honey_sales, public.honey_sale_items to authenticated;
grant insert (id, honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, note) on public.honey_lots to authenticated;
grant update (honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, note) on public.honey_lots to authenticated;
grant delete on public.honey_lots to authenticated;
-- Gläser, die es schon vor dem Honiglager gab, trägt man direkt ein. Alles Weitere läuft über die Funktionen unten.
grant insert (id, honey_type, harvest_year, water_content, jar_g, filled, price, best_before, filled_on) on public.honey_jars to authenticated;
grant update (price, best_before) on public.honey_jars to authenticated;

alter table public.honey_lots enable row level security;
alter table public.honey_jars enable row level security;
alter table public.honey_sales enable row level security;
alter table public.honey_sale_items enable row level security;
create policy "Eigenes Honiglager" on public.honey_lots for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member())) with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Gläser" on public.honey_jars for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member())) with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Honigverkäufe" on public.honey_sales for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Verkaufsposten" on public.honey_sale_items for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()));

create function private.start_stock() returns trigger language plpgsql set search_path = '' as $$
begin new.stock := new.filled; return new; end $$;
revoke all on function private.start_stock() from public;
create trigger start_stock before insert on public.honey_jars for each row execute function private.start_stock();

-- Füllt Honig aus Gebinden in Gläser. Der Rest ist Verlust oder kommt als eigenes Gebinde zurück ins Lager.
-- Derselbe Aufruf mit derselben _id bucht nur einmal, falls die Antwort unterwegs verloren geht.
create function public.fill_honey(_id uuid, _lot uuid, _containers int, _jar_g int, _jars int, _price numeric, _best_before date, _on date, _keep_rest boolean)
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
  insert into public.honey_jars (id, owner_id, lot_id, rest_lot_id, honey_type, harvest_year, water_content, jar_g, filled, stock, price, best_before, filled_on, containers, taken_kg)
    values (_id, me, l.id, rest_id, l.honey_type, l.harvest_year, l.water_content, _jar_g, _jars, _jars, coalesce(_price, 0), _best_before, _on, _containers, kg);
end $$;

-- Nimmt eine Abfüllung zurück, solange noch kein Glas ausgebucht und der Rest unberührt ist
create function public.undo_fill(_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  j public.honey_jars;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into j from public.honey_jars where id = _id and owner_id = me for update;
  if not found then return; end if;
  if j.stock <> j.filled then raise exception 'HONEY_USED'; end if;
  if j.rest_lot_id is not null then
    delete from public.honey_lots where id = j.rest_lot_id and containers = 1 and taken_kg = 0;
    if not found then raise exception 'HONEY_USED'; end if;
  end if;
  update public.honey_lots set containers = containers + j.containers, taken_kg = greatest(0, taken_kg - j.taken_kg) where id = j.lot_id;
  delete from public.honey_jars where id = j.id;
end $$;

-- Bucht Gläser aus. _items: [{"id": Abfüllung, "quantity": Anzahl}]. Der tatsächlich eingenommene Betrag wird auf die Posten verteilt.
create function public.sell_honey(_id uuid, _kind text, _place text, _on date, _amount numeric, _items jsonb)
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
    insert into public.honey_sale_items (sale_id, owner_id, jars_id, honey_type, harvest_year, jar_g, quantity, amount)
      values (_id, me, r.id, r.honey_type, r.harvest_year, r.jar_g, r.quantity, part);
  end loop;
end $$;

-- Nimmt eine Ausbuchung zurück: Die Gläser stehen danach wieder im Lager
create function public.undo_sale(_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(727004, hashtext(auth.uid()::text));
  if not exists (select 1 from public.honey_sales where id = _id and owner_id = auth.uid()) then return; end if;
  update public.honey_jars j set stock = least(j.filled, j.stock + b.quantity)
    from (select jars_id, sum(quantity) as quantity from public.honey_sale_items where sale_id = _id group by jars_id) b where j.id = b.jars_id;
  delete from public.honey_sales where id = _id;
end $$;

do $$ declare f text; begin
  foreach f in array array['fill_honey(uuid, uuid, int, int, int, numeric, date, date, boolean)', 'undo_fill(uuid)', 'sell_honey(uuid, text, text, date, numeric, jsonb)', 'undo_sale(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
