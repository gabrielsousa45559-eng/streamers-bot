-- Execute once after the creator earnings migration.
alter table public.metric_submissions
  add column if not exists total_views bigint not null default 0 check (total_views >= 0);
