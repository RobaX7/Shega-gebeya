-- Shega Gebeya — keep the free-plan database small (500 MB limit)
-- Run each block in the Supabase SQL Editor. Nothing here touches products,
-- orders, payments, wallets, chats or user data.

-- ---------------------------------------------------------------------------
-- 1. What takes the space
-- ---------------------------------------------------------------------------
select
  c.relname as table_name,
  pg_size_pretty(pg_total_relation_size(c.oid)) as total,
  pg_size_pretty(pg_relation_size(c.oid))       as table_only,
  pg_size_pretty(pg_indexes_size(c.oid))        as indexes,
  pg_size_pretty(pg_total_relation_size(c.reltoastrelid)) as toast,
  n_live_tup as live_rows,
  n_dead_tup as dead_rows,
  last_vacuum, last_autovacuum
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
left join pg_stat_user_tables s on s.relid = c.oid
where n.nspname in ('public', 'storage', 'auth')
  and c.relkind = 'r'
order by pg_total_relation_size(c.oid) desc
limit 25;

-- Big indexes (a large trigram index is normal, but check for duplicates)
select
  indexrelname as index_name,
  relname as table_name,
  pg_size_pretty(pg_relation_size(indexrelid)) as size
from pg_stat_user_indexes
order by pg_relation_size(indexrelid) desc
limit 20;

-- ---------------------------------------------------------------------------
-- 2. Delete old log rows only
-- Safe to repeat. Run one block at a time and look at the row count.
-- ---------------------------------------------------------------------------

-- Payment failures that are already approved or closed, older than 60 days
delete from public.payment_failures f
where f.status in ('approved', 'closed')
  and f.created_at < now() - interval '60 days';

-- Admin audit logs older than 1 year (skip if you must keep every entry)
delete from public.admin_audit_logs
where created_at < now() - interval '365 days';

-- Read notifications older than 90 days
delete from public.notifications
where read = true
  and created_at < now() - interval '90 days';

-- Presence rows not seen for 30 days
delete from public.user_presence
where last_seen_at < now() - interval '30 days';

-- ---------------------------------------------------------------------------
-- 3. Give the space back to Postgres
-- VACUUM (ANALYZE) marks space as reusable. VACUUM FULL returns it to disk
-- but locks the table, so run it one table at a time when the site is quiet.
-- ---------------------------------------------------------------------------
vacuum (analyze) public.payment_failures;
vacuum (analyze) public.admin_audit_logs;
vacuum (analyze) public.notifications;
vacuum (analyze) public.user_presence;

-- Optional, strongest shrink. Run separately, one line per run:
-- vacuum full public.payment_failures;
-- vacuum full public.admin_audit_logs;

-- ---------------------------------------------------------------------------
-- 4. Keep it automatic (needs the pg_cron extension: Database > Extensions)
-- ---------------------------------------------------------------------------
-- create extension if not exists pg_cron;
-- select cron.schedule('sg-prune-logs', '0 3 * * *', $$
--   delete from public.payment_failures
--    where status in ('approved','closed') and created_at < now() - interval '60 days';
--   delete from public.admin_audit_logs
--    where created_at < now() - interval '365 days';
--   delete from public.notifications
--    where read = true and created_at < now() - interval '90 days';
--   delete from public.user_presence
--    where last_seen_at < now() - interval '30 days';
-- $$);
