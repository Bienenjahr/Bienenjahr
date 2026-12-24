-- Statistik: Global Admins sehen die genauen, aktuellen Summen immer. Für alle anderen bleiben die Schutzregeln.
create function private.stat_entries() returns table (key text, owner_id uuid, v numeric)
language sql stable security definer set search_path = '' as $$
  with colony as (select id, owner_id, is_split, status, archive_reason, archived_at from public.colonies)
  select 'voelker', c.owner_id, 1::numeric from colony c where c.status = 'active'
  union all select case when c.is_split then 'ableger' else 'wirtschaft' end, c.owner_id, 1 from colony c where c.status = 'active'
  union all select 'verluste_' || extract(year from c.archived_at at time zone 'Europe/Berlin'), c.owner_id, 1 from colony c where c.archive_reason = 'lost' and c.archived_at is not null
  union all select 'durchsichten_' || extract(year from i.inspected_on), c.owner_id, 1 from public.hive_inspections i join colony c on c.id = i.colony_id
  union all select 'zaehlungen_' || extract(year from m.counted_on), c.owner_id, 1 from public.mite_counts m join colony c on c.id = m.colony_id
  union all select 'behandlungen_' || extract(year from t.treated_on), c.owner_id, 1 from public.mite_treatments t join colony c on c.id = t.colony_id
  union all select 'koeniginnen_' || extract(year from k.changed_on), c.owner_id, 1 from public.queen_changes k join colony c on c.id = k.colony_id where k.queen_year is not null
  union all select 'honig_' || extract(year from h.harvested_on), c.owner_id, h.amount_kg from public.honey_harvests h join colony c on c.id = h.colony_id
$$;
revoke all on function private.stat_entries() from public;

create or replace function private.refresh_stats(_now boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  this_year constant int := extract(year from now() at time zone 'Europe/Berlin');
  r record;
begin
  if not _now and exists (select 1 from private.stats where key = 'mitglieder' and at > now() - interval '6 days 12 hours') then return; end if;
  for r in
    with person as (select e.key, e.owner_id, sum(e.v) as v from private.stat_entries() e group by e.key, e.owner_id),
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

create or replace function public.app_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  this_year constant int := extract(year from now() at time zone 'Europe/Berlin');
  v jsonb;
  x jsonb;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into v from private.stats;
  if v ? 'wirtschaft' and v ? 'ableger' then
    v := v || jsonb_build_object('voelker', (v ->> 'wirtschaft')::numeric + (v ->> 'ableger')::numeric);
  else
    v := v - 'wirtschaft' - 'ableger';
  end if;
  if not private.is_global_admin() then
    return jsonb_build_object('at', (select at from private.stats where key = 'mitglieder'), 'values', v);
  end if;
  -- public nennt, was alle anderen Mitglieder gerade sehen können
  select coalesce(jsonb_object_agg(e.key, e.v), '{}') into x from (
    select key, sum(s.v) as v from private.stat_entries() s
    where key !~ '_\d+$' or substring(key from '\d+$')::int between this_year - 4 and this_year group by key) e;
  return jsonb_build_object('at', now(), 'exact', true, 'public', (select coalesce(jsonb_agg(k), '[]') from jsonb_object_keys(v) k),
    'values', jsonb_build_object('voelker', 0, 'wirtschaft', 0, 'ableger', 0) || x || jsonb_build_object(
      'mitglieder', (select count(*) from public.profiles where status = 'active'), 'vereine', (select count(*) from public.clubs)));
end $$;
