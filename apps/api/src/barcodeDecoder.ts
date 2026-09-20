export interface BarcodeDecode { text: string; format: string }

export interface BarcodeDecoder {
  decode(imageBase64: string, mimeType: string): Promise<BarcodeDecode[]>
}

const retailFormats = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'] as const
const MAX_SCAN_DIMENSION = 4096
const MAX_SCAN_VARIANTS = 32

function hasValidCheckDigit(value: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$/.test(value)) return false
  let sum = 0
  for (let index = value.length - 2, multiplier = 3; index >= 0; index--, multiplier = multiplier === 3 ? 1 : 3) sum += Number(value[index]) * multiplier
  return (10 - (sum % 10)) % 10 === Number(value.at(-1))
}

function expandUpcE(value: string): string | undefined {
  if (!/^\d{8}$/.test(value)) return undefined
  const [numberSystem, ...digits] = value
  const [a, b, c, d, e, sixth, check] = digits
  const body = sixth <= '2'
    ? `${numberSystem}${a}${b}${sixth}0000${c}${d}${e}`
    : sixth === '3' ? `${numberSystem}${a}${b}${c}00000${d}${e}`
      : sixth === '4' ? `${numberSystem}${a}${b}${c}${d}00000${e}`
        : `${numberSystem}${a}${b}${c}${d}${e}0000${sixth}`
  return `${body}${check}`
}

export function isValidRetailBarcode(candidate: BarcodeDecode): boolean {
  if (candidate.format === 'EAN_13') return /^\d{13}$/.test(candidate.text) && hasValidCheckDigit(candidate.text)
  if (candidate.format === 'EAN_8') return /^\d{8}$/.test(candidate.text) && hasValidCheckDigit(candidate.text)
  if (candidate.format === 'UPC_A') return /^\d{12}$/.test(candidate.text) && hasValidCheckDigit(candidate.text)
  if (candidate.format === 'UPC_E') {
    const expanded = expandUpcE(candidate.text)
    return expanded !== undefined && hasValidCheckDigit(expanded)
  }
  return false
}

export const zxingBarcodeDecoder: BarcodeDecoder = {
  async decode(imageBase64) {
    const sharp = (await import('sharp')).default
    const { MultiFormatReader, BinaryBitmap, HybridBinarizer, RGBLuminanceSource, BarcodeFormat, DecodeHintType } = await import('@zxing/library')
    const hints = new Map<any, any>([
      [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]],
      [DecodeHintType.TRY_HARDER, true],
    ])
    const source = sharp(Buffer.from(imageBase64, 'base64')).rotate().flatten({ background: '#ffffff' }).greyscale()
    const decode = async (input: Buffer): Promise<BarcodeDecode[]> => {
      const { data, info } = await sharp(input).greyscale().raw().toBuffer({ resolveWithObject: true })
      if (info.channels !== 1 || data.length !== info.width * info.height) throw new Error('invalid_luminance_input')
      const reader = new MultiFormatReader()
      reader.setHints(hints)
      const result = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(Uint8ClampedArray.from(data), info.width, info.height))))
      const format = BarcodeFormat[result.getBarcodeFormat()] ?? String(result.getBarcodeFormat())
      const candidate = { text: result.getText(), format }
      return retailFormats.includes(format as typeof retailFormats[number]) && isValidRetailBarcode(candidate) ? [candidate] : []
    }
    const oriented = await source.resize({ width: MAX_SCAN_DIMENSION, height: MAX_SCAN_DIMENSION, fit: 'inside', withoutEnlargement: true }).png().toBuffer()
    const variants: Buffer[] = [oriented]
    const metadata = await sharp(oriented).metadata()
    const width = metadata.width ?? 0
    const height = metadata.height ?? 0
    if (width > 0 && height > 0) {
      const scanWidth = width
      const scanHeight = height
      const add = (variant: Buffer) => { if (variants.length < MAX_SCAN_VARIANTS) variants.push(variant) }
      if (Math.max(scanWidth, scanHeight) <= MAX_SCAN_DIMENSION / 2) add(await sharp(oriented).resize({ width: scanWidth * 2, height: scanHeight * 2 }).png().toBuffer())
      const enhanced = await sharp(oriented).normalise().sharpen({ sigma: 1 }).png().toBuffer()
      const threshold = await sharp(oriented).normalise().threshold(180).png().toBuffer()
      add(enhanced); add(threshold)
      const sources = [oriented]
      const overlap = 0.16
      for (const source of sources) for (const grid of [2, 3, 4]) {
        for (let row = 0; row < grid && variants.length < MAX_SCAN_VARIANTS; row++) for (let column = 0; column < grid && variants.length < MAX_SCAN_VARIANTS; column++) {
          const left = Math.max(0, Math.floor(column * scanWidth / grid - (column ? scanWidth * overlap / 2 : 0)))
          const top = Math.max(0, Math.floor(row * scanHeight / grid - (row ? scanHeight * overlap / 2 : 0)))
          const tileWidth = Math.ceil(scanWidth / grid + scanWidth * overlap)
          const tileHeight = Math.ceil(scanHeight / grid + scanHeight * overlap)
          const cropped = await sharp(source).extract({ left, top, width: Math.min(tileWidth, scanWidth - left), height: Math.min(tileHeight, scanHeight - top) }).png().toBuffer()
          const tileMetadata = await sharp(cropped).metadata()
          add(await sharp(cropped).resize({ width: Math.min(MAX_SCAN_DIMENSION, (tileMetadata.width ?? tileWidth) * 2), withoutEnlargement: false }).png().toBuffer())
        }
      }
    }
    const candidates: BarcodeDecode[] = []
    for (const variant of variants) {
      let found = false
      try {
        const decoded = await decode(variant)
        candidates.push(...decoded)
        found = decoded.length > 0
      } catch (error) {
        if (error instanceof Error && error.name !== 'NotFoundException' && !error.message.includes('NotFoundException')) throw error
      }
      if (found) continue
      try { candidates.push(...await decode(await sharp(variant).rotate(90).png().toBuffer())) } catch (error) {
        if (error instanceof Error && error.name !== 'NotFoundException' && !error.message.includes('NotFoundException')) throw error
      }
    }
    return [...new Map(candidates.map(candidate => [candidate.text, candidate])).values()]
  },
}

export function reconcileBarcode(
  deterministic: BarcodeDecode[],
  vlmField: { status: 'found' | 'not_found' | 'unreadable'; value?: string },
  role: 'reference' | 'package' = 'package',
): { status: 'found' | 'not_found' | 'unreadable'; value?: string } {
  const unique = [...new Map(deterministic.map(item => [item.text, item])).values()]
  if (unique.length === 1) {
    if (role === 'reference' && vlmField.status === 'found' && vlmField.value !== unique[0].text) return { status: 'unreadable' }
    return { status: 'found', value: unique[0].text }
  }
  if (unique.length > 1) return { status: 'unreadable' }
  if (role === 'reference' && vlmField.status === 'found' && vlmField.value) return { status: 'found', value: vlmField.value }
  return vlmField.status === 'not_found' ? { status: 'not_found' } : { status: 'unreadable' }
}
