import { createServer } from 'node:http'
import { loadEnv } from 'vite'

for (const [name, value] of Object.entries(loadEnv('development', process.cwd(), ''))) {
  if (process.env[name] === undefined) process.env[name] = value
}

const handlers = new Map([
  ['/api/data', (await import('../api/data.js')).default],
  ['/api/auth/signup', (await import('../api/auth/signup.js')).default],
  ['/api/auth/login', (await import('../api/auth/login.js')).default],
  ['/api/auth/logout', (await import('../api/auth/logout.js')).default],
  ['/api/auth/me', (await import('../api/auth/me.js')).default],
])
const maxBodyBytes = 1024 * 1024

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBodyBytes) {
      throw Object.assign(new Error('Request body is too large.'), { status: 413 })
    }
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 })
  }
}

async function handleRequest(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname
  const handler = handlers.get(path)
  if (!handler) return sendJson(res, 404, { error: 'API route not found.' })

  try {
    if (req.method === 'POST') req.body = await readJsonBody(req)
    await handler(req, res)
  } catch (error) {
    if (res.writableEnded) return
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500
    if (status === 500) console.error('Local API request failed:', error.message)
    return sendJson(res, status, {
      error: status === 500 ? 'Request could not be completed.' : error.message,
    })
  }
}

const server = createServer(handleRequest)
server.on('error', error => {
  console.error('Could not start the local API server:', error.message)
  process.exitCode = 1
})
server.listen(3001, '127.0.0.1', () => {
  console.log('Local API server listening on http://127.0.0.1:3001')
})
