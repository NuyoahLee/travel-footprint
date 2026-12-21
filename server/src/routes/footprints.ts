import { Router, type Request } from 'express'
import multer from 'multer'
import type { Prisma } from '@prisma/client'
import { asyncHandler, HttpError } from '../errors'
import { currentUser } from '../middleware/auth'
import { prisma } from '../prisma'
import {
  parseFootprintFields,
  parseFootprintId,
  parseKeepPhotoIds,
  parsePhotoOrder,
} from '../utils/validation'
import {
  detectImageExtension,
  MAX_IMAGE_BYTES,
  MAX_PHOTOS,
  removeImage,
  saveImageBuffer,
  type ImageExtension,
} from '../utils/images'

const router = Router()

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: MAX_PHOTOS,
    fields: 30,
  },
})

const photoInclude = {
  photos: {
    orderBy: { sortOrder: 'asc' as const },
  },
} satisfies Prisma.FootprintInclude

type FootprintWithPhotos = Prisma.FootprintGetPayload<{ include: typeof photoInclude }>

function serializeFootprint(footprint: FootprintWithPhotos) {
  return {
    id: footprint.id,
    title: footprint.title,
    note: footprint.note,
    visitedAt: footprint.visitedAt,
    placeName: footprint.placeName,
    address: footprint.address,
    province: footprint.province,
    city: footprint.city,
    district: footprint.district,
    lng: footprint.lng,
    lat: footprint.lat,
    createdAt: footprint.createdAt.toISOString(),
    updatedAt: footprint.updatedAt.toISOString(),
    photos: footprint.photos.map((photo) => ({
      id: photo.id,
      url: `/uploads/${photo.filename}`,
      sortOrder: photo.sortOrder,
    })),
  }
}

function uploadedFiles(req: Request): Express.Multer.File[] {
  return Array.isArray(req.files) ? req.files : []
}

interface PreparedImage {
  buffer: Buffer
  extension: ImageExtension
}

function prepareImages(files: Express.Multer.File[]): PreparedImage[] {
  return files.map((file) => {
    const extension = detectImageExtension(file.buffer)
    if (!extension) {
      throw new HttpError(
        400,
        `「${file.originalname || '未命名照片'}」不是支持的图片格式，请上传 JPG、PNG 或 WebP 照片。`,
      )
    }
    return { buffer: file.buffer, extension }
  })
}

async function persistImages(images: PreparedImage[]): Promise<string[]> {
  const filenames: string[] = []
  try {
    for (const image of images) {
      filenames.push(await saveImageBuffer(image.buffer, image.extension))
    }
    return filenames
  } catch (error) {
    await removeImagesQuietly(filenames)
    throw error
  }
}

async function removeImagesQuietly(filenames: string[]): Promise<void> {
  await Promise.all(filenames.map((filename) => removeImage(filename).catch(() => undefined)))
}

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const userId = currentUser(res).id
    const footprints = await prisma.footprint.findMany({
      where: { userId },
      include: photoInclude,
      orderBy: [{ visitedAt: 'desc' }, { createdAt: 'desc' }],
    })
    res.json({ footprints: footprints.map(serializeFootprint) })
  }),
)

router.post(
  '/',
  upload.array('photos', MAX_PHOTOS),
  asyncHandler(async (req, res) => {
    const fields = parseFootprintFields(req.body)
    const files = uploadedFiles(req)
    const userId = currentUser(res).id

    if (!files.length) {
      throw new HttpError(400, '请至少上传一张照片。')
    }
    if (files.length > MAX_PHOTOS) {
      throw new HttpError(400, `每段足迹最多上传 ${MAX_PHOTOS} 张照片。`)
    }

    const images = prepareImages(files)
    const filenames = await persistImages(images)

    try {
      const footprint = await prisma.footprint.create({
        data: {
          ...fields,
          userId,
          photos: {
            create: filenames.map((filename, index) => ({
              filename,
              sortOrder: index,
            })),
          },
        },
        include: photoInclude,
      })
      res.status(201).json({ footprint: serializeFootprint(footprint) })
    } catch (error) {
      await removeImagesQuietly(filenames)
      throw error
    }
  }),
)

router.patch(
  '/:id',
  upload.array('photos', MAX_PHOTOS),
  asyncHandler(async (req, res) => {
    const id = parseFootprintId(req.params.id)
    const fields = parseFootprintFields(req.body)
    const userId = currentUser(res).id
    const existing = await prisma.footprint.findFirst({
      where: { id, userId },
      include: photoInclude,
    })
    if (!existing) throw new HttpError(404, '这条足迹不存在。')

    const requestedKeepIds = parseKeepPhotoIds(req.body)
    const requestedPhotoOrder = parsePhotoOrder(req.body)
    const keepPhotoIds =
      requestedKeepIds ??
      requestedPhotoOrder?.existingIds ??
      existing.photos.map((photo) => photo.id)
    const existingIds = new Set(existing.photos.map((photo) => photo.id))
    if (keepPhotoIds.some((photoId) => !existingIds.has(photoId))) {
      throw new HttpError(400, '照片保留列表里有不属于当前足迹的照片。')
    }

    const files = uploadedFiles(req)
    const finalPhotoCount = keepPhotoIds.length + files.length
    if (finalPhotoCount < 1) {
      throw new HttpError(400, '至少需要保留或上传一张照片。')
    }
    if (finalPhotoCount > MAX_PHOTOS) {
      throw new HttpError(400, `每段足迹最多保留 ${MAX_PHOTOS} 张照片。`)
    }

    const keptIdSet = new Set(keepPhotoIds)
    const removedPhotos = existing.photos.filter((photo) => !keptIdSet.has(photo.id))
    const images = prepareImages(files)
    const filenames = await persistImages(images)

    if (requestedPhotoOrder) {
      if (
        requestedPhotoOrder.existingIds.length !== keptIdSet.size ||
        requestedPhotoOrder.existingIds.some((photoId) => !keptIdSet.has(photoId))
      ) {
        await removeImagesQuietly(filenames)
        throw new HttpError(400, '照片顺序与要保留的旧照片不一致。')
      }
      if (
        requestedPhotoOrder.newIndexes.length !== files.length ||
        requestedPhotoOrder.newIndexes.some(
          (index) => index < 0 || index >= files.length,
        )
      ) {
        await removeImagesQuietly(filenames)
        throw new HttpError(400, '照片顺序里的新照片数量不正确。')
      }
    }

    const orderEntries =
      requestedPhotoOrder?.entries ??
      [
        ...existing.photos
          .filter((photo) => keptIdSet.has(photo.id))
          .sort((first, second) => first.sortOrder - second.sortOrder)
          .map((photo) => ({ kind: 'existing' as const, id: photo.id })),
        ...files.map((_, index) => ({ kind: 'new' as const, index })),
      ]

    try {
      const footprint = await prisma.$transaction(async (tx) => {
        await tx.footprint.update({
          where: { id },
          data: fields,
        })
        if (removedPhotos.length > 0) {
          await tx.photo.deleteMany({
            where: {
              footprintId: id,
              id: { in: removedPhotos.map((photo) => photo.id) },
            },
          })
        }
        for (const [position, entry] of orderEntries.entries()) {
          if (entry.kind === 'existing') {
            await tx.photo.update({
              where: { id: entry.id },
              data: { sortOrder: position },
            })
          } else {
            await tx.photo.create({
              data: {
                footprintId: id,
                filename: filenames[entry.index],
                sortOrder: position,
              },
            })
          }
        }
        return tx.footprint.findUniqueOrThrow({
          where: { id },
          include: photoInclude,
        })
      })

      await removeImagesQuietly(removedPhotos.map((photo) => photo.filename))
      res.json({ footprint: serializeFootprint(footprint) })
    } catch (error) {
      await removeImagesQuietly(filenames)
      throw error
    }
  }),
)

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = parseFootprintId(req.params.id)
    const userId = currentUser(res).id
    const existing = await prisma.footprint.findFirst({
      where: { id, userId },
      include: photoInclude,
    })
    if (!existing) throw new HttpError(404, '这条足迹不存在。')

    await prisma.footprint.delete({ where: { id } })
    await removeImagesQuietly(existing.photos.map((photo) => photo.filename))
    res.status(204).end()
  }),
)

export default router
