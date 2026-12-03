const imageTypes = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const imageLimit = 5 * 1024 * 1024

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    throw new Error('ProofStake API is unavailable. Run the app with `npx vercel dev` so the API routes are available.')
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`)
  if (!Object.hasOwn(payload, 'data')) throw new Error('ProofStake API returned an invalid response.')
  return payload.data
}

function validateImage(file) {
  if (!file || !imageTypes[file.type]) throw new Error('Choose a JPG, PNG, or WEBP image.')
  if (file.size > imageLimit) throw new Error('Image must be 5MB or smaller.')
}

export async function getChallenges({ category = 'All', mode = 'All', search = '' } = {}) {
  const query = new URLSearchParams({ op: 'challenges', category, mode, search })
  return request(`/api/data?${query}`)
}

export async function getArenaStats() {
  return request('/api/data?op=stats')
}

export async function createChallenge(payload) {
  return request('/api/data', { method: 'POST', body: { op: 'createChallenge', payload } })
}

export async function joinChallenge(challengeId) {
  return request('/api/data', { method: 'POST', body: { op: 'joinChallenge', challengeId } })
}

export async function joinByInviteCode(code) {
  return request('/api/data', { method: 'POST', body: { op: 'joinByInviteCode', code } })
}

export async function getChallengeDetails(id) {
  const query = new URLSearchParams({ op: 'challengeDetails', id: id || '' })
  return request(`/api/data?${query}`)
}

export async function uploadProofImage(file) {
  validateImage(file)
  const { hasSupabaseConfig, supabase } = await import('../lib/supabaseClient')
  if (!hasSupabaseConfig || !supabase) {
    throw new Error('Proof image storage is not configured in the client.')
  }
  const signed = await request('/api/data', {
    method: 'POST',
    body: { op: 'createUploadUrl', contentType: file.type },
  })
  const { error } = await supabase.storage.from('ps-proof-images')
    .uploadToSignedUrl(signed.path, signed.token, file, {
      contentType: file.type,
      upsert: false,
    })
  if (error) throw new Error(`Could not upload proof image: ${error.message}`)
  const { data } = supabase.storage.from('ps-proof-images').getPublicUrl(signed.path)
  return data.publicUrl
}

export async function submitProof({ challengeId, dayNumber, caption, file }) {
  validateImage(file)
  const imageUrl = await uploadProofImage(file)
  return request('/api/data', {
    method: 'POST',
    body: {
      op: 'submitProof',
      challengeId,
      dayNumber,
      caption,
      imageUrl,
    },
  })
}

export async function verifyProof({ proofId, verdict, reason = '' }) {
  return request('/api/data', {
    method: 'POST',
    body: { op: 'verifyProof', proofId, verdict, reason },
  })
}

export async function settleChallenge(challengeId) {
  return request('/api/data', { method: 'POST', body: { op: 'settleChallenge', challengeId } })
}

export async function getLeaderboard() {
  return request('/api/data?op=leaderboard')
}

export async function getUserReceipts(profileId) {
  const query = new URLSearchParams({ op: 'userReceipts', profileId })
  return request(`/api/data?${query}`)
}

export async function getPendingProofs() {
  return request('/api/data?op=pendingProofs')
}
