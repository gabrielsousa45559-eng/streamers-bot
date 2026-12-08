-- Execute once in Supabase Dashboard > SQL Editor > New query.
create extension if not exists pgcrypto;

create table if not exists public.guild_configs (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null unique,
  "values" jsonb not null default '{}'::jsonb,
  weekly_goal_minutes integer not null default 1080,
  monthly_goal_minutes integer not null default 4320,
  monthly_prize_minimum_minutes integer not null default 4320,
  updated_at timestamptz not null default now()
);

create table if not exists public.panel_contents (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null,
  kind text not null check (kind in ('REQUIREMENTS','BENEFITS','RULES','VOUCHER_RULES','APPLICATION','LIVE','METRICS','ABSENCE','CAM_REQUEST','DV_REQUEST','BONUS_REQUEST','TICKETS','RANKING')),
  title varchar(256) not null,
  body text not null,
  image_url varchar(2048),
  channel_id text,
  message_id text,
  updated_at timestamptz not null default now(),
  unique(guild_id, kind)
);

create table if not exists public.streamers (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null,
  discord_id text not null,
  display_name text,
  city_id text,
  level text check (level is null or level in ('LEVEL_1','LEVEL_2','LEVEL_3','LEVEL_4')),
  approved_at timestamptz,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  unique(guild_id, discord_id)
);
create index if not exists streamers_guild_active_idx on public.streamers(guild_id, active);

create table if not exists public.applications (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null,
  applicant_id text not null,
  streamer_id text references public.streamers(id) on delete set null,
  answers jsonb not null default '[]'::jsonb,
  profile_image_url varchar(2048),
  status text not null default 'IN_PROGRESS' check (status in ('IN_PROGRESS','PENDING','APPROVED','REJECTED')),
  review_channel_id text,
  review_message_id text,
  reviewer_id text,
  review_reason text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists applications_guild_applicant_status_idx on public.applications(guild_id, applicant_id, status);

create table if not exists public.live_sessions (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  title varchar(256) not null,
  link varchar(2048) not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_minutes integer,
  announcement_channel_id text,
  announcement_message_id text
);
create index if not exists live_sessions_streamer_ended_idx on public.live_sessions(streamer_id, ended_at);
create index if not exists live_sessions_started_idx on public.live_sessions(started_at);
create unique index if not exists live_sessions_one_active_per_streamer_idx on public.live_sessions(streamer_id) where ended_at is null;

create table if not exists public.metric_submissions (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  display_name text not null,
  city_id text not null,
  duration_minutes integer not null check (duration_minutes > 0),
  proof_url varchar(2048) not null,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  submitted_at timestamptz not null default now(),
  reviewer_id text,
  review_reason text,
  reviewed_at timestamptz,
  review_message_id text
);
create index if not exists metric_streamer_status_date_idx on public.metric_submissions(streamer_id, status, submitted_at);
create index if not exists metric_status_date_idx on public.metric_submissions(status, submitted_at);

create table if not exists public.absences (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  reason text not null,
  expected_return timestamptz not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE','ENDED')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists absences_streamer_status_idx on public.absences(streamer_id, status);

create table if not exists public.staff_requests (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  type text not null check (type in ('DV','CAM','BONUS')),
  details jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  reviewer_id text,
  review_reason text,
  review_message_id text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists staff_requests_status_created_idx on public.staff_requests(status, created_at);

create table if not exists public.tickets (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null,
  channel_id text not null unique,
  opener_id text not null,
  type text not null check (type in ('SUPPORT','QUESTIONS')),
  status text not null default 'OPEN' check (status in ('OPEN','CLOSED')),
  claimed_by_id text,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  transcript_url varchar(2048)
);
create index if not exists tickets_guild_opener_status_idx on public.tickets(guild_id, opener_id, status);

create table if not exists public.vouchers (
  id text primary key default gen_random_uuid()::text,
  streamer_id text not null references public.streamers(id) on delete cascade,
  code varchar(64) not null unique,
  amount numeric(10,2) not null,
  cycle varchar(7) not null,
  created_at timestamptz not null default now()
);
create index if not exists vouchers_cycle_created_idx on public.vouchers(cycle, created_at);

create table if not exists public.audit_logs (
  id text primary key default gen_random_uuid()::text,
  guild_id text not null,
  actor_id text,
  action varchar(80) not null,
  subject_id text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_guild_created_idx on public.audit_logs(guild_id, created_at);

-- The bot uses the server-only service-role key; keep this key out of the website/browser.
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
alter table public.guild_configs enable row level security;
alter table public.panel_contents enable row level security;
alter table public.streamers enable row level security;
alter table public.applications enable row level security;
alter table public.live_sessions enable row level security;
alter table public.metric_submissions enable row level security;
alter table public.absences enable row level security;
alter table public.staff_requests enable row level security;
alter table public.tickets enable row level security;
alter table public.vouchers enable row level security;
alter table public.audit_logs enable row level security;
