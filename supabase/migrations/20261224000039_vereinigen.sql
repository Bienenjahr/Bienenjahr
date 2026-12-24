-- Völker vereinigen: mehrere auf einmal, mit klarer Angabe, welche Königin bleibt.
-- Bleibt eine Königin, deren Schlupfjahr niemand kennt, darf nicht das alte Jahr stehen bleiben.
alter table public.queen_changes alter column queen_year drop not null;

-- Alles oder nichts. Läuft mit den Rechten des Mitglieds: Nur wer alle Völker ändern darf, kann sie vereinigen.
-- _ids: alle beteiligten Völker, _target: das Volk, in dem es weitergeht, _queen: Volk, dessen Königin bleibt (leer: noch offen)
create function public.unite_colonies(_ids uuid[], _target uuid, _queen uuid, _on date, _boxes int, _supers int, _name text, _split boolean, _note text default null, _remind_on date default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  t public.colonies;
  k public.colonies;
  others text;
  hint text;
  came text;
  n int;
begin
  if _ids is null or array_position(_ids, null) is not null or cardinality(_ids) not between 2 and 10 or (select count(distinct x) from unnest(_ids) x) <> cardinality(_ids)
    or _target is null or not _target = any (_ids) or (_queen is not null and not _queen = any (_ids))
    or _on is null or _on not between '2000-01-01' and current_date + 1 or _split is null
    or _boxes is null or _boxes not between 0 and 20 or _supers is null or _supers not between 0 and 20
    or char_length(btrim(coalesce(_name, ''))) not between 1 and 100 or char_length(coalesce(_note, '')) > 1000 then
    raise exception 'Ungültige Eingabe' using errcode = '23514';
  end if;
  perform 1 from public.colonies where id = any (_ids) order by id for update;
  select count(*) into n from public.colonies where id = any (_ids) and status = 'active' and owner_id = (select owner_id from public.colonies where id = _target);
  if n <> cardinality(_ids) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into t from public.colonies where id = _target;
  -- Aus einem Wirtschaftsvolk wird durch Vereinigen kein Ableger
  if _split and not t.is_split then raise exception 'Ungültige Eingabe' using errcode = '23514'; end if;
  select string_agg(format('„%s“', name), ', ' order by name) into others from public.colonies where id = any (_ids) and id <> _target;
  if _queen is not null then
    select * into k from public.colonies where id = _queen;
    select nullif(btrim(q.origin), '') into came from public.queen_changes q where q.colony_id = _queen order by q.changed_on desc, q.created_at desc limit 1;
    hint := format('Es bleibt die Königin aus „%s“%s.', k.name, coalesce(' (' || k.queen_year || ')', ''));
  else
    hint := 'Welche Königin bleibt, ist noch offen.';
  end if;

  insert into public.hive_inspections (colony_id, inspected_on, actions, notes)
    select c.id, _on, left(case when c.id = _target then format('Mit %s vereinigt. %s', others, hint) else format('In „%s“ aufgegangen. %s', btrim(_name), hint) end, 1000), nullif(btrim(_note), '')
    from public.colonies c where c.id = any (_ids);
  update public.colonies set status = 'archived', archive_reason = 'merged', merged_into = _target,
    archived_at = (_on + time '12:00') at time zone 'Europe/Berlin' where id = any (_ids) and id <> _target;
  get diagnostics n = row_count;
  if n <> cardinality(_ids) - 1 then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.colonies set boxes = _boxes, honey_supers = _supers, name = btrim(_name), is_split = _split,
    promoted_on = case when is_split and not _split then _on else promoted_on end where id = _target;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;

  if _queen is distinct from _target then
    insert into public.queen_changes (colony_id, changed_on, queen_year, origin) values (_target, _on, k.queen_year,
      case when _queen is null then 'nach dem Vereinigen noch offen' else left(format('aus „%s“, beim Vereinigen übernommen%s', k.name, coalesce(' (' || came || ')', '')), 200) end);
  end if;
  -- Erinnerungen sind privat: nur im eigenen Bestand
  if _remind_on is not null and t.owner_id = auth.uid() then
    insert into public.reminders (owner_id, colony_id, title, due_on) values (t.owner_id, _target, left('Nachsehen, welche Königin geblieben ist: ' || btrim(_name), 200), _remind_on);
  end if;
end $$;
revoke all on function public.unite_colonies(uuid[], uuid, uuid, date, int, int, text, boolean, text, date) from public, anon;
grant execute on function public.unite_colonies(uuid[], uuid, uuid, date, int, int, text, boolean, text, date) to authenticated;

-- Ältere App-Fassungen auf den Handys rufen noch die bisherige Funktion auf. Sie nutzt jetzt denselben Weg.
create or replace function public.merge_colonies(_source uuid, _target uuid, _on date, _boxes int default 0, _queen text default 'target') returns void
language plpgsql security invoker set search_path = '' as $$
declare t public.colonies;
begin
  if coalesce(_boxes, 0) not between 0 and 20 or coalesce(_queen, '') not in ('source', 'target', 'unknown') then raise exception 'Ungültige Eingabe' using errcode = '23514'; end if;
  select * into t from public.colonies where id = _target;
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  perform public.unite_colonies(array[_target, _source], _target, case _queen when 'source' then _source when 'target' then _target end, _on,
    least(20, t.boxes + coalesce(_boxes, 0)), t.honey_supers, t.name, t.is_split);
end $$;
