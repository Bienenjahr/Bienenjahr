-- Datensicherung und Überwachung: eigenes Konto nur zum Lesen, Protokoll der Läufe, Übersicht für Global Admins

-- ---------------------------------------------------------------- Konto für die Sicherung
-- Darf alles lesen, aber nichts ändern. Ohne Passwort ist keine Anmeldung möglich; das vergibt private.sicherung_passwort().
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'sicherung') then
    create role sicherung nologin bypassrls connection limit 5;
  end if;
end $$;
grant pg_read_all_data to sicherung;
alter role sicherung set default_transaction_read_only = on;
alter role sicherung set statement_timeout = '10min';

-- Im SQL-Editor ausführen: erzeugt ein neues Zufallspasswort und zeigt es genau einmal an. Ein altes gilt danach nicht mehr.
create function private.sicherung_passwort() returns text language plpgsql set search_path = '' as $$
declare word constant text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  execute format('alter role sicherung with login password %L', word);
  return word;
end $$;
revoke all on function private.sicherung_passwort() from public;

-- ---------------------------------------------------------------- Protokoll
create table private.runs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('sicherung', 'erinnerungen')),
  at timestamptz not null default now(),
  ok boolean not null,
  bytes bigint,
  note text check (char_length(note) <= 500)
);
create index on private.runs (kind, at desc);
alter table private.runs enable row level security;
revoke all on private.runs from public;

create function private.backup_done(_ok boolean, _bytes bigint, _note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.runs (kind, ok, bytes, note) values ('sicherung', _ok, _bytes, left(_note, 500));
  delete from private.runs where at < now() - interval '400 days';
end $$;
revoke all on function private.backup_done(boolean, bigint, text) from public;
grant usage on schema private to sicherung;
grant execute on function private.backup_done(boolean, bigint, text) to sicherung;

-- ---------------------------------------------------------------- Prüfung
-- Grenzen des kostenlosen Tarifs. Nach einem Wechsel des Tarifs hier anpassen.
create function private.limits() returns table (db bigint, files bigint) language sql immutable set search_path = '' as $$
  select 500 * 1024 * 1024::bigint, 1024 * 1024 * 1024::bigint
$$;
create function private.files_size() returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum((to_jsonb(o) -> 'metadata' ->> 'size')::bigint), 0)::bigint from storage.objects o
$$;
create function private.problems() returns text[] language plpgsql stable security definer set search_path = '' as $$
declare
  found text[] := '{}';
  l record;
  r record;
  good timestamptz;
begin
  select * into l from private.limits();
  select * into r from private.runs where kind = 'sicherung' order by at desc limit 1;
  if r.id is not null then
    select max(at) into good from private.runs where kind = 'sicherung' and ok;
    if not r.ok then found := found || 'Die letzte Datensicherung ist fehlgeschlagen.'::text;
    elsif good < now() - interval '36 hours' then
      found := found || format('Seit dem %s gab es keine Datensicherung.', to_char(good at time zone 'Europe/Berlin', 'DD.MM.YYYY'));
    end if;
  end if;
  select max(at) into good from private.runs where kind = 'erinnerungen' and ok;
  if good < now() - interval '36 hours' then
    found := found || format('Seit dem %s wurden keine Erinnerungen verschickt.', to_char(good at time zone 'Europe/Berlin', 'DD.MM.YYYY'));
  end if;
  if pg_catalog.pg_database_size(current_database()) > l.db * 0.8 then found := found || 'Der Speicherplatz der Datenbank ist fast voll.'::text; end if;
  if private.files_size() > l.files * 0.8 then found := found || 'Der Speicherplatz für Fotos ist fast voll.'::text; end if;
  return found;
end $$;
do $$ declare f text; begin
  foreach f in array array['limits()', 'files_size()', 'problems()'] loop execute format('revoke all on function private.%s from public', f); end loop;
end $$;

-- Ruft die Serverfunktion der Erinnerungen einmal am Tag auf: hält den Lauf fest und liefert, was die Global Admins wissen müssen.
create function public.system_check(_ok boolean, _note text) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.runs (kind, ok, note) values ('erinnerungen', _ok, left(_note, 500));
  return private.problems();
end $$;
revoke all on function public.system_check(boolean, text) from public, anon, authenticated;
grant execute on function public.system_check(boolean, text) to service_role;

-- Seite „Zustand“ in der Verwaltung, nur Zahlen und nur für Global Admins
create function public.system_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l record;
begin
  if not private.is_global_admin() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into l from private.limits();
  return jsonb_build_object(
    'problems', to_jsonb(private.problems()),
    'db_bytes', pg_catalog.pg_database_size(current_database()), 'db_limit', l.db,
    'files_bytes', private.files_size(), 'files_limit', l.files,
    'files', (select count(*) from storage.objects),
    'accounts', (select count(*) from public.profiles),
    'colonies', (select count(*) from public.colonies where status = 'active'),
    'devices', (select count(*) from public.push_subscriptions),
    'backup', (select to_jsonb(x) from (select at, ok, bytes, note from private.runs where kind = 'sicherung' order by at desc limit 1) x),
    'backup_good', (select max(at) from private.runs where kind = 'sicherung' and ok),
    'backups_30', (select count(*) from private.runs where kind = 'sicherung' and ok and at > now() - interval '30 days'),
    'reminders', (select to_jsonb(x) from (select at, ok, note from private.runs where kind = 'erinnerungen' order by at desc limit 1) x)
  );
end $$;
revoke all on function public.system_state() from public, anon;
grant execute on function public.system_state() to authenticated;
