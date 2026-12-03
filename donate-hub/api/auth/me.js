import { getAuthenticatedProfile } from '../../server/auth.js'
import {
  handleOptions,
  methodNotAllowed,
  setCors,
  sendJson,
} from '../../server/http.js'

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return handleOptions(req, res)
  setCors(req, res)
  if (req.method !== 'GET') return methodNotAllowed(res, ['GET', 'OPTIONS'])
  try {
    const user = await getAuthenticatedProfile(req)
    if (!user) return sendJson(res, 401, { error: 'Not signed in.' })
    delete user.session_id
    return sendJson(res, 200, { user })
  } catch (error) {
    console.error('Session verification failed:', error.message)
    return sendJson(res, 500, { error: 'Unable to verify the current session.' })
  }
}
