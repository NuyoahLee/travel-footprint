import type { Request, RequestHandler, Response } from 'express'
import { config } from '../config'
import { asyncHandler } from '../errors'
import { prisma } from '../prisma'
import { hashToken } from '../utils/authCrypto'

export const SESSION_COOKIE = 'trail_session'

export interface AuthUser {
  id: string
  email: string
  nickname: string
}

function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!name) continue
    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = value
    }
  }
  return cookies
}

export function getSessionToken(req: Request): string | null {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE] ?? null
}

export function setSessionCookie(
  res: Response,
  token: string,
  remember: boolean,
): void {
  const options = {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.nodeEnv === 'production',
    path: '/',
  }
  if (remember) {
    res.cookie(SESSION_COOKIE, token, {
      ...options,
      maxAge: config.authSessionDays * 24 * 60 * 60 * 1000,
    })
  } else {
    res.cookie(SESSION_COOKIE, token, options)
  }
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.nodeEnv === 'production',
    path: '/',
  })
}

export const requireAuth: RequestHandler = asyncHandler(async (req, res, next) => {
  const token = getSessionToken(req)
  if (!token) {
    res.status(401).json({ error: '请先登录。' })
    return
  }

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  })
  if (!session || session.expiresAt.getTime() <= Date.now()) {
    if (session) {
      await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined)
    }
    clearSessionCookie(res)
    res.status(401).json({ error: '登录状态已过期，请重新登录。' })
    return
  }

  res.locals.authUser = {
    id: session.user.id,
    email: session.user.email,
    nickname: session.user.nickname,
  } satisfies AuthUser
  next()
})

export function currentUser(res: Response): AuthUser {
  return res.locals.authUser as AuthUser
}
