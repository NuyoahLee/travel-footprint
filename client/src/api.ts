import type {
  AppConfig,
  AuthUser,
  FriendProfile,
  FriendRelationship,
  Footprint,
  FootprintAccessMode,
  FootprintVisibility,
  Photo,
  PlaceResult,
  PlaceSearchResponse,
  SelectedPlace,
} from '@/types'
import {
  clearRememberFlags,
  isTemporarySessionExpired,
  markSessionRemember,
  supabase,
} from '@/lib/supabase'
import { loadAmap } from '@/utils/amap'
import { MAPTILER_KEY } from '@/lib/maptiler'
import { gcj02ToWgs84, isTaiwanCoordinate } from '@/utils/coords'

export class ApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

const PHOTO_BUCKET = 'footprints'
const NETWORK_ERROR_MESSAGE = '网络连接不稳定，请检查网络后重试。'

function errorText(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) {
      if (
        /abort|timeout|timed out|failed to fetch|networkerror|load failed|network request failed/i.test(
          message,
        )
      ) {
        return NETWORK_ERROR_MESSAGE
      }
      return message
    }
  }
  return fallback
}

function toNullableText(value: FormDataEntryValue | null): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function toRequiredText(value: FormDataEntryValue | null, label: string): string {
  const text = toNullableText(value)
  if (!text) throw new ApiError(`缺少${label}。`)
  return text
}

function toNumber(value: FormDataEntryValue | null, label: string): number {
  const text = toNullableText(value)
  if (!text) throw new ApiError(`缺少${label}。`)
  const number = Number(text)
  if (!Number.isFinite(number)) throw new ApiError(`${label}格式不正确。`)
  return number
}

function footprintFieldsFromForm(form: FormData) {
  const lng = toNumber(form.get('lng'), '经度')
  const lat = toNumber(form.get('lat'), '纬度')
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) {
    throw new ApiError('经纬度超出有效范围。')
  }
  const visibility: FootprintVisibility =
    form.get('visibility') === 'private' ? 'private' : 'friends'
  const coordSystem = form.get('coordSystem') === 'wgs84' ? 'wgs84' : 'gcj02'
  return {
    title: toNullableText(form.get('title')),
    note: toNullableText(form.get('note')),
    visitedAt: toNullableText(form.get('visitedAt')),
    placeName: toRequiredText(form.get('placeName'), '地点'),
    address: toNullableText(form.get('address')),
    province: toNullableText(form.get('province')),
    city: toNullableText(form.get('city')),
    district: toNullableText(form.get('district')),
    country: toNullableText(form.get('country')),
    lng,
    lat,
    visibility,
    coord_system: coordSystem,
  }
}

function parseIdArray(raw: unknown): number[] | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    return parsed.filter((value): value is number => Number.isInteger(value))
  } catch {
    return null
  }
}

function parsePhotoOrder(
  raw: unknown,
): Array<{ kind: 'existing'; id: number } | { kind: 'new'; index: number }> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const entries: Array<
      { kind: 'existing'; id: number } | { kind: 'new'; index: number }
    > = []
    for (const token of parsed) {
      if (typeof token !== 'string') return null
      const match = /^(existing|new):(\d+)$/.exec(token.trim())
      if (!match) return null
      const value = Number(match[2])
      if (!Number.isSafeInteger(value)) return null
      if (match[1] === 'existing') entries.push({ kind: 'existing', id: value })
      else entries.push({ kind: 'new', index: value })
    }
    return entries
  } catch {
    return null
  }
}

function filesFromForm(form: FormData): File[] {
  return form
    .getAll('photos')
    .filter((value): value is File => value instanceof File && value.size > 0)
}

function photoExtension(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase()
  if (fromName && /^(jpe?g|png|webp)$/.test(fromName)) {
    return fromName === 'jpeg' ? 'jpg' : fromName
  }
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  return 'jpg'
}

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser()
  if (error || !data.user) throw new ApiError('请先登录。')
  return data.user.id
}

async function uploadPhotos(files: File[], userId: string): Promise<string[]> {
  const paths: string[] = []
  try {
    for (const file of files) {
      const path = `${userId}/${crypto.randomUUID()}.${photoExtension(file)}`
      const { error } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false })
      if (error) throw new ApiError(errorText(error, '照片上传失败，请稍后重试。'))
      paths.push(path)
    }
    return paths
  } catch (error) {
    if (paths.length) {
      await supabase.storage.from(PHOTO_BUCKET).remove(paths).catch(() => undefined)
    }
    throw error
  }
}

async function removeStoragePaths(paths: string[]): Promise<void> {
  if (!paths.length) return
  await supabase.storage.from(PHOTO_BUCKET).remove(paths).catch(() => undefined)
}

async function signedUrlMap(paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map()
  const { data, error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .createSignedUrls(paths, 60 * 60 * 24 * 7)
  if (error) throw new ApiError(errorText(error, '照片地址获取失败，请稍后重试。'))
  return new Map(
    (data ?? [])
      .filter((item) => item.path && item.signedUrl)
      .map((item) => [item.path as string, item.signedUrl as string]),
  )
}

type PhotoRow = {
  id: number
  storage_path: string
  sort_order: number
}

type FootprintRow = {
  id: number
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
  createdAt: string
  updatedAt: string
  visibility: FootprintVisibility
  wall_order: number | null
  country: string | null
  coord_system: string
  photos?: PhotoRow[] | null
}

function mapFootprint(
  row: FootprintRow,
  urls: Map<string, string>,
): Footprint {
  const photos: Photo[] = [...(row.photos ?? [])]
    .sort((first, second) => first.sort_order - second.sort_order)
    .map((photo) => ({
      id: photo.id,
      url: urls.get(photo.storage_path) ?? '',
      sortOrder: photo.sort_order,
    }))
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    visitedAt: row.visitedAt,
    placeName: row.placeName,
    address: row.address,
    province: row.province,
    city: row.city,
    district: row.district,
    lng: row.lng,
    lat: row.lat,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    photos,
    visibility: row.visibility,
    wallOrder: row.wall_order,
    country: row.country,
    coordSystem: row.coord_system === 'wgs84' ? 'wgs84' : 'gcj02',
  }
}

function sortFootprints(rows: FootprintRow[]): FootprintRow[] {
  return [...rows].sort((first, second) => {
    const firstOrder = first.wall_order
    const secondOrder = second.wall_order
    if (firstOrder !== null && secondOrder !== null) {
      if (firstOrder !== secondOrder) return firstOrder - secondOrder
    } else if (firstOrder === null && secondOrder !== null) {
      return -1
    } else if (firstOrder !== null && secondOrder === null) {
      return 1
    }
    if (first.visitedAt && second.visitedAt) {
      const dateOrder = second.visitedAt.localeCompare(first.visitedAt)
      if (dateOrder !== 0) return dateOrder
    } else if (first.visitedAt) {
      return -1
    } else if (second.visitedAt) {
      return 1
    }
    return second.createdAt.localeCompare(first.createdAt)
  })
}

async function mapFootprintRows(rows: FootprintRow[]): Promise<Footprint[]> {
  const paths = rows.flatMap((row) =>
    (row.photos ?? []).map((photo) => photo.storage_path),
  )
  const urls = await signedUrlMap(paths)
  return rows.map((row) => mapFootprint(row, urls))
}

export async function getAppConfig(): Promise<AppConfig> {
  const keys = [
    import.meta.env.VITE_AMAP_JS_KEY?.trim(),
    import.meta.env.VITE_AMAP_BACKUP_KEY?.trim(),
  ].filter((value): value is string => Boolean(value))
  const uniqueKeys = [...new Set(keys)]
  return {
    amap: {
      jsKey: uniqueKeys[0] ?? null,
      jsKeys: uniqueKeys,
      securityCode: import.meta.env.VITE_AMAP_SECURITY_CODE?.trim() || null,
    },
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  if (isTemporarySessionExpired()) {
    await supabase.auth.signOut().catch(() => undefined)
    clearRememberFlags()
    return null
  }
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new ApiError(errorText(error, '读取登录状态失败。'))
  if (!data.session) return null
  const profile = await getProfile(data.session.user.id)
  if (!profile) {
    await supabase.auth.signOut().catch(() => undefined)
    clearRememberFlags()
    return null
  }
  return syncProfileEmail(profile, data.session.user.email)
}

async function syncProfileEmail(
  profile: AuthUser,
  authEmail: string | undefined,
): Promise<AuthUser> {
  if (!authEmail || profile.email.toLowerCase() === authEmail.toLowerCase()) return profile
  const { error } = await supabase
    .from('profiles')
    .update({ email: authEmail })
    .eq('id', profile.id)
  if (error) {
    throw new ApiError(errorText(error, '同步账号邮箱失败，请稍后重试。'))
  }
  profile.email = authEmail
  return profile
}

export async function getProfile(userId: string): Promise<AuthUser | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, nickname, avatar_path, wall_background_path, footprint_access')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new ApiError(errorText(error, '读取账号信息失败。'))
  if (!data) return null
  let avatarUrl: string | null = null
  let wallBackgroundUrl: string | null = null
  const imagePaths = [data.avatar_path, data.wall_background_path].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  )
  if (imagePaths.length) {
    try {
      const urls = await signedUrlMap(imagePaths)
      avatarUrl = (data.avatar_path && urls.get(data.avatar_path)) || null
      wallBackgroundUrl =
        (data.wall_background_path && urls.get(data.wall_background_path)) || null
    } catch {
      avatarUrl = null
      wallBackgroundUrl = null
    }
  }
  return {
    id: data.id,
    email: data.email,
    nickname: data.nickname,
    avatarUrl,
    wallBackgroundUrl,
    footprintAccess: data.footprint_access ?? 'all_friends',
  }
}

export async function sendRegisterCode(email: string): Promise<void> {
  const { data, error } = await supabase.rpc('email_registered', { p_email: email })
  if (error) throw new ApiError(errorText(error, '验证码服务暂时不可用。'))
  if (data === true) {
    throw new ApiError('这个 QQ 邮箱已经注册过了，可以直接登录。')
  }
  const { error: sendError } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true },
  })
  if (sendError) {
    throw new ApiError(errorText(sendError, '验证码发送失败，请稍后重试。'))
  }
}

export async function verifyRegisterCode(
  email: string,
  code: string,
): Promise<{ existing: boolean; user: AuthUser | null }> {
  const { error } = await supabase.auth.verifyOtp({
    email,
    token: code,
    type: 'email',
  })
  if (error) {
    const message = errorText(error, '验证码不正确或已过期，请重新获取。')
    throw new ApiError(
      message === NETWORK_ERROR_MESSAGE ? message : '验证码不正确或已过期，请重新获取。',
    )
  }
  const { data } = await supabase.auth.getUser()
  if (!data.user) throw new ApiError('验证通过，但登录状态创建失败，请重试。')
  const profile = await getProfile(data.user.id)
  if (profile) {
    markSessionRemember(true)
    return { existing: true, user: profile }
  }
  return { existing: false, user: null }
}

export async function completeRegistration(
  nickname: string,
  password: string,
): Promise<AuthUser> {
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) {
    throw new ApiError('注册状态已过期，请重新验证邮箱。')
  }
  const user = userData.user
  const { data: nicknameAvailable, error: nicknameCheckError } = await supabase.rpc(
    'nickname_available',
    { p_nickname: nickname },
  )
  if (nicknameCheckError) {
    throw new ApiError(errorText(nicknameCheckError, '昵称检查失败，请稍后重试。'))
  }
  if (nicknameAvailable === false) {
    throw new ApiError('这个昵称已经被使用了，请换一个。')
  }
  const { error: passwordError } = await supabase.auth.updateUser({
    password,
    data: { nickname },
  })
  if (passwordError) {
    throw new ApiError(errorText(passwordError, '密码设置失败，请稍后重试。'))
  }
  const profile: AuthUser = {
    id: user.id,
    email: user.email ?? '',
  nickname,
  avatarUrl: null,
  wallBackgroundUrl: null,
  footprintAccess: 'all_friends',
  }
  const { error: profileError } = await supabase.from('profiles').upsert(
    { id: user.id, email: profile.email, nickname },
    { onConflict: 'id' },
  )
  if (profileError) {
    if (
      profileError.code === '23505' ||
      /duplicate key|unique constraint/i.test(profileError.message ?? '')
    ) {
      throw new ApiError('这个昵称已经被使用了，请换一个。')
    }
    throw new ApiError(errorText(profileError, '账号信息保存失败，请稍后重试。'))
  }
  markSessionRemember(true)
  return profile
}

export async function loginAccount(
  email: string,
  password: string,
  remember: boolean,
): Promise<AuthUser> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error || !data.user) {
    const message = errorText(error, '邮箱或密码不正确。')
    throw new ApiError(
      message === NETWORK_ERROR_MESSAGE ? message : '邮箱或密码不正确。',
    )
  }
  const profile = await getProfile(data.user.id)
  if (!profile) {
    await supabase.auth.signOut().catch(() => undefined)
    throw new ApiError('账号尚未完成注册，请重新验证邮箱。')
  }
  markSessionRemember(remember)
  return syncProfileEmail(profile, data.user.email)
}

export async function logoutAccount(): Promise<void> {
  await supabase.auth.signOut().catch(() => undefined)
  clearRememberFlags()
}

async function replaceProfileImage(
  file: File,
  folder: 'avatar' | 'wall',
  field: 'avatar_path' | 'wall_background_path',
  label: string,
): Promise<AuthUser> {
  const userId = await requireUserId()
  const path = `${userId}/${folder}/${crypto.randomUUID()}.${photoExtension(file)}`
  const { error: uploadError } = await supabase.storage
    .from(PHOTO_BUCKET)
    .upload(path, file, {
      contentType: file.type || 'image/jpeg',
      upsert: false,
    })
  if (uploadError) {
    throw new ApiError(errorText(uploadError, `${label}上传失败，请稍后重试。`))
  }

  const { data: existing, error: readError } = await supabase
    .from('profiles')
    .select(field)
    .eq('id', userId)
    .maybeSingle()
  if (readError) {
    await removeStoragePaths([path])
    throw new ApiError(errorText(readError, `读取${label}信息失败，请稍后重试。`))
  }

  const { error: updateError } = await supabase
    .from('profiles')
    .update({ [field]: path })
    .eq('id', userId)
  if (updateError) {
    await removeStoragePaths([path])
    throw new ApiError(errorText(updateError, `${label}保存失败，请稍后重试。`))
  }

  const previousPath = (existing as Record<string, unknown> | null)?.[field]
  if (typeof previousPath === 'string' && previousPath !== path) {
    await removeStoragePaths([previousPath])
  }

  const profile = await getProfile(userId)
  if (!profile) throw new ApiError(`${label}保存后读取账号信息失败，请刷新页面。`)
  return profile
}

export async function updateProfileAvatar(file: File): Promise<AuthUser> {
  return replaceProfileImage(file, 'avatar', 'avatar_path', '头像')
}

export async function updateProfileWallBackground(file: File): Promise<AuthUser> {
  return replaceProfileImage(file, 'wall', 'wall_background_path', '照片墙背景')
}

export async function getFootprintViewerIds(): Promise<string[]> {
  const { data, error } = await supabase
    .from('profile_footprint_viewers')
    .select('viewer_id')
  if (error) throw new ApiError(errorText(error, '读取足迹访问名单失败，请稍后重试。'))
  return (data ?? []).map((row: { viewer_id: string }) => row.viewer_id)
}

export async function updateFootprintAccess(
  mode: FootprintAccessMode,
  viewerIds: string[],
): Promise<AuthUser> {
  const { error } = await supabase.rpc('set_footprint_access', {
    p_mode: mode,
    p_viewer_ids: viewerIds,
  })
  if (error) throw new ApiError(errorText(error, '保存足迹访问范围失败，请稍后重试。'))
  const profile = await getProfile(await requireUserId())
  if (!profile) throw new ApiError('保存访问范围后读取账号信息失败，请刷新页面。')
  return profile
}

export async function changeAccountPassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user?.email) {
    throw new ApiError('登录状态已失效，请重新登录后再修改密码。')
  }
  const { error: reauthError } = await supabase.auth.signInWithPassword({
    email: userData.user.email,
    password: currentPassword,
  })
  if (reauthError) {
    const message = errorText(reauthError, '当前密码不正确。')
    throw new ApiError(
      message === NETWORK_ERROR_MESSAGE ? message : '当前密码不正确。',
    )
  }
  const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
  if (updateError) throw new ApiError(errorText(updateError, '修改密码失败，请稍后重试。'))
}

export async function sendEmailChangeRequest(newEmail: string): Promise<void> {
  const { data: registered, error: checkError } = await supabase.rpc('email_registered', {
    p_email: newEmail,
  })
  if (checkError) throw new ApiError(errorText(checkError, '检查新邮箱失败，请稍后重试。'))
  if (registered === true) throw new ApiError('这个 QQ 邮箱已经注册过了，换一个试试。')
  const { data: userData } = await supabase.auth.getUser()
  if (userData.user?.email?.toLowerCase() === newEmail.toLowerCase()) {
    throw new ApiError('新邮箱不能和当前邮箱相同。')
  }
  const { error } = await supabase.auth.updateUser({ email: newEmail })
  if (error) throw new ApiError(errorText(error, '发送换绑邮件失败，请稍后重试。'))
}

export async function verifyEmailChangeRequest(
  newEmail: string,
  code: string,
): Promise<AuthUser> {
  const { error } = await supabase.auth.verifyOtp({
    email: newEmail,
    token: code,
    type: 'email_change',
  })
  if (error) {
    const message = errorText(error, '验证码不正确或已过期，请重试。')
    throw new ApiError(
      message === NETWORK_ERROR_MESSAGE ? message : '验证码不正确或已过期，请重试。',
    )
  }
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) {
    throw new ApiError('邮箱验证通过，但登录状态读取失败，请重新登录。')
  }
  const email = userData.user.email ?? newEmail
  const { error: profileError } = await supabase
    .from('profiles')
    .update({ email })
    .eq('id', userData.user.id)
  if (profileError) {
    throw new ApiError(errorText(profileError, '邮箱换绑成功，但账号资料同步失败，请刷新页面。'))
  }
  const profile = await getProfile(userData.user.id)
  if (!profile) throw new ApiError('换绑后读取账号信息失败，请刷新页面。')
  return profile
}

export async function searchProfiles(query: string): Promise<FriendProfile[]> {
  const term = query.trim()
  if (!term) return []
  const { data, error } = await supabase.rpc('search_profiles', { p_search: term })
  if (error) throw new ApiError(errorText(error, '搜索好友失败，请稍后重试。'))
  return (data ?? []).map((row: { id: string; nickname: string }) => ({
    id: row.id,
    nickname: row.nickname,
  }))
}

export async function listFriendships(): Promise<FriendRelationship[]> {
  const { data, error } = await supabase.rpc('list_friendships')
  if (error) throw new ApiError(errorText(error, '读取好友列表失败，请稍后重试。'))
  return (data ?? []).map(
    (row: {
      friendship_id: string
      other_id: string
      other_nickname: string
      status: 'pending' | 'accepted'
      direction: 'incoming' | 'outgoing' | 'accepted'
      created_at: string
    }) => ({
      id: row.friendship_id,
      otherId: row.other_id,
      otherNickname: row.other_nickname,
      status: row.status,
      direction: row.direction,
      createdAt: row.created_at,
    }),
  )
}

export async function sendFriendRequest(targetId: string): Promise<'pending' | 'accepted'> {
  const { data, error } = await supabase.rpc('send_friend_request', {
    p_target_id: targetId,
  })
  if (error) throw new ApiError(errorText(error, '发送好友申请失败，请稍后重试。'))
  return data === 'accepted' ? 'accepted' : 'pending'
}

export async function acceptFriendRequest(friendshipId: string): Promise<void> {
  const { error } = await supabase.rpc('accept_friend_request', {
    p_friendship_id: friendshipId,
  })
  if (error) throw new ApiError(errorText(error, '同意好友申请失败，请稍后重试。'))
}

export async function removeFriendship(friendshipId: string): Promise<void> {
  const { error } = await supabase
    .from('friendships')
    .delete()
    .eq('id', friendshipId)
  if (error) throw new ApiError(errorText(error, '操作失败，请稍后重试。'))
}

export async function getFootprints(): Promise<Footprint[]> {
  const userId = await requireUserId()
  const { data, error } = await supabase
    .from('footprints')
    .select('*, photos(id, storage_path, sort_order)')
    .eq('user_id', userId)
  if (error) throw new ApiError(errorText(error, '读取足迹失败，请稍后重试。'))
  return mapFootprintRows(sortFootprints((data ?? []) as FootprintRow[]))
}

export async function getFriendFootprints(friendId: string): Promise<Footprint[]> {
  const { data, error } = await supabase
    .from('footprints')
    .select('*, photos(id, storage_path, sort_order)')
    .eq('user_id', friendId)
    .eq('visibility', 'friends')
  if (error) throw new ApiError(errorText(error, '读取好友足迹失败，请稍后重试。'))
  return mapFootprintRows(sortFootprints((data ?? []) as FootprintRow[]))
}

export async function updateFootprintWallOrder(ids: number[]): Promise<void> {
  const { error } = await supabase.rpc('set_footprint_wall_order', {
    p_ids: ids,
  })
  if (error) throw new ApiError(errorText(error, '保存照片墙顺序失败，请稍后重试。'))
}

async function getFootprintById(id: number): Promise<Footprint> {
  const userId = await requireUserId()
  const { data, error } = await supabase
    .from('footprints')
    .select('*, photos(id, storage_path, sort_order)')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new ApiError(errorText(error, '读取足迹失败，请稍后重试。'))
  if (!data) throw new ApiError('这条足迹不存在。')
  const [mapped] = await mapFootprintRows([data as FootprintRow])
  if (!mapped) throw new ApiError('这条足迹不存在。')
  return mapped
}

export async function updateFootprintVisibility(
  id: number,
  visibility: FootprintVisibility,
): Promise<Footprint> {
  const userId = await requireUserId()
  const { error } = await supabase
    .from('footprints')
    .update({ visibility })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) throw new ApiError(errorText(error, '修改足迹可见范围失败，请稍后重试。'))
  return getFootprintById(id)
}

export async function createFootprint(payload: FormData): Promise<Footprint> {
  const userId = await requireUserId()
  const fields = footprintFieldsFromForm(payload)
  const files = filesFromForm(payload)
  if (!files.length) throw new ApiError('请至少上传一张照片。')
  if (files.length > 9) throw new ApiError('每段足迹最多上传 9 张照片。')

  const paths = await uploadPhotos(files, userId)
  const { data: footprint, error } = await supabase
    .from('footprints')
    .insert({ ...fields, user_id: userId })
    .select('id')
    .single()
  if (error || !footprint) {
    await removeStoragePaths(paths)
    throw new ApiError(errorText(error, '保存足迹失败，请稍后重试。'))
  }
  const photoRows = paths.map((storagePath, index) => ({
    footprint_id: footprint.id,
    user_id: userId,
    storage_path: storagePath,
    sort_order: index,
  }))
  const { error: photoError } = await supabase.from('photos').insert(photoRows)
  if (photoError) {
    await supabase.from('footprints').delete().eq('id', footprint.id)
    await removeStoragePaths(paths)
    throw new ApiError(errorText(photoError, '保存照片失败，请稍后重试。'))
  }
  return getFootprintById(footprint.id)
}

export async function updateFootprint(id: number, payload: FormData): Promise<Footprint> {
  const userId = await requireUserId()
  const fields = footprintFieldsFromForm(payload)
  const files = filesFromForm(payload)
  const { data: existing, error: existingError } = await supabase
    .from('footprints')
    .select('*, photos(id, storage_path, sort_order)')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (existingError) throw new ApiError(errorText(existingError, '读取足迹失败，请稍后重试。'))
  if (!existing) throw new ApiError('这条足迹不存在。')

  const existingPhotos = ((existing as FootprintRow).photos ?? []) as PhotoRow[]
  const existingIds = new Set(existingPhotos.map((photo) => photo.id))
  const keepIds = parseIdArray(payload.get('keepPhotoIds')) ?? existingPhotos.map((p) => p.id)
  if (keepIds.some((photoId) => !existingIds.has(photoId))) {
    throw new ApiError('照片保留列表里有不属于当前足迹的照片。')
  }
  if (keepIds.length + files.length < 1) throw new ApiError('至少需要保留或上传一张照片。')
  if (keepIds.length + files.length > 9) throw new ApiError('每段足迹最多保留 9 张照片。')

  const order = parsePhotoOrder(payload.get('photoOrder'))
  if (order) {
    const keepSet = new Set(keepIds)
    const orderedExisting = order.filter((entry) => entry.kind === 'existing')
    const orderedNew = order.filter((entry) => entry.kind === 'new')
    if (
      orderedExisting.length !== keepSet.size ||
      orderedExisting.some(
        (entry) => entry.kind !== 'existing' || !keepSet.has(entry.id),
      )
    ) {
      throw new ApiError('照片顺序与要保留的旧照片不一致。')
    }
    if (
      orderedNew.length !== files.length ||
      orderedNew.some(
        (entry) => entry.kind !== 'new' || entry.index < 0 || entry.index >= files.length,
      )
    ) {
      throw new ApiError('照片顺序里的新照片数量不正确。')
    }
  }

  const paths = await uploadPhotos(files, userId)
  const removeIds = existingPhotos
    .filter((photo) => !keepIds.includes(photo.id))
    .map((photo) => photo.id)
  const removePaths = existingPhotos
    .filter((photo) => removeIds.includes(photo.id))
    .map((photo) => photo.storage_path)

  const { error: updateError } = await supabase
    .from('footprints')
    .update(fields)
    .eq('id', id)
    .eq('user_id', userId)
  if (updateError) {
    await removeStoragePaths(paths)
    throw new ApiError(errorText(updateError, '保存足迹失败，请稍后重试。'))
  }

  if (removeIds.length) {
    await supabase.from('photos').delete().in('id', removeIds)
  }

  const existingOrder = existingPhotos
    .filter((photo) => keepIds.includes(photo.id))
    .sort((first, second) => first.sort_order - second.sort_order)
    .map((photo) => ({ kind: 'existing' as const, id: photo.id }))
  const finalOrder: Array<
    { kind: 'existing'; id: number } | { kind: 'new'; index: number }
  > = order ?? [
    ...existingOrder,
    ...files.map((_, index) => ({ kind: 'new' as const, index })),
  ]

  try {
    for (const [position, entry] of finalOrder.entries()) {
      if (entry.kind === 'existing') {
        const { error } = await supabase
          .from('photos')
          .update({ sort_order: position })
          .eq('id', entry.id)
        if (error) throw new ApiError(errorText(error, '保存照片顺序失败。'))
      } else {
        const { error } = await supabase.from('photos').insert({
          footprint_id: id,
          user_id: userId,
          storage_path: paths[entry.index],
          sort_order: position,
        })
        if (error) throw new ApiError(errorText(error, '保存照片失败。'))
      }
    }
  } catch (error) {
    await removeStoragePaths(paths)
    throw error
  }
  await removeStoragePaths(removePaths)
  return getFootprintById(id)
}

export async function deleteFootprint(id: number): Promise<void> {
  const userId = await requireUserId()
  const { data, error } = await supabase
    .from('footprints')
    .select('photos(storage_path)')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new ApiError(errorText(error, '读取足迹失败，请稍后重试。'))
  if (!data) throw new ApiError('这条足迹不存在。')
  const { error: deleteError } = await supabase
    .from('footprints')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
  if (deleteError) throw new ApiError(errorText(deleteError, '删除足迹失败，请稍后重试。'))
  const paths = ((data as { photos?: { storage_path: string }[] }).photos ?? []).map(
    (photo) => photo.storage_path,
  )
  await removeStoragePaths(paths)
}

function amapValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join('')
  return ''
}

function parseAmapLocation(raw: unknown): [number, number] | null {
  let lng: number
  let lat: number
  if (typeof raw === 'string') {
    const [lngPart, latPart] = raw.split(',')
    lng = Number(lngPart)
    lat = Number(latPart)
  } else if (Array.isArray(raw) && raw.length >= 2) {
    lng = Number(raw[0])
    lat = Number(raw[1])
  } else if (raw && typeof raw === 'object') {
    const value = raw as {
      lng?: unknown
      lat?: unknown
      getLng?: () => number
      getLat?: () => number
    }
    lng = Number(typeof value.getLng === 'function' ? value.getLng() : value.lng)
    lat = Number(typeof value.getLat === 'function' ? value.getLat() : value.lat)
  } else {
    return null
  }
  return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null
}

async function ensureAmap(): Promise<any> {
  if (window.AMap) return window.AMap
  const key = import.meta.env.VITE_AMAP_JS_KEY?.trim()
  if (!key) throw new ApiError('高德地图尚未配置。')
  return loadAmap(key, import.meta.env.VITE_AMAP_SECURITY_CODE?.trim() || null)
}

function loadAmapPlugin(name: string): Promise<any> {
  return ensureAmap().then(
    (AMap) =>
      new Promise((resolve, reject) => {
        AMap.plugin(name, () => resolve(AMap))
        window.setTimeout(() => {
          if (!(window.AMap as any)?.[name.split('.')[1]]) {
            reject(new ApiError('地点服务加载失败，请检查网络。'))
          }
        }, 12000)
      }),
  )
}

const TAIWAN_PLACE_ALIASES: Record<string, string> = {
  台北: '台北市',
  新北: '新北市',
  桃园: '桃园市',
  台中: '台中市',
  台南: '台南市',
  高雄: '高雄市',
  基隆: '基隆市',
  新竹: '新竹市',
  嘉义: '嘉义市',
  屏东: '屏东县',
  澎湖: '澎湖县',
  垦丁: '垦丁国家公园',
  日月潭: '日月潭风景区',
  台北故宫: '台北故宫博物院',
  阿里山: '阿里山国家森林游乐区',
  太鲁阁: '太鲁阁国家公园',
  野柳: '野柳地质公园',
  逢甲: '逢甲夜市',
}

async function geocodeSearchFallback(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceResult | null> {
  const AMap = await loadAmapPlugin('AMap.Geocoder')
  return new Promise((resolve, reject) => {
    const geocoder = new AMap.Geocoder({ extensions: 'all' })
    geocoder.getLocation(query, (status: string, result: any) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'))
        return
      }
      if (status !== 'complete' || !result?.geocodes?.length) {
        resolve(null)
        return
      }
      const geocode = result.geocodes[0]
      const coordinates = parseAmapLocation(geocode.location)
      if (!coordinates) {
        resolve(null)
        return
      }
      const component = geocode.addressComponent ?? {}
      const province = amapValue(component.province)
      const city = amapValue(component.city)
      const district = amapValue(component.district)
      const address =
        amapValue(geocode.formattedAddress) ||
        [province, city, district].filter(Boolean).join(' ') ||
        query
      resolve({
        id: `geocode-${address}`,
        name: query,
        address,
        province: province || null,
        city: city || null,
        district: district || null,
        lng: coordinates[0],
        lat: coordinates[1],
        coordSystem: 'gcj02',
        source: 'amap',
      })
    })
  })
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSearchResponse> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const AMap = await loadAmapPlugin('AMap.PlaceSearch')
  const normalizedQuery = TAIWAN_PLACE_ALIASES[query.trim()] ?? query.trim()
  const service = new AMap.PlaceSearch({
    pageSize: 10,
    pageIndex: 1,
    extensions: 'all',
  })
  return new Promise((resolve, reject) => {
    service.search(normalizedQuery, async (status: string, result: any) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'))
        return
      }
      if (status === 'no_data') {
        try {
          const fallback = await geocodeSearchFallback(normalizedQuery, signal)
          resolve({ results: fallback ? [fallback] : [], source: 'amap' })
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            reject(error)
            return
          }
          resolve({ results: [], source: 'amap' })
        }
        return
      }
      if (status !== 'complete' || !result?.poiList) {
        reject(new ApiError('地点搜索失败，请稍后再试。'))
        return
      }
      const pois = Array.isArray(result.poiList.pois) ? result.poiList.pois : []
      if (!pois.length) {
        try {
          const fallback = await geocodeSearchFallback(normalizedQuery, signal)
          resolve({ results: fallback ? [fallback] : [], source: 'amap' })
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            reject(error)
            return
          }
          resolve({ results: [], source: 'amap' })
        }
        return
      }
      const results: PlaceResult[] = pois.map((poi: any) => {
        const city = amapValue(poi.cityname)
        const district = amapValue(poi.adname)
        const province = amapValue(poi.pname)
        const addressParts = [province, city, district, amapValue(poi.address)].filter(Boolean)
        const coordinates = parseAmapLocation(poi.location)
        return {
          id: String(poi.id ?? `${poi.name}-${String(poi.location ?? '')}`),
          name: amapValue(poi.name) || '未命名地点',
          address: addressParts.join(' ') || amapValue(poi.name),
          province: province || null,
          city: city || null,
          district: district || null,
          lng: coordinates?.[0] ?? 0,
          lat: coordinates?.[1] ?? 0,
          coordSystem: 'gcj02',
          source: 'amap',
        }
      })
      resolve({ results, source: 'amap' })
    })
  })
}

function maptilerContextText(feature: any, prefixes: string[]): string | null {
  const context = Array.isArray(feature?.context) ? feature.context : []
  const item = context.find((entry: any) =>
    prefixes.some((prefix) => String(entry?.id ?? '').startsWith(prefix)),
  )
  return amapValue(item?.text) || null
}

function normalizeTaiwanText(value: string): string {
  return value
    .replace(/臺/g, '台')
    .replace(/臺灣/g, '台湾')
    .replace(/台灣/g, '台湾')
    .replace(/縣/g, '县')
    .replace(/區/g, '区')
    .replace(/鄉/g, '乡')
    .replace(/鎮/g, '镇')
}

function normalizeTaiwanAddress(value: string): string {
  return normalizeTaiwanText(value).replace(/台湾(?!省)/g, '台湾省')
}

function maptilerFeatureToPlace(feature: any): PlaceResult | null {
  const coordinates = feature?.center ?? feature?.geometry?.coordinates
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null
  const lng = Number(coordinates[0])
  const lat = Number(coordinates[1])
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null
  const rawName = amapValue(feature?.text) || '未命名地点'
  const country = maptilerContextText(feature, ['country.'])
  const countryCode = amapValue(feature?.properties?.country_code).toLowerCase()
  const isTaiwan =
    countryCode === 'tw' || country === '臺灣' || country === '台灣' || country === '台湾'
  const name = isTaiwan ? normalizeTaiwanText(rawName) : rawName
  const region = maptilerContextText(feature, ['region.', 'subregion.'])
  const municipality = maptilerContextText(feature, ['municipality.', 'place.', 'county.'])
  const placeTypes: string[] = Array.isArray(feature?.place_type) ? feature.place_type : []
  let city =
    municipality ||
    region ||
    (placeTypes.includes('region') || placeTypes.includes('place') ? name : null)
  const district =
    maptilerContextText(feature, [
      'joint_municipality.',
      'county.',
      'neighbourhood.',
      'locality.',
      'municipal_district.',
    ]) || null
  let address =
    amapValue(feature?.place_name) ||
    [name, city, country].filter(Boolean).join(', ') ||
    name
  let province = country || region || null
  let placeCountry = country
  if (isTaiwan) {
    city = region
      ? normalizeTaiwanText(region)
      : municipality
        ? normalizeTaiwanText(municipality)
        : name
    address = normalizeTaiwanAddress(address)
    province = '台湾省'
    placeCountry = null
  }
  return {
    id: String(feature?.id ?? `maptiler-${name}-${lng}-${lat}`),
    name,
    address,
    province,
    city,
    district: isTaiwan && district ? normalizeTaiwanText(district) : district,
    lng,
    lat,
    country: placeCountry,
    coordSystem: 'wgs84',
    source: 'maptiler',
  }
}

export async function searchGlobalPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSearchResponse> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (!MAPTILER_KEY) throw new ApiError('全球地图 Key 尚未配置。')
  const url = `https://api.maptiler.com/geocoding/${encodeURIComponent(query.trim())}.json?key=${encodeURIComponent(MAPTILER_KEY)}&language=zh&limit=6`
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new ApiError('全球地点搜索失败，请稍后再试。')
  }
  const payload = (await response.json()) as { features?: any[] }
  const features = Array.isArray(payload.features) ? payload.features : []
  const results = features
    .map((feature) => maptilerFeatureToPlace(feature))
    .filter((place): place is PlaceResult => place !== null)
  return { results, source: 'maptiler' }
}

export async function reverseGlobalGeocode(
  lng: number,
  lat: number,
  signal?: AbortSignal,
): Promise<SelectedPlace> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (!MAPTILER_KEY) throw new ApiError('全球地图 Key 尚未配置。')
  const url = `https://api.maptiler.com/geocoding/${lng},${lat}.json?key=${encodeURIComponent(MAPTILER_KEY)}&language=zh&limit=1`
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new ApiError('识别这个位置失败，请再点一次。')
  }
  const payload = (await response.json()) as { features?: any[] }
  const feature = Array.isArray(payload.features) ? payload.features[0] : null
  const place = feature ? maptilerFeatureToPlace(feature) : null
  if (!place) {
    return {
      name: '地图选点',
      address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      province: null,
      city: null,
      district: null,
      lng,
      lat,
      country: null,
      coordSystem: 'wgs84',
    }
  }
  return {
    name: place.name,
    address: place.address,
    province: place.province,
    city: place.city,
    district: place.district,
    lng,
    lat,
    country: place.country,
    coordSystem: 'wgs84',
  }
}

async function reverseTaiwanGeocode(
  lng: number,
  lat: number,
  signal?: AbortSignal,
): Promise<SelectedPlace> {
  const fallbackPlace = (): SelectedPlace => ({
    name: '台湾地图选点',
    address: '台湾省地图选点',
    province: '台湾省',
    city: null,
    district: null,
    lng,
    lat,
    country: null,
    coordSystem: 'gcj02',
  })
  try {
    const [wgsLng, wgsLat] = gcj02ToWgs84(lng, lat)
    const place = await reverseGlobalGeocode(wgsLng, wgsLat, signal)
    let address = place.address ? normalizeTaiwanAddress(place.address) : ''
    if (address && !address.includes('台湾省')) address = `${address}, 台湾省`
    return {
      name: place.name ? normalizeTaiwanText(place.name) : '台湾地图选点',
      address: address || '台湾省地图选点',
      province: '台湾省',
      city: place.city ? normalizeTaiwanText(place.city) : null,
      district: place.district ? normalizeTaiwanText(place.district) : null,
      lng,
      lat,
      country: null,
      coordSystem: 'gcj02',
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    return fallbackPlace()
  }
}

export async function reverseGeocode(
  lng: number,
  lat: number,
  signal?: AbortSignal,
): Promise<SelectedPlace> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const AMap = await loadAmapPlugin('AMap.Geocoder')
  const geocoder = new AMap.Geocoder({ radius: 300, extensions: 'all' })
  return new Promise((resolve, reject) => {
    geocoder.getAddress([lng, lat], (status: string, result: any) => {
      if (signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'))
        return
      }
      if (status !== 'complete' || !result?.regeocode) {
        if (isTaiwanCoordinate(lng, lat)) {
          reverseTaiwanGeocode(lng, lat, signal).then(resolve).catch(reject)
          return
        }
        reject(new ApiError('识别这个位置失败，请再点一次。'))
        return
      }
      const regeocode = result.regeocode
      const component = regeocode.addressComponent ?? {}
      const pois = Array.isArray(regeocode.pois) ? regeocode.pois : []
      const nearest = pois.find((poi: any) => Number(poi.distance) <= 300) ?? pois[0]
      const province = amapValue(component.province)
      const city = amapValue(component.city) || province
      const district = amapValue(component.district)
      const township = amapValue(component.township)
      const name =
        amapValue(nearest?.name) ||
        township ||
        amapValue(component.streetNumber?.street) ||
        amapValue(regeocode.formattedAddress) ||
        '地图选点'
      resolve({
        name,
        address: amapValue(regeocode.formattedAddress) || name,
        province: province || null,
        city: city || null,
        district: district || null,
        lng,
        lat,
        country: null,
        coordSystem: 'gcj02',
      })
    })
  })
}
