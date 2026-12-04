-- Apply in the Supabase SQL Editor for the configured ProofStake project.
-- Adds only the auth schema objects required by login and signup.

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

alter table public.ps_auth_accounts enable row level security;
alter table public.ps_auth_sessions enable row level security;
alter table public.ps_auth_rate_limits enable row level security;

revoke all on public.ps_auth_accounts, public.ps_auth_sessions, public.ps_auth_rate_limits
  from anon, authenticated;
grant all on public.ps_auth_accounts, public.ps_auth_sessions, public.ps_auth_rate_limits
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

revoke all on function public.ps_create_auth_account(text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.ps_take_auth_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.ps_create_auth_account(text, text, text, text)
  to service_role;
grant execute on function public.ps_take_auth_rate_limit(text, text, integer, integer)
  to service_role;

notify pgrst, 'reload schema';
