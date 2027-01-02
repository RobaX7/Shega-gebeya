-- Scheduled re-checks and timeouts for P2P USDT.
--
-- Two safety nets:
--   1. every minute, ask the usdt-watch edge function to re-check pending
--      submissions on chain (it also runs p2p_usdt_expire);
--   2. every 10 minutes, expire stale offers and timed-out submissions in the
--      database even if the function is not deployed yet.
--
-- The function call needs two vault secrets:
--   select vault.create_secret('https://<project>.supabase.co/functions/v1/usdt-watch', 'usdt_watch_url');
--   select vault.create_secret('<service_role_key>', 'usdt_watch_key');
-- Without them the minute job does nothing; the 10-minute job still runs.

create or replace function public.p2p_usdt_watch_tick()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'usdt_watch_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'usdt_watch_key';
  if v_url is null or v_key is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_key
    ),
    body := '{}'::jsonb
  );
end;
$$;

revoke all on function public.p2p_usdt_watch_tick() from public;

do $block$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'sg-usdt-watch') then
      perform cron.unschedule('sg-usdt-watch');
    end if;
    perform cron.schedule('sg-usdt-watch', '* * * * *',
      $job$ select public.p2p_usdt_watch_tick(); $job$);

    if exists (select 1 from cron.job where jobname = 'sg-usdt-expire') then
      perform cron.unschedule('sg-usdt-expire');
    end if;
    perform cron.schedule('sg-usdt-expire', '*/10 * * * *',
      $job$ select public.p2p_usdt_expire(); $job$);
  end if;
end $block$;
