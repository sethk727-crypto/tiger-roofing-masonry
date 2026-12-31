// Makes the ad pictures in this folder. Needs Playwright with Chromium.
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch();
  await Promise.all(['street', 'leak', 'wind', 'hail', 'brand'].flatMap((ad) => [['feed', 1440, 1800], ['story', 1080, 1920]].map(async ([size, width, height]) => {
    const p = await b.newPage({ viewport: { width, height } });
    await p.goto('file://' + path.join(__dirname, 'ads.html') + '?ad=' + ad + '&size=' + size);
    await p.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
    await p.waitForTimeout(300);
    const over = await p.evaluate(() => { const f = document.querySelector('.foot').getBoundingClientRect(); return [Math.round(innerHeight - f.bottom), document.body.scrollWidth - innerWidth]; });
    await p.screenshot({ path: path.join(__dirname, ad + '-' + size + '.png') });
    console.log(ad, size, 'space under the button', over[0], 'too wide by', over[1]);
  })));
  await b.close();
})();
