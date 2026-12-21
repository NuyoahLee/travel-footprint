import type {
  AppConfig,
  AuthUser,
  Footprint,
  PlaceSearchResponse,
  SelectedPlace,
} from '@/types'

export class ApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

async function doFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init)
  } catch (error) {
    if (isAbortError(error)) throw error
    throw new ApiError('无法连接本地服务，请确认后端已经启动。')
  }
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown }
    if (typeof data.error === 'string' && data.error.trim()) return data.error
  } catch {
    // 非 JSON 错误响应，使用状态码兜底。
  }
  return `请求失败（${response.status}）`
}

async function parseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new Event('auth:expired'))
    }
    throw new ApiError(await readErrorMessage(response))
  }
  return (await response.json()) as T
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const response = await doFetch('/api/auth/me', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  if (response.status === 401) return null
  const data = await parseJson<{ user?: AuthUser }>(response)
  return data.user ?? null
}

export async function sendVerificationCode(
  email: string,
): Promise<{ message: string; devCode?: string }> {
  const response = await doFetch('/api/auth/send-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email }),
  })
  return parseJson<{ message: string; devCode?: string }>(response)
}

export async function verifyEmailCode(
  email: string,
  code: string,
): Promise<{ registrationToken: string }> {
  const response = await doFetch('/api/auth/verify-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, code }),
  })
  return parseJson<{ registrationToken: string }>(response)
}

export async function registerAccount(
  registrationToken: string,
  nickname: string,
  password: string,
): Promise<AuthUser> {
  const response = await doFetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ registrationToken, nickname, password }),
  })
  const data = await parseJson<{ user?: AuthUser }>(response)
  if (!data.user) throw new ApiError('服务返回的数据格式不正确。')
  return data.user
}

export async function loginAccount(
  email: string,
  password: string,
  remember: boolean,
): Promise<AuthUser> {
  const response = await doFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password, remember }),
  })
  const data = await parseJson<{ user?: AuthUser }>(response)
  if (!data.user) throw new ApiError('服务返回的数据格式不正确。')
  return data.user
}

export async function logoutAccount(): Promise<void> {
  const response = await doFetch('/api/auth/logout', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok && response.status !== 401) {
    throw new ApiError(await readErrorMessage(response))
  }
}

export async function getFootprints(): Promise<Footprint[]> {
  const response = await doFetch('/api/footprints', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  const data = await parseJson<{ footprints?: unknown }>(response)
  if (!Array.isArray(data.footprints)) {
    throw new ApiError('服务返回的数据格式不正确。')
  }
  return data.footprints as Footprint[]
}

export async function getAppConfig(): Promise<AppConfig> {
  const response = await doFetch('/api/config', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  const data = await parseJson<{ amap?: unknown }>(response)
  if (!data.amap || typeof data.amap !== 'object') {
    throw new ApiError('地图配置返回格式不正确。')
  }
  const amap = data.amap as {
    jsKey?: unknown
    jsKeys?: unknown
    securityCode?: unknown
  }
  const jsKey = typeof amap.jsKey === 'string' ? amap.jsKey : null
  const jsKeys = Array.isArray(amap.jsKeys)
    ? amap.jsKeys.filter(
        (value): value is string => typeof value === 'string' && value.trim() !== '',
      )
    : []
  return {
    amap: {
      jsKey,
      jsKeys: jsKeys.length ? jsKeys : jsKey ? [jsKey] : [],
      securityCode: typeof amap.securityCode === 'string' ? amap.securityCode : null,
    },
  }
}

export async function createFootprint(payload: FormData): Promise<Footprint> {
  const response = await doFetch('/api/footprints', {
    method: 'POST',
    body: payload,
    headers: { Accept: 'application/json' },
  })
  const data = await parseJson<{ footprint?: Footprint }>(response)
  if (!data.footprint) throw new ApiError('服务返回的数据格式不正确。')
  return data.footprint
}

export async function updateFootprint(id: number, payload: FormData): Promise<Footprint> {
  const response = await doFetch(`/api/footprints/${id}`, {
    method: 'PATCH',
    body: payload,
    headers: { Accept: 'application/json' },
  })
  const data = await parseJson<{ footprint?: Footprint }>(response)
  if (!data.footprint) throw new ApiError('服务返回的数据格式不正确。')
  return data.footprint
}

export async function deleteFootprint(id: number): Promise<void> {
  const response = await doFetch(`/api/footprints/${id}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    throw new ApiError(await readErrorMessage(response))
  }
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSearchResponse> {
  const params = new URLSearchParams({ q: query })
  const response = await doFetch(`/api/locations/search?${params.toString()}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const data = await parseJson<{ results?: unknown; source?: unknown }>(response)
  if (
    !Array.isArray(data.results) ||
    (data.source !== 'amap' && data.source !== 'photon')
  ) {
    throw new ApiError('地点搜索返回的数据格式不正确。')
  }
  return data as PlaceSearchResponse
}

export async function reverseGeocode(
  lng: number,
  lat: number,
  signal?: AbortSignal,
): Promise<SelectedPlace> {
  const params = new URLSearchParams({ lng: String(lng), lat: String(lat) })
  const response = await doFetch(`/api/locations/reverse?${params.toString()}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  const data = await parseJson<{ place?: unknown }>(response)
  if (!data.place || typeof data.place !== 'object') {
    throw new ApiError('地图选点返回的数据格式不正确。')
  }
  return data.place as SelectedPlace
}
