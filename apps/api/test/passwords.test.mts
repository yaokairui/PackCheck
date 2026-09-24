import { match, ok, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'

import { checkPasswordPolicy, hashPassword, verifyPassword, verifyPasswordWithDummy } from '../src/passwords.ts'

test('hashes a password into a self-describing scrypt record', async () => {
  const stored = await hashPassword('correct horse battery')
  match(stored, /^scrypt\$32768\$8\$1\$[^$]+\$[^$]+$/)
  strictEqual(stored.includes('correct horse battery'), false)
})

test('accepts the matching password and rejects a different one', async () => {
  const stored = await hashPassword('a-long-enough-secret')
  strictEqual(await verifyPassword('a-long-enough-secret', stored), true)
  strictEqual(await verifyPassword('wrong-secret-here', stored), false)
})

test('treats the seeded sentinel and malformed records as non-loginable without throwing', async () => {
  strictEqual(await verifyPassword('anything', 'internal-pilot-no-login'), false)
  strictEqual(await verifyPassword('anything', 'argon2$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), false)
  strictEqual(await verifyPassword('anything', 'scrypt$32768$8$1$not-base64!$also-bad!'), false)
  strictEqual(await verifyPassword('anything', ''), false)
})

test('refuses to pay for cost parameters that a corrupted row asks for', async () => {
  const stored = await hashPassword('secret-password-x')
  strictEqual(await verifyPassword('secret-password-x', stored.replace(/^scrypt\$\d+/, 'scrypt$9999999')), false)
})

test('verifies unicode passwords against the same normalisation on both paths', async () => {
  const stored = await hashPassword('密码ＡＢＣ１２３４５６')
  strictEqual(await verifyPassword('密码ＡＢＣ１２３４５６', stored), true)
})

test('enforces the password policy', () => {
  strictEqual(checkPasswordPolicy('long-enough-password', 'user@example.com'), undefined)
  ok(checkPasswordPolicy('short', 'user@example.com'))
  ok(checkPasswordPolicy('user@example.com', 'user@example.com'))
  ok(checkPasswordPolicy('x'.repeat(300), 'user@example.com'))
})

test('dummy verification always fails and is safe to call twice', async () => {
  strictEqual(await verifyPasswordWithDummy('whatever-the-input-is'), false)
  strictEqual(await verifyPasswordWithDummy('whatever-the-input-is'), false)
})
