import bcrypt from 'bcryptjs'
import { consumeAuthRateLimit, createSession } from '../../server/auth.js'
import {
  handleOptions,
  methodNotAllowed,
  requireTrustedOrigin,
  sendJson,
} from '../../server/http.js'
import { getAdminClient } from '../../server/supabase.js'

const usernamePattern = /^[A-Za-z0-9_]{3,24}$/
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/
const avatarColors = ['#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899']

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return handleOptions(req, res)
  if (!requireTrustedOrigin(req, res)) return
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST', 'OPTIONS'])

  try {
    const limit = await consumeAuthRateLimit(req, 'signup')
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retry_after_seconds || 900))
      return sendJson(res, 429, { error: 'Too many attempts. Try again later.' })
    }

    const email = String(req.body?.email || '').trim().toLowerCase()
    const username = String(req.body?.username || '').trim().toLowerCase()
    const password = String(req.body?.password || '')
    if (!emailPattern.test(email) || email.length > 254) {
      return sendJson(res, 400, { error: 'Enter a valid email address.' })
    }
    if (!usernamePattern.test(username)) {
      return sendJson(res, 400, { error: 'Username must be 3–24 characters using letters, numbers, or underscores.' })
    }
    if (Buffer.byteLength(password, 'utf8') > 72 || !passwordPattern.test(password)) {
      return sendJson(res, 400, {
        error: 'Password must be 8–128 characters and include uppercase, lowercase, a number, and a special character.',
      })
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const { data, error } = await getAdminClient().rpc('ps_create_auth_account', {
      p_email: email,
      p_username: username,
      p_password_hash: passwordHash,
      p_avatar_color: avatarColors[Math.floor(Math.random() * avatarColors.length)],
    })
    if (error || !data) {
      if (error?.code === '23505') {
        return sendJson(res, 409, { error: 'Unable to create an account with those details. Choose a different email and username.' })
      }
      throw new Error(`Could not create account: ${error?.message || 'Database returned no account.'}`)
    }

    const profile = Array.isArray(data) ? data[0] : data
    await createSession(res, profile.id)
    return sendJson(res, 201, { user: profile })
  } catch (error) {
    console.error('Signup request failed:', error.message)
    return sendJson(res, 500, { error: 'Unable to create account right now.' })
  }
}
