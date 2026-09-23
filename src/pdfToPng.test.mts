import { readFile } from 'node:fs/promises'
import { strictEqual } from 'node:assert'
import { describe, it, test } from 'node:test'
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

test('bundles the PDF.js worker through a static Vite URL import', async () => {
  const source = await readFile(new URL('./pdfToPng.ts', import.meta.url), 'utf8')

  strictEqual(
    source.includes("import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'"),
    true,
  )
  strictEqual(source.includes("import('pdfjs-dist/build/pdf.worker.min.mjs?url')"), false)
})
