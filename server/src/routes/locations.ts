import { Router } from 'express'
import { asyncHandler, HttpError } from '../errors'
import { config } from '../config'

const router = Router()

type SearchSource = 'amap' | 'photon'

interface PlaceResult {
  id: string
  name: string
  address: string
  province: string | null
  city: string | null
  district: string | null
  lng: number
  lat: number
  source: SearchSource
}

interface SearchResponse {
  results: PlaceResult[]
  source: SearchSource
}

const SOURCE_CACHE_TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { expiresAt: number; value: SearchResponse }>()
const reverseCache = new Map<
  string,
  { expiresAt: number; value: GeocodePlace }
>()

const photonQueue: { tail: Promise<void>; lastStartedAt: number } = {
  tail: Promise.resolve(),
  lastStartedAt: 0,
}

const PHOTON_MIN_INTERVAL_MS = 700
const AMAP_ENDPOINT = 'https://restapi.amap.com/v3/place/text'
const AMAP_REVERSE_ENDPOINT = 'https://restapi.amap.com/v3/geocode/regeo'
const PHOTON_ENDPOINT = 'https://photon.komoot.io/api/'

const provinceByAbbreviation: Record<string, string> = {
  BJ: '北京市',
  TJ: '天津市',
  HE: '河北省',
  SX: '山西省',
  NM: '内蒙古自治区',
  LN: '辽宁省',
  JL: '吉林省',
  HL: '黑龙江省',
  SH: '上海市',
  JS: '江苏省',
  ZJ: '浙江省',
  AH: '安徽省',
  FJ: '福建省',
  JX: '江西省',
  SD: '山东省',
  HA: '河南省',
  HB: '湖北省',
  HN: '湖南省',
  GD: '广东省',
  GX: '广西壮族自治区',
  HI: '海南省',
  CQ: '重庆市',
  SC: '四川省',
  GZ: '贵州省',
  YN: '云南省',
  XZ: '西藏自治区',
  SN: '陕西省',
  GS: '甘肃省',
  QH: '青海省',
  NX: '宁夏回族自治区',
  XJ: '新疆维吾尔自治区',
  TW: '台湾省',
  HK: '香港特别行政区',
  MO: '澳门特别行政区',
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .join(' ')
  }
  return ''
}

function joinAddress(parts: Array<string | null | undefined>): string {
  const result: string[] = []
  for (const part of parts) {
    const text = part?.trim()
    if (text && !result.includes(text)) result.push(text)
  }
  return result.join(' ')
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function parseCoordinate(value: string, label: string): number {
  const coordinate = Number(value)
  if (!Number.isFinite(coordinate)) throw new Error(`${label} 不是有效数字`)
  return coordinate
}

async function fetchJson(
  url: string,
  options: RequestInit,
  timeoutMs = 6000,
): Promise<unknown> {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }
  return response.json()
}

interface AmapPoi {
  id?: string
  name?: unknown
  pname?: unknown
  cityname?: unknown
  adname?: unknown
  address?: unknown
  location?: unknown
}

interface AmapResponse {
  status?: string
  info?: string
  pois?: AmapPoi[]
}

interface GeocodePlace {
  name: string
  address: string
  province: string | null
  city: string | null
  district: string | null
  lng: number
  lat: number
}

interface AmapRegeocodePoi {
  name?: unknown
  address?: unknown
  distance?: unknown
}

interface AmapRegeocodeResponse {
  status?: string
  info?: string
  regeocode?: {
    formatted_address?: unknown
    addressComponent?: {
      province?: unknown
      city?: unknown
      district?: unknown
      township?: unknown
      street?: unknown
      number?: unknown
    }
    pois?: AmapRegeocodePoi[]
  }
}

async function searchAmap(query: string, key: string): Promise<PlaceResult[]> {
  const params = new URLSearchParams({
    key,
    keywords: query,
    offset: '10',
    page: '1',
    extensions: 'all',
  })
  const data = (await fetchJson(`${AMAP_ENDPOINT}?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  })) as AmapResponse

  if (data.status !== '1') {
    throw new Error(`高德搜索返回错误: ${data.info || 'unknown error'}`)
  }

  const results: PlaceResult[] = []
  for (const [index, poi] of (data.pois ?? []).entries()) {
    const location = asText(poi.location)
    const [lngRaw, latRaw] = location.split(',')
    if (!lngRaw || !latRaw) continue
    const name = asText(poi.name)
    if (!name) continue

    let lng: number
    let lat: number
    try {
      lng = parseCoordinate(lngRaw, '经度')
      lat = parseCoordinate(latRaw, '纬度')
    } catch {
      continue
    }

    const province = asText(poi.pname) || null
    const city = asText(poi.cityname) || province
    const district = asText(poi.adname) || null
    const address = joinAddress([
      asText(poi.pname),
      asText(poi.cityname),
      asText(poi.adname),
      asText(poi.address),
    ])

    results.push({
      id: `amap-${asText(poi.id) || `${index}-${lng}-${lat}`}`,
      name,
      address: address || joinAddress([province, city, district]) || name,
      province,
      city,
      district,
      lng,
      lat,
      source: 'amap',
    })
  }
  return results
}

function parseDistance(value: unknown): number | null {
  const text = asText(value)
  if (!text) return null
  const distance = Number.parseFloat(text)
  return Number.isFinite(distance) ? distance : null
}

async function reverseAmap(
  lng: number,
  lat: number,
  key: string,
): Promise<GeocodePlace> {
  const params = new URLSearchParams({
    key,
    location: `${lng.toFixed(6)},${lat.toFixed(6)}`,
    extensions: 'all',
    radius: '300',
  })
  const data = (await fetchJson(`${AMAP_REVERSE_ENDPOINT}?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  })) as AmapRegeocodeResponse

  if (data.status !== '1') {
    throw new Error(`高德逆地理编码返回错误: ${data.info || 'unknown error'}`)
  }
  if (!data.regeocode) {
    throw new HttpError(404, '这个位置暂时无法识别出地址。')
  }

  const component = data.regeocode.addressComponent ?? {}
  const province = asText(component.province) || null
  const city = asText(component.city) || province
  const district = asText(component.district) || null
  const township = asText(component.township) || null
  const street = asText(component.street) || null
  const number = asText(component.number) || null
  const formatted = asText(data.regeocode.formatted_address)
  const fallbackName =
    township || district || city || province || '地图上的位置'

  const nearestPoi = [...(data.regeocode.pois ?? [])]
    .map((poi) => ({ poi, distance: parseDistance(poi.distance) }))
    .sort(
      (first, second) =>
        (first.distance ?? Number.POSITIVE_INFINITY) -
        (second.distance ?? Number.POSITIVE_INFINITY),
    )[0]
  const poiName =
    nearestPoi &&
    (nearestPoi.distance === null || nearestPoi.distance <= 300)
      ? asText(nearestPoi.poi.name)
      : ''

  return {
    name: poiName || fallbackName,
    address:
      formatted ||
      joinAddress([province, city, district, township, street, number]) ||
      fallbackName,
    province,
    city,
    district,
    lng,
    lat,
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: unknown }
  properties?: {
    name?: unknown
    street?: unknown
    district?: unknown
    city?: unknown
    county?: unknown
    state?: unknown
    countrycode?: unknown
    osm_type?: unknown
    osm_id?: unknown
  }
}

interface PhotonResponse {
  features?: PhotonFeature[]
}

async function searchPhoton(query: string): Promise<PlaceResult[]> {
  const result = await enqueuePhoton(async () => {
    const params = new URLSearchParams({
      q: query,
      limit: '20',
    })
    return (await fetchJson(`${PHOTON_ENDPOINT}?${params.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TravelFootprintWall/1.0 (local single-user course project)',
      },
    })) as PhotonResponse
  })

  const results: PlaceResult[] = []
  const seen = new Set<string>()

  for (const feature of result.features ?? []) {
    const properties = feature.properties ?? {}
    if (asText(properties.countrycode).toUpperCase() !== 'CN') continue

    const name = asText(properties.name) || asText(properties.street) || asText(properties.city)
    if (!name) continue

    const rawCoordinates = Array.isArray(feature.geometry?.coordinates)
      ? feature.geometry.coordinates
      : []
    const lng = Number(rawCoordinates[0])
    const lat = Number(rawCoordinates[1])
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue

    const stateText = asText(properties.state)
    const province = provinceByAbbreviation[stateText.toUpperCase()] || stateText || null
    const city = asText(properties.city) || asText(properties.county) || province
    const district = asText(properties.district) || asText(properties.county) || null
    const address = joinAddress([
      province,
      asText(properties.city),
      asText(properties.district),
      asText(properties.street),
    ])
    const osmType = asText(properties.osm_type)
    const osmId = asText(properties.osm_id)
    const dedupeKey = `${osmType || 'p'}-${osmId || `${lng},${lat}`}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    results.push({
      id: `photon-${dedupeKey}`,
      name,
      address: address || name,
      province,
      city,
      district,
      lng,
      lat,
      source: 'photon',
    })
    if (results.length >= 8) break
  }

  return results
}

async function enqueuePhoton<T>(job: () => Promise<T>): Promise<T> {
  const previous = photonQueue.tail
  let release: () => void = () => undefined
  photonQueue.tail = new Promise<void>((resolve) => {
    release = resolve
  })

  await previous
  try {
    const wait = Math.max(
      0,
      photonQueue.lastStartedAt + PHOTON_MIN_INTERVAL_MS - Date.now(),
    )
    if (wait > 0) await sleep(wait)
    photonQueue.lastStartedAt = Date.now()
    return await job()
  } finally {
    release()
  }
}

async function searchPlaces(query: string): Promise<SearchResponse> {
  for (const key of config.amapKeys) {
    try {
      const results = await searchAmap(query, key)
      if (results.length > 0) return { results, source: 'amap' }
    } catch (error) {
      console.warn('[locations] 高德搜索失败，尝试下一个 Key 或 Photon：', error)
    }
  }

  try {
    const results = await searchPhoton(query)
    return { results, source: 'photon' }
  } catch (error) {
    console.warn('[locations] Photon 搜索失败：', error)
    throw new HttpError(502, '地点搜索暂时不可用，请检查网络后重试。')
  }
}

router.get(
  '/search',
  asyncHandler(async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (!query) throw new HttpError(400, '请输入要搜索的地点。')
    if (query.length > 80) throw new HttpError(400, '搜索内容太长了，请缩短一点。')

    const cacheKey = query.toLocaleLowerCase('zh-CN')
    const cached = cache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.value)
      return
    }

    const value = await searchPlaces(query)
    if (cache.size > 100) cache.clear()
    cache.set(cacheKey, { value, expiresAt: Date.now() + SOURCE_CACHE_TTL_MS })
    res.json(value)
  }),
)

router.get(
  '/reverse',
  asyncHandler(async (req, res) => {
    const lngText = typeof req.query.lng === 'string' ? req.query.lng.trim() : ''
    const latText = typeof req.query.lat === 'string' ? req.query.lat.trim() : ''
    if (!lngText || !latText) throw new HttpError(400, '缺少经度或纬度。')

    const lng = Number(lngText)
    const lat = Number(latText)
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
      throw new HttpError(400, '经纬度格式不正确。')
    }
    if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
      throw new HttpError(400, '经纬度超出了地图范围。')
    }
    if (!config.amapKeys.length) {
      throw new HttpError(503, '还没有配置高德 Web服务 Key，暂时无法识别地图地址。')
    }

    const cacheKey = `${lng.toFixed(5)},${lat.toFixed(5)}`
    const cached = reverseCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ place: cached.value })
      return
    }

    let place: GeocodePlace | null = null
    let lastError: unknown = null
    for (const key of config.amapKeys) {
      try {
        place = await reverseAmap(lng, lat, key)
        break
      } catch (error) {
        lastError = error
        console.warn('[locations] 高德逆地理编码失败，尝试下一个 Key：', error)
      }
    }

    if (!place) {
      console.warn('[locations] 高德逆地理编码失败：', lastError)
      throw new HttpError(502, '暂时无法识别这个位置的地址，请再试一次。')
    }

    if (reverseCache.size > 150) reverseCache.clear()
    reverseCache.set(cacheKey, {
      value: place,
      expiresAt: Date.now() + SOURCE_CACHE_TTL_MS,
    })
    res.json({ place })
  }),
)

export default router
