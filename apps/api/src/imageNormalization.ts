import sharp from 'sharp'

export const MAX_PROVIDER_IMAGE_DIMENSION = 7680

export interface NormalizedProviderImage {
  base64: string
  mimeType: 'image/png' | 'image/jpeg'
  originalWidth: number
  originalHeight: number
  width: number
  height: number
  originalBytes: number
  normalizedBytes: number
  resized: boolean
}

export async function normalizeProviderImage(
  imageBase64: string,
  mimeType: string,
  maxDimension = MAX_PROVIDER_IMAGE_DIMENSION,
): Promise<NormalizedProviderImage> {
  const input = Buffer.from(imageBase64, 'base64')
  const source = sharp(input)
  const metadata = await source.metadata()
  if (!metadata.width || !metadata.height) throw new Error('Unsupported image content')

  const orientedWidth = metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8 ? metadata.height : metadata.width
  const orientedHeight = metadata.orientation && metadata.orientation >= 5 && metadata.orientation <= 8 ? metadata.width : metadata.height
  const resized = orientedWidth > maxDimension || orientedHeight > maxDimension
  const outputMimeType = mimeType.toLowerCase() === 'image/jpeg' || mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : 'image/png'

  if (!resized && !metadata.orientation) {
    return {
      base64: imageBase64,
      mimeType: outputMimeType,
      originalWidth: orientedWidth,
      originalHeight: orientedHeight,
      width: orientedWidth,
      height: orientedHeight,
      originalBytes: input.byteLength,
      normalizedBytes: input.byteLength,
      resized: false,
    }
  }

  let pipeline = source.rotate()
  if (resized) pipeline = pipeline.resize({ width: maxDimension, height: maxDimension, fit: 'inside', withoutEnlargement: true })
  const output = outputMimeType === 'image/jpeg'
    ? await pipeline.jpeg({ quality: 95 }).toBuffer({ resolveWithObject: true })
    : await pipeline.png().toBuffer({ resolveWithObject: true })
  return {
    base64: output.data.toString('base64'),
    mimeType: outputMimeType,
    originalWidth: orientedWidth,
    originalHeight: orientedHeight,
    width: output.info.width,
    height: output.info.height,
    originalBytes: input.byteLength,
    normalizedBytes: output.data.byteLength,
    resized,
  }
}
