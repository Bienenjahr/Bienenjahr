-- Absperrgitter und Bienenflucht: Was liegt gerade im Volk? Es gelten die Rechte der Grunddaten.
alter table public.colonies
  add column queen_excluder boolean not null default false,
  add column bee_escape boolean not null default false;

-- Neue Spalten nur hinten anhängen, damit die Übersicht samt Rechten bestehen bleibt.
create or replace view public.colony_overview with (security_invoker = true) as
select c.id, c.owner_id, c.name, c.boxes, c.honey_supers, c.queen_year, c.is_split, c.parent_colony_id, c.formation_type,
  c.status, c.archive_reason, c.archived_at, c.created_at, c.apiary_id,
  (select max(i.inspected_on) from public.hive_inspections i where i.colony_id = c.id) as last_inspection_on,
  c.queen_excluder, c.bee_escape
from public.colonies c;
