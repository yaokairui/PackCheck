const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]

interface FileDescriptor {
  name: string
  type: string
}

export function isPdfHeader(bytes: Uint8Array): boolean {
  return PDF_SIGNATURE.every((byte, index) => bytes[index] === byte)
}

export function shouldConvertToPng(file: FileDescriptor, hasPdfHeader: boolean): boolean {
  const lowerName = file.name.toLowerCase()
  const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf'
  const isAi = lowerName.endsWith('.ai')
  return isPdf || (isAi && hasPdfHeader)
}

export async function fileHasPdfHeader(file: Blob): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, PDF_SIGNATURE.length).arrayBuffer())
  return isPdfHeader(header)
}
