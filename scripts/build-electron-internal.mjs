import { spawnSync } from 'node:child_process'

const apiUrl = process.env.VITE_API_URL?.trim()

if (!apiUrl) {
  console.error('VITE_API_URL is required for the internal Electron build')
  process.exit(1)
}

let parsedUrl
try {
  parsedUrl = new URL(apiUrl)
} catch {
  console.error('VITE_API_URL must be an absolute http:// or https:// URL')
  process.exit(1)
}

if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
  console.error('VITE_API_URL must use http:// or https://')
  process.exit(1)
}

if (['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname)) {
  console.error('VITE_API_URL must point to the internal PackCheck API, not localhost')
  process.exit(1)
}

const env = {
  ...process.env,
  VITE_AUDIT_MODE: 'server',
  VITE_API_URL: apiUrl,
}
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npxCommand = process.platform === 'win32' ? 'npx.cmd' : 'npx'

function run(command, args) {
  const result = spawnSync(command, args, { env, stdio: 'inherit' })
  if (result.error) {
    console.error(result.error.message)
    process.exit(1)
  }
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(npmCommand, ['run', 'build'])
run(npxCommand, ['electron-builder'])
