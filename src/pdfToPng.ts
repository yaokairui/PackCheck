const MIN_SHORT_EDGE = 1600
const MAX_LONG_EDGE = 4096
const MIN_RENDER_SCALE = 2

function renderScale(width: number, height: number): number {
  const shortEdge = Math.min(width, height)
  const longEdge = Math.max(width, height)
  const highResolutionScale = Math.max(MIN_RENDER_SCALE, MIN_SHORT_EDGE / shortEdge)
  return Math.min(highResolutionScale, MAX_LONG_EDGE / longEdge)
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) {
        resolve(blob)
      } else {
        reject(new Error('无法生成 PNG 图片'))
      }
    }, 'image/png')
  })
}

export async function convertPdfFirstPageToPng(file: File): Promise<File> {
  const [pdfjs, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })

  try {
    const pdf = await loadingTask.promise
    const page = await pdf.getPage(1)
    const baseViewport = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: renderScale(baseViewport.width, baseViewport.height) })
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')

    if (!context) {
      throw new Error('当前环境不支持 Canvas 渲染')
    }

    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)

    await page.render({
      canvas,
      canvasContext: context,
      viewport,
      background: '#ffffff',
    }).promise

    const png = await canvasToPng(canvas)
    const outputName = file.name.replace(/\.(?:ai|pdf)$/i, '') || '包装图片'
    return new File([png], `${outputName}.png`, { type: 'image/png' })
  } finally {
    await loadingTask.destroy()
  }
}
