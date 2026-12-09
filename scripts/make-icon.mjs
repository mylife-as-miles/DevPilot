// Renders the Devpilot mark (src/art/Logo.tsx, brand/devpilot-icon.svg) as the desktop app icon:
// build/icon.ico (16, 20, 24, 32, 40, 48, 64, 96, 128, 256 px, PNG-compressed entries) and
// build/icon.png (512 px), plus the macOS icon: build/icon.icns (16 to 1024 px, with the 2x sizes)
// and build/icon-mac.png (1024 px, the Dock icon of `electron .`). A Mac icon is not full bleed: the
// plate is the "Big Sur" squircle at 80% of the canvas with a soft drop shadow, so it sits in the
// Dock at the same size as every other app. Each size is drawn at its own pixel size in headless Edge (or Chrome)
// through playwright-core, the same way scripts/shot.mjs launches it.
//
// The mark is the robot's head of brand/README.md (the same numbers as src/art/mark-shape.ts): at
// 32 px and below its small weight (heavier antennae, a bolder `</>`), as brand/devpilot-icon-small.svg.
// It stands on the plate where the brand icon puts it (76% of the plate, 84% for the small weight).
// Every size is hinted lightly: the head's outline lands on whole pixels (its width and height a
// whole number of pixels, the scale per axis within a few percent of the brand's, the head centred
// on the plate), so the head's sides and the visor's rim stay sharp; the 16 px icon is drawn in
// pixels (PIXEL_16). The plate is flat ink (one hairline from 48 px up, so it holds its edge on a
// dark taskbar).
//
//   node scripts/make-icon.mjs [--previews[=<dir>]]   (previews go to scratch/icon/ by default)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];

/** The mark's paths in its 100-unit box (src/art/mark-shape.ts: MARK_HEAD_PATH, the ears, the antennae, MARK_CODE_PATH). */
const HEAD = 'M35.7 25.8H64.3A20 20 0 0 1 84.3 45.8V67.2A20 20 0 0 1 64.3 87.2H35.7A20 20 0 0 1 15.7 67.2V45.8A20 20 0 0 1 35.7 25.8ZM38.7 37.1H61.3A16.4 16.4 0 0 1 77.7 53.5V54.4A16.4 16.4 0 0 1 61.3 70.8H38.7A16.4 16.4 0 0 1 22.3 54.4V53.5A16.4 16.4 0 0 1 38.7 37.1Z';
const EARS = 'M14.2 40.6H10.8A3.4 3.4 0 0 0 7.4 44V62.5A3.4 3.4 0 0 0 10.8 65.9H14.2ZM85.8 40.6H89.2A3.4 3.4 0 0 1 92.6 44V62.5A3.4 3.4 0 0 1 89.2 65.9H85.8Z';
const CODE = 'M39.9 47 32.3 53.4 39.9 59.8M53.8 46.3 47 61.4M60.1 47 67.7 53.4 60.1 59.8';
const WEIGHT = {
  regular: { antennae: 'M25.3 16H27.7V28H25.3ZM22.1 13.6A4.4 4.4 0 1 1 30.9 13.6A4.4 4.4 0 1 1 22.1 13.6ZM72.3 16H74.7V28H72.3ZM69.1 13.6A4.4 4.4 0 1 1 77.9 13.6A4.4 4.4 0 1 1 69.1 13.6Z', stroke: 3.6, share: 0.76, dy: 1 },
  small: { antennae: 'M24.7 16H28.3V28H24.7ZM21.3 13.6A5.2 5.2 0 1 1 31.7 13.6A5.2 5.2 0 1 1 21.3 13.6ZM71.7 16H75.3V28H71.7ZM68.3 13.6A5.2 5.2 0 1 1 78.7 13.6A5.2 5.2 0 1 1 68.3 13.6Z', stroke: 5, share: 0.84, dy: 1 },
};
/** The head's box in the mark's units: the outline the hinting puts on whole pixels. */
const HEAD_BOX = { x: 15.7, y: 25.8, w: 68.6, h: 61.4 };

const INK = '#0c0c0e';
const IVORY = '#f2f1ee';

/**
 * The 16 px icon is drawn in pixels: at that size the vector's antennae are a grey hair and its `</>`
 * a smudge. The head and visor where the hinted vector puts them, the ears against the head, round
 * antenna tips of 2 x 2, and the visor's code reduced to its two brackets (the slash has no room
 * between them at this size).
 */
const PIXEL_16 = [
  '................',
  '................',
  '...##......##...',
  '...##......##...',
  '....#......#....',
  '....########....',
  '...##########...',
  '..###......###..',
  '..##..#..#..##..',
  '..##.#....#.##..',
  '..##..#..#..##..',
  '...##########...',
  '...##########...',
  '....########....',
  '................',
  '................',
];

/** A pixel mark as one path of unit squares. */
function pixels(rows) {
  let d = '';
  rows.forEach((row, y) => [...row].forEach((c, x) => c === '#' && (d += `M${x} ${y}h1v1h-1z`)));
  return `<path fill="${IVORY}" shape-rendering="crispEdges" d="${d}"/>`;
}

/**
 * The mark on a square plate at (`px`, `py`), `side` pixels wide, in pixels: the brand icon's share of
 * the plate, the small weight at 32 px and below, hinted so the head's outline is on whole pixels.
 */
function mark(size, px, py, side, exact = false) {
  const w = size <= 32 ? WEIGHT.small : WEIGHT.regular;
  const k = (side * w.share) / 100;
  // The brand icon centres the mark's box on the plate, one unit low (the antennae weigh less than the chin).
  const cx = px + side / 2;
  const top = py + side / 2 - 50 * k + (side * w.dy) / 100 + HEAD_BOX.y * k;
  let sx = k;
  let sy = k;
  let headTop = top;
  if (!exact) {
    // A whole number of pixels each way (even across, so the centred head lands on whole pixels),
    // the pair that keeps the mark's proportions and size best.
    let best = null;
    const across = Math.floor((HEAD_BOX.w * k) / 2) * 2;
    const down = Math.floor(HEAD_BOX.h * k);
    for (const W of [across, across + 2]) {
      for (const H of [down, down + 1]) {
        if (W <= 0 || H <= 0) continue;
        const ax = W / HEAD_BOX.w;
        const ay = H / HEAD_BOX.h;
        const cost = 4 * Math.abs(Math.log(ax / ay)) + Math.abs(Math.log(Math.sqrt(ax * ay) / k));
        if (!best || cost < best.cost) best = { ax, ay, cost };
      }
    }
    sx = best.ax;
    sy = best.ay;
    headTop = Math.round(top + ((k - sy) * HEAD_BOX.h) / 2);
  }
  const ox = cx - 50 * sx;
  const oy = headTop - HEAD_BOX.y * sy;
  return `<g transform="translate(${+ox.toFixed(4)} ${+oy.toFixed(4)}) scale(${+sx.toFixed(5)} ${+sy.toFixed(5)})" fill="${IVORY}">
    <path d="${w.antennae}${EARS}"/>
    <path fill-rule="evenodd" d="${HEAD}"/>
    <path d="${CODE}" fill="none" stroke="${IVORY}" stroke-width="${w.stroke}" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;
}

function svg(size) {
  // Large icons sit a hair inside their canvas, as Windows icons do; small ones use every pixel.
  const inset = size >= 32 ? Math.round(size / 32) : 0;
  const side = size - inset * 2;
  const radius = size <= 16 ? 3.5 : +(side * 0.225).toFixed(2);
  const hair = size >= 48 ? Math.max(1, Math.round(size / 128)) : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect x="${inset}" y="${inset}" width="${side}" height="${side}" rx="${radius}" fill="${INK}"/>
  ${hair ? `<rect x="${inset + hair / 2}" y="${inset + hair / 2}" width="${side - hair}" height="${side - hair}" rx="${radius - hair / 2}" fill="none" stroke="#fff" stroke-opacity="0.1" stroke-width="${hair}"/>` : ''}
  ${size === 16 ? pixels(PIXEL_16) : mark(size, inset, inset, side)}
</svg>`;
}

/**
 * The macOS icon at one pixel size: the plate on an 824/1024 squircle (corner radius 22.4% of the
 * plate), a short soft shadow under it, and the mark at the same share of the plate as on Windows.
 */
function macSvg(size) {
  const plate = size * (824 / 1024);
  const at0 = (size - plate) / 2;
  const radius = plate * 0.2237;
  const hair = size >= 64 ? Math.max(1, Math.round(size / 256)) : 0;
  const shadow = size >= 32 ? `<filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${(size * 0.011).toFixed(2)}" stdDeviation="${(size * 0.012).toFixed(2)}" flood-color="#000" flood-opacity="0.42"/></filter>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${shadow ? `<defs>${shadow}</defs>` : ''}
  <rect x="${at0}" y="${at0}" width="${plate}" height="${plate}" rx="${radius}" fill="${INK}"${shadow ? ' filter="url(#s)"' : ''}/>
  ${hair ? `<rect x="${at0 + hair / 2}" y="${at0 + hair / 2}" width="${plate - hair}" height="${plate - hair}" rx="${radius - hair / 2}" fill="none" stroke="#fff" stroke-opacity="0.12" stroke-width="${hair}"/>` : ''}
  ${mark(size, at0, at0, plate, size > 256)}
</svg>`;
}

/** The sizes of an .icns file: [type code, pixel size]. The 2x entries are the next size up under the smaller name. */
const ICNS = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
];

/** An ICNS container: 'icns', its length, then one chunk (type, length, PNG) per size. */
function icns(images) {
  const chunks = ICNS.map(([type, size]) => {
    const png = images.get(size);
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const total = 8 + chunks.reduce((n, c) => n + c.length, 0);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}

/** An ICO container with PNG entries: a 6-byte header, a 16-byte directory entry per image, then the PNGs. */
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e); // 0 means 256
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt8(0, e + 2); // no palette
    header.writeUInt8(0, e + 3);
    header.writeUInt16LE(1, e + 4); // colour planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map((i) => i.png)]);
}

const candidates = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const found = candidates.find((p) => existsSync(p));
const browser = await chromium.launch({ headless: true, ...(found ? { executablePath: found } : { channel: 'chrome' }) });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const render = async (size) => {
    await page.setViewportSize({ width: Math.max(size, 64), height: Math.max(size, 64) });
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg(size)}`);
    return page.locator('svg').screenshot({ omitBackground: true, type: 'png' });
  };
  const renderMac = async (size) => {
    await page.setViewportSize({ width: Math.max(size, 64), height: Math.max(size, 64) });
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>${macSvg(size)}`);
    return page.locator('svg').screenshot({ omitBackground: true, type: 'png' });
  };
  const images = [];
  for (const size of ICO_SIZES) images.push({ size, png: await render(size) });
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'icon.ico'), ico(images));
  writeFileSync(path.join(out, 'icon.png'), await render(512));
  const mac = new Map();
  for (const size of new Set(ICNS.map(([, n]) => n))) mac.set(size, await renderMac(size));
  writeFileSync(path.join(out, 'icon.icns'), icns(mac));
  writeFileSync(path.join(out, 'icon-mac.png'), mac.get(1024));
  const previews = process.argv.find((a) => a === '--previews' || a.startsWith('--previews='));
  if (previews) {
    const dir = previews.includes('=') ? path.resolve(previews.slice(previews.indexOf('=') + 1)) : path.join(root, 'scratch', 'icon');
    mkdirSync(dir, { recursive: true });
    for (const [size, png] of mac) writeFileSync(path.join(dir, `mac-${size}.png`), png);
    for (const { size, png } of images) writeFileSync(path.join(dir, `app-${size}.png`), png);
  }
  console.log(`Wrote build/icon.ico (${ICO_SIZES.join(', ')} px), build/icon.png (512 px), build/icon.icns and build/icon-mac.png (1024 px)`);
} finally {
  await browser.close();
}
