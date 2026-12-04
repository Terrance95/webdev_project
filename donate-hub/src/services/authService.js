async function authRequest(path, body) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    throw new Error('Authentication API is unavailable. Run `npm run dev` to start the frontend and API together.')
  }
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && path === '/api/auth/me') return null
    throw new Error(payload.error || `Authentication request failed (${response.status}).`)
  }
  return Object.hasOwn(payload, 'user') ? payload.user : payload
}

export function signUp({ email, username, password }) {
  return authRequest('/api/auth/signup', { email, username, password })
}

export function logIn({ identifier, password }) {
  return authRequest('/api/auth/login', { identifier, password })
}

export function logOut() {
  return authRequest('/api/auth/logout', {})
}

export function getCurrentSession() {
  return authRequest('/api/auth/me')
}
