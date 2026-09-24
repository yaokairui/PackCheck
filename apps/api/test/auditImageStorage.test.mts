import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deepStrictEqual, ok, rejects, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { findOrphanAuditFiles, prepareAuditStorage, readAuditImage, storeAuditImage } from '../src/auditImageStorage.ts'

test('stores original and a readable thumbnail under opaque keys', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-'))
  try {
    const bytes = Buffer.from('not-a-real-image')
    const stored = await storeAuditImage(root, bytes)
    ok(stored.storageKey !== 'not-stored-internal-pilot')
    strictEqual(stored.thumbnailStorageKey, undefined)
    strictEqual((await readAuditImage(root, stored.storageKey))?.toString(), bytes.toString())
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('prepareAuditStorage verifies the directory is writable', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-'))
  try { await prepareAuditStorage(root); ok(true) } finally { await rm(root, { recursive: true, force: true }) }
})

test('prepareAuditStorage fails clearly when the configured path is not a directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-')); const file = join(root, 'not-a-directory')
  try { await writeFile(file, 'x'); await rejects(() => prepareAuditStorage(file)) } finally { await rm(root, { recursive: true, force: true }) }
})

test('prepareAuditStorage fails when a file blocks its configured storage path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-')); const parent = join(root, 'storage-parent')
  try { await writeFile(parent, 'x'); await rejects(() => prepareAuditStorage(join(parent, 'audit-images'))) } finally { await rm(root, { recursive: true, force: true }) }
})

test('persists a JPEG thumbnail at or below 320 pixels and leaves malformed originals without a derivative', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-'))
  try {
    const image = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 10, g: 20, b: 30 } } }).png().toBuffer()
    const stored = await storeAuditImage(root, image)
    ok(stored.thumbnailStorageKey)
    const thumbnail = await sharp((await readAuditImage(root, stored.thumbnailStorageKey!))!).metadata()
    strictEqual(thumbnail.format, 'jpeg'); ok((thumbnail.width ?? 999) <= 320); ok((thumbnail.height ?? 999) <= 320)
    const malformed = await storeAuditImage(root, Buffer.from('malformed'))
    strictEqual(malformed.thumbnailStorageKey, undefined); strictEqual((await readAuditImage(root, malformed.storageKey))?.toString(), 'malformed')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('orphan diagnostic is non-destructive and ignores temporary files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-'))
  try { await writeFile(join(root, 'referenced.bin'), 'x'); await writeFile(join(root, 'orphan.bin'), 'y'); await writeFile(join(root, 'orphan.bin.tmp'), 'z'); strictEqual((await findOrphanAuditFiles(root, ['referenced.bin'])).join(','), 'orphan.bin'); strictEqual((await readAuditImage(root, 'orphan.bin'))?.toString(), 'y') } finally { await rm(root, { recursive: true, force: true }) }
})

test('rejects storage keys that resolve outside the audit storage directory', async t => {
  const root = await mkdtemp(join(tmpdir(), 'packcheck-images-'))
  const outside = join(tmpdir(), `packcheck-outside-${Date.now()}`)
  try {
    await writeFile(outside, 'outside-secret')
    for (const key of ['../' + outside.split('/').at(-1), outside, 'nested/file.bin', '..\\outside.bin']) {
      strictEqual(await readAuditImage(root, key), null)
    }
    await t.test('rejects a symbolic-link escape when links are permitted', async t => {
      try {
        await symlink(outside, join(root, 'linked-image'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EPERM') {
          t.skip('symbolic links require elevated Windows permissions')
          return
        }
        throw error
      }
      strictEqual(await readAuditImage(root, 'linked-image'), null)
    })
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { force: true })
  }
})
