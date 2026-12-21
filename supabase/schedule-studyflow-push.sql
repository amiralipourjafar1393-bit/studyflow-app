-- Run this once in the Supabase SQL Editor after enabling pg_cron, pg_net and Vault.
-- Replace both placeholders before running. Do not commit this file with real secrets.
-- The Edge Function checks the Tehran calendar date; this job invokes it every 15 minutes.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

select vault.create_secret(
  'https://YOUR_PROJECT_REF.supabase.co',
  'studyflow_project_url'
);

select vault.create_secret(
  'REPLACE_WITH_A_LONG_RANDOM_CRON_SECRET',
  'studyflow_push_cron_secret'
);

select cron.unschedule(jobid)
from cron.job
where jobname = 'studyflow-exam-push-reminders';

select cron.schedule(
  'studyflow-exam-push-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (
      select decrypted_secret
      from vault.decrypted_secrets
      where name = 'studyflow_project_url'
      limit 1
    ) || '/functions/v1/studyflow-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-studyflow-cron-secret', (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'studyflow_push_cron_secret'
        limit 1
      )
    ),
    body := '{"action":"dispatch"}'::jsonb,
    timeout_milliseconds := 10000
  ) as request_id;
  $$
);
