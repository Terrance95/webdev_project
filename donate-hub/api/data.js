import { randomInt, randomUUID } from 'node:crypto'
import { getAuthenticatedProfile } from '../server/auth.js'
import {
  handleOptions,
  methodNotAllowed,
  requireTrustedOrigin,
  sendJson,
  setCors,
} from '../server/http.js'
import { getAdminClient } from '../server/supabase.js'

const categories = ['Coding', 'Fitness', 'Study', 'Habit', 'Other']
const durations = [3, 7, 14, 30]
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const imageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
])
const inviteAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function getOperation(req) {
  return new URL(req.url, 'http://localhost').searchParams.get('op')
}

function inviteCode() {
  return Array.from({ length: 6 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join('')
}

function assertUuid(value, label) {
  if (!uuidPattern.test(value || '')) throw Object.assign(new Error(`Invalid ${label}.`), { status: 400 })
}

function assertResult({ data, error }, message) {
  if (error) throw new Error(`${message}: ${error.message}`)
  return data
}

function rpcFailure(error, fallback) {
  if (error?.code === '23505') {
    throw Object.assign(new Error('This action has already been completed.'), { status: 409 })
  }
  if (error?.code === 'P0001') {
    const message = error.message || fallback
    const status = /only the challenge creator|cannot verify your own/i.test(message) ? 403 : 409
    throw Object.assign(new Error(message), { status })
  }
  throw new Error(`${fallback}: ${error?.message || 'Database request failed.'}`)
}

async function getChallenges(supabase, query) {
  let request = supabase.from('ps_challenges')
    .select('*')
    .order('pot_total', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(100)
  const category = query.get('category') || 'All'
  const mode = query.get('mode') || 'All'
  if (category !== 'All' && categories.includes(category)) request = request.eq('category', category)
  if (mode === 'Group Pot') request = request.eq('mode', 'group')
  if (mode === '1v1 Duel') request = request.eq('mode', 'duel')

  const challenges = assertResult(await request, 'Could not load challenges')
  const search = (query.get('search') || '').trim().toLocaleLowerCase().slice(0, 100)
  const filtered = search
    ? challenges.filter(item => `${item.title} ${item.description}`.toLocaleLowerCase().includes(search))
    : challenges
  const ids = filtered.map(item => item.id)
  const creatorIds = [...new Set(filtered.map(item => item.creator_id))]
  const [participantsResult, creatorsResult] = await Promise.all([
    ids.length
      ? supabase.from('ps_participants').select('challenge_id').in('challenge_id', ids)
      : { data: [], error: null },
    creatorIds.length
      ? supabase.from('ps_profiles').select('id,username').in('id', creatorIds)
      : { data: [], error: null },
  ])
  const participants = assertResult(participantsResult, 'Could not load player counts')
  const creators = assertResult(creatorsResult, 'Could not load challenge owners')
  const counts = {}
  for (const participant of participants) counts[participant.challenge_id] = (counts[participant.challenge_id] || 0) + 1
  const names = Object.fromEntries(creators.map(profile => [profile.id, profile.username]))
  return filtered.map(item => ({
    ...item,
    participant_count: counts[item.id] || 0,
    creator_username: names[item.creator_id] || 'Arena player',
  }))
}

async function getArenaStats(supabase) {
  const challenges = assertResult(await supabase.from('ps_challenges')
    .select('id,pot_total')
    .eq('status', 'active'), 'Could not load arena stats')
  const ids = challenges.map(item => item.id)
  const [participantsResult, proofsResult] = await Promise.all([
    ids.length
      ? supabase.from('ps_participants').select('id').in('challenge_id', ids).eq('status', 'active')
      : { data: [], error: null },
    supabase.from('ps_proofs').select('id', { count: 'exact', head: true }).eq('status', 'verified'),
  ])
  const participants = assertResult(participantsResult, 'Could not load active players')
  if (proofsResult.error) throw new Error(`Could not load verified receipts: ${proofsResult.error.message}`)
  return {
    activePot: challenges.reduce((sum, item) => sum + Number(item.pot_total), 0),
    activeChallengers: participants.length,
    verifiedReceipts: proofsResult.count || 0,
  }
}

async function getChallengeDetails(supabase, id) {
  if (!uuidPattern.test(id || '')) return null
  const { data: challenge, error } = await supabase.from('ps_challenges').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(`Could not load arena: ${error.message}`)
  if (!challenge) return null
  const [participantsResult, proofsResult] = await Promise.all([
    supabase.from('ps_participants').select('*').eq('challenge_id', id),
    supabase.from('ps_proofs').select('*').eq('challenge_id', id).order('created_at', { ascending: false }),
  ])
  const participants = assertResult(participantsResult, 'Could not load standings')
  const proofs = assertResult(proofsResult, 'Could not load receipts')
  const profileIds = [...new Set([
    ...participants.map(item => item.profile_id),
    ...proofs.map(item => item.profile_id),
    challenge.creator_id,
  ])]
  const profilesResult = profileIds.length
    ? await supabase.from('ps_profiles').select('id,username,avatar_color,stakes_balance,wins_count,bounties_earned').in('id', profileIds)
    : { data: [], error: null }
  const profiles = assertResult(profilesResult, 'Could not load player profiles')
  const profileMap = Object.fromEntries(profiles.map(profile => [profile.id, profile]))
  return {
    challenge,
    participants: participants.map(item => ({ ...item, profile: profileMap[item.profile_id] })),
    proofs: proofs.map(item => ({ ...item, profile: profileMap[item.profile_id] })),
  }
}

async function getLeaderboard(supabase) {
  return assertResult(await supabase.from('ps_profiles')
    .select('id,username,avatar_color,stakes_balance,wins_count,bounties_earned')
    .order('stakes_balance', { ascending: false })
    .order('wins_count', { ascending: false })
    .order('bounties_earned', { ascending: false })
    .limit(100), 'Could not load leaderboard')
}

async function getUserReceipts(supabase, profileId) {
  assertUuid(profileId, 'player ID')
  const proofs = assertResult(await supabase.from('ps_proofs')
    .select('*')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false })
    .limit(100), 'Could not load receipts')
  const challengeIds = [...new Set(proofs.map(item => item.challenge_id))]
  const challengeResult = challengeIds.length
    ? await supabase.from('ps_challenges').select('id,title').in('id', challengeIds)
    : { data: [], error: null }
  const challenges = assertResult(challengeResult, 'Could not load challenge titles')
  const titles = Object.fromEntries(challenges.map(item => [item.id, item.title]))
  return proofs.map(item => ({ ...item, challenge_title: titles[item.challenge_id] || 'Challenge' }))
}

async function getPendingProofs(supabase) {
  const proofs = assertResult(await supabase.from('ps_proofs')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(100), 'Could not load pending receipts')
  const profileIds = [...new Set(proofs.map(item => item.profile_id))]
  const challengeIds = [...new Set(proofs.map(item => item.challenge_id))]
  const [profilesResult, challengesResult] = await Promise.all([
    profileIds.length
      ? supabase.from('ps_profiles').select('id,username,avatar_color').in('id', profileIds)
      : { data: [], error: null },
    challengeIds.length
      ? supabase.from('ps_challenges').select('id,title').in('id', challengeIds)
      : { data: [], error: null },
  ])
  const profiles = assertResult(profilesResult, 'Could not load receipt owners')
  const challenges = assertResult(challengesResult, 'Could not load challenge titles')
  const profileMap = Object.fromEntries(profiles.map(item => [item.id, item]))
  const titleMap = Object.fromEntries(challenges.map(item => [item.id, item.title]))
  return proofs.map(item => ({
    ...item,
    profile: profileMap[item.profile_id],
    challenge_title: titleMap[item.challenge_id] || 'Challenge',
  }))
}

async function createChallenge(supabase, payload, user) {
  const title = String(payload?.title || '').trim()
  const description = String(payload?.description || '').trim()
  const category = payload?.category
  const mode = payload?.mode
  const durationDays = Number(payload?.duration_days)
  const stake = Number(payload?.entry_stake)
  if (!title || title.length > 100 || !description || description.length > 1000) {
    throw Object.assign(new Error('Enter a title and description within the allowed lengths.'), { status: 400 })
  }
  if (!categories.includes(category) || !['group', 'duel'].includes(mode) || !durations.includes(durationDays)) {
    throw Object.assign(new Error('Choose a valid category, mode, and duration.'), { status: 400 })
  }
  if (!Number.isSafeInteger(stake) || stake < 1) {
    throw Object.assign(new Error('Enter a whole-number stake greater than zero.'), { status: 400 })
  }
  const { data, error } = await supabase.rpc('ps_create_challenge', {
    p_title: title,
    p_description: description,
    p_category: category,
    p_mode: mode,
    p_duration_days: durationDays,
    p_entry_stake: stake,
    p_creator_id: user.id,
    p_invite_code: inviteCode(),
  })
  if (error) rpcFailure(error, 'Could not create challenge')
  return Array.isArray(data) ? data[0] : data
}

async function joinChallenge(supabase, challengeId, user) {
  assertUuid(challengeId, 'challenge ID')
  const { data, error } = await supabase.rpc('ps_join_challenge', {
    p_challenge_id: challengeId,
    p_profile_id: user.id,
  })
  if (error) rpcFailure(error, 'Could not join challenge')
  return Array.isArray(data) ? data[0] : data
}

async function submitProof(supabase, body, user) {
  const challengeId = body?.challengeId
  assertUuid(challengeId, 'challenge ID')
  const day = Number(body?.dayNumber)
  const caption = String(body?.caption || '').trim()
  const imageUrl = String(body?.imageUrl || '')
  if (!Number.isSafeInteger(day) || day < 1 || caption.length < 1 || caption.length > 500) {
    throw Object.assign(new Error('Enter a valid day and a caption of up to 500 characters.'), { status: 400 })
  }
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const expectedPrefix = `${supabaseUrl}/storage/v1/object/public/ps-proof-images/${user.id}/`
  if (!imageUrl.startsWith(expectedPrefix)) {
    throw Object.assign(new Error('The proof image URL is invalid.'), { status: 400 })
  }

  const { data, error } = await supabase.rpc('ps_submit_proof', {
    p_challenge_id: challengeId,
    p_profile_id: user.id,
    p_day_number: day,
    p_caption: caption,
    p_image_url: imageUrl,
  })
  if (error) rpcFailure(error, 'Could not submit proof')
  return Array.isArray(data) ? data[0] : data
}

async function verifyProof(supabase, body, user) {
  const proofId = body?.proofId
  const verdict = body?.verdict
  const reason = String(body?.reason || '').trim()
  assertUuid(proofId, 'proof ID')
  if (!['approve', 'flag'].includes(verdict)) throw Object.assign(new Error('Choose approve or flag.'), { status: 400 })
  if (verdict === 'flag' && (!reason || reason.length > 240)) {
    throw Object.assign(new Error('A flag reason of up to 240 characters is required.'), { status: 400 })
  }
  const { data, error } = await supabase.rpc('ps_verify_proof', {
    p_proof_id: proofId,
    p_verifier_id: user.id,
    p_verdict: verdict,
    p_reason: reason,
  })
  if (error) rpcFailure(error, 'Could not record verification')
  return Array.isArray(data) ? data[0] : data
}

async function settleChallenge(supabase, challengeId, user) {
  assertUuid(challengeId, 'challenge ID')
  const { error } = await supabase.rpc('ps_settle_challenge', {
    p_challenge_id: challengeId,
    p_creator_id: user.id,
  })
  if (error) rpcFailure(error, 'Could not settle pot')
  return { ok: true }
}

async function dispatchGet(req, supabase, user) {
  const query = new URL(req.url, 'http://localhost').searchParams
  const op = query.get('op')
  if (op === 'challenges') return getChallenges(supabase, query)
  if (op === 'stats') return getArenaStats(supabase)
  if (op === 'challengeDetails') return getChallengeDetails(supabase, query.get('id'))
  if (op === 'leaderboard') return getLeaderboard(supabase)
  if (op === 'userReceipts') return getUserReceipts(supabase, query.get('profileId'))
  if (op === 'pendingProofs') {
    if (!user) throw Object.assign(new Error('Sign in to review receipts.'), { status: 401 })
    return getPendingProofs(supabase)
  }
  throw Object.assign(new Error('Unknown data operation.'), { status: 404 })
}

async function dispatchPost(req, supabase, user) {
  const body = req.body || {}
  if (!user) {
    throw Object.assign(new Error('Sign in to perform this action.'), { status: 401 })
  }
  if (body.op === 'createChallenge') return createChallenge(supabase, body.payload, user)
  if (body.op === 'joinChallenge') return joinChallenge(supabase, body.challengeId, user)
  if (body.op === 'joinByInviteCode') {
    const code = String(body.code || '').trim().toUpperCase()
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) throw Object.assign(new Error('Enter a valid 6-character invite code.'), { status: 400 })
    const { data: challenge, error } = await supabase.from('ps_challenges').select('*').eq('invite_code', code).maybeSingle()
    if (error) throw new Error(`Could not find invite: ${error.message}`)
    if (!challenge) throw Object.assign(new Error('No arena found for that code.'), { status: 404 })
    await joinChallenge(supabase, challenge.id, user)
    return challenge
  }
  if (body.op === 'createUploadUrl') {
    const extension = imageTypes.get(String(body.contentType || ''))
    if (!extension) throw Object.assign(new Error('Choose a JPG, PNG, or WEBP image.'), { status: 400 })
    const path = `${user.id}/${randomUUID()}.${extension}`
    const { data, error } = await supabase.storage.from('ps-proof-images').createSignedUploadUrl(path, { upsert: false })
    if (error) throw new Error(`Could not prepare proof image upload: ${error.message}`)
    return { path, token: data.token }
  }
  if (body.op === 'submitProof') return submitProof(supabase, body, user)
  if (body.op === 'verifyProof') return verifyProof(supabase, body, user)
  if (body.op === 'settleChallenge') return settleChallenge(supabase, body.challengeId, user)
  throw Object.assign(new Error('Unknown data operation.'), { status: 404 })
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return handleOptions(req, res)
  if (req.method === 'GET') setCors(req, res)
  else if (!requireTrustedOrigin(req, res)) return

  if (!['GET', 'POST'].includes(req.method)) return methodNotAllowed(res, ['GET', 'POST', 'OPTIONS'])
  try {
    const supabase = getAdminClient()
    const needsAuth = req.method === 'POST' || getOperation(req) === 'pendingProofs'
    const user = needsAuth ? await getAuthenticatedProfile(req) : null
    const result = req.method === 'GET'
      ? await dispatchGet(req, supabase, user)
      : await dispatchPost(req, supabase, user)
    return sendJson(res, 200, { data: result })
  } catch (error) {
    if (error.status && error.status < 500) {
      return sendJson(res, error.status, { error: error.message })
    }
    console.error('Data API request failed:', error.message)
    return sendJson(res, 500, { error: 'Request could not be completed.' })
  }
}
