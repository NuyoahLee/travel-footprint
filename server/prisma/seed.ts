import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { prisma } from '../src/prisma'
import { config } from '../src/config'
import { ensureUploadsDir, removeImage } from '../src/utils/images'

interface DemoEntry {
  title: string
  note: string
  visitedAt: string
  placeName: string
  address: string
  province: string
  city: string
  district: string
  lng: number
  lat: number
  photos: string[]
}

const demoEntries: DemoEntry[] = [
  {
    title: '北京的秋天',
    note: '故宫的红墙和山上的长城，是这个秋天最好的两页。\n傍晚从景山下来，风里已经有了一点凉意。',
    visitedAt: '2025-10-26',
    placeName: '北京',
    address: '北京市东城区景山前街4号',
    province: '北京市',
    city: '北京市',
    district: '东城区',
    lng: 116.397029,
    lat: 39.917839,
    photos: ['beijing-forbidden-city.jpg', 'beijing-greatwall.jpg'],
  },
  {
    title: '在洱海等一场日落',
    note: '风从苍山那边吹过来，湖面像一块慢慢变亮的镜子。租了辆小车，沿湖开到太阳落下去。',
    visitedAt: '2025-08-17',
    placeName: '洱海',
    address: '云南省大理白族自治州大理市环海西路与017乡道交叉口北60米',
    province: '云南省',
    city: '大理白族自治州',
    district: '大理市',
    lng: 100.223557,
    lat: 25.622667,
    photos: ['dali-erhai.jpg'],
  },
  {
    title: '泸沽湖的水色',
    note: '清晨的湖面蓝得不太真实，船划过去的时候，山影被一点点揉碎。',
    visitedAt: '2024-11-12',
    placeName: '泸沽湖',
    address: '云南省丽江市宁蒗彝族自治县泸沽湖镇',
    province: '云南省',
    city: '丽江市',
    district: '宁蒗彝族自治县',
    lng: 100.779976,
    lat: 27.71162,
    photos: ['lijiang-lugu.jpg'],
  },
  {
    title: '鼓浪屿的海风',
    note: '没有赶景点，只在海边坐了很久。浪把沙滩一层层推上来，像在翻一本很旧的书。',
    visitedAt: '2024-06-03',
    placeName: '鼓浪屿',
    address: '福建省厦门市思明区晃岩路35-6号',
    province: '福建省',
    city: '厦门市',
    district: '思明区',
    lng: 118.06702,
    lat: 24.444695,
    photos: ['xiamen-gulangyu.jpg'],
  },
  {
    title: '漓江上的慢船',
    note: '船开得很慢，山从水面上一座座长出来。最好的风景总在拐弯之后。',
    visitedAt: '2023-05-02',
    placeName: '漓江',
    address: '广西壮族自治区桂林市阳朔县兴坪镇新街146号',
    province: '广西壮族自治区',
    city: '桂林市',
    district: '阳朔县',
    lng: 110.530606,
    lat: 24.916611,
    photos: ['guilin-lijiang.jpg'],
  },
  {
    title: '在黄山看见云海',
    note: '爬到腿发抖，但云从脚下漫过去的那一刻，觉得一切都值得。',
    visitedAt: '2022-09-20',
    placeName: '黄山',
    address: '安徽省黄山市黄山区汤口镇汤泉路1号',
    province: '安徽省',
    city: '黄山市',
    district: '黄山区',
    lng: 118.160164,
    lat: 30.139322,
    photos: ['huangshan.jpg'],
  },
]

async function main() {
  const existingCount = await prisma.footprint.count()
  if (existingCount > 0) {
    console.log(`数据库里已有 ${existingCount} 段足迹，跳过示例数据。`)
    return
  }

  const sourceDir = path.resolve(__dirname, 'demo-images')
  await ensureUploadsDir()

  const copiedFiles: string[] = []
  try {
    const seedRows = []
    for (const entry of demoEntries) {
      const photoRows = []
      for (const [index, imageName] of entry.photos.entries()) {
        const source = path.join(sourceDir, imageName)
        await fs.access(source)
        const filename = `${randomUUID()}.jpg`
        await fs.copyFile(source, path.join(config.uploadsDir, filename))
        copiedFiles.push(filename)
        photoRows.push({ filename, sortOrder: index })
      }

      const { photos: _photoNames, ...fields } = entry
      seedRows.push({
        ...fields,
        photos: { create: photoRows },
      })
    }

    await prisma.$transaction(
      seedRows.map((data) => prisma.footprint.create({ data })),
    )
    console.log(
      `已写入 ${demoEntries.length} 段示例足迹和 ${copiedFiles.length} 张示例照片。`,
    )
  } catch (error) {
    await Promise.all(copiedFiles.map((filename) => removeImage(filename)))
    throw error
  }
}

main().catch((error) => {
  console.error('示例数据写入失败：', error)
  process.exit(1)
}).finally(async () => {
  await prisma.$disconnect()
})
