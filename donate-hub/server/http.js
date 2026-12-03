const localOrigins = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
])

export function allowedOrigins() {
  const origins = new Set(localOrigins)
  for (const value of [
    process.env.APP_ORIGIN,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
  ]) {
    if (value) origins.add(value.replace(/\/$/, ''))
  }
  return origins
}

export function setCors(req, res) {
  const origin = req.headers.origin
  if (origin && allowedOrigins().has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}

export function requestOriginAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return false
  return allowedOrigins().has(origin)
}

export function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

export function methodNotAllowed(res, allowed) {
  res.setHeader('Allow', allowed.join(', '))
  sendJson(res, 405, { error: 'Method not allowed.' })
}

export function handleOptions(req, res) {
  setCors(req, res)
  if (req.headers.origin && !allowedOrigins().has(req.headers.origin)) {
    sendJson(res, 403, { error: 'Origin not allowed.' })
    return true
  }
  res.statusCode = 204
  res.end()
  return true
}

export function requireTrustedOrigin(req, res) {
  setCors(req, res)
  if (!requestOriginAllowed(req)) {
    sendJson(res, 403, { error: 'Request origin is not allowed.' })
    return false
  }
  return true
}

export function getClientIp(req) {
  const trustedIp = req.headers['x-real-ip']
  if (typeof trustedIp === 'string' && trustedIp.length <= 64) return trustedIp
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim().slice(0, 64)
  return 'unknown'
}
