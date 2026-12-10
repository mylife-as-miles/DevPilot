#!/usr/bin/env node
/**
 * Checks the Relate part's framing at every tenth of a second from 44 to 84 s: a named node that stands at a card's
 * edge (within 50 px of its window, inside or out) or within 40 px of the frame's edge, and a card past the frame.
 * Prints the stretches where it happens; nothing printed means clean.
 *
 *   node apps/launch-film/scripts/check-framing.mjs [from] [to]
 *
 * Starts its own Vite server and a headless Chromium: run it under the heavy lock on a shared machine.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const from = Number(process.argv[2] ?? 44);
const to = Number(process.argv[3] ?? 84);
const exe = [process.env.CHROME, '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p));
const { createServer } = await import('vite');
const server = await createServer({ root, logLevel: 'error', server: { port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?film`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.FILM?.ready, null, { timeout: 60_000 });
  const hits = await page.evaluate(async ([a, b]) => {
    const W = await import('/src/kit/relate-world.ts');
    const out = [];
    for (let t = a; t <= b + 1e-6; t += 0.1) {
      await window.FILM.frame(t);
      const stage = document.querySelector('.rcard')?.offsetParent;
      const cards = [...document.querySelectorAll('.rcard')].filter((e) => e.style.display !== 'none').map((e) => {
        const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(e.style.transform);
        return m ? [Number(m[1]), Number(m[2]), e.offsetWidth, e.offsetHeight] : null;
      }).filter(Boolean);
      for (const c of cards) if (c[0] < 30 || c[1] < 30 || c[0] + c[2] > 1890 || c[1] + c[3] > 1050) out.push([t, 'card past the frame', c.map(Math.round).join(',')]);
      for (const n of W.namedAt(t)) {
        const [x, y] = n.at;
        if (x < -40 || y < -40 || x > 1960 || y > 1120) continue;
        if (x < 40 || y < 40 || x > 1880 || y > 1040) out.push([t, `at the frame's edge: ${n.label}`, `${Math.round(x)},${Math.round(y)}`]);
        for (const [cx, cy, cw, ch] of cards) {
          const inX = x > cx - 50 && x < cx + cw + 50, inY = y > cy - 50 && y < cy + ch + 50;
          const deep = x > cx + 50 && x < cx + cw - 50 && y > cy + 50 && y < cy + ch - 50;
          if (inX && inY && !deep) out.push([t, `at a card's edge: ${n.label}`, `${Math.round(x)},${Math.round(y)}`]);
        }
      }
      void stage;
    }
    return out;
  }, [from, to]);
  // stretches of the same finding
  const runs = new Map();
  for (const [t, what, where] of hits) {
    const r = runs.get(what);
    if (r && t - r.b < 0.15) { r.b = t; r.where = where; } else { if (r) console.log(`${r.a.toFixed(1)}-${r.b.toFixed(1)}  ${what}  (${r.where})`); runs.set(what, { a: t, b: t, where }); }
  }
  for (const [what, r] of runs) console.log(`${r.a.toFixed(1)}-${r.b.toFixed(1)}  ${what}  (${r.where})`);
} finally {
  await browser.close();
  await server.close();
}
