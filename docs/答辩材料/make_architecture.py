from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parent
OUT = ROOT / "系统架构图.png"

W, H = 1600, 900
BG = "#F4F9FA"
INK = "#18323D"
MUTED = "#52707A"
PANEL = "#FFFFFF"
BORDER = "#C6DBE1"
HEADER = "#255D6A"
CHIP = "#EDF5F7"
ACCENT = "#2F7E8B"

image = Image.new("RGB", (W, H), BG)
draw = ImageDraw.Draw(image)


def font(size: int, bold: bool = False):
    path = "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc"
    return ImageFont.truetype(path, size)


def rounded_box(x1, y1, x2, y2, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(
        (x1, y1, x2, y2),
        radius=radius,
        fill=fill,
        outline=outline,
        width=width,
    )


def arrow(x1, y1, x2, y2, color=MUTED, width=3, dash=False):
    if dash:
        step = 14
        total = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5
        if total == 0:
            return
        ux, uy = (x2 - x1) / total, (y2 - y1) / total
        x, y = x1, y1
        while ((x - x1) ** 2 + (y - y1) ** 2) ** 0.5 < total - 12:
            nx, ny = x + ux * step * 0.55, y + uy * step * 0.55
            draw.line((x, y, nx, ny), fill=color, width=width)
            x += ux * step
            y += uy * step
    else:
        draw.line((x1, y1, x2, y2), fill=color, width=width)
    angle = ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5
    if angle == 0:
        return
    ux, uy = (x2 - x1) / angle, (y2 - y1) / angle
    px, py = -uy, ux
    size = 12
    draw.polygon(
        [
            (x2, y2),
            (x2 - ux * size + px * size * 0.55, y2 - uy * size + py * size * 0.55),
            (x2 - ux * size - px * size * 0.55, y2 - uy * size - py * size * 0.55),
        ],
        fill=color,
    )


# Title
draw.text((64, 42), "迹忆 · 系统架构与数据流", font=font(46, True), fill=INK)
draw.text(
    (66, 106),
    "Vue 3 前端  ·  Express API  ·  Prisma / SQLite  ·  高德地图开放平台",
    font=font(21),
    fill=MUTED,
)

panels = [
    {
        "x": 60,
        "title": "浏览器端",
        "subtitle": "Vue 3 + Vite + TypeScript",
        "items": [
            ("地图 MapPanel", "高德 JS API 2.0 / 缩放 / 图钉 / 信息卡"),
            ("照片墙 PhotoWall", "PhotoCard / 可收起抽屉"),
            ("表单与详情弹窗", "FootprintFormDialog / DetailDialog"),
            ("Pinia 状态", "footprints / hoveredId / 统计"),
        ],
        "height": 72,
        "step": 92,
        "start": 286,
    },
    {
        "x": 575,
        "title": "服务端",
        "subtitle": "Node.js + Express + TypeScript",
        "items": [
            ("配置接口 /api/config", "向前端下发地图 JS Key 配置"),
            ("足迹 CRUD", "/api/footprints · 图片上传与清理"),
            ("地点搜索", "/api/locations/search"),
            ("地点反查", "/api/locations/reverse"),
            ("Prisma 数据访问", "Footprint / Photo 两张表"),
        ],
        "height": 64,
        "step": 81,
        "start": 266,
    },
    {
        "x": 1090,
        "title": "数据与外部服务",
        "subtitle": "本地存储 + 高德开放平台",
        "items": [
            ("SQLite 数据库", "server/prisma/dev.db"),
            ("本地照片目录", "server/uploads/"),
            ("高德 Web 服务", "地点搜索 / 逆地理编码"),
            ("高德 JS API", "底图瓦片 / 控件 / 图钉"),
        ],
        "height": 72,
        "step": 92,
        "start": 286,
    },
]

PANEL_Y = 172
PANEL_H = 560
PANEL_W = 445

for panel in panels:
    x = panel["x"]
    y = PANEL_Y
    rounded_box(x, y, x + PANEL_W, y + PANEL_H, 24, PANEL, BORDER, 2)
    rounded_box(x, y, x + PANEL_W, y + 70, 24, HEADER, HEADER)
    draw.rectangle((x, y + 45, x + PANEL_W, y + 70), fill=HEADER)
    draw.text((x + 24, y + 14), panel["title"], font=font(26, True), fill="#FFFFFF")
    draw.text(
        (x + 24, y + 45),
        panel["subtitle"],
        font=font(15),
        fill="#D6E8EC",
    )

    for index, (title, subtitle) in enumerate(panel["items"]):
        top = panel["start"] + index * panel["step"]
        bottom = top + panel["height"]
        rounded_box(x + 22, top, x + PANEL_W - 22, bottom, 14, CHIP, "#D5E5E9", 1)
        draw.text((x + 38, top + 12), title, font=font(20, True), fill=INK)
        draw.text((x + 38, top + 38), subtitle, font=font(15), fill=MUTED)

# Arrows and labels
arrow(505, 420, 575, 420, ACCENT, 4)
draw.text((510, 376), "REST", font=font(16, True), fill=ACCENT)
draw.text((510, 446), "JSON / 文件", font=font(14), fill=MUTED)

arrow(1020, 350, 1090, 350, ACCENT, 4)
draw.text((1022, 312), "SQL / 文件", font=font(15, True), fill=ACCENT)

arrow(1020, 610, 1090, 610, ACCENT, 4)
draw.text((1024, 574), "HTTPS", font=font(15, True), fill=ACCENT)

# JS API path above the panels
arrow(282, 160, 1312, 160, "#7A9AA2", 3, dash=True)
draw.text(
    (635, 130),
    "高德 JS API 2.0：由浏览器直接加载地图脚本与瓦片",
    font=font(16),
    fill="#55747D",
)

# Bottom note
rounded_box(60, 766, 1535, 852, 18, "#E5F1F3", None)
draw.text(
    (88, 784),
    "数据流：浏览器通过 REST 访问 Express；Express 通过 Prisma 读写 SQLite，照片写入 uploads；地点搜索/反查由高德 Web 服务完成。",
    font=font(18),
    fill=INK,
)
draw.text(
    (88, 814),
    "业务数据只保存在运行服务的电脑上。地图 JS Key 由 /api/config 下发，Web 服务 Key 仅保存在服务端配置中。",
    font=font(18),
    fill=MUTED,
)

image.save(OUT)
print(OUT)
