import { publicAsset } from '@/lib/supabase'

let loadingPromise: Promise<void> | null = null

/**
 * 加载 COBE 脚本。登录页和地图里的全球视图共用同一份脚本，
 * 地图加载完成后会提前预热，避免首次切换到地球时出现停顿。
 */
export function loadCobeScript(): Promise<void> {
  if ((window as unknown as { createGlobe?: unknown }).createGlobe) {
    return Promise.resolve()
  }
  if (loadingPromise) return loadingPromise
  loadingPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = publicAsset('login/cobe.min.js')
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      loadingPromise = null
      reject(new Error('COBE 地球脚本加载失败'))
    }
    document.head.appendChild(script)
  })
  return loadingPromise
}
