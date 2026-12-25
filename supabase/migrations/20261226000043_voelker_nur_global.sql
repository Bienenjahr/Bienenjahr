-- Wer welche Völker und Ableger führt, sehen Vereins-Admins nicht mehr. Nur Global Admins dürfen fremde Völker
-- und Stockkarten ansehen, aber nicht ändern. Verbundene Konten (Mitarbeitende) bleiben davon unberührt.
drop policy "Admins lesen Völker ihres Vereins" on public.colonies;
drop policy "Admins lesen Durchsichten ihres Vereins" on public.hive_inspections;
drop policy "Admins lesen Ernten ihres Vereins" on public.honey_harvests;
drop policy "Admins lesen im eigenen Verein" on public.mite_counts;
drop policy "Admins lesen im eigenen Verein" on public.mite_treatments;
drop policy "Admins lesen im eigenen Verein" on public.queen_changes;
drop policy "Admins lesen im eigenen Verein" on public.brood_traps;
create policy "Global Admins lesen" on public.colonies for select to authenticated using ((select private.is_global_admin()));
create policy "Global Admins lesen" on public.hive_inspections for select to authenticated using ((select private.is_global_admin()));
create policy "Global Admins lesen" on public.honey_harvests for select to authenticated using ((select private.is_global_admin()));
create policy "Global Admins lesen" on public.mite_counts for select to authenticated using ((select private.is_global_admin()));
create policy "Global Admins lesen" on public.mite_treatments for select to authenticated using ((select private.is_global_admin()));
create policy "Global Admins lesen" on public.queen_changes for select to authenticated using ((select private.is_global_admin()));
create policy "Global Admins lesen" on public.brood_traps for select to authenticated using ((select private.is_global_admin()));
alter policy "Eigene Dateien lesen" on storage.objects using (
  bucket_id in ('avatars', 'hive-photos') and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()))
    or (bucket_id = 'hive-photos' and (select private.is_global_admin()))
    or (bucket_id = 'avatars' and private.sees_profile(private.uuid_or_null((storage.foldername(name))[1])))
  )
);

-- Für die Verwaltung bleibt nur die Anzahl: aktive Völker gesamt und davon Ableger
create function public.colony_count(_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.admin_of_user(_user) then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  return (select jsonb_build_object('total', count(*), 'splits', count(*) filter (where is_split))
    from public.colonies where owner_id = _user and status = 'active');
end $$;
revoke all on function public.colony_count(uuid) from public, anon;
grant execute on function public.colony_count(uuid) to authenticated;
