-- Calls the reminder endpoint every five minutes. Run once, after deploying.
-- First store the server's CRON_SECRET in Vault (Dashboard > Vault, or the line below typed in the SQL editor only).
-- Never save the real value in this file.
--   select vault.create_secret('<CRON_SECRET>','workboard_cron_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('workboard-reminders','*/5 * * * *',$$
 select net.http_get(
  url:='https://studymeta-workboard.vercel.app/api/reminders/run',
  headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='workboard_cron_secret')),
  timeout_milliseconds:=20000);
$$);
-- To stop: select cron.unschedule('workboard-reminders');
