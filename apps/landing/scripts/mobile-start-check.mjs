// Run after the landing build. CHROME can point to an installed Chromium executable.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = 'https://devpilot.test';
const chromiumUA = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const desktopLinux = `Mozilla/5.0 (X11; Linux x86_64) ${chromiumUA}`;
const android = `Mozilla/5.0 (Linux; Android 14) ${chromiumUA} Mobile`;
const ipadDesktop = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${chromiumUA}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME });

async function check(label, options, { delayBundle = 0, delayFonts = 0, storageBlocked = false } = {}, verify) {
  const page = await browser.newPage(options);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    if (storageBlocked) {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Storage denied', 'SecurityError'); } });
      });
    }
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const delay = url.pathname.endsWith('.js') ? delayBundle : url.pathname.endsWith('.woff2') ? delayFonts : 0;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      await route.fulfill({ path: join(dist, url.pathname === '/' ? 'index.html' : url.pathname) });
    });
    await page.goto(origin, { waitUntil: 'commit' });
    await verify(page);
    assert.deepEqual(errors, [], 'uncaught startup errors');
    console.log(`PASS ${label}`);
  } finally {
    await page.close();
  }
}

async function download(page, platform, asset) {
  assert.equal(await page.locator('.hero [data-os-label]').textContent(), platform);
  const links = await page.locator('[data-dl="auto"]').evaluateAll((anchors) => anchors.map((a) => a.href));
  assert.ok(links.length > 1 && links.every((url) => asset.test(url)), links.join('\n'));
  assert.match(await page.locator('a[data-dl="linux"]').first().getAttribute('href'), /\.AppImage$/);
}

try {
  const phone = { viewport: { width: 393, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: android };
  const desktopMode = { ...phone, viewport: { width: 980, height: 1745 }, userAgent: desktopLinux };
  await check('Android starts the intro with blocked storage and slow fonts', phone,
    { delayFonts: 2400, storageBlocked: true }, async (page) => {
      await page.locator('body[data-intro]').waitFor({ state: 'attached' });
      await page.locator('.intro-skip').tap();
      await page.locator('.hero[data-stage="done"]').waitFor({ state: 'attached' });
      assert.equal(await page.locator('body[data-intro], .nav[inert]').count(), 0);
      await page.locator('.hero-live[data-on]').waitFor();
      await download(page, 'Windows', /Setup.*\.exe$/i);
    });
  await check('Android desktop site shows a usable page before a late bundle', desktopMode,
    { delayBundle: 2200 }, async (page) => {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.hero-title .hl')).opacity === '1');
      assert.equal(await page.evaluate(() => document.readyState), 'interactive');
      assert.equal(await page.locator('body[data-intro]').count(), 0);
      await page.locator('.hero[data-stage="done"]').waitFor({ state: 'attached' });
      await download(page, 'Windows', /Setup.*\.exe$/i);
    });
  await check('iPad desktop site defaults to Windows', { ...desktopMode, userAgent: ipadDesktop, reducedMotion: 'reduce' },
    {}, async (page) => {
      await page.waitForLoadState('domcontentloaded');
      await download(page, 'Windows', /Setup.*\.exe$/i);
    });
  await check('Linux desktop offers its native download', { userAgent: desktopLinux, reducedMotion: 'reduce' },
    {}, async (page) => {
      await page.waitForLoadState('domcontentloaded');
      await download(page, 'Linux', /\.AppImage$/);
    });
} finally {
  await browser.close();
}
