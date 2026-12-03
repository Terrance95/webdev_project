-- ProofStake schema. Stakes are demo points, not real funds.
-- Database mutations are server-only; never expose the Supabase service key.

create extension if not exists pgcrypto;
grant usage on schema public to anon, authenticated;
grant usage on schema public to service_role;

create table if not exists public.ps_profiles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  username text not null check (char_length(username) between 3 and 24),
  avatar_color text not null,
  stakes_balance integer not null default 500 check (stakes_balance >= 0),
  bounties_earned integer not null default 0 check (bounties_earned >= 0),
  wins_count integer not null default 0 check (wins_count >= 0)
);

create unique index if not exists ps_profiles_username_lower_key
  on public.ps_profiles (lower(username));

create table if not exists public.ps_challenges (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  title text not null check (char_length(title) between 1 and 100),
  description text not null check (char_length(description) between 1 and 1000),
  category text not null check (category in ('Coding', 'Fitness', 'Study', 'Habit', 'Other')),
  mode text not null check (mode in ('group', 'duel')),
  duration_days integer not null check (duration_days in (3, 7, 14, 30)),
  entry_stake integer not null check (entry_stake > 0),
  pot_total integer not null check (pot_total >= 0),
  creator_id uuid not null references public.ps_profiles (id),
  invite_code text not null unique check (char_length(invite_code) = 6),
  status text not null default 'active' check (status in ('active', 'completed'))
);

create table if not exists public.ps_participants (
  id uuid primary key default gen_random_uuid(),
  joined_at timestamptz not null default now(),
  challenge_id uuid not null references public.ps_challenges (id) on delete cascade,
  profile_id uuid not null references public.ps_profiles (id),
  current_streak integer not null default 0 check (current_streak >= 0),
  status text not null default 'active' check (status in ('active', 'eliminated', 'won')),
  unique (challenge_id, profile_id)
);

create table if not exists public.ps_proofs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  challenge_id uuid not null references public.ps_challenges (id) on delete cascade,
  profile_id uuid not null references public.ps_profiles (id),
  day_number integer not null check (day_number > 0),
  caption text not null check (char_length(caption) between 1 and 500),
  image_url text not null,
  approvals_count integer not null default 0 check (approvals_count >= 0),
  flags_count integer not null default 0 check (flags_count >= 0),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  unique (challenge_id, profile_id, day_number)
);

create table if not exists public.ps_verifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  proof_id uuid not null references public.ps_proofs (id) on delete cascade,
  verifier_id uuid not null references public.ps_profiles (id),
  verdict text not null check (verdict in ('approve', 'flag')),
  reason text not null default '' check (char_length(reason) <= 240),
  unique (proof_id, verifier_id)
);

create table if not exists public.ps_auth_accounts (
  profile_id uuid primary key references public.ps_profiles (id) on delete cascade,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.ps_auth_sessions (
  id uuid primary key,
  profile_id uuid not null references public.ps_profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create index if not exists ps_auth_sessions_profile_id_idx
  on public.ps_auth_sessions (profile_id, expires_at desc);

create table if not exists public.ps_auth_rate_limits (
  action text not null check (action in ('login', 'signup')),
  identifier_hash text not null,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (action, identifier_hash)
);

create index if not exists ps_challenges_active_pot_idx
  on public.ps_challenges (pot_total desc, created_at desc)
  where status = 'active';
create index if not exists ps_participants_profile_id_idx
  on public.ps_participants (profile_id);
create index if not exists ps_proofs_profile_created_idx
  on public.ps_proofs (profile_id, created_at desc);
create index if not exists ps_proofs_pending_created_idx
  on public.ps_proofs (created_at desc)
  where status = 'pending';
create index if not exists ps_verifications_verifier_id_idx
  on public.ps_verifications (verifier_id);

alter table public.ps_profiles enable row level security;
alter table public.ps_challenges enable row level security;
alter table public.ps_participants enable row level security;
alter table public.ps_proofs enable row level security;
alter table public.ps_verifications enable row level security;
alter table public.ps_auth_accounts enable row level security;
alter table public.ps_auth_sessions enable row level security;
alter table public.ps_auth_rate_limits enable row level security;

drop policy if exists "ProofStake public profile read" on public.ps_profiles;
drop policy if exists "ProofStake public profile create" on public.ps_profiles;
drop policy if exists "ProofStake public profile update" on public.ps_profiles;
drop policy if exists "ProofStake public challenge read" on public.ps_challenges;
drop policy if exists "ProofStake public challenge create" on public.ps_challenges;
drop policy if exists "ProofStake public challenge update" on public.ps_challenges;
drop policy if exists "ProofStake public participant read" on public.ps_participants;
drop policy if exists "ProofStake public participant create" on public.ps_participants;
drop policy if exists "ProofStake public participant update" on public.ps_participants;
drop policy if exists "ProofStake public proof read" on public.ps_proofs;
drop policy if exists "ProofStake public proof create" on public.ps_proofs;
drop policy if exists "ProofStake public proof update" on public.ps_proofs;
drop policy if exists "ProofStake public verification read" on public.ps_verifications;
drop policy if exists "ProofStake public verification create" on public.ps_verifications;

revoke all on public.ps_profiles, public.ps_challenges, public.ps_participants,
  public.ps_proofs, public.ps_verifications, public.ps_auth_accounts,
  public.ps_auth_sessions, public.ps_auth_rate_limits
from anon, authenticated;
grant all on public.ps_profiles, public.ps_challenges, public.ps_participants,
  public.ps_proofs, public.ps_verifications, public.ps_auth_accounts,
  public.ps_auth_sessions, public.ps_auth_rate_limits
to service_role;

create or replace function public.ps_create_auth_account(
  p_email text,
  p_username text,
  p_password_hash text,
  p_avatar_color text
)
returns public.ps_profiles
language plpgsql
security invoker
set search_path = public
as $$
declare
  new_profile public.ps_profiles;
begin
  insert into public.ps_profiles (username, avatar_color, stakes_balance)
  values (p_username, p_avatar_color, 500)
  returning * into new_profile;

  insert into public.ps_auth_accounts (profile_id, email, password_hash)
  values (new_profile.id, p_email, p_password_hash);

  return new_profile;
end;
$$;

create or replace function public.ps_take_auth_rate_limit(
  p_action text,
  p_identifier_hash text,
  p_max_attempts integer,
  p_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = public
as $$
declare
  attempts_now integer;
  window_started timestamptz;
begin
  insert into public.ps_auth_rate_limits as current_limit
    (action, identifier_hash, window_started_at, attempts)
  values (p_action, p_identifier_hash, clock_timestamp(), 1)
  on conflict (action, identifier_hash) do update
  set attempts = case
        when current_limit.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds) then 1
        else current_limit.attempts + 1
      end,
      window_started_at = case
        when current_limit.window_started_at <= clock_timestamp() - make_interval(secs => p_window_seconds) then clock_timestamp()
        else current_limit.window_started_at
      end
  returning current_limit.attempts, current_limit.window_started_at
  into attempts_now, window_started;

  return query select
    attempts_now <= p_max_attempts,
    greatest(0, p_window_seconds - floor(extract(epoch from (clock_timestamp() - window_started)))::integer);
end;
$$;

create or replace function public.ps_create_challenge(
  p_title text,
  p_description text,
  p_category text,
  p_mode text,
  p_duration_days integer,
  p_entry_stake integer,
  p_creator_id uuid,
  p_invite_code text
)
returns public.ps_challenges
language plpgsql
security invoker
set search_path = public
as $$
declare
  created_challenge public.ps_challenges;
begin
  update public.ps_profiles
  set stakes_balance = stakes_balance - p_entry_stake
  where id = p_creator_id and stakes_balance >= p_entry_stake;
  if not found then
    raise exception using errcode = 'P0001', message = 'Not enough Stakes to lock this pot.';
  end if;

  insert into public.ps_challenges (
    title, description, category, mode, duration_days, entry_stake,
    pot_total, creator_id, invite_code, status
  )
  values (
    p_title, p_description, p_category, p_mode, p_duration_days, p_entry_stake,
    p_entry_stake, p_creator_id, p_invite_code, 'active'
  )
  returning * into created_challenge;

  insert into public.ps_participants (challenge_id, profile_id, current_streak, status)
  values (created_challenge.id, p_creator_id, 0, 'active');

  return created_challenge;
end;
$$;

create or replace function public.ps_join_challenge(
  p_challenge_id uuid,
  p_profile_id uuid
)
returns public.ps_challenges
language plpgsql
security invoker
set search_path = public
as $$
declare
  target public.ps_challenges;
  player_count integer;
begin
  select * into target
  from public.ps_challenges
  where id = p_challenge_id
  for update;
  if not found or target.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'This challenge is no longer open.';
  end if;
  if exists (
    select 1 from public.ps_participants
    where challenge_id = p_challenge_id and profile_id = p_profile_id
  ) then
    raise exception using errcode = 'P0001', message = 'You are already in this challenge.';
  end if;

  select count(*) into player_count
  from public.ps_participants
  where challenge_id = p_challenge_id;
  if target.mode = 'duel' and player_count >= 2 then
    raise exception using errcode = 'P0001', message = 'This duel already has two players.';
  end if;

  update public.ps_profiles
  set stakes_balance = stakes_balance - target.entry_stake
  where id = p_profile_id and stakes_balance >= target.entry_stake;
  if not found then
    raise exception using errcode = 'P0001', message = 'Not enough Stakes to join.';
  end if;

  insert into public.ps_participants (challenge_id, profile_id, current_streak, status)
  values (p_challenge_id, p_profile_id, 0, 'active');
  update public.ps_challenges
  set pot_total = pot_total + target.entry_stake
  where id = p_challenge_id
  returning * into target;
  return target;
end;
$$;

create or replace function public.ps_submit_proof(
  p_challenge_id uuid,
  p_profile_id uuid,
  p_day_number integer,
  p_caption text,
  p_image_url text
)
returns public.ps_proofs
language plpgsql
security invoker
set search_path = public
as $$
declare
  target public.ps_challenges;
  participant public.ps_participants;
  created_proof public.ps_proofs;
begin
  select * into target
  from public.ps_challenges
  where id = p_challenge_id
  for update;
  if not found or target.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'This challenge is no longer active.';
  end if;
  if p_day_number < 1 or p_day_number > target.duration_days then
    raise exception using errcode = 'P0001', message = 'Choose a valid challenge day.';
  end if;

  select * into participant
  from public.ps_participants
  where challenge_id = p_challenge_id and profile_id = p_profile_id
  for update;
  if not found or participant.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'Only active participants can submit proof.';
  end if;

  insert into public.ps_proofs (
    challenge_id, profile_id, day_number, caption, image_url,
    approvals_count, flags_count, status
  )
  values (p_challenge_id, p_profile_id, p_day_number, p_caption, p_image_url, 0, 0, 'pending')
  returning * into created_proof;

  update public.ps_participants
  set current_streak = current_streak + 1
  where id = participant.id;
  return created_proof;
end;
$$;

create or replace function public.ps_verify_proof(
  p_proof_id uuid,
  p_verifier_id uuid,
  p_verdict text,
  p_reason text
)
returns public.ps_proofs
language plpgsql
security invoker
set search_path = public
as $$
declare
  target public.ps_proofs;
  updated_proof public.ps_proofs;
begin
  if p_verdict not in ('approve', 'flag') then
    raise exception using errcode = 'P0001', message = 'Choose approve or flag.';
  end if;
  if p_verdict = 'flag' and (length(trim(p_reason)) = 0 or length(trim(p_reason)) > 240) then
    raise exception using errcode = 'P0001', message = 'A flag reason of up to 240 characters is required.';
  end if;

  select * into target from public.ps_proofs where id = p_proof_id for update;
  if not found or target.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'This receipt has already been decided.';
  end if;
  if target.profile_id = p_verifier_id then
    raise exception using errcode = 'P0001', message = 'You cannot verify your own receipt.';
  end if;

  insert into public.ps_verifications (proof_id, verifier_id, verdict, reason)
  values (p_proof_id, p_verifier_id, p_verdict, coalesce(trim(p_reason), ''));

  if p_verdict = 'approve' then
    update public.ps_proofs
    set approvals_count = approvals_count + 1,
        status = case when approvals_count + 1 >= 2 then 'verified' else status end
    where id = p_proof_id
    returning * into updated_proof;
  else
    update public.ps_proofs
    set flags_count = flags_count + 1,
        status = case when flags_count + 1 >= 2 then 'rejected' else status end
    where id = p_proof_id
    returning * into updated_proof;

    if updated_proof.status = 'rejected' then
      update public.ps_participants
      set status = 'eliminated'
      where challenge_id = target.challenge_id
        and profile_id = target.profile_id
        and status = 'active';
      update public.ps_profiles
      set stakes_balance = stakes_balance + 25,
          bounties_earned = bounties_earned + 1
      where id = p_verifier_id;
    end if;
  end if;
  return updated_proof;
end;
$$;

create or replace function public.ps_settle_challenge(
  p_challenge_id uuid,
  p_creator_id uuid
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  target public.ps_challenges;
  survivor record;
  survivor_count integer;
  base_share integer;
  remainder integer;
  payout_index integer := 0;
begin
  select * into target
  from public.ps_challenges
  where id = p_challenge_id
  for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'This challenge could not be found.';
  end if;
  if target.creator_id <> p_creator_id then
    raise exception using errcode = 'P0001', message = 'Only the challenge creator can settle this pot.';
  end if;
  if target.status <> 'active' then
    raise exception using errcode = 'P0001', message = 'This pot is already settled.';
  end if;

  select count(*) into survivor_count
  from public.ps_participants
  where challenge_id = p_challenge_id and status = 'active';
  if survivor_count = 0 then
    raise exception using errcode = 'P0001', message = 'No active survivors to pay out.';
  end if;

  update public.ps_challenges set status = 'completed' where id = p_challenge_id;
  base_share := floor(target.pot_total::numeric / survivor_count)::integer;
  remainder := target.pot_total % survivor_count;
  for survivor in
    select id, profile_id from public.ps_participants
    where challenge_id = p_challenge_id and status = 'active'
    order by joined_at, id
    for update
  loop
    update public.ps_profiles
    set stakes_balance = stakes_balance + base_share + case when payout_index < remainder then 1 else 0 end,
        wins_count = wins_count + 1
    where id = survivor.profile_id;
    update public.ps_participants set status = 'won' where id = survivor.id;
    payout_index := payout_index + 1;
  end loop;
end;
$$;

revoke all on function public.ps_create_auth_account(text, text, text, text) from public, anon, authenticated;
revoke all on function public.ps_take_auth_rate_limit(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.ps_create_challenge(text, text, text, text, integer, integer, uuid, text) from public, anon, authenticated;
revoke all on function public.ps_join_challenge(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ps_submit_proof(uuid, uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.ps_verify_proof(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.ps_settle_challenge(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ps_create_auth_account(text, text, text, text) to service_role;
grant execute on function public.ps_take_auth_rate_limit(text, text, integer, integer) to service_role;
grant execute on function public.ps_create_challenge(text, text, text, text, integer, integer, uuid, text) to service_role;
grant execute on function public.ps_join_challenge(uuid, uuid) to service_role;
grant execute on function public.ps_submit_proof(uuid, uuid, integer, text, text) to service_role;
grant execute on function public.ps_verify_proof(uuid, uuid, text, text) to service_role;
grant execute on function public.ps_settle_challenge(uuid, uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ps-proof-images', 'ps-proof-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ProofStake public proof image read" on storage.objects;
create policy "ProofStake public proof image read" on storage.objects
  for select to anon, authenticated using (bucket_id = 'ps-proof-images');

drop policy if exists "ProofStake public proof image upload" on storage.objects;
revoke insert, update, delete on storage.objects from anon, authenticated;
