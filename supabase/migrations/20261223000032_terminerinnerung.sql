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
