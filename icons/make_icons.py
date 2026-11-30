# アイコン生成（開発用）: python web/icons/make_icons.py
# 案2「給与明細」: 青地に明細の紙と金色の円マーク。Web用PNG と Windows版の app.ico を作る
from PIL import Image, ImageDraw, ImageFont
import os
here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(os.path.dirname(here))
FONTS = ["C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]

BLUE, NAVY, LINE = (47, 128, 237), (31, 58, 95), (201, 214, 232)
GOLD, GOLD_TEXT, WHITE = (242, 201, 76), (90, 61, 0), (255, 255, 255)


def font(px):
    for f in FONTS:
        try:
            return ImageFont.truetype(f, px)
        except Exception:
            pass
    return ImageFont.load_default()


def draw(size, rounded):
    """112 を1辺とした座標で描く。rounded=True は角丸(透明の角)、False は全面塗り(iPhone が角を丸める)"""
    big = size * 4                      # 縮小してなめらかにする
    s = big / 112
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=24 * s, fill=BLUE)
    else:
        d.rectangle([0, 0, big, big], fill=BLUE)
    ox, oy = -5, -5                     # 絵の中心を真ん中へ
    R = lambda x0, y0, x1, y1: [(x0 + ox) * s, (y0 + oy) * s, (x1 + ox) * s, (y1 + oy) * s]
    # 明細の紙
    d.rounded_rectangle(R(24, 20, 78, 92), radius=5 * s, fill=WHITE)
    d.rounded_rectangle(R(24, 20, 78, 34), radius=5 * s, fill=NAVY)
    d.rectangle(R(24, 28, 78, 34), fill=NAVY)
    for y, w in [(42, 38), (52, 30), (62, 34), (72, 20)]:
        d.rounded_rectangle(R(32, y, 32 + w, y + 4), radius=2 * s, fill=LINE)
    # 円マーク
    cx, cy, r = 80 + ox, 84 + oy, 19
    d.ellipse([(cx - r) * s, (cy - r) * s, (cx + r) * s, (cy + r) * s], fill=GOLD)
    d.text((cx * s, (cy + 0.5) * s), "¥", font=font(int(24 * s)), fill=GOLD_TEXT, anchor="mm")
    return img.resize((size, size), Image.LANCZOS)


def png(size, name):
    draw(size, rounded=False).convert("RGB").save(os.path.join(here, name))


png(512, "icon-512.png")
png(192, "icon-192.png")
png(180, "apple-touch-icon.png")
ico = draw(256, rounded=True)
ico.save(os.path.join(root, "app.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("ok")
