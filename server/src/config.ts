import path from 'node:path'
import dotenv from 'dotenv'

// 无论从工作区根目录还是 server 目录启动，都读取 server/.env。
dotenv.config({ path: path.resolve(__dirname, '..', '.env') })

const parsedPort = Number.parseInt(process.env.PORT ?? '', 10)
const nodeEnv = (process.env.NODE_ENV ?? 'development').trim()
const smtpPort = Number.parseInt(process.env.SMTP_PORT ?? '465', 10)
const sessionDays = Number.parseInt(process.env.AUTH_SESSION_DAYS ?? '30', 10)
const amapWebKey = (process.env.AMAP_WEB_KEY ?? '').trim()
const amapJsKey = (process.env.AMAP_JS_KEY ?? '').trim() || amapWebKey
const amapBackupKey = (process.env.AMAP_BACKUP_KEY ?? '').trim()
const amapKeys = Array.from(
  new Set([amapWebKey, amapBackupKey].filter(Boolean)),
)
const amapJsKeys = Array.from(new Set([amapJsKey, amapBackupKey].filter(Boolean)))

export const config = {
  port: Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3001,
  host: process.env.HOST?.trim() || '0.0.0.0',
  nodeEnv,
  authSecret:
    (process.env.AUTH_SECRET ?? '').trim() ||
    (nodeEnv === 'production' ? '' : 'local-development-auth-secret'),
  authSessionDays:
    Number.isInteger(sessionDays) && sessionDays > 0 ? sessionDays : 30,
  authDebugCode: (process.env.AUTH_DEBUG_CODE ?? '').trim() === 'true',
  smtpHost: (process.env.SMTP_HOST ?? '').trim(),
  smtpPort: Number.isInteger(smtpPort) ? smtpPort : 465,
  smtpUser: (process.env.SMTP_USER ?? '').trim(),
  smtpPass: (process.env.SMTP_PASS ?? '').trim(),
  smtpFrom:
    (process.env.MAIL_FROM ?? '').trim() ||
    (process.env.SMTP_USER ?? '').trim(),
  amapKey: amapWebKey,
  amapJsKey,
  amapBackupKey,
  amapKeys,
  amapJsKeys,
  amapSecurityCode: (process.env.AMAP_SECURITY_CODE ?? '').trim(),
  uploadsDir: path.resolve(__dirname, '..', 'uploads'),
  clientDist: path.resolve(__dirname, '..', '..', 'client', 'dist'),
} as const
