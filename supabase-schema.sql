create extension if not exists pgcrypto;

create table if not exists public.player_profiles (
  id text primary key,
  name text not null,
  elo integer not null default 1000,
  wins integer not null default 0,
  losses integer not null default 0,
  draws integer not null default 0,
  coins integer not null default 250,
  skin_id text not null default 'blaze',
  skin_payload jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.matchmaking_queue (
  player_id text primary key,
  player_name text not null,
  elo integer not null,
  skin_id text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'live',
  host_player_id text not null,
  player_one_id text not null,
  player_two_id text not null,
  player_one_name text not null,
  player_two_name text not null,
  player_one_elo integer not null,
  player_two_elo integer not null,
  player_one_skin text not null,
  player_two_skin text not null,
  winner_id text,
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_queue_elo on public.matchmaking_queue (elo, created_at);
create index if not exists idx_matches_status on public.matches (status, created_at desc);

alter table public.player_profiles enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.matches enable row level security;

do $$ begin
  create policy "public read profiles" on public.player_profiles for select using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "public write profiles" on public.player_profiles for insert with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "public update profiles" on public.player_profiles for update using (true);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "public read queue" on public.matchmaking_queue for select using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "public write queue" on public.matchmaking_queue for insert with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "public delete queue" on public.matchmaking_queue for delete using (true);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "public read matches" on public.matches for select using (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "public write matches" on public.matches for insert with check (true);
exception when duplicate_object then null; end $$;
do $$ begin
  create policy "public update matches" on public.matches for update using (true);
exception when duplicate_object then null; end $$;

alter publication supabase_realtime add table public.matches;
