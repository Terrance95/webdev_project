import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { getClientIp } from './http.js'
import { getAdminClient } from './supabase.js'

export const SESSION_COOKIE = process.env.NODE_ENV === 'production' ? '__Host-ps_session' : 'ps_session'
export const SESSION_SECONDS = 60 * 60 * 24
const TOKEN_ISSUER = 'proofstake'
const TOKEN_AUDIENCE = 'proofstake-web'

function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('Server configuration is incomplete: JWT_SECRET must contain at least 32 bytes.')
  }
  return secret
}

function base64url(value) {
  return Buffer.from(value).toString('base64url')
}

function signToken(payload) {
  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = base64url(JSON.stringify({
    ...payload,
    iss: TOKEN_ISSUER,
    aud: TOKEN_AUDIENCE,
    iat: now,
    exp: now + SESSION_SECONDS,
  }))
  const signature = createHmac('sha256', getJwtSecret()).update(`${header}.${body}`).digest('base64url')
  return `${header}.${body}.${signature}`
}

function verifyToken(token) {
  if (typeof token !== 'string' || token.length > 4096) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [headerPart, bodyPart, signature] = parts
  const expected = createHmac('sha256', getJwtSecret())
    .update(`${headerPart}.${bodyPart}`)
    .digest()
  let actual
  try {
    actual = Buffer.from(signature, 'base64url')
  } catch {
    return null
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  try {
    const header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'))
    const payload = JSON.parse(Buffer.from(bodyPart, 'base64url').toString('utf8'))
    const now = Math.floor(Date.now() / 1000)
    if (
      header.alg !== 'HS256' ||
      payload.iss !== TOKEN_ISSUER ||
      payload.aud !== TOKEN_AUDIENCE ||
      typeof payload.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= now
    ) return null
    return payload
  } catch {
    return null
  }
}

function readCookie(req, name) {
  const cookieHeader = req.headers.cookie
  if (typeof cookieHeader !== 'string') return ''
  for (const value of cookieHeader.split(';')) {
    const [key, ...parts] = value.trim().split('=')
    if (key === name) return parts.join('=')
  }
  return ''
}

function setCookie(res, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_SECONDS}${secure}`,
  )
}

export function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  )
}

export async function createSession(res, profileId) {
  const supabase = getAdminClient()
  const sessionId = randomUUID()
  const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000).toISOString()
  const { error } = await supabase.from('ps_auth_sessions').insert({
    id: sessionId,
    profile_id: profileId,
    expires_at: expiresAt,
  })
  if (error) throw new Error(`Could not create session: ${error.message}`)
  const token = signToken({ sub: profileId, sid: sessionId, jti: randomBytes(16).toString('hex') })
  setCookie(res, token)
}

export async function getAuthenticatedProfile(req) {
  const token = readCookie(req, SESSION_COOKIE)
  const claims = verifyToken(token)
  if (!claims) return null

  const supabase = getAdminClient()
  const now = new Date().toISOString()
  const [{ data: session, error: sessionError }, { data: profile, error: profileError }] = await Promise.all([
    supabase.from('ps_auth_sessions')
      .select('id')
      .eq('id', claims.sid)
      .eq('profile_id', claims.sub)
      .is('revoked_at', null)
      .gt('expires_at', now)
      .maybeSingle(),
    supabase.from('ps_profiles')
      .select('id,username,avatar_color,stakes_balance,bounties_earned,wins_count')
      .eq('id', claims.sub)
      .maybeSingle(),
  ])
  if (sessionError || profileError) {
    throw new Error(sessionError?.message || profileError?.message)
  }
  return session && profile ? { ...profile, session_id: claims.sid } : null
}

export async function revokeSession(req) {
  const claims = verifyToken(readCookie(req, SESSION_COOKIE))
  if (!claims) return
  const { error } = await getAdminClient().from('ps_auth_sessions')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', claims.sid)
    .eq('profile_id', claims.sub)
    .is('revoked_at', null)
  if (error) throw new Error(`Could not revoke session: ${error.message}`)
}

export async function consumeAuthRateLimit(req, action) {
  const secret = getJwtSecret()
  const identifierHash = createHmac('sha256', secret)
    .update(`${action}:${getClientIp(req)}`)
    .digest('hex')
  const { data, error } = await getAdminClient().rpc('ps_take_auth_rate_limit', {
    p_action: action,
    p_identifier_hash: identifierHash,
    p_max_attempts: 8,
    p_window_seconds: 900,
  })
  if (error) throw new Error(`Could not check authentication rate limit: ${error.message}`)
  const result = Array.isArray(data) ? data[0] : data
  return result || { allowed: false, retry_after_seconds: 900 }
}
