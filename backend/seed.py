"""Idempotent mock seed script for 「记录我的中国行」.

Usage:
    python seed.py           # Seed only if database is empty
    python seed.py --force   # Reset sample cities and regenerate sample WebP artwork
"""

import argparse
import asyncio
import json
import math
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from sqlalchemy import func, select

from app.config import settings
from app.database import AsyncSessionLocal, init_db
from app.models import CityVisit, Photo


SAMPLE_CITIES = [
    {
        "adcode": "110000",
        "city_name": "北京",
        "province_name": "北京市",
        "province_adcode": "110000",
        "lng": 116.4053,
        "lat": 39.905,
        "visit_date": "2023-10-01",
        "date_precision": "month",
        "sort_order": 1,
        "note": "秋末蓝调时分的故宫角楼与景山落日余晖退去后的深蓝天幕，在胡同尽头吹着微凉的晚风，城市辽阔而安静。",
        "tags": ["故宫角楼", "景山公园", "什刹海", "蓝调时刻"],
        "photos": [
            ("seed_bj_1", 1200, 820, "角楼倒影与深蓝天际线", "2023-10-04", "palace"),
            ("seed_bj_2", 900, 1200, "胡同尽头的霜蓝色黄昏", "2023-10-05", "skyline"),
            ("seed_bj_3", 1200, 900, "颐和园昆明湖薄雾", "2023-10-06", "lake"),
            ("seed_bj_4", 1000, 1000, "国家大剧院夜色穹顶", "2023-10-07", "dome"),
            ("seed_bj_5", 1280, 800, "奥林匹克塔星夜光束", "2023-10-08", "aurora"),
        ],
    },
    {
        "adcode": "610100",
        "city_name": "西安",
        "province_name": "陕西省",
        "province_adcode": "610000",
        "lng": 108.948,
        "lat": 34.2632,
        "visit_date": "2024-04-12",
        "date_precision": "day",
        "sort_order": 2,
        "note": "在永宁门城墙上骑行一整圈，细雨后的青石板泛着冷冽的微光，钟楼与大雁塔在雾蓝夜幕中静静矗立千年。",
        "tags": ["古城墙", "大雁塔", "陕历博", "雨夜长安"],
        "photos": [
            ("seed_xa_1", 1200, 800, "永宁门雨后青石城墙", "2024-04-12", "wall"),
            ("seed_xa_2", 860, 1200, "大雁塔北广场雾蓝夜色", "2024-04-13", "tower"),
            ("seed_xa_3", 1180, 880, "秦岭北麓远山层峦", "2024-04-14", "mountains"),
        ],
    },
    {
        "adcode": "510100",
        "city_name": "成都",
        "province_name": "四川省",
        "province_adcode": "510000",
        "lng": 104.0657,
        "lat": 30.6595,
        "visit_date": "2024-11-01",
        "date_precision": "month",
        "sort_order": 3,
        "note": "府南河畔的慢节奏与微雨茶馆，清晨能遥望西岭雪山的冰蓝轮廓，夜晚安顺廊桥在水面投下温柔光晕。",
        "tags": ["安顺廊桥", "西岭雪山", "玉林路", "竹影茶馆"],
        "photos": [
            ("seed_cd_1", 1200, 840, "遥望雪山与天府蓝空", "2024-11-03", "peaks"),
            ("seed_cd_2", 900, 1180, "锦江夜航微光倒影", "2024-11-04", "lake"),
            ("seed_cd_3", 1200, 900, "青城山幽谷薄岚", "2024-11-05", "mountains"),
            ("seed_cd_4", 1040, 960, "东郊记忆工业蓝调", "2024-11-06", "skyline"),
        ],
    },
    {
        "adcode": "430100",
        "city_name": "长沙",
        "province_name": "湖南省",
        "province_adcode": "430000",
        "lng": 112.9823,
        "lat": 28.1941,
        "visit_date": "2025-05-02",
        "date_precision": "day",
        "sort_order": 4,
        "note": "湘江晚风拂过橘子洲头，岳麓山顶俯瞰两岸冰蓝霓虹与跨江大桥，深夜的梅溪湖大剧院像漂浮在星海中的白莲。",
        "tags": ["橘子洲", "岳麓山", "IFS", "湘江夜景"],
        "photos": [
            ("seed_cs_1", 1280, 820, "湘江两岸蓝调天际线", "2025-05-02", "skyline"),
            ("seed_cs_2", 880, 1180, "岳麓山清晨云海", "2025-05-03", "mountains"),
            ("seed_cs_3", 1200, 860, "梅溪湖艺术中心曲线", "2025-05-04", "dome"),
        ],
    },
    {
        "adcode": "530100",
        "city_name": "昆明",
        "province_name": "云南省",
        "province_adcode": "530000",
        "lng": 102.7123,
        "lat": 25.0406,
        "visit_date": "2026-01-18",
        "date_precision": "day",
        "sort_order": 5,
        "note": "冬日的滇池海埂大坝满天海鸥掠过蔚蓝湖面，西山龙门下水天一色，空气里都是清澈的高原阳光与松风气息。",
        "tags": ["滇池", "海埂大坝", "西山", "高原晴空"],
        "photos": [
            ("seed_km_1", 1260, 840, "滇池蔚蓝湖面与远山", "2026-01-18", "lake"),
            ("seed_km_2", 900, 1200, "翠湖冬日薄雾树影", "2026-01-19", "aurora"),
            ("seed_km_3", 1200, 900, "石林星夜银河微光", "2026-01-20", "peaks"),
        ],
    },
]


def _lerp(a: float, b: float, t: float) -> int:
    return int(a + (b - a) * t)


def _generate_cool_landscape(width: int, height: int, motif: str, seed_key: str) -> Image.Image:
    """Generate a high-aesthetic midnight-blue/ice-cyan atmospheric travel postcard (strictly zero yellow/orange)."""
    rng = random.Random(seed_key)
    img = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(img, "RGBA")

    # Palette variations (purely deep midnight blue -> misty azure -> cyan/ice white)
    palettes = [
        ((7, 16, 30), (16, 42, 74), (56, 189, 248)),
        ((6, 20, 38), (18, 55, 92), (34, 211, 238)),
        ((9, 18, 36), (25, 58, 98), (125, 211, 252)),
        ((5, 14, 28), (15, 48, 82), (96, 165, 250)),
    ]
    top_c, mid_c, glow_c = palettes[rng.randrange(len(palettes))]

    # Smooth vertical sky gradient
    for y in range(height):
        t = y / max(height - 1, 1)
        r = _lerp(top_c[0], mid_c[0], t)
        g = _lerp(top_c[1], mid_c[1], t)
        b = _lerp(top_c[2], mid_c[2], t)
        draw.line([(0, y), (width, y)], fill=(r, g, b))

    # Atmospheric radial glow (blurred overlay)
    glow_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow_layer)
    gx = int(width * rng.uniform(0.28, 0.72))
    gy = int(height * rng.uniform(0.22, 0.50))
    radius = int(min(width, height) * rng.uniform(0.35, 0.55))
    for i in range(6, 0, -1):
        rad = int(radius * (i / 6))
        alpha = int(14 * (7 - i))
        gdraw.ellipse((gx - rad, gy - rad, gx + rad, gy + rad), fill=(*glow_c, alpha))
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(radius=42))
    img = Image.alpha_composite(img.convert("RGBA"), glow_layer)
    draw = ImageDraw.Draw(img, "RGBA")

    # Subtle stars / atmospheric particles
    for _ in range(75):
        sx = rng.randint(0, width)
        sy = rng.randint(0, int(height * 0.62))
        sr = rng.choice([1, 1, 1, 2])
        sa = rng.randint(60, 190)
        draw.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(210, 238, 255, sa))

    # Draw motif silhouette layers
    if motif in ("mountains", "peaks"):
        layers = 4
        for layer in range(layers):
            base_y = int(height * (0.50 + layer * 0.11))
            amp = int(height * (0.14 - layer * 0.02))
            phase = rng.uniform(0, math.tau)
            freq = rng.uniform(1.6, 3.2) + layer * 0.5
            pts = [(0, height)]
            steps = 60
            for i in range(steps + 1):
                x = int(width * i / steps)
                y = base_y - int(
                    abs(math.sin(i / steps * math.pi * freq + phase)) * amp
                    + math.cos(i / steps * math.pi * (freq * 1.9) + phase) * (amp * 0.28)
                )
                pts.append((x, y))
            pts.append((width, height))
            shade = 10 + (layers - layer) * 8
            draw.polygon(pts, fill=(shade, shade + 16, shade + 36, 235))
            # Ice rim highlight on mountain ridge
            draw.line(pts[1:-1], fill=(125, 211, 252, 55 + layer * 15), width=2)

    elif motif in ("lake", "aurora"):
        horizon = int(height * 0.58)
        # Distant ridge
        pts = [(0, horizon)]
        for i in range(41):
            x = int(width * i / 40)
            y = horizon - int(abs(math.sin(i * 0.25 + rng.random() * 0.2)) * height * 0.11)
            pts.append((x, y))
        pts.append((width, horizon))
        draw.polygon(pts, fill=(11, 26, 48, 230))
        # Water surface
        draw.rectangle((0, horizon, width, height), fill=(8, 22, 42, 240))
        # Shimmering cyan water reflections
        for i in range(38):
            ry = horizon + int((height - horizon) * (i / 38) ** 1.25)
            rw = int(width * rng.uniform(0.08, 0.36) * (1 - i / 52))
            rx = gx + rng.randint(-width // 10, width // 10)
            alpha = max(18, 125 - i * 3)
            draw.line([(rx - rw, ry), (rx + rw, ry)], fill=(125, 211, 252, alpha), width=2)

    elif motif in ("skyline", "tower", "wall", "palace"):
        horizon = int(height * 0.68)
        # Water or plaza below
        draw.rectangle((0, horizon, width, height), fill=(7, 17, 32, 245))
        # Distant architectural silhouette
        x = 0
        while x < width:
            bw = rng.randint(width // 24, width // 11)
            bh = rng.randint(int(height * 0.08), int(height * 0.34))
            draw.rectangle((x, horizon - bh, x + bw - 3, horizon), fill=(10, 22, 40, 240))
            draw.line([(x, horizon - bh), (x + bw - 3, horizon - bh)], fill=(56, 189, 248, 95), width=2)
            # Cool cyan window grid
            for wy in range(horizon - bh + 12, horizon - 10, 14):
                for wx in range(x + 6, x + bw - 10, 10):
                    if rng.random() > 0.55:
                        draw.rectangle((wx, wy, wx + 4, wy + 5), fill=(125, 211, 252, rng.randint(70, 170)))
            # Reflection shimmer
            draw.rectangle((x + 2, horizon + 4, x + bw - 5, min(height, horizon + bh // 2)), fill=(34, 211, 238, 22))
            x += bw
        # Central landmark spire / pagoda silhouette
        cx = width // 2
        spire_h = int(height * 0.42)
        draw.polygon(
            [(cx, horizon - spire_h), (cx - width // 22, horizon), (cx + width // 22, horizon)],
            fill=(14, 34, 62, 245),
        )
        draw.line([(cx, horizon - spire_h), (cx, horizon)], fill=(186, 230, 253, 140), width=2)

    else:  # dome / modern curves
        horizon = int(height * 0.65)
        draw.rectangle((0, horizon, width, height), fill=(7, 18, 35, 245))
        # Futuristic luminous shell dome
        cx = width // 2
        rx = int(width * 0.32)
        ry = int(height * 0.26)
        draw.chord((cx - rx, horizon - ry, cx + rx, horizon + ry), 180, 360, fill=(16, 40, 72, 235), outline=(125, 211, 252, 170), width=3)
        for k in range(1, 5):
            sub_rx = int(rx * k / 5)
            draw.arc((cx - sub_rx, horizon - ry, cx + sub_rx, horizon + ry), 180, 360, fill=(56, 189, 248, 85), width=2)
        # Reflection arc
        draw.chord((cx - rx, horizon - ry // 2, cx + rx, horizon + ry // 2), 0, 180, fill=(34, 211, 238, 38))

    # Crisp subtle frame sheen
    draw.rectangle((0, 0, width - 1, height - 1), outline=(125, 211, 252, 35), width=2)
    return img.convert("RGB")


def _write_seed_photo(stem: str, w: int, h: int, motif: str) -> tuple[str, str, float]:
    large_path = settings.UPLOAD_DIR / "large" / f"{stem}.webp"
    thumb_path = settings.UPLOAD_DIR / "thumb" / f"{stem}.webp"

    img = _generate_cool_landscape(w, h, motif, stem)
    img.save(large_path, format="WEBP", quality=86, method=6)

    thumb = img.copy()
    thumb.thumbnail((480, 480), Image.Resampling.LANCZOS)
    thumb.save(thumb_path, format="WEBP", quality=80, method=6)

    return f"/uploads/large/{stem}.webp", f"/uploads/thumb/{stem}.webp", round(w / h, 4)


async def seed(force: bool = False) -> None:
    await init_db()
    async with AsyncSessionLocal() as db:
        count = (await db.execute(select(func.count(CityVisit.adcode)))).scalar_one()
        if count > 0 and not force:
            print(f"[seed] Database already has {count} city records. Skipping (use --force to reset samples).")
            return

        for item in SAMPLE_CITIES:
            existing = (
                await db.execute(select(CityVisit).where(CityVisit.adcode == item["adcode"]))
            ).scalar_one_or_none()
            if existing:
                await db.delete(existing)
                await db.flush()

            visit = CityVisit(
                adcode=item["adcode"],
                city_name=item["city_name"],
                province_name=item["province_name"],
                province_adcode=item["province_adcode"],
                lng=item["lng"],
                lat=item["lat"],
                visit_date=item["visit_date"],
                date_precision=item["date_precision"],
                sort_order=item["sort_order"],
                note=item["note"],
                tags_json=json.dumps(item["tags"], ensure_ascii=False),
                is_visited=True,
            )
            db.add(visit)
            await db.flush()

            for stem, w, h, caption, taken_at, motif in item["photos"]:
                large_url, thumb_url, ratio = _write_seed_photo(stem, w, h, motif)
                db.add(
                    Photo(
                        city_adcode=item["adcode"],
                        file_path=large_url,
                        thumb_path=thumb_url,
                        caption=caption,
                        taken_at=taken_at,
                        aspect_ratio=ratio,
                    )
                )

        await db.commit()
        print(f"[seed] Successfully seeded {len(SAMPLE_CITIES)} cities with atmospheric WebP sample photos.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed sample China travel data")
    parser.add_argument("--force", action="store_true", help="Overwrite sample cities even if DB is non-empty")
    args = parser.parse_args()
    asyncio.run(seed(force=args.force))
