# COBE 风格登录页 · 足迹地图

单文件实现：`index.html`（HTML + CSS + 原生 JS，无构建步骤）。
依赖已全部本地化到 `vendor/`，**断网也能打开**，不需要 npm install。

## 打开方式
直接双击 `index.html` 即可（已在 `file://` 下实测通过：地球 WebGL 正常渲染，登录/注册切换、校验、loading、toast 均正常）。
也可以起个静态服务：

```powershell
python -m http.server 8123
# 打开 http://127.0.0.1:8123/
```

## 开源核实：COBE（https://github.com/shuding/cobe）
已核对 GitHub 仓库与 npm 包，**确认开源，可商用**：

| 项目 | 结果 |
| --- | --- |
| GitHub 仓库 | https://github.com/shuding/cobe （公开仓库 `private: false`，非 fork） |
| 许可证 | **MIT License**（GitHub API `license.spdx_id = MIT`，仓库内 `LICENSE` 原文：Copyright (c) 2021 Shu Ding） |
| Stars / Forks | 6,147 ⭐ / 365 forks（2026-12-20 查询） |
| 语言 / 更新 | TypeScript，最近推送 2026-12-15 |
| 使用的版本 | npm `cobe@2.2.0`（`package.json` 里 `license: MIT`） |
| 本地文件 | `vendor/cobe.min.js`（由官方 npm 包 `dist/index.esm.js` 转成经典脚本，仅把 `export{He as default}` 改为 `window.createGlobe=He`，其余代码未动） |
| 许可证副本 | `vendor/cobe-LICENSE.txt`、`vendor/cobe-package.json` |

MIT 协议只要求保留版权声明与许可声明，本目录已在 `vendor/` 中保留，可放心用于个人或商业项目。

## 其他素材
- 字体：Inter、JetBrains Mono（均为 SIL Open Font License 1.1），已从 Google Fonts 下载 latin 子集到 `vendor/fonts/`（附 `fonts.css`），中文使用系统字体回退。
- 图标：Google / GitHub 标志为页面内联 SVG。

## 目录结构
```
login-cobe/
├─ index.html              页面全部代码（样式 + 交互 + 地球初始化）
├─ README.md               本说明
└─ vendor/
   ├─ cobe.min.js          COBE 2.2.0（本地副本）
   ├─ cobe-LICENSE.txt     MIT 许可证原文
   ├─ cobe-package.json    官方包信息（版本/许可证）
   └─ fonts/
      ├─ fonts.css
      └─ *.woff2           Inter / JetBrains Mono
```

## 已实现
- 点阵地球：12 个城市标记 + 5 条航线弧；自动缓慢旋转、可拖拽旋转（松手 1.6s 后恢复自转）；`prefers-reduced-motion` 关闭自转
- 登录 / 注册切换：标题、副标题、按钮文案、昵称字段、「记住我/忘记密码」行联动
- 密码显示/隐藏、邮箱与密码校验（错误提示在输入框下方）、提交 loading 态、演示 toast
- Google / GitHub 第三方按钮、游客模式入口
- 响应式：≤980px 上下堆叠，≤520px 隐藏统计数字、缩小地球
- 无障碍：`aria-selected`、`aria-label`、`aria-live` toast；输入框自动填充属性

## 想换成真实登录
把 `form.addEventListener('submit')` 里的 `setTimeout` 演示替换为你的接口调用即可；
本地游客数据可在登录成功后与账号数据合并。
