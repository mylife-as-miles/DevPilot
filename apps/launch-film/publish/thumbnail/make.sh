#!/usr/bin/env bash
# Rebuilds the three thumbnails (../THUMBNAIL.md) from the film's own frames: renders the stills they stand on, copies
# the marks and the film's variable Inter beside thumb.html, shoots each variant at 2560x1440 and writes
# ../../out/thumbnail-a-1280.png, -b-, -c- (the uploads) and a phone-size check sheet. out/thumbnail-1280.png is A.
# Needs the film's render (Chromium), Playwright and Pillow; run it alone (one heavy job at a time).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
film="$(cd "$here/../.." && pwd)"
node "$film/scripts/render.mjs" --stills 84.6,76.2,21.4 --dir "$here"
cp "$film/../../brand/devpilot-mark.svg" "$here/mark.svg"
cp "$film/../../brand/devpilot-mark-small.svg" "$here/mark-small.svg"
cp "$film/node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2" "$here/inter.woff2"
node "$here/shoot.cjs"
mkdir -p "$film/out"
python3 - "$here" "$film/out" <<'PY'
import sys
from PIL import Image
here, out = sys.argv[1], sys.argv[2]
sheet = Image.new('RGB', (3 * 320 + 4 * 16, 180 + 2 * 16 + 90 + 16), (40, 40, 44))
for i, v in enumerate('abc'):
    im = Image.open(f'{here}/thumb-{v}-2560.png').convert('RGB')
    im.resize((1280, 720), Image.LANCZOS).save(f'{out}/thumbnail-{v}-1280.png', optimize=True)
    sheet.paste(im.resize((320, 180), Image.LANCZOS), (16 + i * 336, 16))
    sheet.paste(im.resize((160, 90), Image.LANCZOS), (16 + i * 336, 212))
    if v == 'a':
        im.resize((1280, 720), Image.LANCZOS).save(f'{out}/thumbnail-1280.png', optimize=True)
sheet.save(f'{out}/thumbnail-sizes.png')
PY
ls -la "$film"/out/thumbnail-?-1280.png
