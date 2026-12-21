import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const supabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
)

export const REMEMBER_STORAGE_KEY = 'trail_remember_me'
export const TEMP_SESSION_KEY = 'trail_temp_session'

export function markSessionRemember(remember: boolean): void {
  try {
    window.localStorage.setItem(REMEMBER_STORAGE_KEY, remember ? '1' : '0')
    if (remember) {
      window.sessionStorage.removeItem(TEMP_SESSION_KEY)
    } else {
      window.sessionStorage.setItem(TEMP_SESSION_KEY, '1')
    }
  } catch {
    // 浏览器禁用存储时由 Supabase 自己处理会话持久化。
  }
}

export function clearRememberFlags(): void {
  try {
    window.localStorage.removeItem(REMEMBER_STORAGE_KEY)
    window.sessionStorage.removeItem(TEMP_SESSION_KEY)
  } catch {
    // 忽略隐私模式下的存储异常。
  }
}

export function isTemporarySessionExpired(): boolean {
  try {
    return (
      window.localStorage.getItem(REMEMBER_STORAGE_KEY) === '0' &&
      window.sessionStorage.getItem(TEMP_SESSION_KEY) !== '1'
    )
  } catch {
    return false
  }
}

export function publicAsset(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\/+/, '')}`
}
