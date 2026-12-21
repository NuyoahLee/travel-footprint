const ACCEPTED_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
])

const ACCEPTED_EXTENSION = /\.(jpe?g|png|webp|heic|heif|avif)$/i
const MAX_INPUT_BYTES = 40 * 1024 * 1024
const MAX_DIMENSION = 2000
const TARGET_BYTES = 2.6 * 1024 * 1024
const HARD_LIMIT_BYTES = 8 * 1024 * 1024
const QUALITY_STEPS = [0.86, 0.78, 0.7, 0.62, 0.54]

interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  dispose: () => void
}

export function isSupportedImageFile(file: File): boolean {
  if (file.type) return ACCEPTED_TYPES.has(file.type.toLowerCase())
  return ACCEPTED_EXTENSION.test(file.name)
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('image decode failed'))
    image.src = url
  })
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          dispose: () => bitmap.close(),
        }
      }
      bitmap.close()
    } catch {
      // Safari 等浏览器可能不支持某种格式的 createImageBitmap，换用 img 兜底。
    }
  }

  const url = URL.createObjectURL(file)
  try {
    const image = await loadImageElement(url)
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error('empty image')
    }
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => URL.revokeObjectURL(url),
    }
  } catch {
    URL.revokeObjectURL(url)
    throw new Error('这张照片无法读取，请换一张 JPG 或 PNG 照片。')
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('照片压缩失败。'))
      },
      'image/jpeg',
      quality,
    )
  })
}

/**
 * 浏览器端先把手机原图缩小并转成 JPEG，减少上传流量，也统一掉 HEIC 格式。
 * 原始文件不会离开浏览器；服务端收到的一定是统一的 JPEG/PNG/WebP。
 */
export async function prepareImageForUpload(file: File): Promise<File> {
  if (!isSupportedImageFile(file)) {
    throw new Error('仅支持 JPG、PNG、WebP 或 HEIC 格式的照片。')
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('这张原图太大了，请选择 40MB 以内的照片。')
  }

  const decoded = await decodeImage(file)
  try {
    const scale = Math.min(
      1,
      MAX_DIMENSION / Math.max(decoded.width, decoded.height),
    )
    const width = Math.max(1, Math.round(decoded.width * scale))
    const height = Math.max(1, Math.round(decoded.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前浏览器无法处理照片，请换一个浏览器试试。')

    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.fillStyle = '#fffdf8'
    context.fillRect(0, 0, width, height)
    context.drawImage(decoded.source, 0, 0, width, height)

    let output: Blob | null = null
    for (const quality of QUALITY_STEPS) {
      output = await canvasToBlob(canvas, quality)
      if (output.size <= TARGET_BYTES) break
    }
    if (!output) throw new Error('照片压缩失败，请换一张照片。')
    if (output.size > HARD_LIMIT_BYTES) {
      throw new Error('处理后的照片仍然太大，请裁剪后再上传。')
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'travel-photo'
    return new File([output], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } finally {
    decoded.dispose()
  }
}
