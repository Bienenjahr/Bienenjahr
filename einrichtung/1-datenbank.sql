-- Automatisch erzeugt aus supabase/migrations. Einmal in einem leeren Projekt im SQL-Editor ausführen.
begin;

-- ===== 20261222000001_teil1.sql
-- Teil 1: Rollen, Profile, Neuigkeiten, Völker, Stockkarte, Bestand, Dateispeicher
-- Grundsatz: Jede Tabelle hat RLS, "anon" hat nirgends Zugriff, Rechte werden ausdrücklich vergeben.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create type public.app_role as enum ('standard', 'club', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  full_name text not null default '' check (char_length(full_name) <= 120),
  federal_state text check (federal_state in (
    'Baden-Württemberg','Bayern','Berlin','Brandenburg','Bremen','Hamburg','Hessen',
    'Mecklenburg-Vorpommern','Niedersachsen','Nordrhein-Westfalen','Rheinland-Pfalz','Saarland',
    'Sachsen','Sachsen-Anhalt','Schleswig-Holstein','Thüringen')),
  membership_number text,
  vet_office_number text,
  avatar_path text,
  notify_news boolean not null default false,
  notify_events boolean not null default false,
  notify_feed_orders boolean not null default false,
  notify_answers boolean not null default false,
  status text not null default 'active' check (status in ('active', 'blocked')),
  created_at timestamptz not null default now()
);

-- Rollen liegen bewusst NICHT im Profil. Genau eine Rolle pro Mitglied.
create table public.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role public.app_role not null default 'standard'
);

-- ---------------------------------------------------------------- Rechte-Funktionen
-- Gesperrte Mitglieder verlieren über diese Funktionen sofort jeden Zugriff,
-- auch wenn ihr Anmelde-Token noch gültig ist.
create function private.is_active(_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = _user_id and status = 'active')
$$;

create function private.has_role(_user_id uuid, _role public.app_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where r.user_id = _user_id and r.role = _role and p.status = 'active')
$$;

create function private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$ select private.is_active(auth.uid()) $$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select private.has_role(auth.uid(), 'admin') $$;

create function private.is_club() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(auth.uid(), 'club') or private.has_role(auth.uid(), 'admin')
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to authenticated, service_role;

-- ---------------------------------------------------------------- Neue Mitglieder
-- Die Rolle ist immer "standard". Angaben aus der Registrierung werden dafür nie ausgewertet.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, coalesce(new.email, ''), left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  insert into public.user_roles (user_id, role) values (new.id, 'standard');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.handle_user_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = coalesce(new.email, '') where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email after update of email on auth.users
  for each row execute function private.handle_user_email();

-- ---------------------------------------------------------------- Schutz: letzter Admin
create function private.assert_other_admin(_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001); -- verhindert, dass sich zwei Admins gleichzeitig entfernen
  if not exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where r.role = 'admin' and p.status = 'active' and r.user_id <> _user_id) then
    raise exception 'LAST_ADMIN' using errcode = 'P0001';
  end if;
end $$;

create function private.guard_admin_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    perform private.assert_other_admin(old.user_id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_admin_role before update or delete on public.user_roles
  for each row execute function private.guard_admin_role();

create function private.guard_admin_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'blocked' and old.status = 'active'
     and exists (select 1 from public.user_roles where user_id = old.id and role = 'admin') then
    perform private.assert_other_admin(old.id);
  end if;
  return new;
end $$;
create trigger guard_admin_status before update of status on public.profiles
  for each row execute function private.guard_admin_status();

-- ---------------------------------------------------------------- Fachtabellen
create table public.news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 20000),
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.news (created_at desc);

create table public.colonies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  boxes int not null default 1 check (boxes between 0 and 20),
  honey_supers int not null default 0 check (honey_supers between 0 and 20),
  queen_year int check (queen_year between 2000 and 2100),
  is_split boolean not null default false,
  parent_colony_id uuid,
  formation_type text check (formation_type in ('kunstschwarm', 'gefangener_schwarm')),
  status text not null default 'active' check (status in ('active', 'archived')),
  archive_reason text check (archive_reason in ('dissolved', 'lost')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  -- Das Muttervolk muss demselben Mitglied gehören.
  foreign key (parent_colony_id, owner_id) references public.colonies (id, owner_id)
    on delete set null (parent_colony_id),
  check (parent_colony_id <> id),
  check (is_split or (formation_type is null and parent_colony_id is null)),
  check ((status = 'archived') = (archive_reason is not null))
);
create index on public.colonies (owner_id);
create index on public.colonies (parent_colony_id);

create table public.hive_inspections (
  id uuid primary key default gen_random_uuid(),
  colony_id uuid not null references public.colonies (id) on delete cascade,
  inspected_on date not null default current_date,
  weather text,
  queen_seen boolean not null default false,
  eggs_seen boolean not null default false,
  brood_seen boolean not null default false,
  brood_pattern text check (brood_pattern in ('geschlossen', 'lueckenhaft', 'keine_brut')),
  food_stores_kg numeric(5,1) check (food_stores_kg between 0 and 200),
  colony_strength text check (colony_strength in ('schwach', 'mittel', 'stark')),
  temperament text check (temperament in ('sanft', 'ruhig', 'unruhig', 'stechlustig')),
  comb_occupancy int check (comb_occupancy between 0 and 100),
  swarm_mood text check (swarm_mood in ('keine', 'spielnaepfchen', 'schwarmzellen', 'nachschaffungszellen')),
  varroa_per_day numeric(6,1) check (varroa_per_day >= 0),
  varroa_treatment text,
  actions text,
  notes text,
  photos text[] not null default '{}' check (cardinality(photos) <= 10),
  created_at timestamptz not null default now()
);
create index on public.hive_inspections (colony_id, inspected_on desc);

create table public.honey_harvests (
  id uuid primary key default gen_random_uuid(),
  colony_id uuid not null references public.colonies (id) on delete cascade,
  harvested_on date not null default current_date,
  amount_kg numeric(6,2) not null check (amount_kg > 0),
  honey_type text,
  water_content numeric(4,1) check (water_content between 5 and 40),
  harvested_combs int check (harvested_combs >= 0),
  harvested_supers int check (harvested_supers >= 0),
  created_at timestamptz not null default now()
);
create index on public.honey_harvests (colony_id, harvested_on desc);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  category text not null default 'Sonstiges'
    check (category in ('Beuten','Zargen','Rähmchen','Mittelwände','Futter','Medikamente','Sonstiges')),
  quantity numeric(10,2) not null default 0 check (quantity >= 0),
  unit text not null default 'Stück',
  min_stock numeric(10,2) not null default 0 check (min_stock >= 0),
  created_at timestamptz not null default now()
);
create index on public.inventory_items (owner_id);

-- Übersicht je Volk; security_invoker sorgt dafür, dass RLS der Tabellen gilt.
create view public.colony_overview with (security_invoker = true) as
select c.*,
  (select max(i.inspected_on) from public.hive_inspections i where i.colony_id = c.id) as last_inspection_on
from public.colonies c;

-- ---------------------------------------------------------------- Rechte
revoke all on public.profiles, public.user_roles, public.news, public.colonies, public.hive_inspections,
  public.honey_harvests, public.inventory_items, public.colony_overview from anon, authenticated;
grant all on public.profiles, public.user_roles, public.news, public.colonies, public.hive_inspections,
  public.honey_harvests, public.inventory_items, public.colony_overview to service_role;

grant select on public.profiles, public.user_roles, public.colony_overview to authenticated;
-- status und email sind für Mitglieder nicht änderbar
grant update (full_name, federal_state, membership_number, vet_office_number, avatar_path,
  notify_news, notify_events, notify_feed_orders, notify_answers) on public.profiles to authenticated;
grant update (role) on public.user_roles to authenticated;
grant select, insert, update, delete on public.news, public.colonies, public.hive_inspections,
  public.honey_harvests, public.inventory_items to authenticated;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.news enable row level security;
alter table public.colonies enable row level security;
alter table public.hive_inspections enable row level security;
alter table public.honey_harvests enable row level security;
alter table public.inventory_items enable row level security;

-- Das eigene Profil bleibt auch gesperrt lesbar, damit die App den Hinweis anzeigen kann.
create policy "Profil lesen" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "Eigenes Profil ändern" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and (select private.is_member()))
  with check (id = (select auth.uid()));

create policy "Rolle lesen" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "Admins vergeben Rollen" on public.user_roles for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Mitglieder lesen Neuigkeiten" on public.news for select to authenticated
  using ((select private.is_member()));
create policy "Admins verwalten Neuigkeiten" on public.news for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Völker, Stockkarte, Bestand: eigene Daten voll, Admins lesen alles.
create policy "Eigene Völker" on public.colonies for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()))
  with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Admins lesen Völker" on public.colonies for select to authenticated
  using ((select private.is_admin()));

create policy "Eigene Durchsichten" on public.hive_inspections for all to authenticated
  using (exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())));
create policy "Admins lesen Durchsichten" on public.hive_inspections for select to authenticated
  using ((select private.is_admin()));

create policy "Eigene Ernten" on public.honey_harvests for all to authenticated
  using (exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())));
create policy "Admins lesen Ernten" on public.honey_harvests for select to authenticated
  using ((select private.is_admin()));

create policy "Eigener Bestand" on public.inventory_items for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()))
  with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Admins lesen Bestand" on public.inventory_items for select to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------- Dateispeicher (nicht öffentlich)
-- Pfad ist immer "<Benutzer-ID>/<Datei>".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', false, 5242880, array['image/jpeg','image/png','image/webp']),
  ('hive-photos', 'hive-photos', false, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "Eigene Dateien lesen" on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'hive-photos') and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()))
    or (select private.is_admin())));
create policy "Eigene Dateien hochladen" on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars', 'hive-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()));
create policy "Eigene Dateien löschen" on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'hive-photos')
    and (storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()));


-- ===== 20261222000002_teil2.sql
-- Teil 2: Verein, Hilfe

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  event_date date not null,
  event_time time,
  location text,
  description text,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.events (event_date);

create table public.event_rsvps (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  status text not null check (status in ('attending', 'not_attending')),
  primary key (event_id, user_id)
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  position text not null default '',
  phone text,
  email text,
  photo_path text,
  created_at timestamptz not null default now()
);

create table public.feed_orders (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  description text,
  deadline timestamptz not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  notified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Angebotene Artikel einer Sammelbestellung (Name, Einheit, Preis)
create table public.feed_order_products (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.feed_orders (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  unit text not null,
  price numeric(10,2) not null check (price >= 0)
);
create index on public.feed_order_products (order_id);

-- Bestellzeilen der Mitglieder
create table public.feed_order_items (
  product_id uuid not null references public.feed_order_products (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  quantity numeric(10,2) not null check (quantity > 0),
  primary key (product_id, user_id)
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  category text not null check (category in ('Varroa','Fütterung','Schwarm','Ausrüstung','Recht','Sonstiges')),
  title text not null check (char_length(title) between 1 and 200),
  body text not null check (char_length(body) between 1 and 10000),
  best_answer_id uuid,
  created_at timestamptz not null default now()
);
create table public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 10000),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, question_id)
);
create index on public.answers (question_id);
-- Die beste Antwort muss zur selben Frage gehören.
alter table public.questions add foreign key (best_answer_id, id)
  references public.answers (id, question_id) on delete set null (best_answer_id);

create view public.question_overview with (security_invoker = true) as
select q.*, (select count(*) from public.answers a where a.question_id = q.id)::int as answer_count
from public.questions q;

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  body text,
  status text not null default 'new' check (status in ('new', 'planned', 'implemented', 'rejected')),
  vote_count int not null default 0,
  created_at timestamptz not null default now()
);
-- Der Primärschlüssel erzwingt eine Stimme pro Mitglied und Vorschlag.
create table public.suggestion_votes (
  suggestion_id uuid not null references public.suggestions (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  primary key (suggestion_id, user_id)
);

create function private.count_votes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.suggestions set vote_count = vote_count + 1 where id = new.suggestion_id;
  else
    update public.suggestions set vote_count = vote_count - 1 where id = old.suggestion_id;
  end if;
  return null;
end $$;
create trigger count_votes after insert or delete on public.suggestion_votes
  for each row execute function private.count_votes();

create function private.order_is_open(_product_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.feed_order_products p join public.feed_orders o on o.id = p.order_id
    where p.id = _product_id and o.status = 'open' and o.deadline > now())
$$;
revoke all on function private.order_is_open(uuid), private.count_votes() from public;
grant execute on function private.order_is_open(uuid) to authenticated, service_role;

-- Profile sind privat. Für den Hilfebereich werden nur Namen herausgegeben,
-- und nur von Mitgliedern, die dort etwas geschrieben haben.
create function public.author_names(_ids uuid[]) returns table (id uuid, full_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name from public.profiles p
  where p.id = any (_ids) and private.is_member() and (
    exists (select 1 from public.questions q where q.author_id = p.id)
    or exists (select 1 from public.answers a where a.author_id = p.id)
    or exists (select 1 from public.suggestions s where s.author_id = p.id))
$$;
revoke all on function public.author_names(uuid[]) from public, anon;
grant execute on function public.author_names(uuid[]) to authenticated;

-- ---------------------------------------------------------------- Rechte
revoke all on public.events, public.event_rsvps, public.contacts, public.feed_orders, public.feed_order_products,
  public.feed_order_items, public.questions, public.answers, public.suggestions, public.suggestion_votes,
  public.question_overview from anon, authenticated;
grant all on public.events, public.event_rsvps, public.contacts, public.feed_orders, public.feed_order_products,
  public.feed_order_items, public.questions, public.answers, public.suggestions, public.suggestion_votes,
  public.question_overview to service_role;
grant select, insert, update, delete on public.events, public.event_rsvps, public.contacts, public.feed_orders,
  public.feed_order_products, public.feed_order_items to authenticated;
grant select, insert, delete on public.questions, public.answers, public.suggestions, public.suggestion_votes to authenticated;
grant select on public.question_overview to authenticated;
grant update (category, title, body, best_answer_id) on public.questions to authenticated;
grant update (body) on public.answers to authenticated;
grant update (status) on public.suggestions to authenticated;

alter table public.events enable row level security;
alter table public.event_rsvps enable row level security;
alter table public.contacts enable row level security;
alter table public.feed_orders enable row level security;
alter table public.feed_order_products enable row level security;
alter table public.feed_order_items enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;
alter table public.suggestions enable row level security;
alter table public.suggestion_votes enable row level security;

-- Vereinsbereich: lesen nur "club" und "admin", verwalten nur "admin"
create policy "Verein liest Termine" on public.events for select to authenticated using ((select private.is_club()));
create policy "Admins verwalten Termine" on public.events for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Verein liest Kontakte" on public.contacts for select to authenticated using ((select private.is_club()));
create policy "Admins verwalten Kontakte" on public.contacts for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Verein liest Bestellungen" on public.feed_orders for select to authenticated using ((select private.is_club()));
create policy "Admins verwalten Bestellungen" on public.feed_orders for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Verein liest Artikel" on public.feed_order_products for select to authenticated using ((select private.is_club()));
create policy "Admins verwalten Artikel" on public.feed_order_products for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "Eigene Zusage" on public.event_rsvps for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_club()))
  with check (user_id = (select auth.uid()) and (select private.is_club()));
create policy "Admins lesen Zusagen" on public.event_rsvps for select to authenticated using ((select private.is_admin()));

-- Mengen: nur die eigenen und nur, solange die Bestellung offen und die Frist nicht abgelaufen ist
create policy "Bestellzeilen lesen" on public.feed_order_items for select to authenticated
  using ((user_id = (select auth.uid()) and (select private.is_club())) or (select private.is_admin()));
create policy "Eigene Menge eintragen" on public.feed_order_items for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_club()) and private.order_is_open(product_id));
create policy "Eigene Menge ändern" on public.feed_order_items for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_club()) and private.order_is_open(product_id))
  with check (user_id = (select auth.uid()) and (select private.is_club()) and private.order_is_open(product_id));
create policy "Eigene Menge entfernen" on public.feed_order_items for delete to authenticated
  using (user_id = (select auth.uid()) and (select private.is_club()) and private.order_is_open(product_id));

-- Hilfe: alle aktiven Mitglieder
create policy "Fragen lesen" on public.questions for select to authenticated using ((select private.is_member()));
create policy "Fragen stellen" on public.questions for insert to authenticated
  with check (author_id = (select auth.uid()) and best_answer_id is null and (select private.is_member()));
create policy "Eigene Frage ändern" on public.questions for update to authenticated
  using (author_id = (select auth.uid()) and (select private.is_member())) with check (author_id = (select auth.uid()));
create policy "Frage löschen" on public.questions for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_admin()));

create policy "Antworten lesen" on public.answers for select to authenticated using ((select private.is_member()));
create policy "Antworten schreiben" on public.answers for insert to authenticated
  with check (author_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Antwort ändern" on public.answers for update to authenticated
  using (author_id = (select auth.uid()) and (select private.is_member())) with check (author_id = (select auth.uid()));
create policy "Antwort löschen" on public.answers for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_admin()));

create policy "Vorschläge lesen" on public.suggestions for select to authenticated using ((select private.is_member()));
create policy "Vorschläge einreichen" on public.suggestions for insert to authenticated
  with check (author_id = (select auth.uid()) and status = 'new' and vote_count = 0 and (select private.is_member()));
create policy "Admins setzen Status" on public.suggestions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Vorschlag löschen" on public.suggestions for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_admin()));

create policy "Eigene Stimme" on public.suggestion_votes for all to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member()))
  with check (user_id = (select auth.uid()) and (select private.is_member()));

-- Kontaktfotos: lesen nur Verein, verwalten nur Admins
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('contact-photos', 'contact-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "Verein liest Kontaktfotos" on storage.objects for select to authenticated
  using (bucket_id = 'contact-photos' and (select private.is_club()));
create policy "Admins laden Kontaktfotos hoch" on storage.objects for insert to authenticated
  with check (bucket_id = 'contact-photos' and (select private.is_admin()));
create policy "Admins löschen Kontaktfotos" on storage.objects for delete to authenticated
  using (bucket_id = 'contact-photos' and (select private.is_admin()));


-- ===== 20261222000003_mitteilungen.sql
-- Mitteilungen in der App und Push aufs Gerät (ersetzt die Benachrichtigungen per E-Mail)

-- Die Schalter im Profil gelten jetzt für Mitteilungen in der App und sind für neue Mitglieder eingeschaltet.
-- Push aufs Gerät braucht zusätzlich immer die ausdrückliche Erlaubnis auf dem Gerät.
alter table public.profiles
  alter column notify_news set default true,
  alter column notify_events set default true,
  alter column notify_feed_orders set default true,
  alter column notify_answers set default true;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  body text not null default '',
  path text not null check (path ~ '^/[^/]?'),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Nur die Push-Dienste der Browser-Hersteller, damit der Server keine beliebigen Adressen aufruft
  endpoint text not null unique check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index on public.push_subscriptions (user_id);

revoke all on public.notifications, public.push_subscriptions from anon, authenticated;
grant all on public.notifications, public.push_subscriptions to service_role;
-- Mitteilungen erzeugt nur der Server; Mitglieder können sie lesen und als gelesen markieren.
grant select, update (read_at) on public.notifications to authenticated;
grant select, delete on public.push_subscriptions to authenticated;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;

create policy "Eigene Mitteilungen lesen" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Mitteilungen als gelesen markieren" on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member())) with check (user_id = (select auth.uid()));
create policy "Eigene Geräte lesen" on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Eigene Geräte abmelden" on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Meldet sich auf einem Gerät jemand anderes an, geht das Gerät auf dieses Mitglied über.
create function public.save_push_subscription(_endpoint text, _p256dh text, _auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), _endpoint, _p256dh, _auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;


-- ===== 20261222000004_einkaufsliste.sql
-- Der Bestand ist privat: Auch Admins können ihn nicht mehr lesen.
drop policy "Admins lesen Bestand" on public.inventory_items;

alter table public.inventory_items add unique (id, owner_id);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit text not null default 'Stück',
  done boolean not null default false,
  inventory_item_id uuid,
  created_at timestamptz not null default now(),
  -- Verknüpfung nur mit dem eigenen Bestand
  foreign key (inventory_item_id, owner_id) references public.inventory_items (id, owner_id)
    on delete set null (inventory_item_id)
);
create index on public.shopping_items (owner_id);
create unique index on public.shopping_items (inventory_item_id);

revoke all on public.shopping_items from anon, authenticated;
grant all on public.shopping_items to service_role;
grant select, insert, update, delete on public.shopping_items to authenticated;
alter table public.shopping_items enable row level security;
create policy "Eigene Einkaufsliste" on public.shopping_items for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()))
  with check (owner_id = (select auth.uid()) and (select private.is_member()));

-- Schließt den Einkauf in einem Schritt ab: Mengen in den Bestand buchen, Abgehaktes entfernen.
-- Läuft mit den Rechten des Mitglieds, RLS gilt also auch hier.
create function public.finish_shopping() returns int
language sql security invoker set search_path = '' as $$
  with bought as (
    delete from public.shopping_items where owner_id = auth.uid() and done
    returning inventory_item_id, quantity
  ), booked as (
    update public.inventory_items i set quantity = i.quantity + b.quantity
    from bought b where i.id = b.inventory_item_id returning i.id
  )
  select count(*)::int from booked
$$;
revoke all on function public.finish_shopping() from public, anon;
grant execute on function public.finish_shopping() to authenticated;


-- ===== 20261222000005_zugaben_entnahmen.sql
-- Durchsicht: Was wurde hinzugefügt ("in") oder entnommen ("out")?
-- Form: [{"dir": "in", "item": "mittelwaende", "qty": 2, "note": null}, …]
create function private.valid_changes(_c jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(_c) <> 'array' or jsonb_array_length(_c) > 30 then false
  else not exists (
    select 1 from jsonb_array_elements(_c) e
    where jsonb_typeof(e) <> 'object'
      or coalesce(e ->> 'dir', '') not in ('in', 'out')
      or coalesce(e ->> 'item', '') not in ('zargen', 'honigraeume', 'brutwaben', 'futterwaben', 'honigwaben', 'leerwaben',
        'mittelwaende', 'drohnenrahmen', 'futter', 'bienen', 'koenigin', 'absperrgitter', 'sonstiges')
      or coalesce(jsonb_typeof(e -> 'qty'), '') <> 'number'
      or case when jsonb_typeof(e -> 'qty') = 'number' then (e ->> 'qty')::numeric not between 0.01 and 999 else true end
      or char_length(coalesce(e ->> 'note', '')) > 100)
  end
$$;
revoke all on function private.valid_changes(jsonb) from public;
grant execute on function private.valid_changes(jsonb) to authenticated, service_role;

alter table public.hive_inspections
  add column changes jsonb not null default '[]' check (private.valid_changes(changes));


-- ===== 20261222000006_vereinsinhalte.sql
-- Neuigkeiten sind Vereinsinhalte: nur noch für "club" und "admin" lesbar.
drop policy "Mitglieder lesen Neuigkeiten" on public.news;
create policy "Verein liest Neuigkeiten" on public.news for select to authenticated
  using ((select private.is_club()));

-- Mitteilungen über Vereinsinhalte verschwinden, sobald jemand nicht mehr im Verein ist.
alter table public.notifications add column club_only boolean not null default false;
drop policy "Eigene Mitteilungen lesen" on public.notifications;
create policy "Eigene Mitteilungen lesen" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member())
    and (not club_only or (select private.is_club())));
drop policy "Eigene Mitteilungen als gelesen markieren" on public.notifications;
create policy "Eigene Mitteilungen als gelesen markieren" on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member())
    and (not club_only or (select private.is_club())))
  with check (user_id = (select auth.uid()));


-- ===== 20261222000007_pay.sql
-- Neue Stufe "pay": unbegrenzt viele Völker, aber keine Vereinsinhalte.
-- Standard verwaltet höchstens 5 aktive Völker, alle anderen Rollen unbegrenzt viele.
alter type public.app_role add value if not exists 'pay' after 'standard';

create function private.limit_colonies() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then return new; end if;
  if exists (select 1 from public.user_roles where user_id = new.owner_id and role::text in ('pay', 'club', 'admin')) then return new; end if;
  -- Sperre je Mitglied, damit gleichzeitiges Anlegen das Limit nicht umgeht
  perform pg_advisory_xact_lock(727002, hashtext(new.owner_id::text));
  if (select count(*) from public.colonies where owner_id = new.owner_id and status = 'active' and id <> new.id) >= 5 then
    raise exception 'COLONY_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger limit_colonies before insert or update of status on public.colonies
  for each row execute function private.limit_colonies();

-- Anfragen auf Pay oder Vereinszugang, die ein Admin freischaltet
create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('pay', 'club')),
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, kind)
);
revoke all on public.access_requests from anon, authenticated;
grant all on public.access_requests to service_role;
grant select, delete, insert (kind) on public.access_requests to authenticated;
alter table public.access_requests enable row level security;
create policy "Eigene Anfragen lesen" on public.access_requests for select to authenticated
  using ((user_id = (select auth.uid()) and (select private.is_member())) or (select private.is_admin()));
create policy "Anfrage stellen" on public.access_requests for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_member()));
create policy "Admins bearbeiten Anfragen" on public.access_requests for delete to authenticated
  using ((select private.is_admin()));

-- Erfüllte Anfragen verschwinden, egal auf welchem Weg die Rolle vergeben wurde.
create function private.clear_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_requests where user_id = new.user_id
    and (new.role::text in ('club', 'admin') or kind = new.role::text);
  return null;
end $$;
create trigger clear_requests after update of role on public.user_roles
  for each row execute function private.clear_requests();
revoke all on function private.limit_colonies(), private.clear_requests() from public;


-- ===== 20261222000008_zustimmung.sql
-- Benachrichtigungen aus dem Verein gibt es nur noch nach ausdrücklicher Zustimmung.
-- Bisherige Voreinstellungen waren keine Zustimmung und werden deshalb zurückgesetzt.
alter table public.profiles
  alter column notify_news set default false,
  alter column notify_events set default false,
  alter column notify_feed_orders set default false;
update public.profiles set notify_news = false, notify_events = false, notify_feed_orders = false;


-- ===== 20261222000009_neue_fragen.sql
-- Wer anderen helfen möchte, kann sich über neue Fragen benachrichtigen lassen (alle Rollen, anfangs aus).
alter table public.profiles add column notify_questions boolean not null default false;
grant update (notify_questions) on public.profiles to authenticated;
alter table public.questions add column notified_at timestamptz;


-- ===== 20261222000010_links.sql
-- Linksammlung im Vereinsbereich: lesen "club" und "admin", verwalten nur "admin"
create table public.club_links (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  -- Nur echte Webadressen, damit niemand Skripte als Link hinterlegen kann
  url text not null check (char_length(url) <= 2000 and url ~* '^https?://[^\s/]+'),
  description text check (char_length(description) <= 300),
  category text not null default 'Sonstiges'
    check (category in ('Verein', 'Verbände', 'Behörden und Recht', 'Wissen', 'Sonstiges')),
  created_at timestamptz not null default now()
);
revoke all on public.club_links from anon, authenticated;
grant all on public.club_links to service_role;
grant select, insert, update, delete on public.club_links to authenticated;
alter table public.club_links enable row level security;
create policy "Verein liest Links" on public.club_links for select to authenticated using ((select private.is_club()));
create policy "Admins verwalten Links" on public.club_links for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));


-- ===== 20261222000011_linkvorschlaege.sql
-- Vereinsmitglieder schlagen Links vor, sichtbar werden sie erst nach Freigabe durch einen Admin.
alter table public.club_links
  add column status text not null default 'approved' check (status in ('pending', 'approved')),
  add column suggested_by uuid references public.profiles (id) on delete set null,
  add column notified_at timestamptz;
-- Bestehende Links bleiben freigegeben; neue ohne Angabe gelten vorsichtshalber als Vorschlag.
alter table public.club_links alter column status set default 'pending';

drop policy "Verein liest Links" on public.club_links;
create policy "Verein liest freigegebene Links und eigene Vorschläge" on public.club_links for select to authenticated
  using ((select private.is_club()) and (status = 'approved' or suggested_by = (select auth.uid())));
create policy "Verein schlägt Links vor" on public.club_links for insert to authenticated
  with check ((select private.is_club()) and status = 'pending' and suggested_by = (select auth.uid()));
create policy "Eigenen Vorschlag zurückziehen" on public.club_links for delete to authenticated
  using ((select private.is_club()) and status = 'pending' and suggested_by = (select auth.uid()));


-- ===== 20261222000012_rechtliches.sql
-- Impressum und Datenschutzerklärung: für alle lesbar, auch ohne Anmeldung; ändern nur Admins
create table public.legal_pages (
  key text primary key check (key in ('impressum', 'datenschutz')),
  body text not null default '' check (char_length(body) <= 50000),
  updated_at timestamptz not null default now()
);
insert into public.legal_pages (key) values ('impressum'), ('datenschutz');
revoke all on public.legal_pages from anon, authenticated;
grant all on public.legal_pages to service_role;
grant select on public.legal_pages to anon, authenticated;
grant update (body, updated_at) on public.legal_pages to authenticated;
alter table public.legal_pages enable row level security;
create policy "Alle lesen Rechtliches" on public.legal_pages for select to anon, authenticated using (true);
create policy "Admins ändern Rechtliches" on public.legal_pages for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));


-- ===== 20261222000013_standorte_erinnerungen.sql
-- ---------------------------------------------------------------- Standorte
create table public.apiaries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  notes text check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index on public.apiaries (owner_id);
alter table public.colonies add column apiary_id uuid;
alter table public.colonies add foreign key (apiary_id, owner_id) references public.apiaries (id, owner_id)
  on delete set null (apiary_id);
create index on public.colonies (apiary_id);

-- Die Übersicht muss neu angelegt werden, damit sie die neue Spalte enthält.
drop view public.colony_overview;
create view public.colony_overview with (security_invoker = true) as
select c.*,
  (select max(i.inspected_on) from public.hive_inspections i where i.colony_id = c.id) as last_inspection_on
from public.colonies c;

-- ---------------------------------------------------------------- Erinnerungen
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  colony_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  due_on date not null,
  done_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (colony_id, owner_id) references public.colonies (id, owner_id) on delete cascade
);
create index on public.reminders (owner_id, due_on);
create index on public.reminders (due_on) where done_at is null and notified_at is null;

revoke all on public.apiaries, public.reminders, public.colony_overview from anon, authenticated;
grant all on public.apiaries, public.reminders, public.colony_overview to service_role;
grant select on public.colony_overview to authenticated;
grant select, insert, update, delete on public.apiaries, public.reminders to authenticated;
alter table public.apiaries enable row level security;
alter table public.reminders enable row level security;
create policy "Eigene Standorte" on public.apiaries for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()))
  with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Admins lesen Standorte" on public.apiaries for select to authenticated using ((select private.is_admin()));
create policy "Eigene Erinnerungen" on public.reminders for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()))
  with check (owner_id = (select auth.uid()) and (select private.is_member()));

-- Wird eine Erinnerung verschoben, darf sie sich erneut melden.
create function private.reset_reminder() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.due_on <> old.due_on then new.notified_at := null; end if;
  return new;
end $$;
create trigger reset_reminder before update of due_on on public.reminders
  for each row execute function private.reset_reminder();

-- ---------------------------------------------------------------- Durchsichten speichern
-- Speichert eine oder mehrere Durchsichten und zählt Zargen und Honigräume mit, alles oder nichts.
-- Doppelt gesendete Einträge (gleiche id, z. B. nach einem Funkloch) werden übersprungen.
-- Läuft mit den Rechten des Mitglieds, RLS gilt also auch hier.
create function public.save_inspections(_rows jsonb, _adjust boolean default false) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  r jsonb;
  i public.hive_inspections;
  n int := 0;
begin
  if jsonb_typeof(_rows) <> 'array' or jsonb_array_length(_rows) > 200 then
    raise exception 'Ungültige Eingabe' using errcode = '23514';
  end if;
  for r in select * from jsonb_array_elements(_rows) loop
    i := jsonb_populate_record(null::public.hive_inspections, r);
    insert into public.hive_inspections (id, colony_id, inspected_on, weather, queen_seen, eggs_seen, brood_seen, brood_pattern,
      food_stores_kg, colony_strength, temperament, comb_occupancy, swarm_mood, varroa_per_day, varroa_treatment, actions, notes, photos, changes)
    values (coalesce(i.id, gen_random_uuid()), i.colony_id, coalesce(i.inspected_on, current_date), i.weather,
      coalesce(i.queen_seen, false), coalesce(i.eggs_seen, false), coalesce(i.brood_seen, false), i.brood_pattern,
      i.food_stores_kg, i.colony_strength, i.temperament, i.comb_occupancy, i.swarm_mood, i.varroa_per_day, i.varroa_treatment,
      i.actions, i.notes, coalesce(i.photos, '{}'), coalesce(i.changes, '[]'))
    on conflict (id) do nothing;
    if found then
      n := n + 1;
      if _adjust and jsonb_array_length(coalesce(i.changes, '[]')) > 0 then
        update public.colonies c set
          boxes = greatest(0, least(20, c.boxes + d.boxes)),
          honey_supers = greatest(0, least(20, c.honey_supers + d.supers))
        from (
          select coalesce(sum(s.qty) filter (where s.item = 'zargen'), 0)::int as boxes,
                 coalesce(sum(s.qty) filter (where s.item = 'honigraeume'), 0)::int as supers
          from (select e ->> 'item' as item, (e ->> 'qty')::numeric * case e ->> 'dir' when 'in' then 1 else -1 end as qty
                from jsonb_array_elements(i.changes) e) s
        ) d
        where c.id = i.colony_id and (d.boxes <> 0 or d.supers <> 0);
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.save_inspections(jsonb, boolean) from public, anon;
grant execute on function public.save_inspections(jsonb, boolean) to authenticated;


-- ===== 20261222000014_schwarmmeldung.sql
-- Schwarmmeldungen: Vereinsmitglieder melden und übernehmen; Benachrichtigung nur auf Wunsch
alter table public.profiles add column notify_swarms boolean not null default false;
grant update (notify_swarms) on public.profiles to authenticated;

create table public.swarm_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid default auth.uid() references public.profiles (id) on delete set null,
  reporter_name text not null default '',
  location text not null check (char_length(location) between 3 and 300),
  phone text not null check (char_length(phone) <= 40 and phone ~ '[0-9].*[0-9].*[0-9].*[0-9].*[0-9]'),
  details text check (char_length(details) <= 1000),
  taken_by uuid references public.profiles (id) on delete set null,
  taken_name text,
  taken_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.swarm_reports (created_at desc);
revoke all on public.swarm_reports from anon, authenticated;
grant all on public.swarm_reports to service_role;
grant select, delete, insert (id, location, phone, details) on public.swarm_reports to authenticated;
alter table public.swarm_reports enable row level security;
create policy "Verein liest Schwarmmeldungen" on public.swarm_reports for select to authenticated using ((select private.is_club()));
create policy "Verein meldet Schwärme" on public.swarm_reports for insert to authenticated
  with check ((select private.is_club()) and reporter_id = (select auth.uid()));
create policy "Eigene Meldung löschen" on public.swarm_reports for delete to authenticated
  using ((reporter_id = (select auth.uid()) and (select private.is_club())) or (select private.is_admin()));

-- Profile sind privat, deshalb wird nur der Name in die Meldung übernommen.
create function private.swarm_reporter() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.reporter_name := coalesce((select full_name from public.profiles where id = new.reporter_id), '');
  return new;
end $$;
create trigger swarm_reporter before insert on public.swarm_reports for each row execute function private.swarm_reporter();

-- Übernehmen oder wieder freigeben. Nur eine Person kann einen Schwarm übernehmen, auch bei gleichzeitigem Antippen.
create function public.take_swarm(_id uuid, _take boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_club() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if _take then
    update public.swarm_reports set taken_by = auth.uid(), taken_at = now(),
      taken_name = (select full_name from public.profiles where id = auth.uid())
    where id = _id and taken_at is null;
  else
    update public.swarm_reports set taken_by = null, taken_at = null, taken_name = null
    where id = _id and taken_at is not null and (taken_by = auth.uid() or private.is_admin());
  end if;
  return found;
end $$;
revoke all on function public.take_swarm(uuid, boolean) from public, anon;
grant execute on function public.take_swarm(uuid, boolean) to authenticated;
revoke all on function private.swarm_reporter() from public;


-- ===== 20261222000015_global_admin.sql
-- Rolle Global Admin: alles, was Admins dürfen, dazu fremde Völker bearbeiten und Global Admins verwalten.
-- Admins können diese Rolle weder vergeben noch nehmen.
-- Bestand, Einkaufsliste, Erinnerungen und Einstellungen bleiben bewusst privat, auch gegenüber Global Admins.
-- Der neue Wert wird nur als Text verglichen, weil er in derselben Transaktion noch nicht benutzt werden darf.
alter type public.app_role add value if not exists 'global_admin';

create or replace function private.role_of(_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select r.role::text from public.user_roles r join public.profiles p on p.id = r.user_id
  where r.user_id = _user_id and p.status = 'active'
$$;
create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_of(auth.uid()) in ('admin', 'global_admin'), false)
$$;
create or replace function private.is_club() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_of(auth.uid()) in ('club', 'admin', 'global_admin'), false)
$$;
create function private.is_global_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.role_of(auth.uid()) = 'global_admin', false)
$$;
revoke all on function private.role_of(uuid), private.is_global_admin() from public;
grant execute on function private.role_of(uuid), private.is_global_admin() to authenticated, service_role;

-- ---------------------------------------------------------------- Rollen vergeben
drop policy "Admins vergeben Rollen" on public.user_roles;
create policy "Admins vergeben Rollen außer Global Admin" on public.user_roles for update to authenticated
  using ((select private.is_global_admin()) or ((select private.is_admin()) and role::text <> 'global_admin'))
  with check ((select private.is_global_admin()) or ((select private.is_admin()) and role::text <> 'global_admin'));

-- Es muss immer ein aktiver Admin übrig bleiben, und wenn es Global Admins gibt, auch davon einer.
drop function private.assert_other_admin(uuid) cascade;
create function private.assert_other_admin(_user_id uuid, _role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001);
  if not exists (
    select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where p.status = 'active' and r.user_id <> _user_id
      and (r.role::text = 'global_admin' or (_role = 'admin' and r.role::text = 'admin'))) then
    raise exception '%', case _role when 'global_admin' then 'LAST_GLOBAL_ADMIN' else 'LAST_ADMIN' end using errcode = 'P0001';
  end if;
end $$;
revoke all on function private.assert_other_admin(uuid, text) from public;

create or replace function private.guard_admin_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.role::text in ('admin', 'global_admin') then perform private.assert_other_admin(old.user_id, old.role::text); end if;
    return old;
  end if;
  if old.role::text = 'global_admin' and new.role::text <> 'global_admin' then
    perform private.assert_other_admin(old.user_id, 'global_admin');
  elsif old.role::text = 'admin' and new.role::text not in ('admin', 'global_admin') then
    perform private.assert_other_admin(old.user_id, 'admin');
  end if;
  return new;
end $$;
create or replace function private.guard_admin_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  if new.status = 'blocked' and old.status = 'active' then
    select role::text into r from public.user_roles where user_id = old.id;
    if r in ('admin', 'global_admin') then perform private.assert_other_admin(old.id, r); end if;
  end if;
  return new;
end $$;

create or replace function private.limit_colonies() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then return new; end if;
  if exists (select 1 from public.user_roles where user_id = new.owner_id and role::text in ('pay', 'club', 'admin', 'global_admin')) then return new; end if;
  perform pg_advisory_xact_lock(727002, hashtext(new.owner_id::text));
  if (select count(*) from public.colonies where owner_id = new.owner_id and status = 'active' and id <> new.id) >= 5 then
    raise exception 'COLONY_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;
create or replace function private.clear_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_requests where user_id = new.user_id
    and (new.role::text in ('club', 'admin', 'global_admin') or kind = new.role::text);
  return null;
end $$;

-- ---------------------------------------------------------------- Fremde Völker bearbeiten
create policy "Global Admins verwalten Völker" on public.colonies for all to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
create policy "Global Admins verwalten Durchsichten" on public.hive_inspections for all to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
create policy "Global Admins verwalten Ernten" on public.honey_harvests for all to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
create policy "Global Admins verwalten Standorte" on public.apiaries for all to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
-- Fotos landen im Ordner des Mitglieds, damit es sie selbst sehen kann.
create policy "Global Admins laden Stockkartenfotos hoch" on storage.objects for insert to authenticated
  with check (bucket_id = 'hive-photos' and (select private.is_global_admin()));
create policy "Global Admins löschen Stockkartenfotos" on storage.objects for delete to authenticated
  using (bucket_id = 'hive-photos' and (select private.is_global_admin()));


-- ===== 20261222000016_standorte_privat.sql
-- Standorte sind privat: Nur das Mitglied selbst kann sie lesen und ändern, auch Admins und Global Admins nicht.
-- (Bienenstände sind diebstahlgefährdet.) Es bleibt nur die Regel "Eigene Standorte".
drop policy "Admins lesen Standorte" on public.apiaries;
drop policy "Global Admins verwalten Standorte" on public.apiaries;


-- ===== 20261222000017_schwarm_ansprechperson.sql
-- Schwarmmeldung: Ansprechperson ist Pflicht (kann jemand anderes sein als das meldende Mitglied)
alter table public.swarm_reports add column contact_name text not null default '';
alter table public.swarm_reports add constraint swarm_reports_contact_name_check
  check (char_length(btrim(contact_name)) between 2 and 120) not valid; -- gilt für alle neuen Meldungen
grant insert (contact_name) on public.swarm_reports to authenticated;


-- ===== 20261222000018_nachrichten_gueltigkeit.sql
-- Nachrichten: Links und Gültigkeit. Form der Links: [{"label": "Anmeldung", "url": "https://…"}, …]
create function private.valid_links(_l jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(_l) <> 'array' or jsonb_array_length(_l) > 5 then false
  else not exists (
    select 1 from jsonb_array_elements(_l) e
    where jsonb_typeof(e) <> 'object'
      or char_length(btrim(coalesce(e ->> 'label', ''))) not between 1 and 100
      or char_length(coalesce(e ->> 'url', '')) > 2000
      or coalesce(e ->> 'url', '') !~* '^https?://[^\s/]+')
  end
$$;
revoke all on function private.valid_links(jsonb) from public;
grant execute on function private.valid_links(jsonb) to authenticated, service_role;

alter table public.news
  add column links jsonb not null default '[]' check (private.valid_links(links)),
  add column valid_until date; -- letzter Tag der Anzeige, leer: unbegrenzt

-- Abgelaufenes liefert die Datenbank Vereinsmitgliedern nicht mehr aus. Admins sehen es weiter in der Verwaltung.
drop policy "Verein liest Neuigkeiten" on public.news;
create policy "Verein liest gültige Neuigkeiten" on public.news for select to authenticated
  using ((select private.is_club()) and (valid_until is null or valid_until >= (now() at time zone 'Europe/Berlin')::date));


-- ===== 20261222000019_haertung.sql
-- Ergebnisse der Sicherheitsprüfung

-- 1. Fotos einer Durchsicht müssen im Ordner des Besitzers liegen. Sonst könnte jemand fremde Pfade eintragen,
--    die ein Global Admin beim Löschen der Durchsicht unbemerkt mitlöschen würde.
create function private.check_photo_paths() returns trigger
language plpgsql security definer set search_path = '' as $$
declare folder text;
begin
  if cardinality(new.photos) = 0 then return new; end if;
  select owner_id::text into folder from public.colonies where id = new.colony_id;
  if exists (select 1 from unnest(new.photos) p where p is null or p !~ ('^' || folder || '/[0-9a-f-]{36}\.jpg$')) then
    raise exception 'Ungültiger Fotopfad' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger check_photo_paths before insert or update of photos, colony_id on public.hive_inspections
  for each row execute function private.check_photo_paths();
alter table public.profiles add constraint avatar_in_own_folder
  check (avatar_path is null or avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.jpg$')) not valid;

-- 2. Mengenbegrenzung gegen Massenbeiträge und Benachrichtigungsflut. Zählt auch Gelöschtes, Löschen setzt sie also nicht zurück.
create table private.usage (user_id uuid not null references auth.users (id) on delete cascade, kind text not null, at timestamptz not null default now());
create index on private.usage (user_id, kind, at);
create function private.hit(_kind text, _max int, _span interval) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_admin() then return; end if;
  perform pg_advisory_xact_lock(727003, hashtext(auth.uid()::text || _kind));
  delete from private.usage where user_id = auth.uid() and kind = _kind and at < now() - _span;
  if (select count(*) from private.usage where user_id = auth.uid() and kind = _kind) >= _max then
    raise exception 'RATE_LIMIT' using errcode = 'P0001';
  end if;
  insert into private.usage (user_id, kind) values (auth.uid(), _kind);
end $$;
create function private.rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.hit(tg_table_name, tg_argv[0]::int, tg_argv[1]::interval);
  return new;
end $$;
revoke all on private.usage from public;
revoke all on function private.hit(text, int, interval), private.rate_limit(), private.check_photo_paths() from public;
create trigger rate_limit before insert on public.questions for each row execute function private.rate_limit('10', '1 day');
create trigger rate_limit before insert on public.answers for each row execute function private.rate_limit('60', '1 day');
create trigger rate_limit before insert on public.suggestions for each row execute function private.rate_limit('10', '1 day');
create trigger rate_limit before insert on public.club_links for each row execute function private.rate_limit('10', '1 day');
create trigger rate_limit before insert on public.swarm_reports for each row execute function private.rate_limit('5', '1 hour');
create trigger rate_limit before insert on public.access_requests for each row execute function private.rate_limit('6', '1 day');

-- 3. Mitglieder dürfen beim Anlegen nur Inhalte setzen, keine Zeitstempel und Zähler (sonst stünde eine Frage mit
--    Datum in der Zukunft für immer oben).
revoke insert on public.questions, public.answers, public.suggestions, public.club_links, public.reminders from authenticated;
grant insert (id, author_id, category, title, body) on public.questions to authenticated;
grant insert (id, author_id, question_id, body) on public.answers to authenticated;
grant insert (id, author_id, title, body) on public.suggestions to authenticated;
grant insert (id, title, url, description, category, status, suggested_by) on public.club_links to authenticated;
grant insert (id, owner_id, colony_id, title, due_on) on public.reminders to authenticated;

-- 4. Übernahme eines Schwarms: höchstens eine Benachrichtigung je Übernahme, und kein endloses Hin und Her
alter table public.swarm_reports add column taken_notified_at timestamptz;
create or replace function public.take_swarm(_id uuid, _take boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_club() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if _take then
    perform private.hit('take_swarm', 10, '1 hour');
    update public.swarm_reports set taken_by = auth.uid(), taken_at = now(), taken_notified_at = null,
      taken_name = (select full_name from public.profiles where id = auth.uid())
    where id = _id and taken_at is null;
  else
    update public.swarm_reports set taken_by = null, taken_at = null, taken_name = null
    where id = _id and taken_at is not null and (taken_by = auth.uid() or private.is_admin());
  end if;
  return found;
end $$;

-- 5. Höchstens 10 Geräte je Mitglied; das älteste fällt heraus
create or replace function public.save_push_subscription(_endpoint text, _p256dh text, _auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), _endpoint, _p256dh, _auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  delete from public.push_subscriptions where user_id = auth.uid() and id not in (
    select id from public.push_subscriptions where user_id = auth.uid() order by created_at desc, id limit 10);
end $$;

-- 6. Mitteilungen dürfen nur innerhalb der App verlinken ("//fremde-seite" zählt nicht dazu)
alter table public.notifications add constraint notifications_path_inside check (path ~ '^/([^/\\]|$)') not valid;

-- 7. Längengrenzen für alle freien Texte
alter table public.hive_inspections add constraint text_limits check (
  char_length(weather) <= 200 and char_length(varroa_treatment) <= 500 and char_length(actions) <= 5000 and char_length(notes) <= 5000) not valid;
alter table public.honey_harvests add constraint text_limits check (char_length(honey_type) <= 200) not valid;
alter table public.inventory_items add constraint text_limits check (char_length(unit) <= 30) not valid;
alter table public.shopping_items add constraint text_limits check (char_length(unit) <= 30) not valid;
alter table public.profiles add constraint text_limits check (char_length(membership_number) <= 50 and char_length(vet_office_number) <= 50) not valid;
alter table public.events add constraint text_limits check (char_length(location) <= 300 and char_length(description) <= 5000) not valid;
alter table public.contacts add constraint text_limits check (
  char_length(position) <= 200 and char_length(phone) <= 50 and char_length(email) <= 200 and char_length(photo_path) <= 200) not valid;
alter table public.feed_orders add constraint text_limits check (char_length(description) <= 5000) not valid;
alter table public.feed_order_products add constraint text_limits check (char_length(unit) <= 30) not valid;
alter table public.suggestions add constraint text_limits check (char_length(body) <= 5000) not valid;


-- ===== 20261222000020_mehrere_vereine.sql
-- Mehrere Vereine, streng voneinander getrennt.
--   Verein und Admin gehören zu genau einem Verein und sehen nur diesen.
--   Global Admins legen Vereine an und haben Zugriff auf alle.
--   Jeder Verein bringt über sein Kürzel eigene Rollen mit, z. B. "IHU" und "Admin IHU".
--   Aktive Völker pro Person: Standard 5, Test 60, Verein und Admin 60, Unlimited (Berufsimker) und Global Admin unbegrenzt.
--   Hilfe (Fragen, Antworten, App-Vorschläge), Impressum und Datenschutz gelten für die ganze App; dort moderieren nur Global Admins.
-- Der neue Wert darf erst nach dieser Migration verwendet werden, deshalb vergleichen die Funktionen unten als Text.
alter type public.app_role add value if not exists 'unlimited';

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 3 and 120),
  short text not null check (short ~ '^[A-ZÄÖÜ0-9]{2,8}$'),
  created_at timestamptz not null default now()
);
create unique index clubs_short_key on public.clubs (short);
insert into public.clubs (name, short) values ('Imkerverein Haiger und Umgebung', 'IHU');

alter table public.user_roles add column club_id uuid references public.clubs (id) on delete restrict;
create index on public.user_roles (club_id);
update public.user_roles set club_id = (select id from public.clubs limit 1) where role::text in ('club', 'admin', 'global_admin');

-- ---------------------------------------------------------------- Rechte-Funktionen (Gesperrte haben nirgends Zugriff)
-- Mitglied eines Vereins ist, wer dort eingetragen ist (auch Unlimited). Bei Standard und Test ist der Verein immer leer.
create function private.my_club() returns uuid
language sql stable security definer set search_path = '' as $$
  select r.club_id from public.user_roles r join public.profiles p on p.id = r.user_id
  where r.user_id = auth.uid() and p.status = 'active'
$$;
create function private.in_club(_club uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_global_admin() or private.my_club() = _club, false)
$$;
create function private.admin_of(_club uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_global_admin() or (private.role_of(auth.uid()) = 'admin' and private.my_club() = _club), false)
$$;
create function private.admin_of_user(_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_global_admin() or private.admin_of((select club_id from public.user_roles where user_id = _user)), false)
$$;
-- Wer den Zugang zu einem Verein anfragt, wird dessen Admins mit Profil angezeigt, nicht aber mit seinen Völkern.
create function private.sees_profile(_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.admin_of_user(_user)
$$;

-- ---------------------------------------------------------------- Vereinsinhalte bekommen ihren Verein
do $$ declare t text; c uuid := (select id from public.clubs limit 1); begin
  foreach t in array array['events', 'contacts', 'feed_orders', 'news', 'club_links', 'swarm_reports'] loop
    execute format('alter table public.%I add column club_id uuid references public.clubs (id) on delete cascade', t);
    execute format('update public.%I set club_id = %L', t, c);
    execute format('alter table public.%I alter column club_id set not null, alter column club_id set default private.my_club()', t);
    execute format('create index on public.%I (club_id)', t);
  end loop;
  alter table public.notifications add column club_id uuid references public.clubs (id) on delete cascade;
  update public.notifications set club_id = c where club_only;
  alter table public.access_requests add column club_id uuid references public.clubs (id) on delete cascade;
  update public.access_requests set club_id = c where kind = 'club';
end $$;
alter table public.access_requests add constraint club_request_names_club check ((kind = 'club') = (club_id is not null));

create or replace function private.sees_profile(_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.admin_of_user(_user) or exists (
    select 1 from public.access_requests r where r.user_id = _user and r.kind = 'club' and private.admin_of(r.club_id))
$$;
revoke all on function private.my_club(), private.in_club(uuid), private.admin_of(uuid), private.admin_of_user(uuid), private.sees_profile(uuid) from public;
grant execute on function private.my_club(), private.in_club(uuid), private.admin_of(uuid), private.admin_of_user(uuid), private.sees_profile(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------- Vereine
revoke all on public.clubs from anon, authenticated;
grant all on public.clubs to service_role;
grant select on public.clubs to authenticated;
grant insert (id, name, short), update (name, short) on public.clubs to authenticated;
alter table public.clubs enable row level security;
-- Nur die Namen sind für alle Angemeldeten sichtbar, damit man seinen Verein für eine Anfrage auswählen kann.
create policy "Vereinsnamen lesen" on public.clubs for select to authenticated using ((select private.is_member()));
create policy "Global Admins legen Vereine an" on public.clubs for insert to authenticated with check ((select private.is_global_admin()));
create policy "Global Admins benennen Vereine um" on public.clubs for update to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));

-- ---------------------------------------------------------------- Rollen: nur noch über eine Funktion, die alle Regeln prüft
drop policy "Admins vergeben Rollen außer Global Admin" on public.user_roles;
drop policy "Rolle lesen" on public.user_roles;
revoke update on public.user_roles from authenticated;
revoke update (role) on public.user_roles from authenticated;
create policy "Rolle lesen" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or private.sees_profile(user_id));

create function private.role_club() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role::text in ('standard', 'pay') then new.club_id := null;
  elsif new.role::text in ('club', 'admin') and new.club_id is null then
    raise exception 'CLUB_REQUIRED' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger a_role_club before insert or update on public.user_roles for each row execute function private.role_club();

create function public.set_member_role(_user uuid, _role public.app_role, _club uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare target public.user_roles; mine uuid := private.my_club();
begin
  select * into target from public.user_roles where user_id = _user for update;
  if target.user_id is null then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if private.is_global_admin() then
    update public.user_roles set role = _role, club_id = _club where user_id = _user;
    return;
  end if;
  -- Ein Admin bestimmt nur im eigenen Verein und nie über Global Admins oder die Stufe Test.
  if private.role_of(auth.uid()) is distinct from 'admin' or target.role::text = 'global_admin'
     or _role::text not in ('standard', 'club', 'admin') or coalesce(_club, mine) is distinct from mine
     or not (target.club_id is not distinct from mine or (target.club_id is null and _role::text <> 'standard' and exists (
       select 1 from public.access_requests r where r.user_id = _user and r.kind = 'club' and r.club_id = mine))) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  -- Unlimited vergibt und nimmt nur der Global Admin: Ein Admin ändert hier allein die Vereinszugehörigkeit.
  if target.role::text = 'unlimited' then
    if _role::text = 'admin' then raise exception 'GLOBAL_ONLY' using errcode = 'P0001'; end if;
    update public.user_roles set role = target.role, club_id = case when _role::text = 'club' then mine end where user_id = _user;
    return;
  end if;
  update public.user_roles set role = _role, club_id = mine where user_id = _user;
end $$;
revoke all on function public.set_member_role(uuid, public.app_role, uuid) from public, anon;
grant execute on function public.set_member_role(uuid, public.app_role, uuid) to authenticated;

-- Global Admin: der letzte bleibt. Admin: Niemand gibt sich selbst als letzter Admin seines Vereins auf;
-- ein Global Admin darf auch den letzten Admin eines Vereins ablösen, weil er den Verein selbst verwalten kann.
drop function private.assert_other_admin(uuid, text);
create function private.assert_other_admin(_user_id uuid, _role text, _club uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(727001);
  if _role = 'global_admin' then
    if not exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
      where p.status = 'active' and r.user_id <> _user_id and r.role::text = 'global_admin') then
      raise exception 'LAST_GLOBAL_ADMIN' using errcode = 'P0001';
    end if;
  elsif not exists (select 1 from public.user_roles r join public.profiles p on p.id = r.user_id
    where p.status = 'active' and r.user_id <> _user_id
      and ((r.role::text = 'admin' and r.club_id = _club) or (r.role::text = 'global_admin' and auth.uid() is distinct from _user_id))) then
    raise exception 'LAST_ADMIN' using errcode = 'P0001';
  end if;
end $$;
revoke all on function private.assert_other_admin(uuid, text, uuid), private.role_club() from public;
create or replace function private.guard_admin_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.role::text in ('admin', 'global_admin') then perform private.assert_other_admin(old.user_id, old.role::text, old.club_id); end if;
    return old;
  end if;
  if old.role::text = 'global_admin' and new.role::text <> 'global_admin' then
    perform private.assert_other_admin(old.user_id, 'global_admin', old.club_id);
  elsif old.role::text = 'admin' and new.role::text <> 'global_admin' and (new.role::text <> 'admin' or new.club_id is distinct from old.club_id) then
    perform private.assert_other_admin(old.user_id, 'admin', old.club_id);
  end if;
  return new;
end $$;
create or replace function private.guard_admin_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.user_roles;
begin
  if new.status = 'blocked' and old.status = 'active' then
    select * into r from public.user_roles where user_id = old.id;
    if r.role::text in ('admin', 'global_admin') then perform private.assert_other_admin(old.id, r.role::text, r.club_id); end if;
  end if;
  return new;
end $$;

create function public.delete_club(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_global_admin() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.user_roles set role = 'standard' where club_id = _id and role::text in ('club', 'admin');
  update public.user_roles set club_id = null where club_id = _id;
  delete from public.clubs where id = _id; -- löscht alle Vereinsinhalte mit
end $$;
revoke all on function public.delete_club(uuid) from public, anon;
grant execute on function public.delete_club(uuid) to authenticated;

-- ---------------------------------------------------------------- Obergrenzen für aktive Völker
create function private.colony_limit(_role text) returns int language sql immutable set search_path = '' as $$
  select case when _role in ('unlimited', 'global_admin') then null when _role in ('pay', 'club', 'admin') then 60 else 5 end
$$;
create or replace function private.limit_colonies() returns trigger
language plpgsql security definer set search_path = '' as $$
declare allowed int;
begin
  if new.status <> 'active' or (tg_op = 'UPDATE' and old.status = 'active') then return new; end if;
  select private.colony_limit(role::text) into allowed from public.user_roles where user_id = new.owner_id;
  if not found then allowed := 5; end if;
  if allowed is null then return new; end if;
  perform pg_advisory_xact_lock(727002, hashtext(new.owner_id::text));
  if (select count(*) from public.colonies where owner_id = new.owner_id and status = 'active' and id <> new.id) >= allowed then
    raise exception 'COLONY_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.colony_limit(text) from public;

alter table public.access_requests drop constraint access_requests_kind_check;
alter table public.access_requests add constraint access_requests_kind_check check (kind in ('pay', 'club', 'unlimited'));
create or replace function private.clear_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_requests where user_id = new.user_id and (
    kind = new.role::text or new.role::text = 'global_admin'
    or (kind = 'pay' and new.role::text <> 'standard') or (kind = 'club' and new.club_id is not null));
  return null;
end $$;

-- ---------------------------------------------------------------- Mitgliederdaten: Admins nur für den eigenen Verein
drop policy "Profil lesen" on public.profiles;
create policy "Profil lesen" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.sees_profile(id));
drop policy "Admins lesen Völker" on public.colonies;
create policy "Admins lesen Völker ihres Vereins" on public.colonies for select to authenticated using (private.admin_of_user(owner_id));
drop policy "Admins lesen Durchsichten" on public.hive_inspections;
create policy "Admins lesen Durchsichten ihres Vereins" on public.hive_inspections for select to authenticated
  using (exists (select 1 from public.colonies c where c.id = colony_id and private.admin_of_user(c.owner_id)));
drop policy "Admins lesen Ernten" on public.honey_harvests;
create policy "Admins lesen Ernten ihres Vereins" on public.honey_harvests for select to authenticated
  using (exists (select 1 from public.colonies c where c.id = colony_id and private.admin_of_user(c.owner_id)));

drop policy "Eigene Anfragen lesen" on public.access_requests;
create policy "Anfragen lesen" on public.access_requests for select to authenticated
  using ((user_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin()) or (kind = 'club' and private.admin_of(club_id)));
drop policy "Admins bearbeiten Anfragen" on public.access_requests;
create policy "Admins bearbeiten Anfragen" on public.access_requests for delete to authenticated
  using ((select private.is_global_admin()) or (kind = 'club' and private.admin_of(club_id)));
grant insert (club_id) on public.access_requests to authenticated;

-- ---------------------------------------------------------------- Vereinsbereich
drop policy "Verein liest Termine" on public.events;
drop policy "Admins verwalten Termine" on public.events;
create policy "Verein liest Termine" on public.events for select to authenticated using (private.in_club(club_id));
create policy "Admins verwalten Termine" on public.events for all to authenticated using (private.admin_of(club_id)) with check (private.admin_of(club_id));

drop policy "Verein liest Kontakte" on public.contacts;
drop policy "Admins verwalten Kontakte" on public.contacts;
create policy "Verein liest Kontakte" on public.contacts for select to authenticated using (private.in_club(club_id));
create policy "Admins verwalten Kontakte" on public.contacts for all to authenticated using (private.admin_of(club_id)) with check (private.admin_of(club_id));

drop policy "Verein liest gültige Neuigkeiten" on public.news;
drop policy "Admins verwalten Neuigkeiten" on public.news;
create policy "Verein liest gültige Nachrichten" on public.news for select to authenticated
  using (private.in_club(club_id) and (valid_until is null or valid_until >= (now() at time zone 'Europe/Berlin')::date));
create policy "Admins verwalten Nachrichten" on public.news for all to authenticated using (private.admin_of(club_id)) with check (private.admin_of(club_id));

drop policy "Verein liest Bestellungen" on public.feed_orders;
drop policy "Admins verwalten Bestellungen" on public.feed_orders;
create policy "Verein liest Bestellungen" on public.feed_orders for select to authenticated using (private.in_club(club_id));
create policy "Admins verwalten Bestellungen" on public.feed_orders for all to authenticated using (private.admin_of(club_id)) with check (private.admin_of(club_id));

-- Artikel, Mengen und Zusagen erben den Verein von Bestellung und Termin (deren RLS gilt in den Unterabfragen mit).
drop policy "Verein liest Artikel" on public.feed_order_products;
drop policy "Admins verwalten Artikel" on public.feed_order_products;
create policy "Verein liest Artikel" on public.feed_order_products for select to authenticated
  using (exists (select 1 from public.feed_orders o where o.id = order_id));
create policy "Admins verwalten Artikel" on public.feed_order_products for all to authenticated
  using (exists (select 1 from public.feed_orders o where o.id = order_id and private.admin_of(o.club_id)))
  with check (exists (select 1 from public.feed_orders o where o.id = order_id and private.admin_of(o.club_id)));

drop policy "Bestellzeilen lesen" on public.feed_order_items;
drop policy "Eigene Menge eintragen" on public.feed_order_items;
drop policy "Eigene Menge ändern" on public.feed_order_items;
drop policy "Eigene Menge entfernen" on public.feed_order_items;
create policy "Bestellzeilen lesen" on public.feed_order_items for select to authenticated
  using (exists (select 1 from public.feed_order_products p join public.feed_orders o on o.id = p.order_id
    where p.id = product_id and (user_id = (select auth.uid()) or private.admin_of(o.club_id))));
create policy "Eigene Menge eintragen" on public.feed_order_items for insert to authenticated
  with check (user_id = (select auth.uid()) and private.order_is_open(product_id) and exists (select 1 from public.feed_order_products p where p.id = product_id));
create policy "Eigene Menge ändern" on public.feed_order_items for update to authenticated
  using (user_id = (select auth.uid()) and private.order_is_open(product_id) and exists (select 1 from public.feed_order_products p where p.id = product_id))
  with check (user_id = (select auth.uid()) and private.order_is_open(product_id) and exists (select 1 from public.feed_order_products p where p.id = product_id));
create policy "Eigene Menge entfernen" on public.feed_order_items for delete to authenticated
  using (user_id = (select auth.uid()) and private.order_is_open(product_id) and exists (select 1 from public.feed_order_products p where p.id = product_id));

drop policy "Eigene Zusage" on public.event_rsvps;
drop policy "Admins lesen Zusagen" on public.event_rsvps;
create policy "Eigene Zusage" on public.event_rsvps for all to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.events e where e.id = event_id))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.events e where e.id = event_id));
create policy "Admins lesen Zusagen" on public.event_rsvps for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and private.admin_of(e.club_id)));

drop policy "Verein liest freigegebene Links und eigene Vorschläge" on public.club_links;
drop policy "Verein schlägt Links vor" on public.club_links;
drop policy "Eigenen Vorschlag zurückziehen" on public.club_links;
drop policy "Admins verwalten Links" on public.club_links;
create policy "Verein liest freigegebene Links und eigene Vorschläge" on public.club_links for select to authenticated
  using (private.in_club(club_id) and (status = 'approved' or suggested_by = (select auth.uid())));
create policy "Verein schlägt Links vor" on public.club_links for insert to authenticated
  with check (private.in_club(club_id) and status = 'pending' and suggested_by = (select auth.uid()));
create policy "Eigenen Vorschlag zurückziehen" on public.club_links for delete to authenticated
  using (private.in_club(club_id) and status = 'pending' and suggested_by = (select auth.uid()));
create policy "Admins verwalten Links" on public.club_links for all to authenticated using (private.admin_of(club_id)) with check (private.admin_of(club_id));
grant insert (club_id) on public.club_links to authenticated;

drop policy "Verein liest Schwarmmeldungen" on public.swarm_reports;
drop policy "Verein meldet Schwärme" on public.swarm_reports;
drop policy "Eigene Meldung löschen" on public.swarm_reports;
create policy "Verein liest Schwarmmeldungen" on public.swarm_reports for select to authenticated using (private.in_club(club_id));
create policy "Verein meldet Schwärme" on public.swarm_reports for insert to authenticated
  with check (private.in_club(club_id) and reporter_id = (select auth.uid()));
create policy "Eigene Meldung löschen" on public.swarm_reports for delete to authenticated
  using ((reporter_id = (select auth.uid()) and private.in_club(club_id)) or private.admin_of(club_id));
grant insert (club_id) on public.swarm_reports to authenticated;
create or replace function public.take_swarm(_id uuid, _take boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.in_club((select club_id from public.swarm_reports where id = _id)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  if _take then
    perform private.hit('take_swarm', 10, '1 hour');
    update public.swarm_reports set taken_by = auth.uid(), taken_at = now(), taken_notified_at = null,
      taken_name = (select full_name from public.profiles where id = auth.uid())
    where id = _id and taken_at is null;
  else
    update public.swarm_reports set taken_by = null, taken_at = null, taken_name = null
    where id = _id and taken_at is not null and (taken_by = auth.uid() or private.admin_of(club_id));
  end if;
  return found;
end $$;

drop policy "Eigene Mitteilungen lesen" on public.notifications;
drop policy "Eigene Mitteilungen als gelesen markieren" on public.notifications;
create policy "Eigene Mitteilungen lesen" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member()) and (not club_only or private.in_club(club_id)));
create policy "Eigene Mitteilungen als gelesen markieren" on public.notifications for update to authenticated
  using (user_id = (select auth.uid()) and (select private.is_member()) and (not club_only or private.in_club(club_id)))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- Appweite Bereiche: Moderation nur durch Global Admins
drop policy "Frage löschen" on public.questions;
create policy "Frage löschen" on public.questions for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin()));
drop policy "Antwort löschen" on public.answers;
create policy "Antwort löschen" on public.answers for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin()));
drop policy "Admins setzen Status" on public.suggestions;
create policy "Global Admins setzen Status" on public.suggestions for update to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
drop policy "Vorschlag löschen" on public.suggestions;
create policy "Vorschlag löschen" on public.suggestions for delete to authenticated
  using ((author_id = (select auth.uid()) and (select private.is_member())) or (select private.is_global_admin()));
drop policy "Admins ändern Rechtliches" on public.legal_pages;
create policy "Global Admins ändern Rechtliches" on public.legal_pages for update to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
-- Die Mengenbegrenzung gilt jetzt auch für Admins, weil sie appweit Benachrichtigungen auslösen können.
create or replace function private.hit(_kind text, _max int, _span interval) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or private.is_global_admin() then return; end if;
  perform pg_advisory_xact_lock(727003, hashtext(auth.uid()::text || _kind));
  delete from private.usage where user_id = auth.uid() and kind = _kind and at < now() - _span;
  if (select count(*) from private.usage where user_id = auth.uid() and kind = _kind) >= _max then
    raise exception 'RATE_LIMIT' using errcode = 'P0001';
  end if;
  insert into private.usage (user_id, kind) values (auth.uid(), _kind);
end $$;

-- ---------------------------------------------------------------- Dateien. Kontaktfotos liegen jetzt unter "<Vereins-ID>/<Datei>".
create function private.uuid_or_null(_t text) returns uuid language sql immutable set search_path = '' as $$
  select case when _t ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then _t::uuid end
$$;
revoke all on function private.uuid_or_null(text) from public;
grant execute on function private.uuid_or_null(text) to authenticated, service_role;
drop policy "Eigene Dateien lesen" on storage.objects;
create policy "Eigene Dateien lesen" on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'hive-photos') and (
    ((storage.foldername(name))[1] = (select auth.uid())::text and (select private.is_member()))
    or (bucket_id = 'hive-photos' and private.admin_of_user(private.uuid_or_null((storage.foldername(name))[1])))
    or (bucket_id = 'avatars' and private.sees_profile(private.uuid_or_null((storage.foldername(name))[1])))));
drop policy "Verein liest Kontaktfotos" on storage.objects;
drop policy "Admins laden Kontaktfotos hoch" on storage.objects;
drop policy "Admins löschen Kontaktfotos" on storage.objects;
create policy "Verein liest Kontaktfotos" on storage.objects for select to authenticated
  using (bucket_id = 'contact-photos' and private.in_club(private.uuid_or_null((storage.foldername(name))[1])));
create policy "Admins laden Kontaktfotos hoch" on storage.objects for insert to authenticated
  with check (bucket_id = 'contact-photos' and private.admin_of(private.uuid_or_null((storage.foldername(name))[1])));
create policy "Admins löschen Kontaktfotos" on storage.objects for delete to authenticated
  using (bucket_id = 'contact-photos' and private.admin_of(private.uuid_or_null((storage.foldername(name))[1])));
alter table public.contacts add constraint photo_in_club_folder
  check (photo_path is null or photo_path ~ ('^' || club_id::text || '/[0-9a-f-]{36}\.jpg$')) not valid;

-- Die alten Prüfungen kannten nur einen Verein und werden nirgends mehr gebraucht.
drop function private.is_club();
drop function private.is_admin();


-- ===== 20261223000021_varroa_koenigin.sql
-- Stockkarte: gezählte Milben und Umweiselungen. Zugriff wie bei den Ernten: Besitzer, Admins des Vereins lesend, Global Admins.
create table public.mite_counts (
  id uuid primary key default gen_random_uuid(),
  colony_id uuid not null references public.colonies (id) on delete cascade,
  counted_on date not null default current_date check (counted_on >= '2000-01-01'),
  mites int not null check (mites between 0 and 20000),
  days int not null default 1 check (days between 1 and 60), -- so lange lag die Windel im Boden
  per_day numeric generated always as (round(mites::numeric / days, 2)) stored,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index on public.mite_counts (colony_id, counted_on desc);
create table public.queen_changes (
  id uuid primary key default gen_random_uuid(),
  colony_id uuid not null references public.colonies (id) on delete cascade,
  changed_on date not null default current_date check (changed_on >= '2000-01-01'),
  queen_year int not null check (queen_year between 2000 and 2100),
  origin text check (char_length(origin) <= 200),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index on public.queen_changes (colony_id, changed_on desc);

do $$ declare t text; begin
  foreach t in array array['mite_counts', 'queen_changes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select, delete on public.%I to authenticated', t);
    execute format('create policy "Eigene Völker" on public.%I for all to authenticated
      using ((select private.is_member()) and exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())))
      with check ((select private.is_member()) and exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())))', t);
    execute format('create policy "Admins lesen im eigenen Verein" on public.%I for select to authenticated
      using (exists (select 1 from public.colonies c where c.id = colony_id and private.admin_of_user(c.owner_id)))', t);
    execute format('create policy "Global Admins verwalten" on public.%I for all to authenticated
      using ((select private.is_global_admin())) with check ((select private.is_global_admin()))', t);
  end loop;
end $$;
grant insert (id, colony_id, counted_on, mites, days, note), update (counted_on, mites, days, note) on public.mite_counts to authenticated;
grant insert (id, colony_id, changed_on, queen_year, origin, note), update (changed_on, queen_year, origin, note) on public.queen_changes to authenticated;

-- Beim Volk steht immer das Jahr der zuletzt eingesetzten Königin.
create function private.sync_queen_year() returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid := coalesce(new.colony_id, old.colony_id);
begin
  update public.colonies c set queen_year = q.queen_year
  from (select queen_year from public.queen_changes where colony_id = target order by changed_on desc, created_at desc limit 1) q
  where c.id = target and c.queen_year is distinct from q.queen_year;
  return null;
end $$;
revoke all on function private.sync_queen_year() from public;
create trigger sync_queen_year after insert or update or delete on public.queen_changes for each row execute function private.sync_queen_year();


-- ===== 20261223000022_gemeinsame_voelker.sql
-- Gemeinsam an der Stockkarte arbeiten: Der Besitzer lädt per E-Mail-Adresse ein, die andere Person muss zustimmen. Beide können jederzeit beenden.
-- Mitarbeitende sehen die Völker und füllen die Stockkarte aus (Durchsichten, Zählungen, Umweiselungen, Ernten, Fotos).
-- Die Grunddaten eines Volkes ändert nur der Besitzer. Privat bleiben Standorte, Bestand, Einkaufsliste und Erinnerungen.
create table public.colony_shares (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  partner_email text not null check (partner_email = lower(partner_email) and char_length(partner_email) between 3 and 254),
  partner_id uuid references public.profiles (id) on delete cascade, -- erst nach der Zustimmung gesetzt
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  notified_at timestamptz,
  check ((partner_id is null) = (accepted_at is null)),
  check (partner_id is distinct from owner_id),
  unique (owner_id, partner_email),
  unique (owner_id, partner_id)
);
create index on public.colony_shares (partner_id);
create index on public.colony_shares (partner_email);
-- Kein direkter Zugriff: Alles läuft über die Funktionen unten.
alter table public.colony_shares enable row level security;
revoke all on public.colony_shares from anon, authenticated;
grant all on public.colony_shares to service_role;

create function private.shares_with(_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member() and exists (select 1 from public.colony_shares s where s.owner_id = _owner and s.partner_id = auth.uid())
$$;
revoke all on function private.shares_with(uuid) from public;
grant execute on function private.shares_with(uuid) to authenticated, service_role;
-- Unlimited und Global Admin bis zu 5 weitere Personen, alle anderen eine
create function private.share_limit(_owner uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when role::text in ('unlimited', 'global_admin') then 5 else 1 end from public.user_roles where user_id = _owner
$$;
-- Nur eine bestätigte Adresse zählt, sonst könnte sich jemand mit einer fremden Adresse registrieren und annehmen.
create function private.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;
revoke all on function private.share_limit(uuid), private.my_email() from public;

create function public.share_invite(_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare address text := lower(btrim(_email)); new_id uuid;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if address !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(address) > 254 then raise exception 'EMAIL_INVALID' using errcode = 'P0001'; end if;
  if address = (select lower(email) from auth.users where id = auth.uid()) then raise exception 'SHARE_SELF' using errcode = 'P0001'; end if;
  perform private.hit('share_invite', 10, '1 day');
  perform pg_advisory_xact_lock(727005, hashtext(auth.uid()::text));
  if exists (select 1 from public.colony_shares where owner_id = auth.uid() and partner_email = address) then raise exception 'SHARE_EXISTS' using errcode = 'P0001'; end if;
  if (select count(*) from public.colony_shares where owner_id = auth.uid()) >= private.share_limit(auth.uid()) then
    raise exception 'SHARE_LIMIT' using errcode = 'P0001';
  end if;
  -- Ob es zu der Adresse ein Konto gibt, verrät die App nicht.
  insert into public.colony_shares (owner_id, partner_email) values (auth.uid(), address) returning id into new_id;
  return new_id;
end $$;

create function public.share_accept(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  update public.colony_shares set partner_id = auth.uid(), accepted_at = now(), notified_at = null
  where id = _id and partner_id is null and partner_email = private.my_email();
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
end $$;

-- Zurückziehen, ablehnen oder beenden: Besitzer und eingeladene Person dürfen es jederzeit
create function public.share_end(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.colony_shares where id = _id
    and (owner_id = auth.uid() or partner_id = auth.uid() or (partner_id is null and partner_email = private.my_email()));
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
end $$;

-- "out": Leute, die an meinen Völkern mitarbeiten. "in": Leute, an deren Völkern ich mitarbeite. Offene Einladungen nennen dem Besitzer nur die Adresse.
create function public.my_shares() returns table (id uuid, direction text, accepted boolean, user_id uuid, name text, email text)
language sql stable security definer set search_path = '' as $$
  select s.id, 'out', s.partner_id is not null, s.partner_id, p.full_name, s.partner_email
  from public.colony_shares s left join public.profiles p on p.id = s.partner_id
  where s.owner_id = auth.uid() and private.is_member()
  union all
  select s.id, 'in', s.partner_id is not null, s.owner_id, p.full_name, p.email
  from public.colony_shares s join public.profiles p on p.id = s.owner_id
  where private.is_member() and (s.partner_id = auth.uid() or (s.partner_id is null and s.partner_email = private.my_email()))
$$;
revoke all on function public.share_invite(text), public.share_accept(uuid), public.share_end(uuid), public.my_shares() from public, anon;
grant execute on function public.share_invite(text), public.share_accept(uuid), public.share_end(uuid), public.my_shares() to authenticated;

-- ---------------------------------------------------------------- Wer hat was eingetragen? Kommt immer aus der Anmeldung.
create function private.stamp_author() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null then new.created_by := old.created_by; end if;
  elsif auth.uid() is not null then new.created_by := auth.uid();
  end if;
  return new;
end $$;
revoke all on function private.stamp_author() from public;

-- ---------------------------------------------------------------- Zugriff: Völker nur lesen, Stockkarte ausfüllen, eigene Einträge ändern
create policy "Mitarbeitende lesen Völker" on public.colonies for select to authenticated using (private.shares_with(owner_id));
do $$ declare t text; allowed constant text := 'exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id))'; begin
  foreach t in array array['hive_inspections', 'honey_harvests', 'mite_counts', 'queen_changes'] loop
    execute format('alter table public.%I add column created_by uuid references public.profiles (id) on delete set null', t);
    execute format('update public.%I x set created_by = c.owner_id from public.colonies c where c.id = x.colony_id', t);
    execute format('create trigger stamp_author before insert or update on public.%I for each row execute function private.stamp_author()', t);
    execute format('create policy "Mitarbeitende lesen" on public.%I for select to authenticated using (%s)', t, allowed);
    execute format('create policy "Mitarbeitende tragen ein" on public.%I for insert to authenticated with check (%s)', t, allowed);
    execute format('create policy "Mitarbeitende ändern eigene Einträge" on public.%I for update to authenticated
      using (created_by = (select auth.uid()) and %s) with check (created_by = (select auth.uid()) and %s)', t, allowed, allowed);
    execute format('create policy "Mitarbeitende löschen eigene Einträge" on public.%I for delete to authenticated using (created_by = (select auth.uid()) and %s)', t, allowed);
  end loop;
end $$;
create policy "Mitarbeitende lesen Stockkartenfotos" on storage.objects for select to authenticated
  using (bucket_id = 'hive-photos' and private.shares_with(private.uuid_or_null((storage.foldername(name))[1])));
create policy "Mitarbeitende laden Stockkartenfotos hoch" on storage.objects for insert to authenticated
  with check (bucket_id = 'hive-photos' and private.shares_with(private.uuid_or_null((storage.foldername(name))[1])));
create policy "Mitarbeitende löschen eigene Stockkartenfotos" on storage.objects for delete to authenticated
  using (bucket_id = 'hive-photos' and owner_id = (select auth.uid())::text and private.shares_with(private.uuid_or_null((storage.foldername(name))[1])));

-- Ein Volk wechselt nie den Besitzer, und den privaten Standort ändert nur er selbst. Einträge wandern nicht zu einem anderen Besitzer.
create function private.guard_colony() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
    if auth.uid() <> old.owner_id then new.apiary_id := old.apiary_id; end if;
  elsif auth.uid() <> new.owner_id then new.apiary_id := null;
  end if;
  return new;
end $$;
revoke all on function private.guard_colony() from public;
create trigger guard_colony before insert or update on public.colonies for each row execute function private.guard_colony();
create function private.guard_colony_move() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select owner_id from public.colonies where id = new.colony_id) is distinct from (select owner_id from public.colonies where id = old.colony_id) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_colony_move() from public;
do $$ declare t text; begin
  foreach t in array array['hive_inspections', 'honey_harvests', 'mite_counts', 'queen_changes'] loop
    execute format('create trigger guard_colony_move before update of colony_id on public.%I for each row when (old.colony_id is distinct from new.colony_id) execute function private.guard_colony_move()', t);
  end loop;
end $$;


-- ===== 20261223000023_bannwabe.sql
-- Bannwabenverfahren: Aus Startdatum und Zahl der Bannwaben entsteht ein Plan mit Aktionstagen im Abstand von 9 Tagen (0, 9, 18, 27, 36 bei drei Waben).
-- Grundlage: LWG Bayern, "Biotechnische Varroabehandlungen". Schritt n+1 ist die Entnahme der letzten Wabe.
create table public.brood_traps (
  id uuid primary key default gen_random_uuid(),
  colony_id uuid not null references public.colonies (id) on delete cascade,
  started_on date not null check (started_on >= '2000-01-01'),
  combs int not null default 3 check (combs between 2 and 4),
  done_steps int[] not null default '{}' check (done_steps <@ array[0, 1, 2, 3, 4, 5]),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.brood_traps (colony_id, started_on desc);
alter table public.brood_traps enable row level security;
revoke all on public.brood_traps from anon, authenticated;
grant all on public.brood_traps to service_role;
grant select, delete, insert (id, colony_id, started_on, combs), update (started_on, done_steps) on public.brood_traps to authenticated;
create trigger stamp_author before insert or update on public.brood_traps for each row execute function private.stamp_author();

create policy "Eigene Völker" on public.brood_traps for all to authenticated
  using ((select private.is_member()) and exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())))
  with check ((select private.is_member()) and exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid())));
create policy "Admins lesen im eigenen Verein" on public.brood_traps for select to authenticated
  using (exists (select 1 from public.colonies c where c.id = colony_id and private.admin_of_user(c.owner_id)));
create policy "Global Admins verwalten" on public.brood_traps for all to authenticated
  using ((select private.is_global_admin())) with check ((select private.is_global_admin()));
create policy "Mitarbeitende lesen" on public.brood_traps for select to authenticated
  using (exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id)));
create policy "Mitarbeitende tragen ein" on public.brood_traps for insert to authenticated
  with check (exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id)));
create policy "Mitarbeitende ändern eigene Einträge" on public.brood_traps for update to authenticated
  using (created_by = (select auth.uid()) and exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id)))
  with check (created_by = (select auth.uid()) and exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id)));
create policy "Mitarbeitende löschen eigene Einträge" on public.brood_traps for delete to authenticated
  using (created_by = (select auth.uid()) and exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id)));

-- Die Verknüpfung setzt nur die Datenbank. Wird der Plan gelöscht, verschwinden seine Erinnerungen mit.
alter table public.reminders add column trap_id uuid references public.brood_traps (id) on delete cascade, add column trap_step int;
create unique index reminders_trap on public.reminders (trap_id, trap_step);
revoke insert, update on public.reminders from authenticated;
grant insert (id, owner_id, colony_id, title, due_on), update (title, due_on, colony_id, done_at) on public.reminders to authenticated;

create function private.trap_title(_step int, _combs int) returns text language sql immutable set search_path = '' as $$
  select 'Bannwabe Tag ' || _step * 9 || ': ' || case
    when _step = 0 then 'Königin auf Wabe 1 sperren'
    when _step < _combs then 'Königin auf Wabe ' || _step + 1 || ' umsetzen, Wabe ' || _step || ' daneben hängen' || case when _step > 1 then ', Wabe ' || _step - 1 || ' entnehmen' else '' end
    when _step = _combs then 'Königin freilassen, Wabe ' || _step || ' im Volk lassen, Wabe ' || _step - 1 || ' entnehmen'
    else 'letzte Wabe ' || _combs || ' entnehmen' end
$$;
-- Erinnerungen gehören der Person, die den Plan anlegt. Mitarbeitende sehen fremde Völker dort nicht als Verknüpfung, deshalb steht der Name im Text.
create function private.plan_trap() returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.colonies; today date := (now() at time zone 'Europe/Berlin')::date;
begin
  if auth.uid() is null then return null; end if;
  select * into c from public.colonies where id = new.colony_id;
  insert into public.reminders (owner_id, colony_id, title, due_on, trap_id, trap_step)
  select auth.uid(), case when c.owner_id = auth.uid() then c.id end,
    left(private.trap_title(s, new.combs) || case when c.owner_id = auth.uid() then '' else ' (' || c.name || ')' end, 200), new.started_on + s * 9, new.id, s
  from generate_series(0, new.combs + 1) s where new.started_on + s * 9 >= today;
  return null;
end $$;
create trigger plan_trap after insert on public.brood_traps for each row execute function private.plan_trap();

-- Hält Plan und Erinnerungen gleich, egal wo abgehakt oder verschoben wird. Die Bedingungen verhindern, dass sich beide endlos anstoßen.
create function private.sync_trap() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.reminders set done_at = now() where trap_id = new.id and done_at is null and trap_step = any (new.done_steps);
  update public.reminders set done_at = null where trap_id = new.id and done_at is not null and not trap_step = any (new.done_steps);
  if new.started_on <> old.started_on then
    update public.reminders set due_on = new.started_on + trap_step * 9 where trap_id = new.id and done_at is null;
  end if;
  return null;
end $$;
create trigger sync_trap after update on public.brood_traps for each row execute function private.sync_trap();
create function private.sync_trap_reminder() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.done_at is not null then
    update public.brood_traps set done_steps = array_append(done_steps, new.trap_step) where id = new.trap_id and not new.trap_step = any (done_steps);
  else
    update public.brood_traps set done_steps = array_remove(done_steps, new.trap_step) where id = new.trap_id and new.trap_step = any (done_steps);
  end if;
  return null;
end $$;
create trigger sync_trap_reminder after update of done_at on public.reminders for each row
  when (new.trap_id is not null and (old.done_at is null) <> (new.done_at is null)) execute function private.sync_trap_reminder();
revoke all on function private.trap_title(int, int), private.plan_trap(), private.sync_trap(), private.sync_trap_reminder() from public;


-- ===== 20261223000024_saeurebehandlung.sql
-- Säurebehandlungen gegen Varroa mit den Angaben, die auch ins Bestandsbuch gehören. Zugriff wie beim Rest der Stockkarte.
create table public.mite_treatments (
  id uuid primary key default gen_random_uuid(),
  colony_id uuid not null references public.colonies (id) on delete cascade,
  kind text not null check (kind in ('ameisensaeure', 'oxalsaeure')),
  product text not null check (char_length(btrim(product)) between 1 and 200),
  treated_on date not null check (treated_on >= '2000-01-01'),
  ended_on date check (ended_on >= treated_on),
  amount numeric not null check (amount > 0 and amount <= 10000),
  unit text not null check (unit in ('ml', 'g', 'Streifen')),
  method text check (char_length(method) <= 100),
  waiting_days int check (waiting_days between 0 and 365),
  batch text check (char_length(batch) <= 100),
  supplier text check (char_length(supplier) <= 200),
  note text check (char_length(note) <= 1000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.mite_treatments (colony_id, treated_on desc);
alter table public.mite_treatments enable row level security;
revoke all on public.mite_treatments from anon, authenticated;
grant all on public.mite_treatments to service_role;
grant select, delete, insert (id, colony_id, kind, product, treated_on, ended_on, amount, unit, method, waiting_days, batch, supplier, note),
  update (product, treated_on, ended_on, amount, unit, method, waiting_days, batch, supplier, note) on public.mite_treatments to authenticated;
create trigger stamp_author before insert or update on public.mite_treatments for each row execute function private.stamp_author();
do $$ declare
  own constant text := '(select private.is_member()) and exists (select 1 from public.colonies c where c.id = colony_id and c.owner_id = (select auth.uid()))';
  helper constant text := 'exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id))';
  mine constant text := 'created_by = (select auth.uid()) and exists (select 1 from public.colonies c where c.id = colony_id and private.shares_with(c.owner_id))';
begin
  execute format('create policy "Eigene Völker" on public.mite_treatments for all to authenticated using (%s) with check (%s)', own, own);
  execute 'create policy "Admins lesen im eigenen Verein" on public.mite_treatments for select to authenticated using (exists (select 1 from public.colonies c where c.id = colony_id and private.admin_of_user(c.owner_id)))';
  execute 'create policy "Global Admins verwalten" on public.mite_treatments for all to authenticated using ((select private.is_global_admin())) with check ((select private.is_global_admin()))';
  execute format('create policy "Mitarbeitende lesen" on public.mite_treatments for select to authenticated using (%s)', helper);
  execute format('create policy "Mitarbeitende tragen ein" on public.mite_treatments for insert to authenticated with check (%s)', helper);
  execute format('create policy "Mitarbeitende ändern eigene Einträge" on public.mite_treatments for update to authenticated using (%s) with check (%s)', mine, mine);
  execute format('create policy "Mitarbeitende löschen eigene Einträge" on public.mite_treatments for delete to authenticated using (%s)', mine);
end $$;


-- ===== 20261223000025_stufen.sql
-- Stufen: Test bis 30 Völker, neu Test 2 (pay2) bis 65 Völker, Unlimited unbegrenzt. Vereine bleiben bei 60, Standard bei 5.
-- Die Preise stehen nur zur Information in der App (src/lib/types.ts), eine Abrechnung gibt es noch nicht.
alter type public.app_role add value if not exists 'pay2';
create or replace function private.colony_limit(_role text) returns int language sql immutable set search_path = '' as $$
  select case when _role in ('unlimited', 'global_admin') then null when _role = 'pay2' then 65 when _role in ('club', 'admin') then 60 when _role = 'pay' then 30 else 5 end
$$;
create or replace function private.role_club() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role::text in ('standard', 'pay', 'pay2') then new.club_id := null;
  elsif new.role::text in ('club', 'admin') and new.club_id is null then
    raise exception 'CLUB_REQUIRED' using errcode = 'P0001';
  end if;
  return new;
end $$;
alter table public.access_requests drop constraint access_requests_kind_check;
alter table public.access_requests add constraint access_requests_kind_check check (kind in ('pay', 'pay2', 'club', 'unlimited'));
create or replace function private.clear_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_requests where user_id = new.user_id and (
    kind = new.role::text or new.role::text = 'global_admin' or (kind = 'pay' and new.role::text <> 'standard')
    or (kind = 'pay2' and new.role::text not in ('standard', 'pay')) or (kind = 'club' and new.club_id is not null));
  return null;
end $$;


-- ===== 20261223000026_stufen_anpassung.sql
-- Unlimited und Verein schließen sich aus: Wer Unlimited hat, gehört zu keinem Verein und kann auch keinen Zugang anfragen.
create or replace function private.role_club() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role::text in ('standard', 'pay', 'pay2', 'unlimited') then new.club_id := null;
  elsif new.role::text in ('club', 'admin') and new.club_id is null then
    raise exception 'CLUB_REQUIRED' using errcode = 'P0001';
  end if;
  return new;
end $$;
update public.user_roles set club_id = null where role::text = 'unlimited' and club_id is not null;

create function private.no_club_with_unlimited() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'club' and exists (select 1 from public.user_roles where user_id = new.user_id and role::text = 'unlimited') then
    raise exception 'UNLIMITED_NO_CLUB' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function private.no_club_with_unlimited() from public;
create trigger no_club_with_unlimited before insert on public.access_requests for each row execute function private.no_club_with_unlimited();
delete from public.access_requests r using public.user_roles u where u.user_id = r.user_id and u.role::text = 'unlimited' and r.kind = 'club';
create or replace function private.clear_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.access_requests where user_id = new.user_id and (
    kind = new.role::text or new.role::text in ('unlimited', 'global_admin') or (kind = 'pay' and new.role::text <> 'standard')
    or (kind = 'pay2' and new.role::text not in ('standard', 'pay')) or (kind = 'club' and new.club_id is not null));
  return null;
end $$;

create or replace function public.set_member_role(_user uuid, _role public.app_role, _club uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare target public.user_roles; mine uuid := private.my_club();
begin
  select * into target from public.user_roles where user_id = _user for update;
  if target.user_id is null then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if private.is_global_admin() then
    update public.user_roles set role = _role, club_id = _club where user_id = _user;
    return;
  end if;
  -- Ein Admin bestimmt nur im eigenen Verein, nie über Global Admins und nie über Test, Test 2 oder Unlimited.
  if private.role_of(auth.uid()) is distinct from 'admin' or target.role::text in ('global_admin', 'unlimited')
     or _role::text not in ('standard', 'club', 'admin') or coalesce(_club, mine) is distinct from mine
     or not (target.club_id is not distinct from mine or (target.club_id is null and _role::text <> 'standard' and exists (
       select 1 from public.access_requests r where r.user_id = _user and r.kind = 'club' and r.club_id = mine))) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  update public.user_roles set role = _role, club_id = mine where user_id = _user;
end $$;

-- Weitere Personen, die die Stockkarten mit ausfüllen: Test 2 zwei, Unlimited und Global Admin fünf, sonst eine.
create or replace function private.share_limit(_owner uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when role::text in ('unlimited', 'global_admin') then 5 when role::text = 'pay2' then 2 else 1 end from public.user_roles where user_id = _owner
$$;


-- ===== 20261223000027_standort_freigabe.sql
-- Standorte bleiben privat. Der Besitzer kann sie aber einzelnen Personen zeigen, die an seinen Völkern mitarbeiten.
alter table public.colony_shares add column show_sites boolean not null default false;
create function private.sees_sites(_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member() and exists (select 1 from public.colony_shares s where s.owner_id = _owner and s.partner_id = auth.uid() and s.show_sites)
$$;
revoke all on function private.sees_sites(uuid) from public;
grant execute on function private.sees_sites(uuid) to authenticated, service_role;
create policy "Freigegebene Standorte lesen" on public.apiaries for select to authenticated using (private.sees_sites(owner_id));

create function public.share_sites(_id uuid, _show boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.colony_shares set show_sites = coalesce(_show, false) where id = _id and owner_id = auth.uid() and private.is_member();
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
end $$;
drop function public.my_shares();
create function public.my_shares() returns table (id uuid, direction text, accepted boolean, user_id uuid, name text, email text, show_sites boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, 'out', s.partner_id is not null, s.partner_id, p.full_name, s.partner_email, s.show_sites
  from public.colony_shares s left join public.profiles p on p.id = s.partner_id
  where s.owner_id = auth.uid() and private.is_member()
  union all
  select s.id, 'in', s.partner_id is not null, s.owner_id, p.full_name, p.email, s.show_sites
  from public.colony_shares s join public.profiles p on p.id = s.owner_id
  where private.is_member() and (s.partner_id = auth.uid() or (s.partner_id is null and s.partner_email = private.my_email()))
$$;
revoke all on function public.share_sites(uuid, boolean), public.my_shares() from public, anon;
grant execute on function public.share_sites(uuid, boolean), public.my_shares() to authenticated;


-- ===== 20261223000028_admin_erkennbar.sql
-- Woran man Admins erkennt: Admins des eigenen Vereins und Global Admins, sonst niemand.
-- (Vergleich als Text, damit alles in einem Durchgang eingespielt werden kann.)
-- Gibt nur die Kennzeichnung zu bereits bekannten Personen zurück, keine Liste und keine anderen Angaben.
create or replace function public.admin_tags(_ids uuid[]) returns table (id uuid, role public.app_role)
language sql stable security definer set search_path = '' as $$
  select r.user_id, r.role from public.user_roles r join public.profiles p on p.id = r.user_id
  where r.user_id = any (_ids) and p.status = 'active' and private.is_member()
    and (r.role::text = 'global_admin' or (r.role::text = 'admin' and private.in_club(r.club_id)))
$$;
revoke all on function public.admin_tags(uuid[]) from public, anon;
grant execute on function public.admin_tags(uuid[]) to authenticated;


-- ===== 20261223000029_absperrgitter_bienenflucht.sql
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


-- ===== 20261223000030_einlagen_vereinigen.sql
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


-- ===== 20261223000031_zustand.sql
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


-- ===== 20261223000032_terminerinnerung.sql
-- Am Tag vor einem Termin erinnert die App die Mitglieder, die Benachrichtigungen zu Terminen eingeschaltet haben.
alter table public.events add column reminded_at timestamptz;
-- Wird ein Termin verschoben, soll am neuen Vortag wieder erinnert werden.
create function private.reset_event_reminder() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.event_date <> old.event_date then new.reminded_at := null; end if;
  return new;
end $$;
revoke all on function private.reset_event_reminder() from public;
create trigger reset_event_reminder before update of event_date on public.events for each row execute function private.reset_event_reminder();


-- ===== 20261223000033_statistik.sql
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


-- ===== 20261223000034_honiglager.sql
-- Honiglager: Gebinde, abgefüllte Gläser, Ausbuchungen und Einnahmen. Alles davon sieht nur, wem es gehört, auch Admins nicht.
create table public.honey_lots (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  honey_type text not null check (char_length(btrim(honey_type)) between 1 and 100),
  harvest_year int not null check (harvest_year between 2000 and 2100),
  containers int not null check (containers between 0 and 1000),
  kg_each numeric(8, 3) not null check (kg_each > 0 and kg_each <= 5000),
  water_content numeric(4, 1) check (water_content between 5 and 40),
  state text not null check (state in ('fluessig', 'geruehrt', 'fest')),
  stored_on date not null default current_date,
  note text check (char_length(note) <= 1000),
  taken_kg numeric(10, 3) not null default 0 check (taken_kg >= 0), -- schon abgefüllt, führt nur fill_honey
  rest_of uuid references public.honey_lots (id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.honey_jars (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  lot_id uuid references public.honey_lots (id) on delete set null,
  rest_lot_id uuid references public.honey_lots (id) on delete set null,
  honey_type text not null check (char_length(btrim(honey_type)) between 1 and 100),
  harvest_year int not null check (harvest_year between 2000 and 2100),
  water_content numeric(4, 1) check (water_content between 5 and 40),
  jar_g int not null check (jar_g between 1 and 20000),
  filled int not null check (filled between 1 and 10000),
  stock int not null check (stock >= 0),
  price numeric(8, 2) not null default 0 check (price >= 0 and price <= 10000),
  best_before date,
  filled_on date not null default current_date,
  containers int not null default 0,
  taken_kg numeric(10, 3) not null default 0,
  created_at timestamptz not null default now(),
  check (stock <= filled)
);
create table public.honey_sales (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('verkauf', 'verschenkt', 'eigenbedarf', 'verlust')),
  place text check (place in ('hof', 'markt', 'laden', 'andere')),
  sold_on date not null check (sold_on >= '2000-01-01'),
  amount numeric(10, 2) not null default 0 check (amount >= 0 and amount <= 1000000),
  created_at timestamptz not null default now(),
  check (kind = 'verkauf' or (amount = 0 and place is null))
);
-- Sorte und Größe stehen noch einmal hier, damit die Einnahmen auch nach dem Löschen einer Abfüllung stimmen
create table public.honey_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.honey_sales (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  jars_id uuid references public.honey_jars (id) on delete set null,
  honey_type text not null,
  harvest_year int not null,
  jar_g int not null,
  quantity int not null check (quantity > 0),
  amount numeric(10, 2) not null default 0
);
create index on public.honey_lots (owner_id);
create index on public.honey_lots (rest_of);
create index on public.honey_jars (owner_id);
create index on public.honey_jars (lot_id);
create index on public.honey_jars (rest_lot_id);
create index on public.honey_sales (owner_id, sold_on desc);
create index on public.honey_sale_items (sale_id);
create index on public.honey_sale_items (owner_id);
create index on public.honey_sale_items (jars_id);

revoke all on public.honey_lots, public.honey_jars, public.honey_sales, public.honey_sale_items from anon, authenticated;
grant all on public.honey_lots, public.honey_jars, public.honey_sales, public.honey_sale_items to service_role;
grant select on public.honey_lots, public.honey_jars, public.honey_sales, public.honey_sale_items to authenticated;
grant insert (id, honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, note) on public.honey_lots to authenticated;
grant update (honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, note) on public.honey_lots to authenticated;
grant delete on public.honey_lots to authenticated;
-- Gläser, die es schon vor dem Honiglager gab, trägt man direkt ein. Alles Weitere läuft über die Funktionen unten.
grant insert (id, honey_type, harvest_year, water_content, jar_g, filled, price, best_before, filled_on) on public.honey_jars to authenticated;
grant update (price, best_before) on public.honey_jars to authenticated;

alter table public.honey_lots enable row level security;
alter table public.honey_jars enable row level security;
alter table public.honey_sales enable row level security;
alter table public.honey_sale_items enable row level security;
create policy "Eigenes Honiglager" on public.honey_lots for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member())) with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Gläser" on public.honey_jars for all to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member())) with check (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Honigverkäufe" on public.honey_sales for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()));
create policy "Eigene Verkaufsposten" on public.honey_sale_items for select to authenticated
  using (owner_id = (select auth.uid()) and (select private.is_member()));

create function private.start_stock() returns trigger language plpgsql set search_path = '' as $$
begin new.stock := new.filled; return new; end $$;
revoke all on function private.start_stock() from public;
create trigger start_stock before insert on public.honey_jars for each row execute function private.start_stock();

-- Füllt Honig aus Gebinden in Gläser. Der Rest ist Verlust oder kommt als eigenes Gebinde zurück ins Lager.
-- Derselbe Aufruf mit derselben _id bucht nur einmal, falls die Antwort unterwegs verloren geht.
create function public.fill_honey(_id uuid, _lot uuid, _containers int, _jar_g int, _jars int, _price numeric, _best_before date, _on date, _keep_rest boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  l public.honey_lots;
  kg numeric;
  rest numeric;
  rest_id uuid;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into l from public.honey_lots where id = _lot and owner_id = me for update;
  if not found then raise exception 'HONEY_KG'; end if;
  if exists (select 1 from public.honey_jars where id = _id and owner_id = me) then return; end if;
  if _containers is null or _containers < 1 or _containers > l.containers then raise exception 'HONEY_KG'; end if;
  kg := _containers * l.kg_each;
  rest := kg - _jars * _jar_g / 1000.0;
  if rest is null or rest < 0 then raise exception 'HONEY_KG'; end if;
  if coalesce(_keep_rest, false) and rest > 0 then
    insert into public.honey_lots (owner_id, honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, rest_of)
      values (me, l.honey_type, l.harvest_year, 1, rest, l.water_content, l.state, _on, l.id) returning id into rest_id;
    kg := kg - rest;
  end if;
  update public.honey_lots set containers = containers - _containers, taken_kg = taken_kg + kg where id = l.id;
  insert into public.honey_jars (id, owner_id, lot_id, rest_lot_id, honey_type, harvest_year, water_content, jar_g, filled, stock, price, best_before, filled_on, containers, taken_kg)
    values (_id, me, l.id, rest_id, l.honey_type, l.harvest_year, l.water_content, _jar_g, _jars, _jars, coalesce(_price, 0), _best_before, _on, _containers, kg);
end $$;

-- Nimmt eine Abfüllung zurück, solange noch kein Glas ausgebucht und der Rest unberührt ist
create function public.undo_fill(_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  j public.honey_jars;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into j from public.honey_jars where id = _id and owner_id = me for update;
  if not found then return; end if;
  if j.stock <> j.filled then raise exception 'HONEY_USED'; end if;
  if j.rest_lot_id is not null then
    delete from public.honey_lots where id = j.rest_lot_id and containers = 1 and taken_kg = 0;
    if not found then raise exception 'HONEY_USED'; end if;
  end if;
  update public.honey_lots set containers = containers + j.containers, taken_kg = greatest(0, taken_kg - j.taken_kg) where id = j.lot_id;
  delete from public.honey_jars where id = j.id;
end $$;

-- Bucht Gläser aus. _items: [{"id": Abfüllung, "quantity": Anzahl}]. Der tatsächlich eingenommene Betrag wird auf die Posten verteilt.
create function public.sell_honey(_id uuid, _kind text, _place text, _on date, _amount numeric, _items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  total constant numeric := case when _kind = 'verkauf' then round(coalesce(_amount, 0), 2) else 0 end;
  r record;
  listed numeric := 0;
  pieces int := 0;
  part numeric;
  open numeric := total;
  n int := 0;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(727004, hashtext(me::text));
  if exists (select 1 from public.honey_sales where id = _id and owner_id = me) then return; end if;
  if jsonb_typeof(_items) is distinct from 'array' or jsonb_array_length(_items) not between 1 and 200 then raise exception 'HONEY_STOCK'; end if;
  for r in select * from jsonb_to_recordset(_items) as x(id uuid, quantity int) loop
    update public.honey_jars set stock = stock - r.quantity where id = r.id and owner_id = me and r.quantity > 0 and stock >= r.quantity;
    if not found then raise exception 'HONEY_STOCK'; end if;
  end loop;
  insert into public.honey_sales (id, owner_id, kind, place, sold_on, amount)
    values (_id, me, _kind, case when _kind = 'verkauf' then _place end, _on, total);
  select sum(x.quantity * j.price), sum(x.quantity) into listed, pieces
    from jsonb_to_recordset(_items) as x(id uuid, quantity int) join public.honey_jars j on j.id = x.id;
  for r in select j.*, x.quantity from jsonb_to_recordset(_items) as x(id uuid, quantity int) join public.honey_jars j on j.id = x.id order by j.id loop
    n := n + 1;
    part := case when n = jsonb_array_length(_items) then open
      when listed > 0 then least(open, round(total * r.quantity * r.price / listed, 2))
      else least(open, round(total * r.quantity / pieces, 2)) end;
    open := open - part;
    insert into public.honey_sale_items (sale_id, owner_id, jars_id, honey_type, harvest_year, jar_g, quantity, amount)
      values (_id, me, r.id, r.honey_type, r.harvest_year, r.jar_g, r.quantity, part);
  end loop;
end $$;

-- Nimmt eine Ausbuchung zurück: Die Gläser stehen danach wieder im Lager
create function public.undo_sale(_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(727004, hashtext(auth.uid()::text));
  if not exists (select 1 from public.honey_sales where id = _id and owner_id = auth.uid()) then return; end if;
  update public.honey_jars j set stock = least(j.filled, j.stock + b.quantity)
    from (select jars_id, sum(quantity) as quantity from public.honey_sale_items where sale_id = _id group by jars_id) b where j.id = b.jars_id;
  delete from public.honey_sales where id = _id;
end $$;

do $$ declare f text; begin
  foreach f in array array['fill_honey(uuid, uuid, int, int, int, numeric, date, date, boolean)', 'undo_fill(uuid)', 'sell_honey(uuid, text, text, date, numeric, jsonb)', 'undo_sale(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;


-- ===== 20261223000035_pfand.sql
-- Pfand je Glas. Beim Verkauf wählt man mit oder ohne Pfand; es steht getrennt von den Einnahmen aus Honig.
alter table public.honey_jars add column deposit numeric(6, 2) not null default 0 check (deposit >= 0 and deposit <= 100);
alter table public.honey_sales add column deposit numeric(10, 2) not null default 0 check (deposit >= 0 and (kind = 'verkauf' or deposit = 0));
alter table public.honey_sale_items add column deposit numeric(10, 2) not null default 0;
grant insert (deposit), update (deposit) on public.honey_jars to authenticated;

-- Beide Funktionen bekommen eine Angabe mehr. Aufrufe ohne sie, etwa aus einer noch nicht aktualisierten App, gelten weiter als ohne Pfand.
drop function public.fill_honey(uuid, uuid, int, int, int, numeric, date, date, boolean);
create function public.fill_honey(_id uuid, _lot uuid, _containers int, _jar_g int, _jars int, _price numeric, _best_before date, _on date, _keep_rest boolean, _deposit numeric default 0)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  l public.honey_lots;
  kg numeric;
  rest numeric;
  rest_id uuid;
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  select * into l from public.honey_lots where id = _lot and owner_id = me for update;
  if not found then raise exception 'HONEY_KG'; end if;
  if exists (select 1 from public.honey_jars where id = _id and owner_id = me) then return; end if;
  if _containers is null or _containers < 1 or _containers > l.containers then raise exception 'HONEY_KG'; end if;
  kg := _containers * l.kg_each;
  rest := kg - _jars * _jar_g / 1000.0;
  if rest is null or rest < 0 then raise exception 'HONEY_KG'; end if;
  if coalesce(_keep_rest, false) and rest > 0 then
    insert into public.honey_lots (owner_id, honey_type, harvest_year, containers, kg_each, water_content, state, stored_on, rest_of)
      values (me, l.honey_type, l.harvest_year, 1, rest, l.water_content, l.state, _on, l.id) returning id into rest_id;
    kg := kg - rest;
  end if;
  update public.honey_lots set containers = containers - _containers, taken_kg = taken_kg + kg where id = l.id;
  insert into public.honey_jars (id, owner_id, lot_id, rest_lot_id, honey_type, harvest_year, water_content, jar_g, filled, stock, price, best_before, filled_on, containers, taken_kg, deposit)
    values (_id, me, l.id, rest_id, l.honey_type, l.harvest_year, l.water_content, _jar_g, _jars, _jars, coalesce(_price, 0), _best_before, _on, _containers, kg, coalesce(_deposit, 0));
end $$;

drop function public.sell_honey(uuid, text, text, date, numeric, jsonb);
-- _amount ist der Betrag für den Honig ohne Pfand
create function public.sell_honey(_id uuid, _kind text, _place text, _on date, _amount numeric, _items jsonb, _deposit boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me constant uuid := auth.uid();
  total constant numeric := case when _kind = 'verkauf' then round(coalesce(_amount, 0), 2) else 0 end;
  r record;
  listed numeric := 0;
  pieces int := 0;
  part numeric;
  open numeric := total;
  n int := 0;
  with_deposit constant boolean := _kind = 'verkauf' and coalesce(_deposit, false);
begin
  if not private.is_member() then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(727004, hashtext(me::text));
  if exists (select 1 from public.honey_sales where id = _id and owner_id = me) then return; end if;
  if jsonb_typeof(_items) is distinct from 'array' or jsonb_array_length(_items) not between 1 and 200 then raise exception 'HONEY_STOCK'; end if;
  for r in select * from jsonb_to_recordset(_items) as x(id uuid, quantity int) loop
    update public.honey_jars set stock = stock - r.quantity where id = r.id and owner_id = me and r.quantity > 0 and stock >= r.quantity;
    if not found then raise exception 'HONEY_STOCK'; end if;
  end loop;
  insert into public.honey_sales (id, owner_id, kind, place, sold_on, amount)
    values (_id, me, _kind, case when _kind = 'verkauf' then _place end, _on, total);
  select sum(x.quantity * j.price), sum(x.quantity) into listed, pieces
    from jsonb_to_recordset(_items) as x(id uuid, quantity int) join public.honey_jars j on j.id = x.id;
  for r in select j.*, x.quantity from jsonb_to_recordset(_items) as x(id uuid, quantity int) join public.honey_jars j on j.id = x.id order by j.id loop
    n := n + 1;
    part := case when n = jsonb_array_length(_items) then open
      when listed > 0 then least(open, round(total * r.quantity * r.price / listed, 2))
      else least(open, round(total * r.quantity / pieces, 2)) end;
    open := open - part;
    insert into public.honey_sale_items (sale_id, owner_id, jars_id, honey_type, harvest_year, jar_g, quantity, amount, deposit)
      values (_id, me, r.id, r.honey_type, r.harvest_year, r.jar_g, r.quantity, part, case when with_deposit then r.quantity * r.deposit else 0 end);
  end loop;
  update public.honey_sales set deposit = (select sum(i.deposit) from public.honey_sale_items i where i.sale_id = _id) where id = _id and with_deposit;
end $$;

do $$ declare f text; begin
  foreach f in array array['fill_honey(uuid, uuid, int, int, int, numeric, date, date, boolean, numeric)', 'sell_honey(uuid, text, text, date, numeric, jsonb, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;


-- ===== 20261223000036_glossar.sql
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


-- ===== 20261223000037_glossar_freigabe.sql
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


-- ===== 20261224000038_abstimmungen.sql
-- Abstimmungen: hängen an einer Nachricht. Einzelne Stimmen kann niemand direkt lesen, auch Admins nicht.
-- Aufbau: {"options":["Ja","Nein"],"multiple":false,"named":false,"ends_on":"2027-01-10"}
create function private.valid_poll(_p jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if _p is null then return true; end if;
  if jsonb_typeof(_p) <> 'object' or jsonb_typeof(_p -> 'options') is distinct from 'array'
    or jsonb_typeof(_p -> 'multiple') is distinct from 'boolean' or jsonb_typeof(_p -> 'named') is distinct from 'boolean'
    or (_p - array['options', 'multiple', 'named', 'ends_on']) <> '{}'::jsonb then return false; end if;
  if jsonb_array_length(_p -> 'options') not between 2 and 10 then return false; end if;
  if exists (select 1 from jsonb_array_elements(_p -> 'options') e where jsonb_typeof(e) <> 'string' or char_length(btrim(e #>> '{}')) not between 1 and 100) then return false; end if;
  if (select count(distinct lower(btrim(x))) from jsonb_array_elements_text(_p -> 'options') x) <> jsonb_array_length(_p -> 'options') then return false; end if;
  if _p ->> 'ends_on' is not null then
    if _p ->> 'ends_on' !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
    perform make_date(split_part(_p ->> 'ends_on', '-', 1)::int, split_part(_p ->> 'ends_on', '-', 2)::int, split_part(_p ->> 'ends_on', '-', 3)::int);
  end if;
  return true;
exception when others then return false;
end $$;
revoke all on function private.valid_poll(jsonb) from public;
grant execute on function private.valid_poll(jsonb) to authenticated, service_role;

alter table public.news add column poll jsonb check (private.valid_poll(poll));

create table public.poll_votes (
  news_id uuid not null references public.news (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  choices smallint[] not null check (cardinality(choices) between 1 and 10),
  voted_at timestamptz not null default now(),
  primary key (news_id, user_id)
);
create index on public.poll_votes (user_id);
-- Kein Recht für angemeldete Personen: Alles läuft über die Funktionen unten.
revoke all on public.poll_votes from anon, authenticated;
grant all on public.poll_votes to service_role;
alter table public.poll_votes enable row level security;

create function private.poll_open(_poll jsonb, _valid_until date) returns boolean
language sql stable set search_path = '' as $$
  select _poll is not null and least((_poll ->> 'ends_on')::date, _valid_until, 'infinity'::date) >= (now() at time zone 'Europe/Berlin')::date
$$;
revoke all on function private.poll_open(jsonb, date) from public;

-- Sobald jemand abgestimmt hat, lässt sich nur noch das Enddatum ändern. Sonst zählten Stimmen für etwas anderes.
create function private.keep_poll() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (old.poll - 'ends_on') is distinct from (new.poll - 'ends_on') and exists (select 1 from public.poll_votes where news_id = old.id) then
    raise exception 'POLL_LOCKED';
  end if;
  return new;
end $$;
revoke all on function private.keep_poll() from public;
create trigger keep_poll before update of poll on public.news for each row execute function private.keep_poll();

-- Abstimmen, Stimme ändern oder mit leerer Auswahl zurückziehen. Nur Mitglieder des Vereins, jeder einmal.
create function public.vote_poll(_news uuid, _choices int[]) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.news; picked int[];
begin
  select * into n from public.news where id = _news and club_id = private.my_club() for share;
  if not found then raise exception 'Keine Berechtigung' using errcode = '42501'; end if;
  if not private.poll_open(n.poll, n.valid_until) then raise exception 'POLL_CLOSED'; end if;
  select coalesce(array_agg(distinct c order by c), '{}') into picked from unnest(coalesce(_choices, '{}')) c;
  if cardinality(picked) = 0 then delete from public.poll_votes where news_id = _news and user_id = auth.uid(); return; end if;
  if array_position(picked, null) is not null or picked[1] < 0 or picked[cardinality(picked)] >= jsonb_array_length(n.poll -> 'options')
    or (cardinality(picked) > 1 and not (n.poll ->> 'multiple')::boolean) then raise exception 'POLL_CHOICE'; end if;
  insert into public.poll_votes (news_id, user_id, choices) values (_news, auth.uid(), picked)
    on conflict (news_id, user_id) do update set choices = excluded.choices, voted_at = now();
end $$;

-- Ergebnisse nur als Summen. Mitglieder sehen sie nach der eigenen Stimme oder am Ende, Admins immer.
-- Geheime Abstimmungen zeigen Zwischenstände erst ab 3 Stimmen, sonst verriete die Summe die Einzelnen.
create function public.poll_results(_ids uuid[]) returns table (news_id uuid, counts int[], voters int, members int, mine smallint[], can_vote boolean, is_open boolean, waiting boolean)
language sql stable security definer set search_path = '' as $$
  select n.id,
    case when not x.few and (x.adm or not x.o or m.choices is not null) then
      (select array_agg((select count(*)::int from public.poll_votes v where v.news_id = n.id and i::smallint = any (v.choices)) order by i)
        from generate_series(0, jsonb_array_length(n.poll -> 'options') - 1) i) end,
    x.total,
    case when x.adm then (select count(*)::int from public.user_roles r join public.profiles p on p.id = r.user_id where r.club_id = n.club_id and p.status = 'active') end,
    m.choices, x.o and coalesce(private.my_club() = n.club_id, false), x.o, x.few
  from public.news n
  left join public.poll_votes m on m.news_id = n.id and m.user_id = auth.uid()
  cross join lateral (select c.total, t.o, private.admin_of(n.club_id) as adm, t.o and not (n.poll ->> 'named')::boolean and c.total < 3 as few
    from (select count(*)::int as total from public.poll_votes v where v.news_id = n.id) c, (select private.poll_open(n.poll, n.valid_until) as o) t) x
  where n.id = any (_ids[1:50]) and n.poll is not null
    and (x.adm or (private.in_club(n.club_id) and (n.valid_until is null or n.valid_until >= (now() at time zone 'Europe/Berlin')::date)))
$$;

-- Namen nur bei Abstimmungen, die das vorher angekündigt haben, und nur für Admins des Vereins
create function public.poll_voters(_news uuid) returns table (choice smallint, full_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.news n where n.id = _news and (n.poll ->> 'named')::boolean and private.admin_of(n.club_id)) then
    raise exception 'Keine Berechtigung' using errcode = '42501';
  end if;
  return query select c, coalesce(nullif(btrim(p.full_name), ''), 'Ohne Namen') from public.poll_votes v join public.profiles p on p.id = v.user_id, unnest(v.choices) c
    where v.news_id = _news order by 1, 2;
end $$;
revoke all on function public.vote_poll(uuid, int[]), public.poll_results(uuid[]), public.poll_voters(uuid) from public, anon;
grant execute on function public.vote_poll(uuid, int[]), public.poll_results(uuid[]), public.poll_voters(uuid) to authenticated;


-- ===== 20261224000039_vereinigen.sql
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


-- ===== 20261224000040_statistik_global.sql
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


-- ===== 20261225000041_kleinanzeigen.sql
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


-- ===== 20261226000042_nur_lesen.sql
-- Fremde Völker und Stockkarten sind auch für Global Admins nur lesbar. Das Leserecht kommt aus den Regeln
-- „Admins lesen …“ (private.admin_of_user gilt auch für Global Admins). Eigene Völker und Völker, bei denen
-- jemand sie als Mitarbeitende verbunden hat, laufen über die dortigen Regeln weiter.
drop policy "Global Admins verwalten Völker" on public.colonies;
drop policy "Global Admins verwalten Durchsichten" on public.hive_inspections;
drop policy "Global Admins verwalten Ernten" on public.honey_harvests;
drop policy "Global Admins verwalten" on public.mite_counts;
drop policy "Global Admins verwalten" on public.mite_treatments;
drop policy "Global Admins verwalten" on public.queen_changes;
drop policy "Global Admins verwalten" on public.brood_traps;
drop policy "Global Admins löschen Stockkartenfotos" on storage.objects;
drop policy "Global Admins laden Stockkartenfotos hoch" on storage.objects;


-- ===== 20261226000043_voelker_nur_global.sql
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

commit;
