-- Keep delivery proof photos permanently by default (0 = never auto-delete)
-- so proof of delivery is always available for customer dispute resolution.
alter table public.store_screen_settings
  alter column proof_retention_days set default 0;

update public.store_screen_settings
set proof_retention_days = 0
where id = 1;
