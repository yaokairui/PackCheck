import { deepStrictEqual, strictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'

import { MAX_PROVIDER_IMAGE_DIMENSION, normalizeProviderImage } from '../src/imageNormalization.ts'

async function generatedImage(width: number, height: number, format: 'png' | 'jpeg' = 'png'): Promise<string> {
  const image = sharp({ create: { width, height, channels: 3, background: { r: 245, g: 245, b: 245 } } })
  const buffer = format === 'png' ? await image.png().toBuffer() : await image.jpeg({ quality: 95 }).toBuffer()
  return buffer.toString('base64')
}

test('normalizes oversized packaging artwork proportionally within the provider dimension limit', async () => {
  const cases = [[114, 64], [82, 37], [86, 37]] as const
  for (const [width, height] of cases) {
    const normalized = await normalizeProviderImage(await generatedImage(width, height), 'image/png', 8)
    strictEqual(normalized.resized, true)
    strictEqual(Math.max(normalized.width, normalized.height), 8)
    strictEqual(Math.abs(normalized.width / normalized.height - width / height) < 0.5, true)
    strictEqual(normalized.width <= 8 && normalized.height <= 8, true)
  }
})

test('does not enlarge an image already within the provider dimension limit', async () => {
  const base64 = await generatedImage(7, 6)
  const normalized = await normalizeProviderImage(base64, 'image/png', 8)
  strictEqual(normalized.resized, false)
  strictEqual(normalized.width, 7)
  strictEqual(normalized.height, 6)
  strictEqual(normalized.base64, base64)
})

test('keeps PNG and JPEG output provider-compatible', async () => {
  const png = await normalizeProviderImage(await generatedImage(4, 3, 'png'), 'image/png')
  const jpeg = await normalizeProviderImage(await generatedImage(4, 3, 'jpeg'), 'image/jpeg')
  strictEqual(png.mimeType, 'image/png')
  strictEqual(jpeg.mimeType, 'image/jpeg')
  strictEqual((await sharp(Buffer.from(png.base64, 'base64')).metadata()).format, 'png')
  strictEqual((await sharp(Buffer.from(jpeg.base64, 'base64')).metadata()).format, 'jpeg')
})

test('rejects malformed image content before a provider request', async () => {
  strictEqual(await normalizeProviderImage('aGVsbG8=', 'image/png').then(() => false, () => true), true)
})

strictEqual(MAX_PROVIDER_IMAGE_DIMENSION, 7680)
