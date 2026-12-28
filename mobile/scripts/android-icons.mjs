// The mark as the Android app's icons: the notification icon and the splash mark as vectors, and the
// launcher icons (legacy square and round, and the adaptive icon's foreground) as PNGs at every density,
// drawn by headless Edge or Chrome. The adaptive icon's background is the ink colour android-res.mjs
// writes. The mark is the robot's head of brand/README.md (scripts/mark-paths.mjs).
//   node scripts/android-icons.mjs      (from mobile/; only the icons, without the rest of android-res.mjs)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { CODE, EARS, HEAD, markSvgBody, WEIGHT } from '../../scripts/mark-paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BG = '#0C0C0E';
const IVORY = '#F2F1EE';

const w = (p, s) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, s);
};

/**
 * The mark's 100-unit box drawn `box` units wide in a `viewport` square, centred across, its centre
 * `dy` units below the viewport's: as Android vector groups take it.
 */
const place = (viewport, box, dy = 0) => {
  const scale = box / 100;
  const at = (viewport - box) / 2;
  return { x: +at.toFixed(3), y: +(at + dy).toFixed(3), scale: +scale.toFixed(5) };
};

/** A vector drawable of the mark: `size` dp, `viewport` units, the mark's box `box` units wide. */
const vector = (size, viewport, box, dy, color, small) => {
  const g = place(viewport, box, dy);
  const wt = small ? WEIGHT.small : WEIGHT.regular;
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${size}dp" android:height="${size}dp" android:viewportWidth="${viewport}" android:viewportHeight="${viewport}">
    <group android:translateX="${g.x}" android:translateY="${g.y}" android:scaleX="${g.scale}" android:scaleY="${g.scale}">
        <path android:fillColor="${color}" android:pathData="${wt.antennae}${EARS}"/>
        <path android:fillColor="${color}" android:fillType="evenOdd" android:pathData="${HEAD}"/>
        <path android:strokeColor="${color}" android:strokeWidth="${wt.stroke}" android:strokeLineCap="round" android:strokeLineJoin="round" android:pathData="${CODE}"/>
    </group>
</vector>
`;
};

/**
 * The notification icon (a 24 dp alpha mask: the mark across its 20 dp live area, the small weight) and
 * the splash mark (108 dp; the mark's box 48 units wide, where the app's launch mark, 64 px, takes over).
 */
export function iconVectors(res) {
  // The mark spans 85.2 of its 100 units across: 20 dp of the notification icon's 24, its middle (47.8 at the
  // small weight: from the antenna balls' tops, 8.4, to the head's foot, 87.2) on the icon's.
  w(path.join(res, 'drawable', 'ic_stat_sable.xml'), vector(24, 24, 23.47, (50 - 47.8) * 0.2347, '#FFFFFFFF', true));
  w(path.join(res, 'drawable', 'splash_mark.xml'), vector(108, 108, 48, 0, IVORY, false));
}

/** The launcher icon's SVG: the legacy square plate, the legacy round one, or the adaptive foreground (no plate). */
const launcherSvg = (kind) => {
  const box = kind === 'fg' ? 108 : 48;
  // The brand icon's share of the visible plate (76%): the 72 dp an adaptive icon shows, or the 48 dp plate.
  const mark = kind === 'fg' ? 56 : 36;
  const g = place(box, mark, kind === 'fg' ? 0.72 : 0.48);
  const back = kind === 'square' ? `<rect width="48" height="48" rx="11" fill="${BG}"/>` : kind === 'round' ? `<circle cx="24" cy="24" r="24" fill="${BG}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}">${back}<g transform="translate(${g.x} ${g.y}) scale(${g.scale})">${markSvgBody(false, IVORY)}</g></svg>`;
};

/** The launcher PNGs at every density (same names and sizes as Capacitor's). */
export async function launcherPngs(res) {
  const require = createRequire(path.join(here, '..', '..', 'package.json'));
  const { chromium } = require('playwright-core');
  const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  const browser = await chromium.launch({ headless: true, ...(edge ? { executablePath: edge } : { channel: 'chrome' }) });
  try {
    const page = await browser.newPage();
    const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
    for (const [d, k] of Object.entries(dens)) {
      for (const [name, kind, dp] of [
        ['ic_launcher', 'square', 48],
        ['ic_launcher_round', 'round', 48],
        ['ic_launcher_foreground', 'fg', 108],
      ]) {
        const px = Math.round(dp * k);
        await page.setViewportSize({ width: px, height: px });
        await page.setContent(`<html><body style="margin:0;background:transparent">${launcherSvg(kind).replace('<svg ', `<svg width="${px}" height="${px}" style="display:block" `)}</body></html>`);
        await page.screenshot({ path: path.join(res, `mipmap-${d}`, `${name}.png`), omitBackground: true });
      }
    }
  } finally {
    await browser.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const res = path.join(here, '..', 'android', 'app', 'src', 'main', 'res');
  iconVectors(res);
  await launcherPngs(res);
  console.log('android icons written');
}
