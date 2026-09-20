import { deepStrictEqual } from 'node:assert/strict'
import { test } from 'node:test'
import bwipjs from 'bwip-js'
import sharp from 'sharp'
import { zxingBarcodeDecoder } from '../src/barcodeDecoder.ts'

async function barcode(bcid: string, text: string, rotate = false): Promise<string> {
  const png = await bwipjs.toBuffer({ bcid, text, scale: 3, height: 20, includetext: false, padding: 20 })
  const image = rotate ? await sharp(png).rotate(90).png().toBuffer() : png
  return image.toString('base64')
}

test('ZXing decodes EAN-13', async () => deepStrictEqual(await zxingBarcodeDecoder.decode(await barcode('ean13', '400638133393'), 'image/png'), [{ text: '4006381333931', format: 'EAN_13' }]))
test('ZXing decodes EAN-8', async () => deepStrictEqual(await zxingBarcodeDecoder.decode(await barcode('ean8', '9638507'), 'image/png'), [{ text: '96385074', format: 'EAN_8' }]))
test('ZXing decodes UPC-A', async () => deepStrictEqual(await zxingBarcodeDecoder.decode(await barcode('upca', '04210000526'), 'image/png'), [{ text: '042100005264', format: 'UPC_A' }]))
test('ZXing returns no retail barcode for QR code', async () => deepStrictEqual(await zxingBarcodeDecoder.decode(await barcode('qrcode', 'https://example.com'), 'image/png'), []))
test('ZXing decodes a rotated retail barcode', async () => deepStrictEqual(await zxingBarcodeDecoder.decode(await barcode('ean13', '400638133393', true), 'image/jpeg'), [{ text: '4006381333931', format: 'EAN_13' }]))

test('ZXing finds duplicate small EAN-13 barcodes in a large tiled image', async () => {
  const label = await bwipjs.toBuffer({ bcid: 'ean13', text: '694229363260', scale: 1, height: 10, includetext: false, padding: 2 })
  const canvas = sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#ffffff' } })
  const image = await canvas.composite([{ input: label, left: 140, top: 180 }, { input: label, left: 1900, top: 1200 }]).png().toBuffer()
  deepStrictEqual(await zxingBarcodeDecoder.decode(image.toString('base64'), 'image/png'), [{ text: '6942293632602', format: 'EAN_13' }])
})

test('ZXing finds tiny duplicate EAN-13 barcodes in a complex packaging-style canvas', async () => {
  const label = await bwipjs.toBuffer({ bcid: 'ean13', text: '694229363260', scale: 2, height: 12, includetext: true, padding: 4 })
  const smallLabel = await sharp(label).resize({ width: 150 }).png().toBuffer()
  const background = Buffer.from(`<svg width="1330" height="1212"><rect width="1330" height="1212" fill="#e8eef5"/><circle cx="1080" cy="180" r="210" fill="#bdd5e8"/><path d="M0 920 C260 700 420 1120 700 900 S1100 750 1330 960 L1330 1212 L0 1212Z" fill="#c6dfcf"/><rect x="70" y="80" width="420" height="260" fill="#f4c7a1" opacity=".8"/><text x="100" y="160" font-size="42" fill="#17324d">包装设计稿</text><text x="780" y="1120" font-size="32" fill="#425466">LOT 2026 / PRODUCT INFORMATION</text></svg>`)
  const image = await sharp(background).composite([
    { input: smallLabel, left: 170, top: 520 },
    { input: smallLabel, left: 1010, top: 390 },
  ]).png().toBuffer()
  deepStrictEqual(await zxingBarcodeDecoder.decode(image.toString('base64'), 'image/png'), [{ text: '6942293632602', format: 'EAN_13' }])
})
