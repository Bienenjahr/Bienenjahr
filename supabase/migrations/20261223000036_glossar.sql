-- Glossar im Hilfebereich: Alle Mitglieder schreiben und ergänzen Beiträge aus Texten und Bildern, sichtbar in der ganzen App.
-- Nichts erscheint ungeprüft: Jede Fassung liegt zuerst in glossary_drafts, erst ein Global Admin übernimmt sie nach glossary_entries.
create function private.valid_blocks(_b jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare x jsonb;
begin
  if jsonb_typeof(_b) is distinct from 'array' or jsonb_array_length(_b) not between 1 and 40 then return false; end if;
  for x in select * from jsonb_array_elements(_b) loop
    if x ->> 'type' = 'text' and jsonb_typeof(x -> 'text') = 'string' and x - 'type' - 'text' = '{}' then
      if char_length(btrim(x ->> 'text')) not between 1 and 5000 then return false; end if;
    elsif x ->> 'type' = 'bild' and jsonb_typeof(x -> 'path') = 'string' and jsonb_typeof(x -> 'caption') = 'string' and x - 'type' - 'path' - 'caption' = '{}' then
      if x ->> 'path' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' or char_length(x ->> 'caption') > 300 then return false; end if;
    else return false; end if;
  end loop;
  return true;
end $$;
revoke all on function private.valid_blocks(jsonb) from public;
grant execute on function private.valid_blocks(jsonb) to authenticated, service_role;

create table public.glossary_entries (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  blocks jsonb not null check (private.valid_blocks(blocks)),
  author_id uuid references public.profiles (id) on delete set null,
  editor_id uuid references public.profiles (id) on delete set null, -- wer zuletzt ergänzt hat
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index glossary_title on public.glossary_entries (lower(btrim(title)));
create index on public.glossary_entries (author_id);
create index on public.glossary_entries (editor_id);
create index on public.glossary_entries using gin (blocks jsonb_path_ops);

create table public.glossary_drafts (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid references public.glossary_entries (id) on delete cascade, -- leer: neuer Beitrag
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 120),
  blocks jsonb not null check (private.valid_blocks(blocks)),
  own_work boolean not null check (own_work), -- bestätigt: Text und Bilder sind eigene oder erlaubt
  status text not null default 'pending' check (status in ('pending', 'rejected', 'approved')),
  review_note text check (char_length(review_note) <= 1000),
  base_at timestamptz, -- Stand des Beitrags, auf dem die Änderung aufbaut
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index glossary_one_open_change on public.glossary_drafts (entry_id, author_id) where status <> 'approved';
create index on public.glossary_drafts (author_id);
create index on public.glossary_drafts (status) where status = 'pending';

revoke all on public.glossary_entries, public.glossary_drafts from anon, authenticated;
grant all on public.glossary_entries, public.glossary_drafts to service_role;
grant select, delete on public.glossary_entries, public.glossary_drafts to authenticated;
grant insert (id, entry_id, title, blocks, own_work) on public.glossary_drafts to authenticated;
grant update (title, blocks) on public.glossary_drafts to authenticated;
alter table public.glossary_entries enable row level security;
alter table public.glossary_drafts enable row level security;
create policy "Mitglieder lesen das Glossar" on public.glossary_entries for select to authenticated using ((select private.is_member()));
create policy "Glossarbeitrag löschen" on public.glossary_entries for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin()));
create policy "Eigene Entwürfe lesen" on public.glossary_drafts for select to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin()));
create policy "Beitrag einreichen" on public.glossary_drafts for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member()));
create policy "Offene Entwürfe ändern" on public.glossary_drafts for update to authenticated
  using (status <> 'approved' and ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin())))
  with check (status <> 'approved' and ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin())));
create policy "Offene Entwürfe zurückziehen" on public.glossary_drafts for delete to authenticated
  using (status <> 'approved' and ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin())));

create trigger rate_limit before insert on public.glossary_drafts for each row execute function private.rate_limit('20', '1 day');
create function private.guard_glossary() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.base_at := (select e.updated_at from public.glossary_entries e where e.id = new.entry_id);
  elsif new.title is distinct from old.title or new.blocks is distinct from old.blocks then
    new.updated_at := clock_timestamp();
    -- Überarbeitet die Person ihren Beitrag, wird er wieder geprüft
    if auth.uid() = new.author_id then new.status := 'pending'; new.review_note := null; new.notified_at := null; end if;
  else return new;
  end if;
  -- Bilder nur aus dem eigenen Ordner oder aus dem Beitrag, der geändert wird
  if exists (
    select 1 from jsonb_array_elements(new.blocks) b where b ->> 'type' = 'bild'
      and split_part(b ->> 'path', '/', 1) not in (new.author_id::text, coalesce(auth.uid(), new.author_id)::text)
      and not exists (select 1 from public.glossary_entries e where e.id = new.entry_id and e.blocks @> jsonb_build_array(jsonb_build_object('path', b ->> 'path')))
      and not (tg_op = 'UPDATE' and old.blocks @> jsonb_build_array(jsonb_build_object('path', b ->> 'path')))
  ) then raise exception 'Ungültiger Bildpfad' using errcode = '23514'; end if;
  return new;
end $$;
revoke all on function private.guard_glossary() from public;
create trigger guard_glossary before insert or update on public.glossary_drafts for each row execute function private.guard_glossary();

-- _seen ist der Stand, den der Global Admin vor sich hatte. Wurde inzwischen etwas geändert, muss er es erst ansehen.
create function public.approve_glossary(_id uuid, _seen timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.glossary_drafts; entry uuid;
begin
  if not private.is_global_admin() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into d from public.glossary_drafts where id = _id for update;
  if not found or d.status <> 'pending' or d.updated_at is distinct from _seen then raise exception 'GLOSSARY_CHANGED'; end if;
  if d.entry_id is null then
    insert into public.glossary_entries (title, blocks, author_id) values (btrim(d.title), d.blocks, d.author_id) returning id into entry;
  else
    update public.glossary_entries set title = btrim(d.title), blocks = d.blocks, updated_at = now(), editor_id = case when author_id is distinct from d.author_id then d.author_id end
      where id = d.entry_id returning id into entry;
  end if;
  update public.glossary_drafts set status = 'approved', entry_id = entry, review_note = null, notified_at = null where id = _id;
  return entry;
end $$;
create function public.reject_glossary(_id uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_global_admin() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.glossary_drafts set status = 'rejected', review_note = nullif(btrim(_note), ''), notified_at = null where id = _id and status = 'pending';
  if not found then raise exception 'GLOSSARY_CHANGED'; end if;
end $$;
revoke all on function public.approve_glossary(uuid, timestamptz), public.reject_glossary(uuid, text) from public, anon;
grant execute on function public.approve_glossary(uuid, timestamptz), public.reject_glossary(uuid, text) to authenticated;

-- ---------------------------------------------------------------- Bilder: "<Benutzer-ID>/<Datei>", nicht öffentlich
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('glossary', 'glossary', false, 5242880, array['image/jpeg']);
create function private.glossary_published(_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.glossary_entries where blocks @> jsonb_build_array(jsonb_build_object('path', _path)))
$$;
revoke all on function private.glossary_published(text) from public;
grant execute on function private.glossary_published(text) to authenticated;
create policy "Glossarbilder lesen" on storage.objects for select to authenticated
  using (bucket_id = 'glossary' and (select private.is_member()) and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_global_admin()) or private.glossary_published(name)));
create policy "Glossarbilder hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'glossary' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()));
create policy "Glossarbilder löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'glossary' and not private.glossary_published(name) and (((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member())) or (select private.is_global_admin())));
