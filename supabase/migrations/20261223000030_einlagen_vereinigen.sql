-- Einlegedatum, Hinweis bei vergessener Bienenflucht, Ableger wird Wirtschaftsvolk, Völker vereinigen
alter table public.colonies
  add column queen_excluder_since date,
  add column bee_escape_since date,
  add column promoted_on date,
  add column merged_into uuid,
  add foreign key (merged_into, owner_id) references public.colonies (id, owner_id) on delete set null (merged_into),
  add check (merged_into <> id);
create index on public.colonies (merged_into);

-- Ein Wirtschaftsvolk darf seine Herkunft behalten, und „vereinigt“ wird ein Grund fürs Archiv.
do $$ declare c record; n int := 0; begin
  for c in select conname from pg_constraint where conrelid = 'public.colonies'::regclass and contype = 'c'
    and (pg_get_constraintdef(oid) like '%is_split%' or pg_get_constraintdef(oid) like '%''dissolved''%') loop
    execute format('alter table public.colonies drop constraint %I', c.conname); n := n + 1;
  end loop;
  if n <> 2 then raise exception 'Unerwartete Regeln an colonies: %', n; end if;
end $$;
alter table public.colonies add constraint colonies_archive_reason_check check (archive_reason in ('dissolved', 'lost', 'merged'));

-- Gleicht die abhängigen Angaben an, egal von welchem Gerät oder welcher App-Fassung die Änderung kommt.
create function private.tidy_colony() returns trigger language plpgsql set search_path = '' as $$
declare today constant date := (now() at time zone 'Europe/Berlin')::date;
begin
  if new.status = 'archived' then new.queen_excluder := false; new.bee_escape := false; end if;
  new.queen_excluder_since := case when new.queen_excluder then coalesce(new.queen_excluder_since, today) end;
  new.bee_escape_since := case when new.bee_escape then coalesce(new.bee_escape_since, today) end;
  if new.archive_reason is distinct from 'merged' then new.merged_into := null; end if;
  if new.is_split then new.promoted_on := null;
  elsif tg_op = 'UPDATE' and old.is_split then new.promoted_on := coalesce(new.promoted_on, today);
  end if;
  return new;
end $$;
revoke all on function private.tidy_colony() from public;
create trigger tidy_colony before insert or update on public.colonies for each row execute function private.tidy_colony();

-- ---------------------------------------------------------------- Bienenflucht: nach zwei Tagen erinnern
alter table public.reminders add column kind text check (kind in ('bee_escape'));
create unique index reminders_escape on public.reminders (colony_id) where kind = 'bee_escape' and done_at is null;

create function private.remind_escape() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.bee_escape = old.bee_escape and new.bee_escape_since is not distinct from old.bee_escape_since then return null; end if;
  delete from public.reminders where colony_id = new.id and kind = 'bee_escape' and done_at is null;
  if new.bee_escape then
    insert into public.reminders (owner_id, colony_id, title, due_on, kind)
    values (new.owner_id, new.id, 'Bienenflucht herausnehmen: ' || new.name, new.bee_escape_since + 2, 'bee_escape');
  end if;
  return null;
end $$;
revoke all on function private.remind_escape() from public;
create trigger remind_escape after insert or update on public.colonies for each row execute function private.remind_escape();

-- Wer die Erinnerung abhakt, hat die Bienenflucht herausgenommen.
create function private.escape_done() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.colonies set bee_escape = false where id = new.colony_id and bee_escape;
  return null;
end $$;
revoke all on function private.escape_done() from public;
create trigger escape_done after update of done_at on public.reminders for each row
  when (new.kind = 'bee_escape' and old.done_at is null and new.done_at is not null) execute function private.escape_done();

-- Bereits eingelegte Gitter und Bienenfluchten zählen ab heute.
update public.colonies set name = name where queen_excluder or bee_escape;

-- ---------------------------------------------------------------- Übersicht
create or replace view public.colony_overview with (security_invoker = true) as
select c.id, c.owner_id, c.name, c.boxes, c.honey_supers, c.queen_year, c.is_split, c.parent_colony_id, c.formation_type,
  c.status, c.archive_reason, c.archived_at, c.created_at, c.apiary_id,
  (select max(i.inspected_on) from public.hive_inspections i where i.colony_id = c.id) as last_inspection_on,
  c.queen_excluder, c.bee_escape, c.queen_excluder_since, c.bee_escape_since, c.promoted_on, c.merged_into
from public.colonies c;

-- ---------------------------------------------------------------- Zwei Völker vereinigen, alles oder nichts
-- Läuft mit den Rechten des Mitglieds: Nur wer beide Völker ändern darf, kann sie vereinigen.
create function public.merge_colonies(_source uuid, _target uuid, _on date, _boxes int default 0, _queen text default 'target') returns void
language plpgsql security invoker set search_path = '' as $$
declare
  s public.colonies;
  t public.colonies;
  hint text;
begin
  if _source = _target or _on is null or _on not between '2000-01-01' and current_date + 1 or coalesce(_boxes, 0) not between 0 and 20
    or coalesce(_queen, '') not in ('source', 'target', 'unknown') then
    raise exception 'Ungültige Eingabe' using errcode = '23514';
  end if;
  select * into s from public.colonies where id = _source and status = 'active' for update;
  select * into t from public.colonies where id = _target and status = 'active' for update;
  if s.id is null or t.id is null or s.owner_id <> t.owner_id then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;

  update public.colonies set status = 'archived', archive_reason = 'merged', merged_into = _target,
    archived_at = (_on + time '12:00') at time zone 'Europe/Berlin' where id = _source;
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.colonies set boxes = least(20, boxes + coalesce(_boxes, 0)) where id = _target;
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;

  hint := case _queen when 'source' then format('Es bleibt die Königin aus „%s“.', s.name) when 'target' then format('Es bleibt die Königin aus „%s“.', t.name) else 'Welche Königin bleibt, ist noch offen.' end;
  insert into public.hive_inspections (colony_id, inspected_on, actions) values
    (_target, _on, format('Mit „%s“ vereinigt. %s', s.name, hint)),
    (_source, _on, format('In „%s“ aufgegangen. %s', t.name, hint));
  if _queen = 'source' and s.queen_year is not null then
    insert into public.queen_changes (colony_id, changed_on, queen_year, origin) values (_target, _on, s.queen_year, left(format('Aus „%s“, beim Vereinigen übernommen', s.name), 200));
  end if;
end $$;
revoke all on function public.merge_colonies(uuid, uuid, date, int, text) from public, anon;
grant execute on function public.merge_colonies(uuid, uuid, date, int, text) to authenticated;
