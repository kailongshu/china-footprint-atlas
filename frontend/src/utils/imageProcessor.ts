/**
 * Client-side photo processor for zero-server GitHub storage mode.
 * - Respects mobile EXIF orientation via createImageBitmap / <img> decoding
 * - Generates dual-resolution compressed WebP (fallback JPEG for legacy Safari)
 * - Computes exact aspect_ratio and extracts file date fallback
 */

export interface ProcessedImage {
  id: string
  ext: 'webp' | 'jpg'
  largeBase64: string
  thumbBase64: string
  largeBlobUrl: string
  thumbBlobUrl: string
  aspectRatio: number
  takenAt: string | null
  largeBytes: number
  thumbBytes: number
}

const LARGE_MAX_EDGE = 1600
const THUMB_MAX_EDGE = 480

let cachedWebpSupport: boolean | null = null

function supportsWebpEncode(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    const dataUrl = canvas.toDataURL('image/webp')
    cachedWebpSupport = dataUrl.startsWith('data:image/webp')
  } catch {
    cachedWebpSupport = false
  }
  return cachedWebpSupport
}

function generateUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '')
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`
}

async function decodeImageSource(
  file: File,
): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  // Modern browsers (iOS Safari 15+, Chrome, Edge, WeChat) honor EXIF orientation in createImageBitmap
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      }
    } catch {
      // Fall through to HTMLImageElement fallback
    }
  }

  const objUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error(`无法解析图片：${file.name}`))
      el.src = objUrl
    })
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objUrl),
    }
  } catch (err) {
    URL.revokeObjectURL(objUrl)
    throw err
  }
}

async function renderResizedBlob(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxEdge: number,
  mime: string,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const longest = Math.max(srcW, srcH, 1)
  const scale = longest > maxEdge ? maxEdge / longest : 1
  const targetW = Math.max(1, Math.round(srcW * scale))
  const targetH = Math.max(1, Math.round(srcH * scale))

  const canvas = document.createElement('canvas')
  canvas.width = targetW
  canvas.height = targetH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('浏览器不支持 Canvas 绘图压缩')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, targetW, targetH)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('图片压缩导出失败'))),
      mime,
      quality,
    )
  })
  return { blob, width: targetW, height: targetH }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('读取压缩图片数据失败'))
    reader.readAsDataURL(blob)
  })
}

function formatFileDate(ts: number | undefined): string | null {
  if (!ts || !Number.isFinite(ts)) return null
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return null
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export async function processImageInBrowser(file: File): Promise<ProcessedImage> {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error(`单张图片过大（${(file.size / 1024 / 1024).toFixed(1)}MB），请控制在 25MB 以内`)
  }

  const useWebp = supportsWebpEncode()
  const mime = useWebp ? 'image/webp' : 'image/jpeg'
  const ext: 'webp' | 'jpg' = useWebp ? 'webp' : 'jpg'

  const decoded = await decodeImageSource(file)
  try {
    const large = await renderResizedBlob(
      decoded.source,
      decoded.width,
      decoded.height,
      LARGE_MAX_EDGE,
      mime,
      0.83,
    )
    const thumb = await renderResizedBlob(
      decoded.source,
      decoded.width,
      decoded.height,
      THUMB_MAX_EDGE,
      mime,
      0.78,
    )

    const [largeBase64, thumbBase64] = await Promise.all([
      blobToBase64(large.blob),
      blobToBase64(thumb.blob),
    ])

    return {
      id: generateUid(),
      ext,
      largeBase64,
      thumbBase64,
      largeBlobUrl: URL.createObjectURL(large.blob),
      thumbBlobUrl: URL.createObjectURL(thumb.blob),
      aspectRatio: Number((large.width / Math.max(large.height, 1)).toFixed(4)),
      takenAt: formatFileDate(file.lastModified),
      largeBytes: large.blob.size,
      thumbBytes: thumb.blob.size,
    }
  } finally {
    decoded.cleanup()
  }
}

/**
 * Compress a batch of files with bounded concurrency so UI stays responsive while finishing 2-3x faster.
 */
export async function processImagesConcurrently(
  files: File[],
  concurrency = 3,
  onEachDone?: (done: number, total: number) => void,
): Promise<ProcessedImage[]> {
  const results: ProcessedImage[] = new Array(files.length)
  let nextIdx = 0
  let doneCount = 0

  async function worker() {
    while (nextIdx < files.length) {
      const cur = nextIdx++
      results[cur] = await processImageInBrowser(files[cur])
      doneCount += 1
      onEachDone?.(doneCount, files.length)
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(files.length, 1)) },
    () => worker(),
  )
  await Promise.all(workers)
  return results
}
