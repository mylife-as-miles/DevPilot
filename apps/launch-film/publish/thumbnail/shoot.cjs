// Shoots thumb.html once per variant (a, b, c) at 2560x1440: thumb-a-2560.png and the rest, beside this file.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1 });
  for (const v of ['a', 'b', 'c']) {
    await p.goto('file://' + __dirname + '/thumb.html?v=' + v);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    const fam = await p.evaluate(() => document.fonts.check("680 300px 'Inter Variable'"));
    if (!fam) throw new Error('Inter Variable did not load');
    await p.screenshot({ path: `${__dirname}/thumb-${v}-2560.png` });
  }
  await b.close();
})();
