import { Router } from 'express'
import { config } from '../config'
import { asyncHandler, HttpError } from '../errors'
import {
  clearSessionCookie,
  getSessionToken,
  setSessionCookie,
} from '../middleware/auth'
import { prisma } from '../prisma'
import { sendVerificationCodeEmail } from '../utils/mail'
import {
  generateSessionToken,
  generateVerificationCode,
  hashPassword,
  hashToken,
  hashVerificationCode,
  signRegistrationTicket,
  verifyPassword,
  verifyRegistrationTicket,
} from '../utils/authCrypto'

const router = Router()

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@(qq\.com|foxmail\.com)$/i
const CODE_TTL_MS = 10 * 60 * 1000
const CODE_RESEND_INTERVAL_MS = 60 * 1000
const MAX_CODE_ATTEMPTS = 5

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeEmail(value: unknown): string {
  const email = readString(value).toLowerCase()
  if (!EMAIL_PATTERN.test(email)) {
    throw new HttpError(400, '请输入有效的 QQ 邮箱地址（@qq.com 或 @foxmail.com）。')
  }
  return email
}

function publicUser(user: { id: string; email: string; nickname: string }) {
  return { id: user.id, email: user.email, nickname: user.nickname }
}

async function createSession(userId: string, remember: boolean): Promise<string> {
  const token = generateSessionToken()
  const lifetimeMs = remember
    ? config.authSessionDays * 24 * 60 * 60 * 1000
    : 24 * 60 * 60 * 1000
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      remember,
      expiresAt: new Date(Date.now() + lifetimeMs),
    },
  })
  return token
}

router.post(
  '/send-code',
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) throw new HttpError(409, '这个 QQ 邮箱已经注册过了，可以直接登录。')

    const latest = await prisma.emailVerification.findFirst({
      where: { email, purpose: 'register', consumedAt: null },
      orderBy: { createdAt: 'desc' },
    })
    if (latest && Date.now() - latest.createdAt.getTime() < CODE_RESEND_INTERVAL_MS) {
      throw new HttpError(429, '验证码发送太频繁，请 60 秒后再试。')
    }

    const code = generateVerificationCode()
    await prisma.emailVerification.create({
      data: {
        email,
        purpose: 'register',
        codeHash: hashVerificationCode(email, code, 'register'),
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
      },
    })
    await sendVerificationCodeEmail(email, code)
    res.json({
      ok: true,
      message: '验证码已发送，请检查 QQ 邮箱。',
      ...(config.authDebugCode && config.nodeEnv !== 'production'
        ? { devCode: code }
        : {}),
    })
  }),
)

router.post(
  '/verify-code',
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const code = readString(req.body?.code)
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, '请输入 6 位验证码。')

    const record = await prisma.emailVerification.findFirst({
      where: { email, purpose: 'register', consumedAt: null },
      orderBy: { createdAt: 'desc' },
    })
    if (!record || record.expiresAt.getTime() <= Date.now()) {
      throw new HttpError(400, '验证码已过期，请重新发送。')
    }
    if (record.attempts >= MAX_CODE_ATTEMPTS) {
      throw new HttpError(429, '验证码尝试次数过多，请重新发送。')
    }

    const expected = Buffer.from(record.codeHash, 'hex')
    const actual = Buffer.from(hashVerificationCode(email, code, 'register'), 'hex')
    const matches = expected.length === actual.length && actual.equals(expected)
    if (!matches) {
      await prisma.emailVerification.update({
        where: { id: record.id },
        data: { attempts: { increment: 1 } },
      })
      throw new HttpError(400, '验证码不正确，请检查后重试。')
    }

    await prisma.emailVerification.update({
      where: { id: record.id },
      data: { consumedAt: new Date() },
    })
    res.json({ registrationToken: signRegistrationTicket(email) })
  }),
)

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const registrationToken = readString(req.body?.registrationToken)
    const email = verifyRegistrationTicket(registrationToken)
    if (!email) throw new HttpError(400, '注册验证已过期，请重新验证邮箱。')

    const nickname = readString(req.body?.nickname)
    if (!nickname) throw new HttpError(400, '请设置昵称。')
    if (nickname.length > 30) throw new HttpError(400, '昵称不能超过 30 个字。')

    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    if (!password) throw new HttpError(400, '请设置登录密码。')
    if (password.length > 128) throw new HttpError(400, '密码不能超过 128 个字符。')

    const existing = await prisma.user.findUnique({ where: { email } })
    if (existing) throw new HttpError(409, '这个 QQ 邮箱已经注册过了，可以直接登录。')

    const passwordHash = await hashPassword(password)
    const user = await prisma.user.create({
      data: {
        email,
        nickname,
        passwordHash,
        emailVerifiedAt: new Date(),
      },
    })
    const token = await createSession(user.id, false)
    setSessionCookie(res, token, false)
    res.status(201).json({ user: publicUser(user) })
  }),
)

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const remember = req.body?.remember === true
    const user = await prisma.user.findUnique({ where: { email } })
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new HttpError(401, '邮箱或密码不正确。')
    }

    const token = await createSession(user.id, remember)
    setSessionCookie(res, token, remember)
    res.json({ user: publicUser(user) })
  }),
)

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = getSessionToken(req)
    if (token) {
      await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } })
    }
    clearSessionCookie(res)
    res.status(204).end()
  }),
)

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const token = getSessionToken(req)
    if (!token) {
      res.json({ user: null })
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
      res.json({ user: null })
      return
    }
    res.json({
      user: {
        id: session.user.id,
        email: session.user.email,
        nickname: session.user.nickname,
      },
    })
  }),
)

export default router
