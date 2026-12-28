import { deflateSync } from 'node:zlib';
import { markCoverage, markSvgBody, MARK_WEIGHT } from '../src/art/mark-shape';

/**
 * The web client's icons, drawn in code from Devpilot's own mark at build time (mobile/vite.web.config.ts):
 * the favicon as SVG; the Home Screen icons as PNG (iPadOS takes no SVG for an apple-touch-icon), each a
 * raster of the same mark on the launch's ink. No picture is stored anywhere: the mark's paths are
 * src/art/mark-shape.ts's, the robot's head of brand/README.md.
 */

const INK = [0x07, 0x07, 0x08];
const IVORY = [0xf2, 0xf1, 0xee];

/** The favicon: the small mark in ivory on a rounded ink tile, placed as brand/devpilot-icon-small.svg places it. */
export function faviconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#070708"/><g transform="translate(2.56 2.88) scale(0.2688)">${markSvgBody(true, '#f2f1ee')}</g></svg>`;
}

/**
 * Where the mark's 100-unit box stands in a `size` px icon: `share` of the side, centred across and a
 * hair low (the antennae weigh less than the chin), as the brand icon puts it. Full bleed: the system
 * rounds a Home Screen icon's corners itself, and the mark keeps inside a maskable icon's safe circle.
 */
export function iconBox(size: number, share = 0.62) {
  const scale = (size * share) / 100;
  return { scale, x: (size - size * share) / 2, y: (size - size * share) / 2 + size * 0.01 };
}

/** A square PNG of `size` pixels: the ink, and the mark on it, each pixel ivory by how much of it the mark covers. */
export function iconPng(size: number, share = 0.62): Buffer {
  const { scale, x: bx, y: by } = iconBox(size, share);
  const unit = 1 / scale;
  const row = 1 + size * 3;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) {
    raw[y * row] = 0; // no filter
    const v = (y - by) * unit;
    for (let x = 0; x < size; x++) {
      const u = (x - bx) * unit;
      const a = u + unit < 0 || v + unit < 0 || u > 100 || v > 100 ? 0 : markCoverage(u, v, unit, MARK_WEIGHT, 4);
      const at = y * row + 1 + x * 3;
      for (let i = 0; i < 3; i++) raw[at + i] = Math.round(INK[i] + (IVORY[i] - INK[i]) * a);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** The web app manifest: "Add to Home Screen" opens Sable on its own, without the browser's bars, on the launch's ink. */
export function manifest(): string {
  return JSON.stringify({
    name: 'Devpilot',
    short_name: 'Devpilot',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#070708',
    theme_color: '#070708',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  });
}

/** What index.html's head gets: the icon, the Home Screen icon, the manifest, and the standalone look on iPadOS. */
export const HEAD_LINKS = [
  '<link rel="icon" type="image/svg+xml" href="./assets/favicon.svg" />',
  '<link rel="apple-touch-icon" href="./assets/icon-180.png" />',
  '<link rel="manifest" href="./assets/manifest.webmanifest" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />',
  '<meta name="apple-mobile-web-app-title" content="Devpilot" />',
].join('\n    ');
