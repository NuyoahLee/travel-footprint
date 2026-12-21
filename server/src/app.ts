import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { config } from './config'
import { errorHandler, asyncHandler } from './errors'
import { prisma } from './prisma'
import authRouter from './routes/auth'
import footprintsRouter from './routes/footprints'
import locationsRouter from './routes/locations'
import { requireAuth } from './middleware/auth'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', 1)

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    next()
  })
  app.use(express.json({ limit: '200kb' }))

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      await prisma.$queryRaw`SELECT 1`
      res.json({ ok: true })
    }),
  )
  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      amap: {
        jsKey: config.amapJsKey || null,
        jsKeys: config.amapJsKeys,
        securityCode: config.amapSecurityCode || null,
      },
    })
  })
  app.use('/api/auth', authRouter)
  app.use('/api/footprints', requireAuth, footprintsRouter)
  app.use('/api/locations', requireAuth, locationsRouter)

  app.use(
    '/uploads',
    express.static(config.uploadsDir, {
      index: false,
      fallthrough: true,
      maxAge: '365d',
      immutable: true,
    }),
  )
  app.use('/uploads', (_req, res) => {
    res.status(404).end()
  })
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: '接口不存在。' })
  })

  const clientIndex = path.join(config.clientDist, 'index.html')
  if (fs.existsSync(clientIndex)) {
    app.use(
      express.static(config.clientDist, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
          } else {
            res.setHeader('Cache-Control', 'no-cache')
          }
        },
      }),
    )
    app.get('*', (req, res, next) => {
      if (path.extname(req.path)) {
        next()
        return
      }
      res.sendFile(clientIndex)
    })
  } else {
    app.get('/', (_req, res) => {
      res
        .type('text/plain; charset=utf-8')
        .send(
          '迹忆 API 已启动。开发模式请访问 Vite 地址（通常为 http://localhost:5173）；生产预览请先运行 npm run build，再运行 npm start。',
        )
    })
  }

  app.use((_req, res) => {
    res.status(404).json({ error: '页面不存在。' })
  })
  app.use(errorHandler)

  return app
}
