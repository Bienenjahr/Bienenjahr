-- Statistik der App: nur gerundete Summen aus allen Vereinen, ohne Rückschluss auf einzelne Mitglieder.
--   1. Eine Zahl erscheint erst, wenn mindestens 5 Mitglieder dazu beitragen.
--   2. Kommt mehr als die Hälfte von einem einzigen Mitglied, bleibt sie verborgen.
--   3. Völker und Einträge sind auf 5 gerundet, Honig auf 10 kg. Genaue Werte werden nirgends abgelegt.
--   4. Neue Werte gibt es höchstens einmal in der Woche. Ändert sich die Zahl der Beitragenden nur um 1 oder 2,
--      bleibt der alte Wert stehen: Sonst wäre am Sprung ablesbar, was ein neues Mitglied mitbringt.
create table private.stats (
  key text primary key,
  members int not null,
  value numeric not null,
  at timestamptz not null default now()
);
alter table private.stats enable row level security;
revoke all on private.stats from public;

create function private.refresh_stats(_now boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  this_year constant int := extract(year from now() at time zone 'Europe/Berlin');
  r record;
begin
  if not _now and exists (select 1 from private.stats where key = 'mitglieder' and at > now() - interval '6 days 12 hours') then return; end if;
  for r in
    with colony as (select id, owner_id, is_split, status, archive_reason, archived_at from public.colonies),
    entry as (
      select 'voelker' as key, owner_id, 1::numeric as v from colony where status = 'active'
      union all select case when is_split then 'ableger' else 'wirtschaft' end, owner_id, 1 from colony where status = 'active'
      union all select 'verluste_' || extract(year from archived_at at time zone 'Europe/Berlin'), owner_id, 1 from colony where archive_reason = 'lost' and archived_at is not null
      union all select 'durchsichten_' || extract(year from i.inspected_on), c.owner_id, 1 from public.hive_inspections i join colony c on c.id = i.colony_id
      union all select 'zaehlungen_' || extract(year from m.counted_on), c.owner_id, 1 from public.mite_counts m join colony c on c.id = m.colony_id
      union all select 'behandlungen_' || extract(year from t.treated_on), c.owner_id, 1 from public.mite_treatments t join colony c on c.id = t.colony_id
      union all select 'koeniginnen_' || extract(year from k.changed_on), c.owner_id, 1 from public.queen_changes k join colony c on c.id = k.colony_id
      union all select 'honig_' || extract(year from h.harvested_on), c.owner_id, h.amount_kg from public.honey_harvests h join colony c on c.id = h.colony_id
    ),
    person as (select key, owner_id, sum(v) as v from entry group by key, owner_id),
    total as (select key, count(*)::int as members, sum(v) as v, max(v) as top from person group by key),
    fit as (
      select key, members, case when key like 'honig%' then greatest(10, round(v / 10) * 10) else greatest(5, round(v / 5) * 5) end as value
      from total
      where members >= 5 and top * 2 <= v
        and (key !~ '_\d+$' or substring(key from '\d+$')::int between this_year - 4 and this_year)
    )
    select coalesce(f.key, s.key) as key, f.members, f.value from fit f
    full join (select key from private.stats where key not in ('mitglieder', 'vereine')) s on s.key = f.key
  loop
    if r.members is null then
      delete from private.stats where key = r.key;
    else
      insert into private.stats as s (key, members, value) values (r.key, r.members, r.value)
      on conflict (key) do update set members = excluded.members, value = excluded.value, at = now()
        where s.members = excluded.members or abs(s.members - excluded.members) >= 3;
    end if;
  end loop;
  insert into private.stats as s (key, members, value)
    select 'mitglieder', 0, count(*) from public.profiles where status = 'active'
    union all select 'vereine', 0, count(*) from public.clubs
  on conflict (key) do update set value = excluded.value, at = now();
end $$;
revoke all on function private.refresh_stats(boolean) from public;

-- Seite „Statistik“, für alle Angemeldeten. Fehlt eine der beiden Volksarten, fehlt auch die andere, sonst ließe sie sich ausrechnen.
create function public.app_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v from private.stats;
  if v ? 'wirtschaft' and v ? 'ableger' then
    v := v || jsonb_build_object('voelker', (v ->> 'wirtschaft')::numeric + (v ->> 'ableger')::numeric);
  else
    v := v - 'wirtschaft' - 'ableger';
  end if;
  return jsonb_build_object('at', (select at from private.stats where key = 'mitglieder'), 'values', v);
end $$;
revoke all on function public.app_stats() from public, anon;
grant execute on function public.app_stats() to authenticated;

-- Der tägliche Lauf stößt die Statistik mit an. Ein Fehler dort darf die Erinnerungen nicht stören.
create or replace function public.system_check(_ok boolean, _note text) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.runs (kind, ok, note) values ('erinnerungen', _ok, left(_note, 500));
  begin
    perform private.refresh_stats();
  exception when others then
    raise warning 'Statistik: %', sqlerrm;
  end;
  return private.problems();
end $$;

select private.refresh_stats(true);
