"""Rysuje ikony aplikacji: trzy koraliki na wstędze, ostatni odhaczony."""
from pathlib import Path
from PIL import Image, ImageDraw

S = 2048
GREEN, WHITE, SOFT = (10, 128, 85), (255, 255, 255), (125, 196, 164)
img = Image.new("RGB", (S, S), GREEN)
d = ImageDraw.Draw(img)
cy = S // 2
dot = lambda x, r, c: d.ellipse((x - r, cy - r, x + r, cy + r), fill=c)
d.rounded_rectangle((430, cy - 62, 1300, cy + 62), 62, fill=SOFT)
dot(450, 165, WHITE)
dot(860, 165, WHITE)
dot(1385, 345, GREEN)
dot(1385, 300, WHITE)
pts = [(1258, cy + 8), (1350, cy + 100), (1520, cy - 92)]
d.line(pts, fill=GREEN, width=72, joint="curve")
for x, y in pts:
    d.ellipse((x - 36, y - 36, x + 36, y + 36), fill=GREEN)
out = Path(__file__).resolve().parent.parent / "app" / "icons"
for size in (180, 192, 512):
    img.resize((size, size), Image.LANCZOS).save(out / f"icon-{size}.png", optimize=True)
ios = out.parent.parent / "ios" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
img.resize((1024, 1024), Image.LANCZOS).save(ios / "icon.png", optimize=True)
