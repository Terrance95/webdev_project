-- Apply in the Supabase SQL Editor for the configured ProofStake project.
-- Adds the missing gameplay RPCs without changing existing rows.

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

revoke all on function public.ps_create_challenge(text, text, text, text, integer, integer, uuid, text)
  from public, anon, authenticated;
revoke all on function public.ps_join_challenge(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.ps_submit_proof(uuid, uuid, integer, text, text)
  from public, anon, authenticated;
revoke all on function public.ps_verify_proof(uuid, uuid, text, text)
  from public, anon, authenticated;
revoke all on function public.ps_settle_challenge(uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.ps_create_challenge(text, text, text, text, integer, integer, uuid, text)
  to service_role;
grant execute on function public.ps_join_challenge(uuid, uuid)
  to service_role;
grant execute on function public.ps_submit_proof(uuid, uuid, integer, text, text)
  to service_role;
grant execute on function public.ps_verify_proof(uuid, uuid, text, text)
  to service_role;
grant execute on function public.ps_settle_challenge(uuid, uuid)
  to service_role;

notify pgrst, 'reload schema';
