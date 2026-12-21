/// <reference types="vite/client" />

declare global {
  interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL?: string
    readonly VITE_SUPABASE_ANON_KEY?: string
    readonly VITE_AMAP_JS_KEY?: string
    readonly VITE_AMAP_BACKUP_KEY?: string
    readonly VITE_AMAP_SECURITY_CODE?: string
    readonly VITE_AMAP_WEB_KEY?: string
    readonly VITE_AMAP_WEB_BACKUP_KEY?: string
    readonly VITE_BASE_PATH?: string
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv
  }

  interface Window {
    AMap?: any
    _AMapSecurityConfig?: {
      securityJsCode?: string
      serviceHost?: string
    }
  }
}

export {}
