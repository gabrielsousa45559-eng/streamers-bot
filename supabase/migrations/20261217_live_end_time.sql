-- Store the creator-provided end time separately from the calculated duration.
alter table public.metric_submissions
  add column if not exists end_time time;
