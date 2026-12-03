import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { createSession, consumeAuthRateLimit } from '../../server/auth.js'
import {
  handleOptions,
  methodNotAllowed,
  requireTrustedOrigin,
  sendJson,
} from '../../server/http.js'
import { getAdminClient } from '../../server/supabase.js'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
let dummyPasswordHash

async function getDummyPasswordHash() {
  if (!dummyPasswordHash) dummyPasswordHash = bcrypt.hash(randomBytes(32).toString('hex'), 12)
  return dummyPasswordHash
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return handleOptions(req, res)
  if (!requireTrustedOrigin(req, res)) return
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST', 'OPTIONS'])

  try {
    const limit = await consumeAuthRateLimit(req, 'login')
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retry_after_seconds || 900))
      return sendJson(res, 429, { error: 'Too many attempts. Try again later.' })
    }

    const identifier = String(req.body?.identifier || '').trim().toLowerCase()
    const password = String(req.body?.password || '')
    if (Buffer.byteLength(password, 'utf8') > 72) {
      await bcrypt.compare(password.slice(0, 72), await getDummyPasswordHash())
      return sendJson(res, 401, { error: 'Invalid email or password.' })
    }
    const supabase = getAdminClient()
    let account = null
    if (identifier && identifier.length <= 254) {
      if (identifier.includes('@')) {
        if (emailPattern.test(identifier)) {
          const { data, error } = await supabase.from('ps_auth_accounts')
            .select('profile_id,email,password_hash')
            .eq('email', identifier)
            .maybeSingle()
          if (error) throw new Error(`Could not load account: ${error.message}`)
          account = data
        }
      } else {
        const { data: profile, error: profileError } = await supabase.from('ps_profiles')
          .select('id')
          .eq('username', identifier)
          .maybeSingle()
        if (profileError) throw new Error(`Could not load account: ${profileError.message}`)
        if (profile) {
          const { data, error } = await supabase.from('ps_auth_accounts')
            .select('profile_id,email,password_hash')
            .eq('profile_id', profile.id)
            .maybeSingle()
          if (error) throw new Error(`Could not load account: ${error.message}`)
          account = data
        }
      }
    }

    const passwordHash = account?.password_hash || await getDummyPasswordHash()
    const validPassword = await bcrypt.compare(password, passwordHash)
    if (!account || !validPassword) {
      return sendJson(res, 401, { error: 'Invalid email or password.' })
    }

    const { data: profile, error: profileError } = await supabase.from('ps_profiles')
      .select('id,username,avatar_color,stakes_balance,bounties_earned,wins_count')
      .eq('id', account.profile_id)
      .single()
    if (profileError) throw new Error(`Could not load profile: ${profileError.message}`)

    await createSession(res, profile.id)
    return sendJson(res, 200, { user: profile })
  } catch (error) {
    console.error('Login request failed:', error.message)
    return sendJson(res, 500, { error: 'Unable to log in right now.' })
  }
}
