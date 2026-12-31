from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "icons" / "icon-128.png"
OUTPUT_DIR = ROOT / "store" / "edge" / "assets"
OUTPUT = OUTPUT_DIR / "logo-300.png"

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
with Image.open(SOURCE) as image:
    logo = image.convert("RGB").resize((300, 300), Image.Resampling.LANCZOS)
    logo.save(OUTPUT, format="PNG", optimize=True)

with Image.open(OUTPUT) as generated:
    if generated.size != (300, 300) or generated.format != "PNG":
        raise RuntimeError("Store logo validation failed")

print(f"Created {OUTPUT} (300 x 300 PNG, {OUTPUT.stat().st_size} bytes)")
