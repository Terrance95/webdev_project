import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const apiEntry = fileURLToPath(new URL('../server/devApi.js', import.meta.url))
const viteEntry = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const children = [
  spawn(process.execPath, [apiEntry], { cwd: projectRoot, stdio: 'inherit' }),
  spawn(process.execPath, [viteEntry, '--host', '127.0.0.1'], { cwd: projectRoot, stdio: 'inherit' }),
]
let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill()
  }
}

for (const child of children) {
  child.on('error', error => {
    console.error('Could not start the local development server:', error.message)
    stop(1)
  })
  child.on('exit', (code, signal) => {
    if (!stopping) stop(signal ? 1 : (code ?? 0))
  })
}

process.once('SIGINT', () => stop(0))
process.once('SIGTERM', () => stop(0))
