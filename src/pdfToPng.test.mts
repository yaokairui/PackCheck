import { strictEqual } from 'node:assert'
import { describe, it } from 'node:test'
import { isPdfHeader, shouldConvertToPng } from './pdfFileDetection.ts'

describe('PDF/AI file detection', () => {
  it('recognizes a PDF by its file header even when the extension is .ai', () => {
    strictEqual(isPdfHeader(new Uint8Array([37, 80, 68, 70, 45, 49])), true)
  })

  it('converts PDF files and PDF-compatible AI files, but not regular images', () => {
    strictEqual(shouldConvertToPng({ name: 'art.ai', type: 'application/postscript' }, true), true)
    strictEqual(shouldConvertToPng({ name: 'art.pdf', type: 'application/pdf' }, false), true)
    strictEqual(shouldConvertToPng({ name: 'pack.jpg', type: 'image/jpeg' }, false), false)
  })
})
