-- Keep the free-plan database small on its own, with no admin work.
-- Deletes only stale rows that nothing else needs.

select cron.schedule(
  'sg-data-prune',
  '30 2 * * *',
  $$
    delete from public.notifications
     where read = true and created_at < now() - interval '90 days';

    delete from public.payment_failures
     where status in ('approved', 'closed')
       and updated_at < now() - interval '60 days';

    delete from public.user_presence
     where last_seen_at < now() - interval '30 days';
  $$
);
