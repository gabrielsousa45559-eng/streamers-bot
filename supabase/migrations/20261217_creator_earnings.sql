-- Execute once in Supabase Dashboard > SQL Editor > New query.
alter table public.streamers add column if not exists creator_type text not null default 'STREAMER';
do $$ begin
  alter table public.streamers add constraint streamers_creator_type_check check (creator_type in ('STREAMER','INFLUENCER'));
exception when duplicate_object then null; end $$;

alter table public.metric_submissions add column if not exists live_date date;
alter table public.metric_submissions add column if not exists start_time time;
alter table public.metric_submissions add column if not exists average_viewers numeric(10,2) not null default 0;
alter table public.metric_submissions add column if not exists live_link varchar(2048);
alter table public.metric_submissions add column if not exists platform varchar(40);
alter table public.metric_submissions add column if not exists submitted_by_id text;
alter table public.metric_submissions add column if not exists reviewed_at timestamptz;

create table if not exists public.influencer_posts (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  published_date date not null,
  post_link varchar(2048) not null,
  likes integer not null check (likes >= 0),
  comments integer not null check (comments >= 0),
  shares integer not null check (shares >= 0),
  platform varchar(40) not null,
  proof_url varchar(2048) not null,
  calculated_amount_cents integer not null default 0 check (calculated_amount_cents between 0 and 3333),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  submitted_at timestamptz not null default now(),
  submitted_by_id text,
  reviewer_id text,
  review_reason text,
  reviewed_at timestamptz,
  review_message_id text
);
drop index if exists public.influencer_posts_one_post_per_published_day_idx;
create unique index influencer_posts_one_post_per_published_day_idx on public.influencer_posts(streamer_id, published_date) where status <> 'REJECTED';
create index if not exists influencer_posts_status_date_idx on public.influencer_posts(status, published_date);

create table if not exists public.view_submissions (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  content_date date not null,
  content_link varchar(2048) not null,
  views bigint not null check (views >= 0),
  platform varchar(40) not null,
  proof_url varchar(2048) not null,
  calculated_amount_cents bigint not null default 0 check (calculated_amount_cents >= 0),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  submitted_at timestamptz not null default now(),
  submitted_by_id text,
  reviewer_id text,
  review_reason text,
  reviewed_at timestamptz,
  review_message_id text
);
create index if not exists view_submissions_streamer_status_date_idx on public.view_submissions(streamer_id, status, content_date);

create table if not exists public.creator_submission_drafts (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  submission_type text not null check (submission_type in ('LIVE','INFLUENCER','VIEWS')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes')
);
create index if not exists creator_submission_drafts_expiry_idx on public.creator_submission_drafts(expires_at);

create table if not exists public.live_daily_earnings (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  live_date date not null,
  submitted_minutes integer not null default 0,
  considered_minutes integer not null default 0 check (considered_minutes between 0 and 120),
  weighted_average_viewers numeric(10,2),
  amount_cents integer not null default 0 check (amount_cents >= 0),
  updated_at timestamptz not null default now(),
  unique(streamer_id, live_date)
);
create index if not exists live_daily_earnings_date_idx on public.live_daily_earnings(live_date, streamer_id);

create table if not exists public.creator_approval_logs (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null,
  streamer_id text not null references public.streamers(id) on delete cascade,
  submission_type text not null check (submission_type in ('LIVE','INFLUENCER','VIEWS')),
  submission_id text not null,
  decision text not null check (decision in ('APPROVED','REJECTED')),
  reviewer_id text not null,
  reason text,
  amount_cents bigint,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists creator_approval_logs_streamer_created_idx on public.creator_approval_logs(streamer_id, created_at desc);
create index if not exists creator_approval_logs_guild_created_idx on public.creator_approval_logs(guild_id, created_at desc);

create or replace function public.recalculate_live_day(p_streamer_id text, p_live_date date)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  item record;
  remaining_minutes integer := 120;
  counted_minutes integer := 0;
  total_minutes integer := 0;
  weighted_viewers numeric := 0;
  daily_average numeric(10,2);
  payout_cents integer := 0;
begin
  for item in
    select duration_minutes, average_viewers
    from public.metric_submissions
    where streamer_id = p_streamer_id and live_date = p_live_date and status = 'APPROVED'
    order by start_time asc nulls last, submitted_at asc, id asc
  loop
    total_minutes := total_minutes + greatest(0, item.duration_minutes);
    if remaining_minutes > 0 then
      counted_minutes := least(remaining_minutes, greatest(0, item.duration_minutes));
      weighted_viewers := weighted_viewers + coalesce(item.average_viewers, 0) * counted_minutes;
      remaining_minutes := remaining_minutes - counted_minutes;
    end if;
  end loop;
  if remaining_minutes = 0 then
    daily_average := round(weighted_viewers / 120.0, 2);
    if daily_average <= 5 then payout_cents := 1700;
    elsif daily_average <= 10 then payout_cents := 1900;
    elsif daily_average <= 20 then payout_cents := 2200;
    elsif daily_average <= 30 then payout_cents := 2500;
    elsif daily_average <= 40 then payout_cents := 2800;
    elsif daily_average <= 49 then payout_cents := 3000;
    else payout_cents := 3333; end if;
  else
    counted_minutes := 0;
    daily_average := null;
  end if;
  insert into public.live_daily_earnings(streamer_id, live_date, submitted_minutes, considered_minutes, weighted_average_viewers, amount_cents, updated_at)
  values (p_streamer_id, p_live_date, total_minutes, counted_minutes, daily_average, payout_cents, now())
  on conflict (streamer_id, live_date) do update set submitted_minutes = excluded.submitted_minutes, considered_minutes = excluded.considered_minutes, weighted_average_viewers = excluded.weighted_average_viewers, amount_cents = excluded.amount_cents, updated_at = now();
  return jsonb_build_object('submittedMinutes', total_minutes, 'consideredMinutes', counted_minutes, 'weightedAverageViewers', daily_average, 'amountCents', payout_cents);
end;
$$;

alter table public.influencer_posts enable row level security;
alter table public.view_submissions enable row level security;
alter table public.creator_submission_drafts enable row level security;
alter table public.live_daily_earnings enable row level security;
alter table public.creator_approval_logs enable row level security;
grant usage on schema public to service_role;
grant all privileges on public.influencer_posts, public.view_submissions, public.creator_submission_drafts, public.live_daily_earnings, public.creator_approval_logs to service_role;
grant execute on function public.recalculate_live_day(text, date) to service_role;
