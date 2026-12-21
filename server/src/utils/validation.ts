import { HttpError } from '../errors'

function bodyRecord(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
}

/** multipart 表单中重复字段可能变成数组，统一取第一个字符串值。 */
export function pickString(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    const first = value.find((item) => typeof item === 'string')
    return typeof first === 'string' ? first : undefined
  }
  return undefined
}

function optionalText(value: unknown, maxLength: number, label: string): string | null {
  const raw = pickString(value)
  if (raw === undefined) return null
  const text = raw.trim()
  if (!text) return null
  if (text.length > maxLength) {
    throw new HttpError(400, `${label}不能超过 ${maxLength} 个字。`)
  }
  return text
}

function requiredText(value: unknown, maxLength: number, label: string): string {
  const text = optionalText(value, maxLength, label)
  if (!text) throw new HttpError(400, `请填写${label}。`)
  return text
}

function requiredNumber(value: unknown, label: string): number {
  const raw = pickString(value)
  if (raw === undefined || raw.trim() === '') {
    throw new HttpError(400, `缺少${label}。`)
  }
  const number = Number(raw)
  if (!Number.isFinite(number)) {
    throw new HttpError(400, `${label}格式不正确。`)
  }
  return number
}

function optionalDate(value: unknown): string | null {
  const raw = pickString(value)
  if (raw === undefined) return null
  const text = raw.trim()
  if (!text) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new HttpError(400, '旅行日期格式不正确，应为 YYYY-MM-DD。')
  }
  const date = new Date(`${text}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw new HttpError(400, '旅行日期不是有效的日期。')
  }
  return text
}

export interface FootprintFields {
  title: string | null
  note: string | null
  visitedAt: string | null
  placeName: string
  address: string | null
  province: string | null
  city: string | null
  district: string | null
  lng: number
  lat: number
}

export function parseFootprintFields(body: unknown): FootprintFields {
  const data = bodyRecord(body)
  const lng = requiredNumber(data.lng, '经度')
  const lat = requiredNumber(data.lat, '纬度')

  if (lng < -180 || lng > 180) throw new HttpError(400, '经度超出有效范围。')
  if (lat < -90 || lat > 90) throw new HttpError(400, '纬度超出有效范围。')

  return {
    title: optionalText(data.title, 80, '标题'),
    note: optionalText(data.note, 5000, '备注'),
    visitedAt: optionalDate(data.visitedAt),
    placeName: requiredText(data.placeName, 120, '地点'),
    address: optionalText(data.address, 260, '地址'),
    province: optionalText(data.province, 60, '省份'),
    city: optionalText(data.city, 60, '城市'),
    district: optionalText(data.district, 60, '区县'),
    lng,
    lat,
  }
}

/**
 * 更新时用于决定保留哪些旧照片。
 * 字段不存在时返回 null，表示原样保留；存在时必须是正整数数组。
 */
export function parseKeepPhotoIds(body: unknown): number[] | null {
  const data = bodyRecord(body)
  if (!('keepPhotoIds' in data)) return null

  const raw = data.keepPhotoIds
  if (typeof raw !== 'string') {
    throw new HttpError(400, '照片保留列表格式不正确。')
  }
  if (!raw.trim()) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new HttpError(400, '照片保留列表格式不正确。')
  }

  if (!Array.isArray(parsed)) {
    throw new HttpError(400, '照片保留列表格式不正确。')
  }

  const ids: number[] = []
  for (const value of parsed) {
    if (!Number.isInteger(value) || value <= 0) {
      throw new HttpError(400, '照片保留列表格式不正确。')
    }
    ids.push(value)
  }
  return [...new Set(ids)]
}

export interface PhotoOrder {
  existingIds: number[]
  newIndexes: number[]
  entries: Array<
    { kind: 'existing'; id: number } | { kind: 'new'; index: number }
  >
}

/**
 * 编辑时的最终照片顺序，例如 ["existing:12","new:0"]。
 * 前端用它表达“保留的旧照片 + 新上传照片”的整体顺序和封面。
 */
export function parsePhotoOrder(body: unknown): PhotoOrder | null {
  const data = bodyRecord(body)
  if (!('photoOrder' in data)) return null

  const raw = data.photoOrder
  if (typeof raw !== 'string') {
    throw new HttpError(400, '照片顺序格式不正确。')
  }
  if (!raw.trim()) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new HttpError(400, '照片顺序格式不正确。')
  }
  if (!Array.isArray(parsed)) {
    throw new HttpError(400, '照片顺序格式不正确。')
  }

  const existingIds: number[] = []
  const newIndexes: number[] = []
  const existingSeen = new Set<number>()
  const newSeen = new Set<number>()
  const entries: PhotoOrder['entries'] = []

  for (const token of parsed) {
    if (typeof token !== 'string') {
      throw new HttpError(400, '照片顺序格式不正确。')
    }
    const match = /^(existing|new):(\d+)$/.exec(token.trim())
    if (!match) throw new HttpError(400, '照片顺序格式不正确。')
    const kind = match[1]
    const value = Number(match[2])
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new HttpError(400, '照片顺序格式不正确。')
    }

    if (kind === 'existing') {
      if (value <= 0 || existingSeen.has(value)) {
        throw new HttpError(400, '照片顺序里有重复或无效的旧照片。')
      }
      existingSeen.add(value)
      existingIds.push(value)
      entries.push({ kind: 'existing', id: value })
    } else {
      if (newSeen.has(value)) {
        throw new HttpError(400, '照片顺序里有重复的新照片。')
      }
      newSeen.add(value)
      newIndexes.push(value)
      entries.push({ kind: 'new', index: value })
    }
  }

  return { existingIds, newIndexes, entries }
}

export function parseFootprintId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new HttpError(404, '这条足迹不存在。')
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(404, '这条足迹不存在。')
  return id
}
