// node crm/test/page.test.cjs [folder for screenshots]
// Serves the site as plain files, opens /app/ in Chromium, and answers the Google
// address with the real doPost from Code.gs running on the fakes. Nothing leaves this machine.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const { makeWorld, formRow } = require('./fakes.cjs');
const OUT = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'crm-shots-'));
fs.mkdirSync(OUT, { recursive: true });
const NOW = '2026-12-30T15:05:00Z'; // Wednesday 10:05 AM Eastern
const H = 3600000;
const ROOT = path.join(__dirname, '..', '..');

function world(kind) {
  const w = makeWorld(NOW);
  w.props.MAIL_ADDRESS = '1 Mailing Test Way, Media, PA 19063';
  w.gs.setup(); w.url = 'https://script.google.com/macros/s/AKfake/exec'; w.gs.doGet({ parameter: {} }); w.k = w.props.TOKEN; w.active = '';
  const leak = (name, phone, zip, problem, when, page, ago) => w.form(formRow({ 'Client Full Name': name, 'Phone Number': phone, 'ZIP Code': zip, 'Lead Source': page, problem, when }, '?utm_source=google&utm_campaign=roof-leak', w.now - ago, w));
  let q = 0; const call = (fn, ...a) => { const r = w.gs[fn](w.k, 'seed-req-' + (++q), ...a); assert(r.ok, r.error); return r.lead; };
  w.do = call;
  if (kind === 'busy') {
    leak('Dana Fields', '6105550101', 'Media 19063', 'Water is coming in now', 'Morning, 8 to 12', 'Roof Leak Page', 26 * H);
    leak('Marcus Whitfield', '(610) 555-0102', '19073', 'A tree or branch hit the roof', 'As soon as possible', 'Storm Damage Page', 3 * H);
    leak('Christopherina Vandersloot-Montgomery-Featherstonehaugh', '16105550103', 'Upper Providence Township, Delaware County 19063', 'Leak that keeps coming back', 'Evening, 5 to 7', 'Roof Replacement Page', 12 * 60000);
    for (let i = 0; i < 14; i++) w.form(formRow({ 'Email Address': 'n' + i + '@example.com', 'ZIP Code': '19073', 'Lead Source': 'Storm Alert Signup' }, '', w.now - i * H, w));
    w.fire('onNewFormLead');
    const a = call('addLead', { name: 'Lee Sample', phone: '6105550104', address: '412 Sample St, Media, PA 19063', problem: 'Chimney flashing', talked: true });
    call('bookVisit', a.id, { date: '2026-12-30', time: '13:30' });
    const b = call('addLead', { name: 'Robin Placeholder', phone: '6105550105', address: '9 Example Ln, Springfield, PA 19064', problem: 'Wants a price on a new roof', talked: true }); call('bookVisit', b.id, { date: '2026-12-31', time: '09:00' });
    const c = call('addLead', { name: 'Jo Testerly', phone: '6105550106', problem: 'Waiting on slate price', talked: true }); w.now -= 3 * 24 * H; call('remind', c.id, 'tomorrow'); w.now += 3 * 24 * H;
    const d = call('addLead', { name: 'Sam Finished', phone: '6105550107', source: 'Yard sign', talked: true }); call('setStatus', d.id, 'Won', '$12,500');
    const g = call('addLead', { name: 'Kit Noprice', phone: '6105550108', source: 'Neighbor', talked: true }); call('setStatus', g.id, 'Quoted'); call('setStatus', g.id, 'Won');
    const h = call('addLead', { name: 'Spam Robot', phone: '6105550109' }); call('setStatus', h.id, 'Junk');
    w.fire('hourlyCheck');
  }
  if (kind === 'empty') w.fire('hourlyCheck');
  w.mails.length = 0;
  return w;
}
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };

(async () => {
  // The site as GitHub Pages serves it: plain files.
  const server = http.createServer((q, s) => {
    let f = decodeURIComponent(q.url.split(/[?#]/)[0]); if (f.endsWith('/')) f += 'index.html';
    fs.readFile(path.join(ROOT, path.normalize(f)), (e, b) => { s.writeHead(e ? 404 : 200, { 'content-type': TYPES[f.split('.').pop()] || 'text/plain' }); s.end(e ? 'not found' : b); });
  });
  await new Promise((r) => server.listen(0, r));
  const SITE = 'http://localhost:' + server.address().port, EXEC = 'https://script.google.com/macros/s/AKfake/exec';
  const browser = await chromium.launch();
  let failed = 0, count = 0; const queue = [];

  async function open(w, width, opt = {}) {
    const ctx = await browser.newContext({ viewport: { width, height: width > 600 ? 900 : 780 }, deviceScaleFactor: width > 600 ? 1 : 2, hasTouch: width < 600, isMobile: width < 600, timezoneId: 'America/Los_Angeles', permissions: ['notifications'] });
    ctx.setDefaultTimeout(8000);
    const page = await ctx.newPage(), errors = [], net = { mode: 'ok', calls: [], delay: 0 }, opened = [], outside = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !(net.mode !== 'ok' && /Failed to load resource/.test(m.text())) && !(opt.expect && opt.expect.test(m.text()))) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await ctx.route((u) => !u.href.startsWith(SITE), async (route) => {
      const q = route.request(), url = q.url();
      if (/^https:\/\/(www\.google\.com\/maps|sethk727-crypto\.github\.io)/.test(url)) { opened.push([url, q.headers().referer || '']); return route.fulfill({ body: 'ok' }); }
      if (url !== EXEC) { outside.push(url); return route.abort(); }
      const body = JSON.parse(q.postData()), head = q.headers();
      if (q.method() !== 'POST' || !/^text\/plain/.test(head['content-type']) || head.cookie || head.referer) errors.push('wrong kind of request ' + JSON.stringify(head));
      net.calls.push(body.fn);
      if (net.mode === 'fail') return route.abort('internetdisconnected');
      if (net.mode === 'hang') return;
      if (net.mode === 'page') return route.fulfill({ status: 200, contentType: 'text/html', headers: { 'access-control-allow-origin': '*' }, body: '<html>Sorry, unable to open the file</html>' });
      if (net.delay) await new Promise((r) => setTimeout(r, net.delay));
      const o = w.gs.doPost({ postData: { contents: q.postData() } });
      if (net.mode === 'lost') return route.abort('connectionreset');
      return route.fulfill({ contentType: o.mime, headers: { 'access-control-allow-origin': '*' }, body: o.text });
    });
    if (opt.push) await ctx.route(SITE + '/app/push.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.pushState=${JSON.stringify(opt.push)};window.TigerPush={ready:async(l,c)=>{window.readied=[l,typeof c]},state:async()=>window.pushState,enable:async(c)=>{window.tapped=navigator.userActivation.isActive; if(window.enableFails)throw new Error('x'); window.pushState='on'; return 'on'}};` }));
    if (opt.noPushFile) await ctx.route(SITE + '/app/push.js', (r) => r.fulfill({ status: 404, body: '' }));
    const hash = opt.hash === undefined ? '#d=AKfake&k=' + w.k + (opt.lead ? '&lead=' + opt.lead : '') : opt.hash;
    await page.goto(SITE + '/app/' + hash);
    const f = page, o = { ctx, page, f, errors, net, opened, outside, w, width, SITE, hash,
      btn: (name, exact = true) => f.getByRole('button', { name, exact }), dlg: () => f.locator('dialog'), tab: (name) => f.locator('nav button', { hasText: name }),
      shot: async (name) => { await page.waitForTimeout(120); await page.screenshot({ path: path.join(OUT, name + '-' + width + '.png') }); await o.fits(name); },
      fits: async (name) => {
        const r = await page.evaluate(() => {
          const wide = document.documentElement.clientWidth, out = [];
          if (document.documentElement.scrollWidth > wide) out.push('page scrolls sideways ' + document.documentElement.scrollWidth);
          const seen = (e) => { const b = e.getBoundingClientRect(); return b.width && b.height && getComputedStyle(e).visibility !== 'hidden' ? b : null; };
          document.querySelectorAll('button,a,input,select,textarea,summary').forEach((e) => { const b = seen(e); if (!b) return; const label = (e.textContent || e.name || e.type).trim().slice(0, 30); if (b.left < -0.5 || b.right > wide + 0.5) out.push('off screen: ' + label); if (b.height < 44 && !e.closest('dd')) out.push('too small to tap: ' + label + ' ' + Math.round(b.height)); if (e.scrollWidth > e.clientWidth + 1 && e.tagName !== 'INPUT' && e.clientWidth) out.push('text cut off: ' + label); });
          document.querySelectorAll('dialog[open] input').forEach((e) => { const b = seen(e), d = e.closest('dialog'), room = d.getBoundingClientRect().right - parseFloat(getComputedStyle(d).paddingRight); if (b && b.right > room + 1) out.push('past the margin: ' + e.name); });
          document.querySelectorAll('.btn,.tile,.go,nav button,.chips button,.statuses button,.periods button,th').forEach((e) => { // words broken in the middle
            const t = document.createTreeWalker(e, 4); while (t.nextNode()) { const n = t.currentNode, re = /\S+/g; let m; while ((m = re.exec(n.data))) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); if (g.getClientRects().length > 1 && !m[0].includes('-')) out.push('word broken: ' + m[0]); } }
          });
          return out;
        });
        assert.deepStrictEqual(r, [], name + ' at ' + width);
      } };
    if (!opt.dontWait) await f.getByRole('navigation').waitFor();
    return o;
  }
  function test(name, widths, fn) {
    for (const width of widths) queue.push(async () => {
      count++;
      let o; const start = async (kind, opt) => (o = await open(typeof kind === 'string' ? world(kind) : kind, width, opt));
      try { await fn(start, width); assert.deepStrictEqual(o.errors, [], 'console'); assert.deepStrictEqual(o.outside, [], 'talked to someone else'); console.log('ok   ' + name + ' @' + width); } catch (e) { failed++; console.log('FAIL ' + name + ' @' + width + '\n     ' + String(e.stack || e).split('\n').slice(0, 9).join('\n     ')); if (o) await o.page.screenshot({ path: path.join(OUT, 'FAIL-' + name.replace(/\W+/g, '-') + '-' + width + '.png') }).catch(() => {}); }
      if (o) await o.ctx.close();
    });
  }
  const all = [390, 320, 1280], phone = [390, 320];
  const lead = (o, name) => o.f.locator('.open', { hasText: name }).first();
  const see = (o, text) => o.f.getByText(text, { exact: false }).first().waitFor({ timeout: 5000 });

  test('today, busy', all, async (start) => {
    const o = await start('busy', { push: 'on' }); await see(o, 'Dana Fields'); await o.shot('today');
    const names = await o.f.locator('.card strong').allTextContents(); assert.strictEqual(names[0], 'Dana Fields', 'longest wait is first'); assert(names[1].startsWith('Marcus') && names[2].startsWith('Christopherina'));
    for (const t of ['Waiting 26 hours', 'Waiting 3 hours', 'Waiting 12 minutes', 'Overdue since', '1:30 PM', 'Visits tomorrow', 'No storms', 'Checked today 10:05 AM', '14 people signed up', 'Wednesday, December 30']) await see(o, t);
    assert.strictEqual(await o.f.locator('.tile b').first().textContent(), '4');
    await o.page.evaluate(() => window.scrollTo(0, 99999)); await o.shot('today-bottom');
  });
  test('today, all caught up', all, async (start) => { const o = await start('empty', { push: 'on' }); await see(o, 'All caught up'); await o.shot('caught-up'); await o.tab('Leads').click(); await see(o, 'No leads yet'); await o.shot('leads-empty'); });
  test('storm lines', phone, async (start) => {
    const w = world('busy'); w.alerts['39.92,-75.39'] = [{ properties: { event: 'Severe Thunderstorm Warning', id: 'x', onset: '2026-12-30T09:00:00-05:00', ends: '2026-12-30T18:00:00-05:00', parameters: { VTEC: ['/O.NEW.KPHI.SV.W.0100.261230T1400Z-261230T2300Z/'] } } }]; w.alerts['39.95,-75.16'] = w.alerts['39.92,-75.39']; w.fire('hourlyCheck');
    const o = await start(w); await see(o, 'Until 6:00 PM'); await o.shot('storm-alert');
    w.alerts = {}; w.reports = [{ typetext: 'HAIL', magnitude: 1.25, city: 'Media', county: 'Delaware', state: 'PA', valid: '2026-12-29T20:00Z' }]; w.fire('hourlyCheck'); await o.btn('Check for new leads').click(); await see(o, 'Hail up to 1.25 inches near Media'); await o.shot('storm-hit');
    w.reports = []; w.weatherDown = true; w.now += 4 * 24 * H; w.fire('hourlyCheck'); await o.btn('Check for new leads').click(); await see(o, "Storm check isn't working"); await see(o, 'Last good check'); await o.shot('storm-down');
    await o.f.locator('.storm').click(); await o.page.waitForTimeout(500); assert.strictEqual(o.opened[0][1], ''); assert(o.opened[0][0].startsWith('https://sethk727-crypto.github.io/Roofing-Master-Data/'));
  });
  test('lead detail and its links', all, async (start, width) => {
    const o = await start('busy'); await lead(o, 'Dana Fields').click(); await o.f.getByRole('heading', { name: 'Dana Fields' }).waitFor(); await o.shot('lead');
    for (const t of ['Water is coming in now', 'Morning, 8 to 12', 'Media 19063', 'Roof Leak Page (google / roof-leak)']) await see(o, t);
    const links = await o.f.locator('main a').evaluateAll((a) => a.map((x) => [x.getAttribute('href'), x.target, x.rel])); assert(links.length >= 3); links.forEach((l) => assert.deepStrictEqual(l.slice(1), l[0].startsWith('https:') ? ['_blank', 'noopener noreferrer'] : ['', '']));
    assert(/^sms:\+16105550101\?&body=Hi%20Dana/.test(links[1][0]), links[1][0]); assert.deepStrictEqual([links[0], links[2]].map((l) => l[0]), ['tel:+16105550101', 'https://www.google.com/maps/dir/?api=1&destination=Media%2019063']);
    await o.f.getByRole('link', { name: /Directions/ }).click(); await o.page.waitForTimeout(500); assert.strictEqual(o.opened.length, 1); assert.strictEqual(o.opened[0][1], '', 'the private link is not passed on');
    await o.page.evaluate(() => window.scrollTo(0, 99999)); await o.shot('lead-bottom');
    if (width === 390) { await o.page.setViewportSize({ width: 390, height: 1900 }); await o.page.evaluate(() => window.scrollTo(0, 0)); await o.shot('lead-full'); }
  });
  test('call, come back, reached / no answer / not now', phone, async (start) => {
    const o = await start('busy');
    const comeBack = async () => { await o.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await o.page.waitForTimeout(100); assert.strictEqual(await o.dlg().evaluate((d) => d.open), false, 'no question while away'); await o.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); };
    await o.f.getByRole('link', { name: /Call Dana Fields/ }).click(); await comeBack(); await see(o, 'Did you reach them?'); await o.shot('did-you-reach'); await o.btn('Not now').click(); assert.strictEqual(o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Dana Fields').status, 'New'); await o.page.waitForTimeout(3600); assert.strictEqual(await o.dlg().evaluate((d) => d.open), false, 'does not nag');
    await o.f.getByRole('link', { name: /Call Dana Fields/ }).click(); await comeBack(); await o.btn('No answer').click(); await see(o, "They're on tomorrow's list"); let l = o.w.gs.getData(o.w.k).leads.find((x) => x.name === 'Dana Fields'); assert.deepStrictEqual([l.status, l.followUp], ['Called', '2026-12-31 08:00']); assert.strictEqual(await lead(o, 'Dana Fields').count(), 0);
    await o.f.getByRole('link', { name: /Call Marcus/ }).click(); await see(o, 'Did you reach them?'); /* the page never hid: a few seconds is enough */ await o.btn('Reached').click(); await o.f.getByRole('heading', { name: 'Marcus Whitfield' }).waitFor(); await see(o, 'Book a visit or set a reminder?'); await o.shot('after-reached');
  });
  test('the question survives the phone reloading the page', [390], async (start) => {
    const o = await start('busy'); await o.f.getByRole('link', { name: /Call Dana Fields/ }).click(); await o.page.reload(); await see(o, 'Did you reach them?'); await o.btn('Reached').click(); await o.f.getByRole('heading', { name: 'Dana Fields' }).waitFor();
  });
  test('remind me', phone, async (start) => {
    const o = await start('busy'), get = () => o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Dana Fields').followUp; await lead(o, 'Dana Fields').click();
    for (const [b, at, says] of [['Later today', '2026-12-30 13:05', 'Due 1:05 PM'], ['Tomorrow', '2026-12-31 08:00', 'Due tomorrow'], ['In 3 days', '2027-01-02 08:00', 'Due Sat, Jan 2']]) { await o.btn('Remind me').click(); if (b === 'Later today') await o.shot('remind'); await o.btn(b).click(); await o.dlg().waitFor({ state: 'hidden' }); assert.strictEqual(get(), at); await o.f.locator('.plan', { hasText: says }).waitFor(); }
    await o.btn('Remind me').click(); await o.btn('Use this date').click(); await see(o, 'Pick a date first'); await o.f.getByLabel('Or pick a date').fill('2027-01-15'); await o.btn('Use this date').click(); await o.dlg().waitFor({ state: 'hidden' }); assert.strictEqual(get(), '2027-01-15 08:00');
    await o.btn('Clear this follow-up').click(); await see(o, 'Reminder cleared'); assert.strictEqual(get(), '');
  });
  test('book, move and cancel a visit', phone, async (start) => {
    const o = await start('busy'), get = () => o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Dana Fields'); await lead(o, 'Dana Fields').click(); const live = () => o.w.events.filter((e) => !e.deleted && e.title.startsWith('Roof visit: Dana')).length;
    await o.btn('Book visit').click(); await o.shot('book'); await o.f.getByLabel('Date').fill('2026-12-30'); await o.f.getByLabel('Time').fill('08:00'); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await see(o, 'already passed');
    await o.f.getByLabel('Date').fill('2026-12-31'); await o.f.getByLabel('Time').fill('14:30'); await o.f.getByLabel('Address').fill('12 Sample St, Media'); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await see(o, "You're set for a free roof inspection Thu, Dec 31 at 2:30 PM."); await o.shot('text-them'); await o.btn('Done').click(); await o.dlg().waitFor({ state: 'hidden' }); assert.deepStrictEqual([get().visit, get().address, get().status, live()], ['2026-12-31 14:30', '12 Sample St, Media', 'Visit booked', 1]); await o.shot('booked');
    await o.btn('Change').click(); await o.shot('change-visit'); await o.f.getByLabel('Time').fill('16:00'); await o.btn('Save the new time').click(); await see(o, 'Visit moved'); await see(o, 'at 4 PM.'); await o.btn('Done').click(); await o.dlg().waitFor({ state: 'hidden' }); assert.deepStrictEqual([get().visit, live()], ['2026-12-31 16:00', 1]);
    await o.btn('Lost').click(); await see(o, 'This also cancels the visit'); await o.btn('Go back').click();
    await o.btn('Change').click(); await o.btn('Cancel this visit').click(); assert.strictEqual(live(), 1); await o.btn('Tap again to cancel the visit').click(); await o.dlg().waitFor({ state: 'hidden' }); assert.deepStrictEqual([get().visit, get().status, live()], ['', 'Called', 0]);
  });
  test('status buttons and notes', phone, async (start) => {
    const o = await start('busy'), get = () => o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Dana Fields'); await lead(o, 'Dana Fields').click();
    for (const s of ['Called', 'Quoted', 'Won', 'Lost', 'New']) { await o.f.locator('.statuses').getByRole('button', { name: s, exact: true }).click(); if (s === 'Quoted' || s === 'Won') await o.btn('Mark ' + s).click(); await o.f.locator('.statuses [aria-pressed=true]', { hasText: s }).waitFor(); assert.strictEqual(get().status, s); }
    await o.f.locator('.statuses').getByRole('button', { name: 'Visit booked' }).click(); await see(o, 'Book a visit'); await o.btn('Close').click();
    await o.btn('Save note').click(); await see(o, 'Type a note first'); await o.f.getByLabel('New note').fill('<b>Slate</b> roof\nDog in yard'); await o.btn('Save note').click(); await see(o, 'Note saved'); assert.strictEqual(get().notes[0].text, '<b>Slate</b> roof\nDog in yard'); await see(o, '<b>Slate</b> roof'); assert.strictEqual(await o.f.getByLabel('New note').inputValue(), '');
  });
  test('add a lead', all, async (start) => {
    const o = await start('busy'); await o.tab('Add lead').click(); await o.shot('add'); await o.btn('Save. I need to call them').click(); await see(o, 'Type a phone number first');
    await o.f.getByLabel('Name').fill('Casey Newcaller'); await o.f.getByLabel('Phone').fill('610 555 0101'); await see(o, 'You already have Dana Fields'); await o.shot('add-same-number'); await o.f.getByLabel('Phone').fill('610 555 0190');
    await o.f.getByText('Address, problem and more').click(); await o.shot('add-more'); await o.f.getByLabel("What's the problem?").fill('Gutter fell');
    await o.tab('Today').click(); await o.tab('Add lead').click(); assert.strictEqual(await o.f.getByLabel('Name').inputValue(), 'Casey Newcaller', 'switching tabs keeps what was typed');
    await o.btn('Save. I need to call them').click(); await o.f.getByRole('heading', { name: 'Casey Newcaller' }).waitFor(); await o.page.waitForTimeout(200); assert.strictEqual(o.w.mails.length, 1); assert.strictEqual(o.w.mails[0].subject, 'New lead: Casey Newcaller (610) 555-0190');
    await o.tab('Add lead').click(); assert.strictEqual(await o.f.getByLabel('Name').inputValue(), ''); await o.f.getByLabel('Phone').fill('6105550191'); await o.btn('Save. We already talked').click(); await o.f.getByRole('heading', { name: 'No name yet' }).waitFor(); assert.strictEqual(o.w.mails.length, 1);
  });
  test('edit a lead', phone, async (start) => { const o = await start('busy'); await lead(o, 'Dana Fields').click(); await o.btn('Edit').click(); await o.shot('edit'); await o.f.getByLabel('Name').fill('Dana Q. Fields'); await o.f.getByLabel('Phone').fill('555'); await o.dlg().getByRole('button', { name: 'Save', exact: true }).click(); await see(o, 'It needs 10 digits'); await o.f.getByLabel('Phone').fill('6105550199'); await o.dlg().getByRole('button', { name: 'Save', exact: true }).click(); await o.f.getByRole('heading', { name: 'Dana Q. Fields' }).waitFor(); });
  test('leads: search and filter', all, async (start) => {
    const o = await start('busy'); await o.tab('Leads').click(); await o.shot('leads'); const box = o.f.getByLabel('Search leads'), names = () => o.f.locator('.card strong').allTextContents();
    await box.fill('0104'); assert.deepStrictEqual(await names(), ['Lee Sample']); await box.fill('media'); assert.strictEqual((await names()).length, 2); await box.fill('zzz'); await see(o, 'Nothing matches "zzz".'); await o.shot('leads-none'); await box.fill(''); await o.btn('Won 2').click(); assert.strictEqual((await names()).length, 2); await o.btn('Lost 0').click(); await see(o, 'No leads marked Lost'); await o.btn('All 8').click();
    await lead(o, 'Lee Sample').click(); await o.f.getByRole('heading', { name: 'Lee Sample' }).waitFor(); await o.f.locator('.bar').getByRole('button', { name: 'Leads' }).click(); await see(o, 'All 8'); await lead(o, 'Lee Sample').click(); await o.f.getByRole('heading', { name: 'Lee Sample' }).waitFor(); await o.page.goBack(); await see(o, 'All 8');
  });
  test('failed saves say so and keep what was typed', phone, async (start) => {
    const o = await start('busy'); o.net.mode = 'fail'; await o.tab('Add lead').click(); await o.f.getByLabel('Name').fill('Casey Newcaller'); await o.f.getByLabel('Phone').fill('6105550190'); await o.btn('Save. I need to call them').click(); await see(o, "That didn't save"); await o.shot('add-failed'); assert.strictEqual(await o.f.getByLabel('Phone').inputValue(), '6105550190');
    o.net.mode = 'lost'; await o.btn('Save. I need to call them').click(); await see(o, "That didn't save"); o.net.mode = 'ok'; await o.btn('Save. We already talked').click(); await o.f.getByRole('heading', { name: 'Casey Newcaller' }).waitFor(); assert.strictEqual(o.w.gs.getData(o.w.k).leads.filter((l) => l.name === 'Casey Newcaller').length, 1, 'saved once though the first answer was lost');
    o.net.mode = 'fail'; await o.f.getByLabel('New note').fill('Call after 5'); await o.btn('Save note').click(); await see(o, "That didn't save"); assert.strictEqual(await o.f.getByLabel('New note').inputValue(), 'Call after 5'); await o.f.locator('.statuses').getByRole('button', { name: 'Lost' }).click(); await o.f.locator('.statuses + .err', { hasText: "didn't save" }).waitFor();
    await o.btn('Book visit').click(); await o.f.getByLabel('Address').fill('77 Kept St'); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await o.dlg().getByText("didn't save").waitFor(); assert.strictEqual(await o.f.getByLabel('Address').inputValue(), '77 Kept St'); await o.shot('book-failed'); await o.btn('Close').click();
    await o.tab('Today').click(); await o.btn('Check for new leads').click(); await see(o, "Can't get new leads right now"); await o.shot('stale'); assert(await o.f.locator('.card').count() > 0); o.net.mode = 'ok'; await o.btn('Try again').click(); await o.f.getByText("Can't get new leads").waitFor({ state: 'detached' });
  });
  test('slow saves show it and cannot be doubled', [390], async (start) => { const o = await start('busy'); await lead(o, 'Dana Fields').click(); o.net.delay = 7600; await o.f.getByLabel('New note').fill('Slow note'); const b = o.btn('Save note'); await b.click(); await see(o, 'Saving...'); await o.shot('saving'); await o.f.locator('[aria-busy]').click({ force: true }).catch(() => {}); await o.f.getByText('Still saving...').waitFor({ timeout: 9000 }); await o.f.getByText('Note saved').waitFor({ timeout: 9000 }); assert.strictEqual(o.net.calls.filter((c) => c === 'addNote').length, 1); });
  test('no signal when opening', phone, async (start) => { const w = world('busy'); const real = w.gs.doPost; w.gs.doPost = () => ({ text: '<html>', mime: 'text/html' }); const o = await start(w, { dontWait: true, push: 'on' }); await see(o, "Can't load your leads"); await o.shot('load-failed'); w.gs.doPost = real; await o.btn('Try again').click(); await see(o, 'Dana Fields'); });
  test('bad link shows no data', phone, async (start) => { const o = await start('busy', { hash: '#d=AKfake&k=' + 'f'.repeat(64), dontWait: true }); await see(o, "This link isn't valid"); await o.shot('bad-link'); assert.strictEqual(await o.page.evaluate(() => localStorage.getItem('link')), null); assert.strictEqual(await o.f.locator('.card').count(), 0); assert.strictEqual(await o.f.getByRole('navigation').count(), 0); });
  test('email link opens the lead; strangers\' HTML stays text', phone, async (start) => {
    const w = world('empty'); w.form([new w.Date(w.now - H), '<img src=x onerror="window.pwned=1">', '"><script>window.pwned=1</script>', '6105550140', '<svg onload="window.pwned=1">' + 'W'.repeat(300) + '. From: Website', '', '']); w.fire('onNewFormLead'); const id = w.gs.getData(w.k).leads[0].id;
    const o = await start(w, { lead: id }); await o.f.getByRole('heading', { name: '<img src=x' }).waitFor(); assert(!(await o.page.evaluate(() => location.hash)).includes('lead='), 'the plain link is what gets saved to the Home Screen'); await o.shot('strange-text'); await o.tab('Today').click(); await o.shot('strange-text-today'); assert.strictEqual(await o.page.evaluate(() => window.pwned), undefined); assert.strictEqual(await o.f.locator('main img[src=x], main script, main svg[onload]').count(), 0);
  });
  test('the private link stays in the address bar, is remembered, and can be pasted', phone, async (start) => {
    const o = await start('busy'); await see(o, 'Dana Fields'); assert.strictEqual(await o.page.evaluate(() => location.hash), o.hash); await lead(o, 'Dana Fields').click(); assert.strictEqual(await o.page.evaluate(() => location.hash), o.hash);
    await o.page.goto('about:blank'); await o.page.goto(o.SITE + '/app/'); await see(o, 'Dana Fields'); assert.strictEqual(await o.page.evaluate(() => location.hash), o.hash, 'put back for the Home Screen');
    await o.page.evaluate(() => localStorage.clear()); await o.page.goto('about:blank'); await o.page.goto(o.SITE + '/app/'); await see(o, 'Paste your private link'); await o.shot('paste-link'); const n = o.net.calls.length; const box = o.f.getByLabel('Paste your private link');
    for (const x of ['', 'hello', 'https://evil.example.com/macros/s/AKfake/exec?k=' + o.w.k, 'https://www.tigerroofingmasonry.co/app/#d=../../x&k=' + o.w.k, 'https://www.tigerroofingmasonry.co/app/#d=AKfake&k=short']) { await box.fill(x); await o.btn('Open').click(); await see(o, "That isn't the link from your email"); } assert.strictEqual(o.net.calls.length, n);
    await box.fill('  https://script.google.com/macros/s/AKfake/exec?k=' + o.w.k + ' '); await o.btn('Open').click(); await see(o, 'Dana Fields'); assert.strictEqual(await o.page.evaluate(() => location.hash), o.hash);
  });
  test('a tapped phone alert opens its lead in the open app', phone, async (start) => {
    const o = await start('busy'); await see(o, 'Dana Fields'); const all = o.w.gs.getData(o.w.k).leads, dana = all.find((l) => l.name === 'Dana Fields').id, marcus = all.find((l) => l.name.startsWith('Marcus')).id;
    const tap = (id) => o.page.evaluate((id) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { lead: id } })), id); // what sw.js sends, through the real push.js
    await tap(dana); await o.f.getByRole('heading', { name: 'Dana Fields' }).waitFor(); await tap(marcus); await o.f.getByRole('heading', { name: 'Marcus Whitfield' }).waitFor(); assert.strictEqual(await o.page.evaluate(() => location.hash), o.hash);
    await o.btn('Remind me').click(); await tap(dana); await o.f.getByRole('heading', { name: 'Dana Fields' }).waitFor(); assert.strictEqual(await o.dlg().evaluate((d) => d.open), false);
    o.w.form(formRow({ 'Client Full Name': 'Brand New', 'Phone Number': '6105550177', 'ZIP Code': '19063', 'Lead Source': 'Roof Leak Page', problem: 'Flat roof leak', when: 'As soon as possible' }, '', o.w.now, o.w)); o.w.fire('onNewFormLead'); await tap(o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Brand New').id); await o.f.getByRole('heading', { name: 'Brand New' }).waitFor(); /* not loaded yet, so it fetches first */
    await o.page.goBack(); await o.page.waitForTimeout(200); assert(await o.f.locator('main h1').count());
  });
  test('phone alert card in each state', phone, async (start) => {
    const o = await start('busy', { push: 'off' }); await see(o, 'Hear about new leads right away'); await o.shot('alerts-off'); assert.deepStrictEqual(await o.page.evaluate(() => window.readied), [{ d: 'AKfake', k: o.w.k }, 'function']);
    await o.page.evaluate(() => { window.enableFails = true; }); await o.btn('Turn on phone alerts').click(); await see(o, "That didn't work"); await o.page.evaluate(() => { window.enableFails = false; }); await o.btn('Turn on phone alerts').click(); await see(o, 'Phone alerts are on'); assert.strictEqual(await o.page.evaluate(() => window.tapped), true, 'asked straight from the tap'); await o.f.locator('.alert').waitFor({ state: 'detached' });
    await o.tab('Report').click(); await see(o, 'On for this phone.'); await o.btn('Send a test alert').click(); await see(o, 'No phone has alerts turned on yet.');
    for (const [s, text] of [['needs-home-screen', 'Tap Add to Home Screen.'], ['blocked', 'Phone alerts are blocked']]) { await o.page.evaluate((s) => { window.pushState = s; document.dispatchEvent(new Event('visibilitychange')); }, s); await o.tab('Today').click(); await see(o, text); await o.shot('alerts-' + s); }
    await o.page.evaluate(() => { window.pushState = 'unsupported'; document.dispatchEvent(new Event('visibilitychange')); }); await o.f.locator('.alert').waitFor({ state: 'detached' });
  });
  test('works with push.js missing', [390], async (start) => { const o = await start('busy', { noPushFile: true, expect: /404|MIME/ }); await see(o, 'Dana Fields'); await o.tab('Report').click(); await see(o, "can't show phone alerts"); });
  test('job price when marking Quoted or Won, and on Edit', phone, async (start) => {
    const o = await start('busy'), get = () => o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Dana Fields'); await lead(o, 'Dana Fields').click(); const st = (s) => o.f.locator('.statuses').getByRole('button', { name: s, exact: true }).click(); const price = o.f.getByLabel('Job price (optional)');
    await st('Quoted'); await o.shot('price'); await price.fill('lots'); await o.btn('Mark Quoted').click(); await see(o, 'Check the job price'); await price.fill('$9,800'); await o.btn('Mark Quoted').click(); await o.dlg().waitFor({ state: 'hidden' }); assert.deepStrictEqual([get().status, get().amount], ['Quoted', 9800]); await see(o, '$9,800');
    await st('Won'); assert.strictEqual(await price.inputValue(), '$9,800'); await price.fill('10250.50'); await o.btn('Mark Won').click(); await see(o, '$10,250.50'); await o.btn('Edit').click(); await price.fill('-4'); await o.dlg().getByRole('button', { name: 'Save', exact: true }).click(); await see(o, 'Check the job price'); await price.fill(''); await o.dlg().getByRole('button', { name: 'Save', exact: true }).click(); await o.dlg().waitFor({ state: 'hidden' }); assert.strictEqual(get().amount, '');
  });
  test('not a real lead, and back again', phone, async (start) => {
    const o = await start('busy'); await lead(o, 'Dana Fields').click(); await o.btn('Not a real lead').click(); await o.shot('junk-ask'); await o.btn('Go back').click(); await o.btn('Not a real lead').click(); await o.btn("Yes, it's junk").click(); await see(o, 'Moved to Junk'); assert.strictEqual(await lead(o, 'Dana Fields').count(), 0); assert.strictEqual(await o.f.locator('.tile b').first().textContent(), '3');
    await o.tab('Leads').click(); await see(o, 'All 7'); assert.strictEqual(await lead(o, 'Dana Fields').count(), 0); await o.btn('Junk 2').click(); await lead(o, 'Dana Fields').click(); await see(o, 'Hidden from your lists'); await o.shot('junk-lead'); assert.strictEqual(await o.f.locator('a[href^=tel]').count(), 0); await o.btn('Bring it back').click(); await see(o, 'Not called yet'); await o.tab('Today').click(); assert.strictEqual(await o.f.locator('.tile b').first().textContent(), '4');
  });
  test('report', all, async (start, width) => {
    const o = await start('busy', { push: 'on' }); await o.tab('Report').click(); await see(o, '$12,500'); for (const t of ['2 of 8 new leads got a visit (25%)', 'visits booked', 'from 2 jobs won', '1 has no price yet', 'Roof Leak Page', 'Ad: google / roof-leak', 'Yard sign', 'No calls to time yet', 'Won jobs count on the day']) await see(o, t); await o.shot('report');
    if (width < 600) { await o.page.setViewportSize({ width, height: 1700 }); await o.shot('report-full'); }
    await o.btn('This year').click(); await see(o, 'Thu, Jan 1 to today'); await o.shot('report-year'); await o.tab('Today').click(); await o.f.getByRole('link', { name: /Call Marcus/ }).click(); await see(o, 'Did you reach them?'); await o.btn('Reached').click(); await o.f.getByRole('heading', { name: 'Marcus Whitfield' }).waitFor(); await o.tab('Report').click(); await see(o, '3 hours');
  });
  test('report with nothing in it, slow and failed', phone, async (start) => {
    const o = await start('empty', { push: 'on' }); o.net.delay = 700; await o.tab('Report').click(); await see(o, 'Adding it up'); await see(o, 'Nothing here yet'); await o.shot('report-empty'); assert(!/NaN|null|undefined|0 minutes|%/.test(await o.f.locator('main').innerText()));
    o.net.delay = 0; o.net.mode = 'page'; await o.btn('This month').click(); await see(o, "Can't get the report right now"); await o.shot('report-failed'); o.net.mode = 'ok'; await o.btn('Try again').click(); await see(o, 'Nothing here yet');
  });
  // ---- visits asked for on the website
  const ask = (w, name, phone, visit, ago) => { w.form(formRow({ 'Client Full Name': name, 'Phone Number': phone, Address: '12 Oak St, Media', 'Lead Source': 'Roof Leak Page', problem: 'Water is coming in now', visit }, '', w.now - ago * 60000, w)); w.fire('onNewFormLead'); return w.gs.getData(w.k).leads.find((l) => l.name === name).id; };
  const asked = () => { const w = world('busy'); ask(w, 'Nicole Sample', '6105550121', 'Tue, Jan 5, 2027, 10 AM to 12 PM', 9); ask(w, 'MARY EXAMPLE', '6105550122', 'Mon, Jan 4, 2027, 2 PM to 4 PM', 5); return w; };
  const sms = async (loc) => { const [to, q] = (await loc.getAttribute('href')).split('?'); assert(q.startsWith('&body=') && !/[&#+ ]/.test(q.slice(6)), q); return [to, decodeURIComponent(q.slice(6))]; };
  test('a visit asked for is first in line and confirmed in two taps', all, async (start, width) => {
    const o = await start(asked(), { push: 'on' }), get = () => o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Nicole Sample'); await see(o, 'Wants a visit Tue, Jan 5, 10 AM to 12 PM'); await o.shot('asked-today');
    assert.deepStrictEqual((await o.f.locator('.card strong').allTextContents()).slice(0, 3), ['MARY EXAMPLE', 'Nicole Sample', 'Dana Fields']);
    await lead(o, 'Nicole Sample').click(); await o.f.getByRole('heading', { name: 'Nicole Sample' }).waitFor(); await o.shot('asked-lead'); await o.f.getByRole('button', { name: 'Confirm this visit for Nicole Sample' }).click(); await o.shot('asked-confirm');
    assert.deepStrictEqual([await o.f.getByLabel('Date').inputValue(), await o.f.getByLabel('Time').inputValue(), await o.f.getByLabel('Address').inputValue()], ['2027-01-05', '10:00', '12 Oak St, Media']); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await see(o, 'Visit booked'); assert.deepStrictEqual([get().visit, get().status], ['2027-01-05 10:00', 'Visit booked']);
    assert.deepStrictEqual(await sms(o.dlg().getByRole('link')), ['sms:+16105550121', "Hi Nicole, this is Tom with Tiger Roofing & Masonry. You're set for a free roof inspection Tue, Jan 5 at 10 AM. Reply here if you need to change it."]); assert.strictEqual(await o.dlg().getByRole('link').getAttribute('target'), null);
    await o.btn('Done').click(); assert.strictEqual(await o.f.locator('.asks').count(), 0); assert.strictEqual(o.w.events.filter((e) => !e.deleted && e.title.includes('Nicole') && e.title.startsWith('Roof visit')).length, 1);
    await o.tab('Today').click(); await o.f.getByRole('button', { name: 'Confirm this visit for MARY EXAMPLE' }).click(); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); assert.strictEqual((await sms(o.dlg().getByRole('link')))[1].slice(0, 9), 'Hi Mary, ');
  });
  test('called but not booked stays on Today; once the time has passed the button goes', phone, async (start) => {
    const w = asked(), o = await start(w); await lead(o, 'Nicole Sample').click(); await o.f.locator('.statuses').getByRole('button', { name: 'Called', exact: true }).click(); await o.f.locator('.statuses [aria-pressed=true]', { hasText: 'Called' }).waitFor(); await o.tab('Today').click(); await see(o, 'Asked for a visit, not booked yet'); assert.strictEqual(await o.f.locator('.tile b').first().textContent(), '6'); await o.shot('asked-called');
    const w2 = world('busy'); w2.now -= 3 * 24 * H; ask(w2, 'Nicole Sample', '6105550121', 'Tue, Dec 29, 2026, 10 AM to 12 PM', 9); w2.now += 3 * 24 * H; await o.ctx.close(); const p = await start(w2); await see(p, 'Asked for Tue, Dec 29'); assert.strictEqual(await p.btn('Confirm this visit', false).count(), 0); await p.shot('asked-passed');
  });
  test('warns when two visits are within an hour, and still books', phone, async (start) => {
    const o = await start('busy'); await lead(o, 'Dana Fields').click(); await o.btn('Book visit').click(); const w = o.f.locator('.close'), at = async (d, t) => { await o.f.getByLabel('Date').fill(d); await o.f.getByLabel('Time').fill(t); return (await w.textContent()).replace(/\u00a0/g, ' '); };
    for (const [t, says] of [['12:29', false], ['12:30', true], ['13:30', true], ['14:30', true], ['14:31', false]]) assert.strictEqual((await at('2026-12-30', t)).includes('you see Lee Sample at 1:30 PM'), says, t); assert.strictEqual(await at('2026-12-29', '13:30'), ''); await at('2026-12-30', '13:00'); await o.shot('too-close'); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await see(o, 'Visit booked');
    await o.btn('Done').click(); await o.btn('Change').click(); assert(!(await w.textContent()).includes('Dana'), 'not a clash with itself');
  });
  test('reminder texts for today and tomorrow, plausible names only, no number no button', phone, async (start) => {
    const w = world('busy'); const add = (name, phone, date, time) => { const r = w.gs.doPost({ postData: { contents: JSON.stringify({ k: w.k, api: 'add', ref: 'storm-ref-' + name.replace(/\W/g, '') + 'xx', lead: { name, phone, address: '1 Test St', problem: 'Hail', source: 'StormStrike' } }) } }); const id = JSON.parse(r.text).id; assert(id, r.text); w.do('bookVisit', id, { date, time, address: '1 Test St' }); };
    add('No Phone', '', '2026-12-30', '17:00'); add('The Homeowner', '6105550131', '2026-12-31', '15:00'); add("o'brien, pat", '6105550132', '2026-12-31', '16:30'); add('Later Person', '6105550133', '2027-01-08', '09:00');
    const o = await start(w), text = (n) => sms(o.f.getByRole('link', { name: 'Text ' + n + ' about the visit' })); await see(o, 'The Homeowner'); await o.page.evaluate(() => document.querySelector('[aria-label^="Text Lee"]').scrollIntoView({ block: 'center' })); await o.shot('reminders');
    assert.deepStrictEqual(await text('Lee Sample'), ['sms:+16105550104', "Hi Lee, this is Tom with Tiger Roofing & Masonry. Just a reminder that I'm coming to look at your roof today at 1:30 PM. Reply here if you need to change it."]);
    assert.strictEqual((await text('The Homeowner'))[1], "Hi, this is Tom with Tiger Roofing & Masonry. Just a reminder that I'm coming to look at your roof tomorrow at 3 PM. Reply here if you need to change it."); assert((await text("o'brien, pat"))[1].startsWith('Hi, this is Tom'), 'a last name first is not used'); assert.strictEqual(await o.f.getByRole('link', { name: /Text No Phone/ }).count(), 0);
    await o.tab('Leads').click(); await lead(o, 'No Phone').click(); await o.f.getByRole('heading', { name: 'No Phone' }).waitFor(); assert.strictEqual(await o.f.locator('a[href^=sms],a[href^=tel]').count(), 0); await o.btn('Change').click(); await o.f.getByLabel('Time').fill('18:00'); await o.btn('Save the new time').click(); await see(o, 'Visit moved to today'); assert.strictEqual(await o.dlg().evaluate((d) => d.open), false);
  });
  test('what to say: closed, two real weekdays with no clash', phone, async (start) => {
    const w = world('busy'); const o = await start(w); await lead(o, 'Dana Fields').click(); const say = o.f.locator('main .say'); assert.strictEqual(await say.isVisible(), false); await o.f.getByText('What to say').click(); await o.shot('what-to-say');
    assert.strictEqual(await say.textContent(), 'Hi, this is Tom with Tiger Roofing & Masonry. You asked us about your roof. I can come look at it for free. Is Thursday at 2 or Monday at 2 better?', 'Thursday 9 AM is taken, so 10 is too close; Friday is New Year\'s Day');
    await o.btn('Book visit').click(); await o.f.getByLabel('Date').fill('2027-01-04'); await o.f.getByLabel('Time').fill('14:30'); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await o.btn('Done').click(); assert.strictEqual(await say.count(), 0, 'gone once there is a visit'); await o.tab('Today').click(); await lead(o, 'Marcus Whitfield').click(); assert((await say.textContent()).endsWith('Is Thursday at 2 or Monday at 10 better?'), 'Monday at 2 is now taken');
  });
  test('the real form pages: what a homeowner picks is what the app shows', [390], async (start) => {
    const o = await start('empty'), LIVE = 'https://www.tigerroofingmasonry.co'; // the forms only send from the live address, so it is answered here from this folder
    const p = await o.ctx.newPage(); await p.clock.setFixedTime(new Date(o.w.now)); let sent = null, n = 0; await p.route((u) => !u.href.startsWith(o.SITE), async (r) => { const u = r.request().url(); if (u.startsWith(LIVE + '/')) return r.fulfill({ response: await r.fetch({ url: u.replace(LIVE, o.SITE) }) }); if (u.includes('docs.google.com')) sent = new URLSearchParams(r.request().postData()); return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: 'ok' }); });
    for (const page of ['roof-leak-repair', 'roof-replacement', 'storm-damage', 'check']) for (const time of ['8 AM to 10 AM', '4 PM to 6 PM', null]) {
      sent = null; n++; await p.goto(LIVE + '/' + page + '/?utm_source=google&utm_campaign=test'); await p.locator('#name').fill('Visitor ' + n); await p.locator('#phone').fill('61055501' + (40 + n)); await p.locator('#address').fill(n + ' St. Example Rd., Media'); await p.locator('#problem').selectOption({ index: 1 }); const problem = await p.locator('#problem').inputValue();
      if (time) { await p.locator('#day').selectOption({ index: n }); await p.locator('#time').selectOption(time); } else await p.locator('#day').selectOption('call'); const day = await p.locator('#day').inputValue(); await p.locator('#book-btn').click(); await p.locator('#book-status.ok').waitFor(); const g = (id) => sent.get('entry.' + id);
      o.w.now += 60000; o.w.form([new o.w.Date(o.w.now), g('77538640'), g('277650936'), g('631030443'), g('1674799395'), g('2047309544'), '']); o.w.fire('onNewFormLead'); const l = o.w.gs.getData(o.w.k).leads.find((x) => x.name === 'Visitor ' + n);
      assert.deepStrictEqual([l.address, l.problem, l.best], [n + ' St. Example Rd., Media', problem, time ? '' : 'As soon as possible']); assert.strictEqual(l.wants, time ? new Date(day + ' UTC').toISOString().slice(0, 10) + (time[0] === '8' ? ' 08:00' : ' 16:00') : '');
    }
    sent = null; await p.goto(o.SITE + '/check/'); await p.locator('#name').fill('Test copy'); await p.locator('#phone').fill('6105550199'); await p.locator('#address').fill('1 Test'); await p.locator('#problem').selectOption({ index: 1 }); await p.locator('#day').selectOption('call'); await p.locator('#book-btn').click(); await p.locator('#book-status.bad').waitFor(); assert.strictEqual(sent, null, 'a test copy sends nothing');
    await o.page.reload(); await see(o, 'Visitor 1'); await o.f.locator('main').getByRole('button', { name: /^(Show|See)/ }).first().click(); assert.strictEqual(await o.btn('Confirm this visit', false).count(), 8);
  });
  // ---- storm plan, texts and replies
  const stormy = () => {
    const w = world('busy'); w.now += 3 * H; w.sky = () => ({ windGust: { values: [{ validTime: '2027-01-02T20:00:00+00:00/PT3H', value: 90 }] }, quantitativePrecipitation: { values: [{ validTime: '2027-01-02T18:00:00+00:00/PT6H', value: 51 }] } });
    w.form(formRow({ 'Client Full Name': 'Quinn Leaky', 'Phone Number': '6105550161', Address: '8 Test Rd, Garnet Valley', 'Lead Source': 'Roof Leak Page', problem: 'Water is coming in now', when: 'As soon as possible' }, '', w.now - 60000, w)); w.fire('onNewFormLead');
    w.post({ k: w.k, api: 'add', ref: 'map-lead-01', lead: { name: 'Map Person', phone: '6105550162', address: '5 Test Rd, Garnet Valley', problem: 'Hail', source: 'StormStrike' } }); w.fire('hourlyCheck'); return w;
  };
  test('storm coming: where, who to text first, with the words ready', all, async (start, width) => {
    const w = stormy(), o = await start(w, { push: 'on' }); await see(o, 'Storm coming Sat'); await see(o, 'Gusts to 56 mph and 2 inches of rain'); await see(o, 'Hardest on roofs:'); await see(o, 'Before the storm, text these people'); await o.shot('storm-plan');
    const go = o.f.locator('a.go[href^=sms]'); assert(!(await go.evaluateAll((a) => a.map((x) => x.getAttribute('aria-label')))).includes('Text Map Person'), 'never someone who did not ask us');
    const [to, words] = await sms(o.f.locator('a.go[aria-label="Text Quinn Leaky"]')); assert.strictEqual(to, 'sms:+16105550161'); assert.strictEqual(words, "Hi Quinn, this is Tom with Tiger Roofing & Masonry. You asked us about your roof, and Saturday looks rough: gusts to 56 mph and 2 inches of rain. I'd like to look at it before then, for free. Does Thursday at 2 work?");
    if (width === 390) { await o.page.setViewportSize({ width: 390, height: 1700 }); await o.shot('storm-full'); }
  });
  test('text, confirm it was sent, they text back, book it', phone, async (start) => {
    const o = await start('busy'), get = () => o.w.gs.getData(o.w.k).leads.find((l) => l.name === 'Dana Fields'); await lead(o, 'Dana Fields').click(); await o.f.getByRole('link', { name: 'Text Dana Fields', exact: true }).evaluate((a) => { a.addEventListener('click', (e) => e.preventDefault()); a.click(); });
    await see(o, 'Did you send the text?'); await o.shot('text-sent'); await o.btn('Yes, sent').click(); await o.btn('They texted back').waitFor(); assert.deepStrictEqual([get().status, get().followUp], ['Called', '2026-12-31 08:00']); await o.shot('texted-lead');
    assert((await sms(o.f.getByRole('link', { name: 'Text Dana Fields', exact: true })))[1].includes('I still have time'), 'the next text is a nudge'); await o.btn('They texted back').click(); await o.shot('they-replied'); await o.btn('Yes, book the visit').click(); await o.f.getByLabel('Date').fill('2027-01-04'); await o.f.getByLabel('Time').fill('10:00'); await o.dlg().getByRole('button', { name: 'Book visit' }).click(); await see(o, 'Visit booked'); assert.strictEqual(get().visit, '2027-01-04 10:00');
  });
  test('storm map leads get no ready-made text and no claim that they asked', phone, async (start) => {
    const o = await start(stormy()); await o.tab('Leads').click(); await lead(o, 'Map Person').click(); assert.strictEqual(await o.f.getByRole('link', { name: 'Text Map Person', exact: true }).getAttribute('href'), 'sms:+16105550162'); await o.f.getByText('What to say').click(); assert(!(await o.f.locator('main .say').textContent()).includes('You asked us'));
  });
  test('storm emails: sample and off switch', phone, async (start) => {
    const o = await start(stormy()); await o.tab('Report').click(); await see(o, 'On. People who signed up'); const n = o.w.mails.length; await o.btn('Email me a sample').click(); await see(o, 'Sent. Check your email.'); assert.strictEqual(o.w.mails.length, n + 4); await o.shot('storm-emails'); await o.btn('Turn storm emails off').click(); await see(o, 'Off. Nobody gets'); assert.strictEqual(o.w.props.STORM_EMAILS, 'off'); await o.btn('Turn storm emails on').click(); await see(o, 'On. People who');
  });
  test('the unsubscribe page', phone, async (start) => {
    const w = world('busy'), o = await start(w), code = w.gs.stopCode_('n1@example.com'), p = await o.ctx.newPage(); const real = 'https://script.google.com/macros/s/AKfake12345/exec'; await p.route(real, (r) => { const x = w.gs.doPost({ postData: { contents: r.request().postData() } }); return r.fulfill({ contentType: x.mime, headers: { 'access-control-allow-origin': '*' }, body: x.text }); });
    await p.goto(o.SITE + '/stop/#d=AKfake12345&s=' + '0'.repeat(32)); await p.getByRole('button').click(); await p.getByText('Reply STOP').waitFor(); await p.goto('about:blank'); await p.goto(o.SITE + '/stop/#d=AKfake12345&s=' + code); await p.screenshot({ path: OUT + '/stop.png' }); await p.getByRole('button').click(); await p.getByText("You're off the list.").waitFor(); assert(w.gs.subscribers_().find((x) => x.email === 'n1@example.com').stopped > 0);
    await p.goto('about:blank'); await p.goto(o.SITE + '/stop/'); await p.getByText("isn't complete").waitFor(); assert.strictEqual(await p.getByRole('button').count(), 0);
  });
  test('contrast is strong enough for sunlight', [390], async (start) => {
    const o = await start(asked()); const low = async () => o.page.evaluate(() => {
      const lum = (c) => { const a = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }, rgb = (s) => s.match(/[\d.]+/g).map(Number), out = [];
      const walk = document.createTreeWalker(document.body, 4); while (walk.nextNode()) { const t = walk.currentNode, e = t.parentElement; if (!t.textContent.trim() || /SCRIPT|STYLE|OPTION/.test(e.tagName) || !e.getClientRects().length) continue; let b = e; while (b && rgb(getComputedStyle(b).backgroundColor)[3] === 0) b = b.parentElement; const A = lum(rgb(getComputedStyle(e).color)), B = lum(rgb(getComputedStyle(b || document.body).backgroundColor)); const r = (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); if (r < 6.2) out.push(t.textContent.trim().slice(0, 30) + ' ' + r.toFixed(1)); } return out; });
    assert.deepStrictEqual(await low(), []); await lead(o, 'Dana Fields').click(); assert.deepStrictEqual(await low(), []); await o.tab('Leads').click(); assert.deepStrictEqual(await low(), []); await o.tab('Add lead').click(); assert.deepStrictEqual(await low(), []); await o.tab('Report').click(); await see(o, '$12,500'); assert.deepStrictEqual(await low(), []);
  });

  await Promise.all([1, 2, 3, 4, 5].map(async () => { while (queue.length) await queue.shift()(); }));
  await browser.close(); server.close();
  console.log(failed ? '\n' + failed + ' of ' + count + ' FAILED' : '\nAll ' + count + ' passed'); console.log('Screenshots: ' + OUT);
  process.exitCode = failed ? 1 : 0;
})();
