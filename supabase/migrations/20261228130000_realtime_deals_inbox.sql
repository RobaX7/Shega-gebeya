-- Realtime for offers, deals, transfers and the inbox.
--
-- The app has subscribed to `deals` and `conversations` for a long time, but
-- neither table was ever added to the `supabase_realtime` publication. The
-- Postgres changes were never sent, so an accepted offer only appeared on the
-- other account after a reload. This adds every table the app listens to.
--
-- RLS still decides who receives a row: `deals_read`, `transfer_offers_read`,
-- the conversation read policies and `notif_self` all allow the participants.

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  foreach t in array array['deals', 'transfer_offers', 'conversations', 'notifications']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- A matched offer and its transfer row are updated in place. With the full old
-- row on the event, a client can apply a status change without re-reading.
alter table public.deals replica identity full;
alter table public.transfer_offers replica identity full;
