# 迹忆 · 旅行足迹墙

带账号的旅行足迹记录网站。未登录时显示 COBE 点阵地球登录页，登录后进入全屏地图：中国足迹使用高德地图，泰国、日本等海外足迹使用独立的全球地图模式；可以搜索地点、点击地图选点、上传旅行照片并记录日期和文字；每个账号只能查看和管理自己的足迹。

## 当前架构

```text
GitHub Pages（Vue 3 静态前端）
  ├─ Supabase Auth：QQ 邮箱验证码注册、密码登录、记住我
  ├─ Supabase PostgreSQL：profiles / footprints / photos / friendships + RLS
  ├─ Supabase Storage：私有 footprints bucket，照片和头像用签名 URL 读取
  ├─ 高德 JS API 2.0：中国大陆地图显示、地点搜索、逆地理编码
  └─ MapLibre + MapTiler：全球底图、全球地点搜索和逆地理编码
```

本地 Express + SQLite + Prisma 是上一阶段的开发版本，静态部署不再使用它；`server/` 目录暂时保留作本地对照。

## 已实现功能

- **登录 / 注册**：COBE 点阵地球、登录与注册切换、QQ 邮箱 6 位验证码。
- **统一界面**：登录后的页头、地图、照片栏和弹窗沿用登录页的蓝白视觉、Inter 字体与 COBE 点阵地球，切换账号前后风格保持一致。
- **注册流程**：邮箱验证码验证通过后设置昵称和登录密码；密码最少 6 位，不要求大小写或符号复杂度。
- **登录**：邮箱 + 密码；“记住我”勾选后保持登录，不勾选时关闭浏览器后失效。
- **账号隔离**：个人资料、足迹、照片都通过 RLS 按账号隔离；其他账号无法读写自己的数据。
- **好友**：页头「好友」可搜索昵称、发送申请、同意/拒绝申请、取消申请和删除好友；昵称全局唯一（忽略大小写和首尾空格），注册时如果重名会被阻止。
- **好友主页**：通过好友申请后，可以点「查看主页」打开对方的主页地图，只显示对方设置为「好友可见」且通过账号访问范围授权的足迹和照片。
- **足迹可见范围**：新增足迹默认「好友可见」；添加/编辑表单里只需打开一个「仅自己可见」开关即可改成私密，自己的足迹详情右侧也提供「设为好友可见 / 设为仅自己可见」快捷按钮。好友主页地图和照片详情严格按该权限读取。
- **账号设置**：点击页头头像打开账号设置；头像下方只显示四个可点击按钮，点开后才会展开对应的选项/输入框，包含足迹访问范围、修改密码、换绑 QQ 邮箱和意见反馈。
- **意见反馈**：反馈面板支持文字和可选照片，通过 FormSubmit Ajax 发送到 `458901889@qq.com`；首次使用需要点击一次 FormSubmit 发送到该邮箱的激活邮件。
- **账号级足迹访问范围**：支持「全部好友可见 / 部分好友可见 / 仅自己可见」，选择部分好友时可指定 whitelist 好友；它是账号整体上限，单段足迹仍需设置为「好友可见」才会展示。
- **照片墙背景**：照片墙右上角「更换背景」可上传自己的图片作为仅当前账号可见的背景；默认仍使用飞机舷窗照片，更换时自动删除旧背景。
- **地图**：高德 JS API 2.0，缩放、拖动、图钉、信息卡、比例尺；旧版本图钉裁切问题已修复。
- **全球地图**：右上角点击「全球地图」进入 MapLibre + MapTiler 海外地图，可搜索或点击地图添加泰国、日本等海外足迹；添加/编辑表单的地点搜索也可以在中国地图和全球地图之间切换；海外足迹不混入高德中国地图，好友主页也可切换到全球地图查看。只包含海外足迹的账号会自动进入全球地图；中国地图和全球地图缩小到全球范围时都会切换到 3D 地球，从地球返回时回到原来的地图模式。
- **台湾地区搜索**：对「台北」「垦丁」「日月潭」等常见简称做补全；高德搜索无结果时再用地理编码兜底（例如「台北」解析为「台湾省台北市」）。
- **台湾地图点选**：高德逆地理编码在台湾地区会返回海外逆地理配额限制时，自动使用 MapTiler 逆地理编码兜底；行政区统一显示为「台湾省」，足迹仍保存在高德中国地图上。
- **全球视图**：地图缩小到全球范围，或点击右上角「全球视图」，会切换成可拖动的 COBE 点阵地球；地球上的亮点和弧线来自真实足迹，支持惯性自动旋转、滚轮放大、双击或按钮返回地图。
- **地图内添加**：搜索地点或点击地图任意位置，识别详细地址后直接带入添加表单。
- **照片**：1–9 张，浏览器压缩，Supabase Storage 私有存储，支持封面、拖动排序和编辑。
- **照片墙**：默认收起，桌面端为侧栏，手机端为抽屉；支持全屏查看，全屏后仍可滚动、点击照片和退出全屏；每张照片底部显示地点名，使用「方正小标宋_GBK」常规字重并贴底显示。
- **照片墙排序**：照片墙卡片支持桌面端拖动和手机长按拖动排序，顺序保存到账号的 `wall_order`，手机和电脑看到同一套布局。
- **照片表单排序**：添加/编辑足迹时支持桌面拖动和手机长按拖动照片调整顺序，第一张自动作为封面；不再在每张照片右下角显示封面按钮。
- **网络异常处理**：Supabase 请求 30 秒无响应会自动结束，并在保存/登录等界面显示“网络连接不稳定”提示，避免按钮一直转圈。

## 本地开发

要求 Node.js 20 或更高版本。

```powershell
npm install
copy client\.env.example client\.env.local
# 填写 client\.env.local（不要提交）
npm run dev --workspace client
```

打开 `http://localhost:5173`。本机不需要启动 Express；所有业务直接访问 Supabase。

### 前端环境变量

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_AMAP_JS_KEY=
VITE_AMAP_BACKUP_KEY=
VITE_AMAP_SECURITY_CODE=
VITE_MAPTILER_KEY=
VITE_BASE_PATH=
```

- Supabase URL 和 anon/public key 会出现在浏览器中，这是正常的；**service_role key、数据库密码和邮箱授权码绝不能放进前端**。
- `VITE_BASE_PATH` 在本机留空；GitHub Pages 项目站点使用 `/travel-footprint/`。
- 高德使用 **Web端（JS API）Key + 安全密钥**；地图显示、地点搜索、逆地理编码都在浏览器完成。JS API Key 是前端公开配置，但必须配置域名白名单（`nuyoahlee.github.io`）。
- `VITE_MAPTILER_KEY` 用于全球地图和全球地点搜索；与高德 Key 一样，这是前端公开配置，但建议限制到 `nuyoahlee.github.io`。

## Supabase 配置

### 1. 建表、RLS 和存储 bucket

在 Supabase 控制台打开 **SQL Editor**，按顺序执行：

```text
supabase/migrations/20261221000000_init.sql
supabase/migrations/20261222000000_avatar.sql
supabase/migrations/20261222010000_wall_background.sql
supabase/migrations/20261222020000_friends.sql
supabase/migrations/20261222030000_friend_visibility.sql
supabase/migrations/20261223000000_footprint_access.sql
supabase/migrations/20261223010000_default_friend_visibility.sql
supabase/migrations/20261224000000_photo_wall_order.sql
supabase/migrations/20261226000000_global_map.sql
```

会创建 `profiles`、`footprints`、`photos`、`friendships` 表、RLS 策略、`email_registered()` / 好友搜索与申请函数、私有 `footprints` Storage bucket，以及头像、照片墙背景、足迹可见性和账号级访问模式字段 `profiles.avatar_path`、`profiles.wall_background_path`、`footprints.visibility`、`profiles.footprint_access`。

### 2. Authentication

- 启用 Email provider。
- Confirm sign up / Magic link or OTP 模板正文需要包含 `{{ .Token }}`（6 位验证码）。
- Change email address 模板可以保留默认的 `{{ .ConfirmationURL }}` 确认链接，也可以改成 `{{ .Token }}` 让用户输入 6 位验证码；网站两种方式都支持。
- Site URL：`https://nuyoahlee.github.io/travel-footprint/`
- Redirect URLs：线上地址和 `http://localhost:5173/`。
- **必须配置自定义 SMTP**：默认 Supabase 邮件只能发给项目成员且限制约 2 封/小时。使用 QQ 邮箱时：

```text
Host: smtp.qq.com
Port: 465
Username: 你的 QQ 邮箱
Password: QQ 邮箱授权码（不是 QQ 登录密码）
Sender: 你的 QQ 邮箱
```

### 3. 免费版注意事项

- Supabase 免费项目连续 7 天无请求会暂停；仓库已添加 `.github/workflows/keep-supabase-alive.yml`，每 3 天通过公开 REST RPC 查询一次数据库，也支持在 Actions 页面手动运行。GitHub 可能会在仓库 60 天无活动后停用定时工作流，长期使用仍建议关注 Actions 状态或升级套餐。
- 免费数据库容量有限；照片放 Storage，不占数据库容量。
- 单张照片上限 8MB，bucket 已限制 JPEG/PNG/WebP。

## GitHub Pages 部署

仓库：`https://github.com/NuyoahLee/travel-footprint`

1. GitHub 仓库的唯一开发分支是 `full-app`（本地 `full-app` 跟踪 `origin/full-app`），也是 GitHub Pages 的部署分支；旧的 `main` 静态登录页分支已经删除。
2. 仓库 **Settings → Secrets and variables → Actions** 添加下列 secrets（值不要提交到代码）：

```text
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
VITE_AMAP_JS_KEY
VITE_AMAP_BACKUP_KEY
VITE_AMAP_SECURITY_CODE
VITE_MAPTILER_KEY
```

3. **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**；
4. 推送 `full-app` 或手动运行 `Deploy frontend to GitHub Pages`；
5. 打开 `https://nuyoahlee.github.io/travel-footprint/`。

Workflow 文件：`.github/workflows/deploy-pages.yml`。

## 旧版与归档

- `迹忆-旅行足迹墙-电脑版/` 是旧版单用户离线包，不再更新；已添加“旧版单用户离线包”说明，压缩包也同步重新打包。
- `server/` 是上一阶段本地 Express + SQLite 版本，保留作历史对照，不参与 GitHub Pages 部署。
- 旧静态登录页原型不再保留在 GitHub 分支中。

## 数据表与权限

- `profiles`：账号的昵称、邮箱、头像路径 `avatar_path`、照片墙背景路径 `wall_background_path` 和账号级足迹访问模式 `footprint_access`，只能读写自己的行。
- `footprints`：`user_id` 归属账号；`visibility` 为 `private`（仅自己）或 `friends`（好友可见）；RLS 允许本人读取，以及 accepted 好友读取 `friends` 足迹。
- `photos`：保存 Storage 路径和排序；本人可以读写自己的照片，accepted 好友可以读取 `friends` 足迹下的照片记录。
- `friendships`：好友关系和申请，`user_low / user_high` 为按 UUID 排序的两个参与者，`requested_by` 记录发起人，`status` 为 `pending` 或 `accepted`。
- `profile_footprint_viewers`：账号设为「部分好友可见」时，记录 owner 允许查看足迹的其他好友。
- `storage.objects`：`footprints` bucket 中照片路径第一段必须是当前用户 UUID；头像路径为 `<user-id>/avatar/<uuid>.<ext>`，照片墙背景路径为 `<user-id>/wall/<uuid>.<ext>`；好友只能读取被分享足迹对应的照片文件。
- 照片、头像和照片墙背景读取都使用 7 天有效的签名 URL。

## 已知限制

- 注册验证码依赖 Supabase 自定义 SMTP；SMTP 未配置或 QQ 邮箱拒绝发信时，注册会返回 “Error sending confirmation email”。
- 高德 JS API Key 会出现在前端，需在高德控制台配置域名白名单并监控配额。
- 意见反馈依赖 FormSubmit 服务；首次提交需要先在 `458901889@qq.com` 点击激活邮件，网络或第三方服务不可用时反馈可能发送失败。
- 全球地图和全球地点搜索依赖 MapTiler；MapTiler Key 失效或配额耗尽时，高德中国地图仍可正常使用，但全球地图会显示加载失败。
- 忘记密码、导出/导入、按年份筛选、图钉聚合尚未实现。
- GitHub Pages 和 Supabase 在国内网络下可能访问不稳定，需要实际测试。

## 相关文件

- 登录组件：`client/src/components/LoginPage.vue`
- Supabase 客户端与记住我：`client/src/lib/supabase.ts`
- 数据/认证 API：`client/src/api.ts`
- 登录状态：`client/src/stores/auth.ts`
- 初始化 SQL：`supabase/migrations/20261221000000_init.sql`
- 头像 SQL：`supabase/migrations/20261222000000_avatar.sql`
- 照片墙背景 SQL：`supabase/migrations/20261222010000_wall_background.sql`
- 好友与昵称唯一 SQL：`supabase/migrations/20261222020000_friends.sql`
- 好友可见性与 RLS SQL：`supabase/migrations/20261222030000_friend_visibility.sql`
- 账号级足迹访问 SQL：`supabase/migrations/20261223000000_footprint_access.sql`
- 默认好友可见 SQL：`supabase/migrations/20261223010000_default_friend_visibility.sql`
- 照片墙顺序 SQL：`supabase/migrations/20261224000000_photo_wall_order.sql`
- 全球地图 SQL：`supabase/migrations/20261226000000_global_map.sql`
- 全球地图组件：`client/src/components/GlobalMap.vue`
- 好友弹窗：`client/src/components/FriendsDialog.vue`
- 好友主页：`client/src/components/FriendProfileDialog.vue`
- 账号设置：`client/src/components/AccountSettingsDialog.vue`
- GitHub Pages workflow：`.github/workflows/deploy-pages.yml`
- Supabase 保活 workflow：`.github/workflows/keep-supabase-alive.yml`
