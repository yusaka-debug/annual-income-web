# アイコン生成（開発用）: python icons/make_icons.py
from PIL import Image, ImageDraw, ImageFont
import os
here = os.path.dirname(os.path.abspath(__file__))
FONTS = ["C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]

def font(px):
    for f in FONTS:
        try:
            return ImageFont.truetype(f, px)
        except Exception:
            pass
    return ImageFont.load_default()

def make(size, name):
    img = Image.new("RGB", (size, size), (31, 58, 95))
    d = ImageDraw.Draw(img)
    s = size / 512
    # 月別の棒グラフ(手取り=青、控除=橙・赤)
    for i, h in enumerate([150, 190, 170, 230, 260]):
        x = 92 + i * 62
        top = 400 - h
        d.rounded_rectangle([x*s, top*s, (x+44)*s, 400*s], radius=8*s, fill=(47, 128, 237))
        d.rectangle([x*s, top*s, (x+44)*s, (top+28)*s], fill=(242, 153, 74))
        d.rectangle([x*s, (top+28)*s, (x+44)*s, (top+44)*s], fill=(235, 87, 87))
    d.rounded_rectangle([80*s, 400*s, 432*s, 412*s], radius=6*s, fill=(255, 255, 255))
    # 円マーク
    cx, cy, r = 156, 128, 72
    d.ellipse([(cx-r)*s, (cy-r)*s, (cx+r)*s, (cy+r)*s], fill=(255, 255, 255))
    d.text((cx*s, (cy+4)*s), "¥", font=font(int(96*s)), fill=(31, 58, 95), anchor="mm")
    img.save(os.path.join(here, name))

make(512, "icon-512.png"); make(192, "icon-192.png"); make(180, "apple-touch-icon.png")
