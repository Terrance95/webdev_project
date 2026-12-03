import { clearSessionCookie, revokeSession } from '../../server/auth.js'
import {
  handleOptions,
  methodNotAllowed,
  requireTrustedOrigin,
  sendJson,
} from '../../server/http.js'

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return handleOptions(req, res)
  if (!requireTrustedOrigin(req, res)) return
  if (req.method !== 'POST') return methodNotAllowed(res, ['POST', 'OPTIONS'])
  try {
    await revokeSession(req)
    clearSessionCookie(res)
    return sendJson(res, 200, { ok: true })
  } catch (error) {
    console.error('Logout request failed:', error.message)
    return sendJson(res, 500, { error: 'Unable to end this session right now.' })
  }
}
