const SCRIPT_ID = 'amap-jsapi-script'
let loadingPromise: Promise<any> | null = null

/**
 * 用官方高德 JS API 2.0 加载地图。
 * 如果控制台提供了安全密钥则一并传入；没有安全密钥时仍会尝试按当前可用配置加载。
 */
export function loadAmap(
  jsKey: string,
  securityCode: string | null,
): Promise<any> {
  if (window.AMap) return Promise.resolve(window.AMap)
  if (loadingPromise) return loadingPromise

  if (securityCode) {
    window._AMapSecurityConfig = { securityJsCode: securityCode }
  }

  loadingPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.id = SCRIPT_ID
    script.async = true
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(jsKey)}&plugin=AMap.Scale,AMap.ToolBar,AMap.InfoWindow,AMap.PlaceSearch,AMap.Geocoder`

    const timeout = window.setTimeout(() => {
      script.remove()
      reject(new Error('高德地图加载超时。'))
    }, 20000)

    script.onload = () => {
      window.clearTimeout(timeout)
      if (window.AMap) resolve(window.AMap)
      else {
        script.remove()
        reject(new Error('高德地图脚本加载完成，但没有找到 AMap 对象。'))
      }
    }
    script.onerror = () => {
      window.clearTimeout(timeout)
      script.remove()
      reject(new Error('无法加载高德地图脚本，请检查网络。'))
    }

    document.head.appendChild(script)
  }).catch((error) => {
    loadingPromise = null
    throw error
  })

  return loadingPromise
}
