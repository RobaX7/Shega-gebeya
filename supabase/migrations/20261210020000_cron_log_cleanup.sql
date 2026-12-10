-- pg_cron writes one row per run into cron.job_run_details, with the full SQL
-- text, and never removes it. Two jobs run every 2 and 5 minutes, so the table
-- reached 25k rows / 18 MB in six weeks. This keeps only the last 2 days.

select cron.schedule(
  'sg-cron-log-cleanup',
  '20 2 * * *',
  $$
    delete from cron.job_run_details where end_time < now() - interval '2 days';
    delete from net._http_response where created < now() - interval '1 day';
  $$
);

-- One-time catch-up. Run by hand once; the job above does it every night.
delete from cron.job_run_details where end_time < now() - interval '2 days';
delete from net._http_response where created < now() - interval '1 day';
