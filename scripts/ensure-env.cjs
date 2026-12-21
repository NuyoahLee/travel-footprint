const fs = require('node:fs')
const path = require('node:path')

const serverDir = path.resolve(__dirname, '..', 'server')
const envFile = path.join(serverDir, '.env')
const exampleFile = path.join(serverDir, '.env.example')

if (!fs.existsSync(envFile)) {
  if (!fs.existsSync(exampleFile)) {
    console.error('找不到 server/.env.example，无法创建本地环境配置。')
    process.exit(1)
  }
  fs.copyFileSync(exampleFile, envFile)
  console.log('已根据 server/.env.example 创建 server/.env；请填写高德 Key（AMAP_WEB_KEY / AMAP_JS_KEY）后启动，否则地图无法加载。')
}
