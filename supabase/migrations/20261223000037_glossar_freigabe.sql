-- Glossar: Zuständig für die Freigabe sind die Admins des Vereins, in dem die schreibende Person Mitglied ist.
-- Global Admins können weiterhin alles freigeben: für Mitglieder ohne Verein und als Vertretung.
create index on public.glossary_drafts using gin (blocks jsonb_path_ops);

drop policy "Eigene Entwürfe lesen" on public.glossary_drafts;
create policy "Eigene Entwürfe lesen" on public.glossary_drafts for select to authenticated
  using ((select private.is_member()) and (author_id = (select auth.uid()) or private.admin_of_user(author_id)));
drop policy "Offene Entwürfe ändern" on public.glossary_drafts;
create policy "Offene Entwürfe ändern" on public.glossary_drafts for update to authenticated
  using (status <> 'approved' and (select private.is_member()) and (author_id = (select auth.uid()) or private.admin_of_user(author_id)))
  with check (status <> 'approved' and (select private.is_member()) and (author_id = (select auth.uid()) or private.admin_of_user(author_id)));
drop policy "Offene Entwürfe zurückziehen" on public.glossary_drafts;
create policy "Offene Entwürfe zurückziehen" on public.glossary_drafts for delete to authenticated
  using (status <> 'approved' and (select private.is_member()) and (author_id = (select auth.uid()) or private.admin_of_user(author_id)));

create or replace function public.approve_glossary(_id uuid, _seen timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare d public.glossary_drafts; entry uuid;
begin
  select * into d from public.glossary_drafts where id = _id for update;
  if found and not private.admin_of_user(d.author_id) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if d.id is null or d.status <> 'pending' or d.updated_at is distinct from _seen then raise exception 'GLOSSARY_CHANGED'; end if;
  if d.entry_id is null then
    insert into public.glossary_entries (title, blocks, author_id) values (btrim(d.title), d.blocks, d.author_id) returning id into entry;
  else
    update public.glossary_entries set title = btrim(d.title), blocks = d.blocks, updated_at = now(), editor_id = case when author_id is distinct from d.author_id then d.author_id end
      where id = d.entry_id returning id into entry;
  end if;
  update public.glossary_drafts set status = 'approved', entry_id = entry, review_note = null, notified_at = null where id = _id;
  return entry;
end $$;
create or replace function public.reject_glossary(_id uuid, _note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.glossary_drafts where id = _id and not private.admin_of_user(author_id)) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.glossary_drafts set status = 'rejected', review_note = nullif(btrim(_note), ''), notified_at = null where id = _id and status = 'pending';
  if not found then raise exception 'GLOSSARY_CHANGED'; end if;
end $$;

-- Bilder aus Entwürfen sieht, wer den Entwurf sehen darf
create function private.glossary_draft_photo(_path text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.glossary_drafts d where d.blocks @> jsonb_build_array(jsonb_build_object('path', _path)) and d.status <> 'approved'
    and (d.author_id = auth.uid() or private.admin_of_user(d.author_id)))
$$;
revoke all on function private.glossary_draft_photo(text) from public;
grant execute on function private.glossary_draft_photo(text) to authenticated;
drop policy "Glossarbilder lesen" on storage.objects;
create policy "Glossarbilder lesen" on storage.objects for select to authenticated
  using (bucket_id = 'glossary' and (select private.is_member()) and ((storage.foldername(name))[1] = (select auth.uid())::text
    or private.admin_of_user(private.uuid_or_null((storage.foldername(name))[1])) or private.glossary_published(name) or private.glossary_draft_photo(name)));
drop policy "Glossarbilder löschen" on storage.objects;
create policy "Glossarbilder löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'glossary' and not private.glossary_published(name) and (select private.is_member())
    and ((storage.foldername(name))[1] = (select auth.uid())::text or private.admin_of_user(private.uuid_or_null((storage.foldername(name))[1]))));
