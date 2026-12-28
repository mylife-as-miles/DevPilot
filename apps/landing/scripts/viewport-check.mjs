// Run after the landing build. CHROME can point to an installed Chromium executable.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const origin = 'https://devpilot.test';
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const sizes = [[980, 1745], [1024, 1840], [820, 1180], [1180, 820], [393, 780],
  [320, 568], [600, 900], [844, 390], [1101, 700], [1440, 900]];

async function layout(page) {
  return page.evaluate(() => {
    const rect = (el) => el.getBoundingClientRect();
    const within = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 &&
      a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
    const windowEl = document.querySelector('.tour-window');
    const win = rect(windowEl);
    const stage = rect(document.querySelector('.tour-stage'));
    const root = document.documentElement;
    const outside = [...document.querySelectorAll('.nav-pill, .hero .cta-row a, .plan, .stat, .faq-side, .phone-text, .fgroup')]
      .filter(el => rect(el).left < -1 || rect(el).right > root.clientWidth + 1)
      .map(el => el.className);
    return {
      width: root.clientWidth,
      scroll: root.scrollWidth,
      windowFits: within(win, stage),
      clippedPanels: [...windowEl.querySelectorAll('.tw-composer, .acs, .tw-phone, .appear, .mem-panel, .lane, .widget')]
        .filter(el => getComputedStyle(el).visibility === 'visible' && !within(rect(el), win))
        .map(el => el.className),
      chapterFits: within(rect(document.querySelector('.tour-steps li.on button')), rect(document.querySelector('.tour-stick'))),
      outside,
    };
  });
}

try {
  for (const [width, height] of sizes) {
    const mobile = width !== 1440 && width !== 1101;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    // Exercise the production assets offline, including the real fonts and the app's own tour.
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      return route.fulfill({ path: join(dist, url.pathname === '/' ? 'index.html' : url.pathname) });
    });
    await page.goto(origin + '/#project-memory');
    await page.locator('.mem-scene.on').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const verify = async () => {
      const m = await layout(page);
      assert.deepEqual(m.clippedPanels, [], 'tour panels exceed the app window');
      assert.equal(m.scroll, m.width, 'horizontal page overflow');
      assert.ok(m.windowFits, 'tour window exceeds its stage');
      assert.ok(m.chapterFits, 'chapter control exceeds the sticky panel');
      assert.deepEqual(m.outside, [], 'sections or controls exceed the viewport');
    };
    try {
      await verify();
      const recall = page.getByRole('button', { name: 'Recall in Codex' });
      await recall.click();
      await page.getByRole('button', { name: 'Replay' }).click();
      const count = await page.locator('.tour-steps button').count();
      for (let i = 0; i < count; i++) {
        await page.evaluate(({ i, count }) => {
          const tour = document.querySelector('#tour');
          const start = scrollY + tour.getBoundingClientRect().top;
          scrollTo({ top: start + (i + 0.7) / count * (tour.offsetHeight - innerHeight), behavior: 'instant' });
        }, { i, count });
        await page.waitForFunction(i => document.querySelectorAll('.tw-scene')[i].classList.contains('on'), i);
        await verify();
      }
      if (width === 393) {
        await page.setViewportSize({ width: height, height: width });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await verify();
      }
      console.log(`PASS ${width}×${height}`);
    } catch (cause) {
      throw new Error(`Landing layout failed at ${width}×${height}`, { cause });
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
