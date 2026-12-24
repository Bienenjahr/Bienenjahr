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
