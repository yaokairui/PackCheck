import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { promisify } from 'node:util'

// promisify picks the 3-argument overload, so the options-bearing form needs the cast.
const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>

const PREFIX = 'scrypt'
const COST_N = 32768
const COST_R = 8
const COST_P = 1
const KEY_LENGTH = 32
const SALT_BYTES = 16

export const MIN_PASSWORD_LENGTH = 12
const MAX_PASSWORD_LENGTH = 200
// scrypt needs 128 * N * r bytes; give it headroom instead of relying on Node's 32 MB default.
const MAX_MEMORY_BYTES = 128 * COST_N * COST_R * 2

interface StoredParams {
  N: number
  r: number
  p: number
  salt: Buffer
  hash: Buffer
}

async function derive(password: string, params: Pick<StoredParams, 'N' | 'r' | 'p'>, salt: Buffer): Promise<Buffer> {
  const maxmem = Math.max(MAX_MEMORY_BYTES, 128 * params.N * params.r * 2)
  return scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, { ...params, maxmem }) as Promise<Buffer>
}

function parseStored(stored: string): StoredParams | undefined {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== PREFIX) return undefined

  const [name, rawN, rawR, rawP, rawSalt, rawHash] = parts as [string, string, string, string, string, string]
  const N = Number(rawN)
  const r = Number(rawR)
  const p = Number(rawP)
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return undefined
  // Cost parameters come from stored data, so bound them before paying for the derivation.
  if (N < 2 || N > COST_N * 4 || r < 1 || r > 16 || p < 1 || p > 4) return undefined

  const salt = Buffer.from(rawSalt, 'base64url')
  const hash = Buffer.from(rawHash, 'base64url')
  if (salt.length < SALT_BYTES || hash.length !== KEY_LENGTH) return undefined

  return { N, r, p, salt, hash }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES)
  const params = { N: COST_N, r: COST_R, p: COST_P }
  const hash = await derive(password, params, salt)
  return `${PREFIX}$${params.N}$${params.r}$${params.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const params = parseStored(stored)
  if (!params) return false
  const hash = await derive(password, params, params.salt)
  return hash.length === params.hash.length && timingSafeEqual(hash, params.hash)
}

let dummyStoredPromise: Promise<string> | undefined

/**
 * Verifies against a throwaway hash so an unknown email costs the same time as a wrong password,
 * which keeps login latency from revealing which addresses exist.
 */
export async function verifyPasswordWithDummy(password: string): Promise<false> {
  dummyStoredPromise ??= hashPassword(randomBytes(SALT_BYTES).toString('base64url'))
  await verifyPassword(password, await dummyStoredPromise)
  return false
}

export function checkPasswordPolicy(password: string, email: string): string | undefined {
  if (password.length < MIN_PASSWORD_LENGTH) return `密码至少需要 ${MIN_PASSWORD_LENGTH} 个字符`
  if (password.length > MAX_PASSWORD_LENGTH) return `密码最多 ${MAX_PASSWORD_LENGTH} 个字符`
  if (email && password.toLowerCase() === email.toLowerCase()) return '密码不能和邮箱相同'
  return undefined
}
