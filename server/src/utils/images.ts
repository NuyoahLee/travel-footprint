import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { config } from '../config'

export const MAX_PHOTOS = 9
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export type ImageExtension = 'jpg' | 'png' | 'webp'

function isPng(buffer: Buffer): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  return buffer.length >= signature.length && signature.every((byte, index) => buffer[index] === byte)
}

/** 不信任浏览器声明的 MIME，按文件头判断真实格式。 */
export function detectImageExtension(buffer: Buffer): ImageExtension | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg'
  }
  if (isPng(buffer)) return 'png'
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

export async function ensureUploadsDir(): Promise<void> {
  await fs.mkdir(config.uploadsDir, { recursive: true })
}

export async function saveImageBuffer(buffer: Buffer, extension: ImageExtension): Promise<string> {
  await ensureUploadsDir()
  const filename = `${randomUUID()}.${extension}`
  await fs.writeFile(path.join(config.uploadsDir, filename), buffer, { flag: 'wx' })
  return filename
}

/** 只允许删除 uploads 目录下由我们生成的文件名，顺带防目录穿越。 */
export async function removeImage(filename: string): Promise<void> {
  if (!filename || path.basename(filename) !== filename) return
  try {
    await fs.unlink(path.join(config.uploadsDir, filename))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn(`[uploads] 无法删除 ${filename}:`, error)
    }
  }
}
