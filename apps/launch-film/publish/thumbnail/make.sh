#!/usr/bin/env bash
# Rebuilds the thumbnail (../THUMBNAIL.md): the graph scene's widest still (89.8 s, the finale's names only), shifted
# right of centre with its left edge fading into the ink, "One graph." / "Two agents." in Inter 600 on the left, the
# small mark at the bottom left. Writes thumb-2560.png here and ../../out/thumbnail-1280.png (the upload).
# Needs the film's render (Chromium), Playwright, Pillow and Inter installed as a system font; run it alone (one heavy
# job at a time).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
film="$(cd "$here/../.." && pwd)"
node "$film/scripts/render.mjs" --stills 89.8 --dir "$here"
cp "$film/../../brand/devpilot-mark-small.svg" "$here/mark.svg"
node "$here/shoot.cjs"
mkdir -p "$film/out"
python3 -c "
from PIL import Image
im = Image.open('$here/thumb-2560.png').convert('RGB')
im.resize((1280, 720), Image.LANCZOS).save('$film/out/thumbnail-1280.png', optimize=True)
im.resize((320, 180), Image.LANCZOS).save('$film/out/thumbnail-320.png')
"
echo "$film/out/thumbnail-1280.png"
