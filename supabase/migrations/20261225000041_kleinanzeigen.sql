-- Kleinanzeigen: Mitglieder verkaufen oder verschenken etwas, sichtbar nur im eigenen Verein oder in der ganzen App.
-- Bei „nur Verein“ zählt der Verein, in dem die anbietende Person gerade Mitglied ist. Wechselt sie, wandert die Anzeige mit.
create table public.ads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 3 and 100),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  category text not null check (category in ('Bienen und Königinnen', 'Beuten und Rähmchen', 'Honig und Wachs', 'Geräte', 'Bücher', 'Sonstiges')),
  price_kind text not null check (price_kind in ('fixed', 'negotiable', 'free')),
  price numeric(8, 2) check (price between 0.01 and 99999),
  scope text not null check (scope in ('club', 'app')),
  place text check (char_length(place) <= 100),
  phone text check (char_length(btrim(phone)) between 5 and 40),
  email text check (char_length(email) <= 200 and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  photos text[] not null default '{}' check (cardinality(photos) <= 5 and array_position(photos, null) is null),
  status text not null default 'active' check (status in ('active', 'reserved', 'sold')),
  expires_on date not null default ((now() at time zone 'Europe/Berlin')::date + 60),
  created_at timestamptz not null default now(),
  check ((price_kind = 'free') = (price is null)),
  check (phone is not null or email is not null)
);
create index on public.ads (owner_id);
create index on public.ads (expires_on);
create index on public.ads using gin (photos);

-- Die Meldung einer Anzeige sehen die zuständigen Admins, nicht die anbietende Person.
create table public.ad_reports (
  ad_id uuid not null references public.ads (id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (ad_id, reporter_id)
);
create index on public.ad_reports (reporter_id);

create function private.sees_ad(_owner uuid, _scope text, _status text, _expires date) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_member() and (_owner = auth.uid() or private.admin_of_user(_owner) or (
    private.is_active(_owner) and _status <> 'sold' and _expires >= (now() at time zone 'Europe/Berlin')::date
    and (_scope = 'app' or (select club_id from public.user_roles where user_id = _owner) = private.my_club()))), false)
$$;
-- Zuständig für eine Anzeige: Admins im Verein der anbietenden Person und Global Admins, nie die Person selbst
create function private.judges_ad(_ad uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ads a where a.id = _ad and a.owner_id <> auth.uid() and private.is_member() and private.admin_of_user(a.owner_id))
$$;
create function private.ad_photo(_path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ads a where a.photos @> array[_path] and private.sees_ad(a.owner_id, a.scope, a.status, a.expires_on))
$$;
revoke all on function private.sees_ad(uuid, text, text, date), private.judges_ad(uuid), private.ad_photo(text) from public;
grant execute on function private.sees_ad(uuid, text, text, date), private.judges_ad(uuid), private.ad_photo(text) to authenticated;

create function private.guard_ad() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.expires_on > (now() at time zone 'Europe/Berlin')::date + 60 then raise exception 'Ungültiges Datum' using errcode = '23514'; end if;
  if new.scope = 'club' and (tg_op = 'INSERT' or old.scope <> 'club') and (select club_id from public.user_roles where user_id = new.owner_id) is null then raise exception 'AD_CLUB'; end if;
  if exists (select 1 from unnest(new.photos) p where p !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' or split_part(p, '/', 1) <> new.owner_id::text) then
    raise exception 'Ungültiger Bildpfad' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.guard_ad() from public;
create trigger guard_ad before insert or update on public.ads for each row execute function private.guard_ad();
create trigger rate_limit before insert on public.ads for each row execute function private.rate_limit('20', '1 day');
create trigger rate_limit before insert on public.ad_reports for each row execute function private.rate_limit('10', '1 day');

revoke all on public.ads, public.ad_reports from anon, authenticated;
grant all on public.ads, public.ad_reports to service_role;
grant select, delete on public.ads, public.ad_reports to authenticated;
grant insert (id, title, body, category, price_kind, price, scope, place, phone, email, photos) on public.ads to authenticated;
grant update (title, body, category, price_kind, price, scope, place, phone, email, photos, status, expires_on) on public.ads to authenticated;
grant insert (ad_id, reason) on public.ad_reports to authenticated;
alter table public.ads enable row level security;
alter table public.ad_reports enable row level security;
create policy "Anzeigen lesen" on public.ads for select to authenticated using (private.sees_ad(owner_id, scope, status, expires_on));
create policy "Anzeige aufgeben" on public.ads for insert to authenticated with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Anzeige ändern" on public.ads for update to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member())) with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Anzeige löschen" on public.ads for delete to authenticated
  using ((select private.is_member()) and (owner_id = (select auth.uid()) or private.admin_of_user(owner_id)));
create policy "Meldungen lesen" on public.ad_reports for select to authenticated
  using ((select private.is_member()) and (reporter_id = (select auth.uid()) or private.judges_ad(ad_id)));
create policy "Anzeige melden" on public.ad_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()) and exists (select 1 from public.ads a where a.id = ad_id and a.owner_id <> (select auth.uid())));
create policy "Meldung erledigen" on public.ad_reports for delete to authenticated using (private.judges_ad(ad_id));

-- Bilder: "<Benutzer-ID>/<Datei>", nicht öffentlich. Sehen darf sie, wer die Anzeige sieht.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('ads', 'ads', false, 5242880, array['image/jpeg']);
create policy "Anzeigenbilder lesen" on storage.objects for select to authenticated
  using (bucket_id = 'ads' and (select private.is_member()) and ((storage.foldername(name))[1] = (select auth.uid())::text
    or private.admin_of_user(private.uuid_or_null((storage.foldername(name))[1])) or private.ad_photo(name)));
create policy "Anzeigenbilder hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'ads' and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()));
create policy "Anzeigenbilder löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'ads' and (select private.is_member()) and ((storage.foldername(name))[1] = (select auth.uid())::text
    or private.admin_of_user(private.uuid_or_null((storage.foldername(name))[1]))));
