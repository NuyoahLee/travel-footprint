import os from 'node:os'
import { createApp } from './app'
import { config } from './config'
import { prisma } from './prisma'
import { ensureUploadsDir } from './utils/images'

function lanAddresses(): string[] {
  const addresses: string[] = []
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address)
      }
    }
  }
  return addresses
}

async function main() {
  await ensureUploadsDir()
  const app = createApp()
  const server = app.listen(config.port, config.host, () => {
    console.log(`[迹忆] 服务已启动：http://localhost:${config.port}`)
    if (config.host === '0.0.0.0') {
      for (const address of lanAddresses()) {
        console.log(`[迹忆] 局域网访问：http://${address}:${config.port}`)
      }
    }
  })

  const shutdown = async (signal: string) => {
    console.log(`\n[迹忆] 收到 ${signal}，正在关闭……`)
    server.close(async () => {
      await prisma.$disconnect()
      process.exit(0)
    })
    // 避免有持续连接时永远不退出。
    setTimeout(() => process.exit(0), 5000).unref()
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

main().catch(async (error) => {
  console.error('[迹忆] 启动失败：', error)
  await prisma.$disconnect()
  process.exit(1)
})
