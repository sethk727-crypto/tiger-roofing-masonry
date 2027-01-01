// node crm/test/server.test.cjs     Runs Code.gs against fakes. Sends nothing anywhere.
// Add 1/4, 2/4, 3/4 or 4/4 to run a quarter of them, so four can run side by side.
const assert = require('assert'), fs = require('fs'), path = require('path');
const { makeWorld, formRow } = require('./fakes.cjs');
let n = 0, bad = 0;
const [part, parts] = (process.argv[2] || '1/1').split('/').map(Number); let seen = 0;
const test = (name, fn) => { if (seen++ % parts !== part - 1) return; n++; try { fn(); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 6).join('\n     ')); } };
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a === undefined ? null : a)), JSON.parse(JSON.stringify(b)), m);

const NOW = '2026-12-30T15:00:00Z'; // Wed 10:00 AM Eastern
const EXEC = 'https://script.google.com/macros/s/AKfake/exec';
const LEAK = { 'Client Full Name': 'Dana Fields', 'Phone Number': '610-555-0101', 'ZIP Code': 'Media 19063', 'Lead Source': 'Roof Leak Page', problem: 'Water is coming in now', when: 'Morning, 8 to 12' };
const SIGNUP = { 'Email Address': 'neighbor@example.com', 'ZIP Code': '19073', 'Lead Source': 'Storm Alert Signup' };

function ready(now = NOW, before) {
  const w = makeWorld(now);
  if (before) before(w);
  w.props.MAIL_ADDRESS = '1 Mailing Test Way, Media, PA 19063';
  w.gs.setup();
  w.url = EXEC;
  w.gs.doGet({ parameter: {} });
  w.k = w.props.TOKEN;
  w.mails.length = 0; w.events.length = 0;
  w.active = ''; // from here on, calls come from the web app
  w.call = (fn, ...a) => { const r = w.gs[fn](w.k, ...a); return r; };
  w.leads = () => w.call('getData').leads;
  w.lead = (id) => w.leads().find((l) => l.id === id);
  return w;
}
let r = 0;
const req = () => 'request-' + (++r);
const add = (w, o) => { const x = w.call('addLead', req(), Object.assign({ name: 'Pat Example', phone: '6105550102' }, o)); assert(x.ok, x.error); return x.lead; };
const crmRows = (w) => w.sheet('CRM').rows.length - 1;

// ---------------------------------------------------------------- setup
test('setup imports once, skips tests, lists signups, sends no lead alerts', () => {
  const w = makeWorld(NOW);
  w.form(formRow(LEAK, '?utm_source=google&utm_campaign=roof-leak', '2026-12-28T15:00:00Z', w));
  w.form([new w.Date('2026-12-28T16:00:00Z'), 'TEST lead', 'none given', '6105550103', 'x', 'Need Help', '']);
  w.form(formRow(SIGNUP, '', '2026-12-28T17:00:00Z', w));
  const formBefore = JSON.stringify(w.sheets[0].rows);
  w.gs.setup();
  eq(crmRows(w), 1); eq(w.sheet('Storm Signups').rows.length - 1, 1); eq(w.triggers.length, 4); eq(w.mails.length, 0); eq(w.events.length, 0);
  assert(w.logs.some((l) => l.includes('TEST lead'))); assert(w.logs.some((l) => l.includes('NEXT: Deploy')));
  const token = w.props.TOKEN; assert(/^[0-9a-f]{64}$/.test(token));
  w.gs.setup(); w.gs.setup();
  eq(crmRows(w), 1); eq(w.sheet('Storm Signups').rows.length - 1, 1); eq(w.triggers.length, 4); eq(w.props.TOKEN, token); eq(w.sheets.length, 4);
  eq(JSON.stringify(w.sheets[0].rows), formBefore); eq(w.sheets[0].writes, 0); assert(w.sheet('CRM Imported').hidden);
});
test('triggers have the right times and zone; the older email script is replaced', () => {
  const w = makeWorld(NOW);
  w.gs.ScriptApp.newTrigger('newLead').forSpreadsheet({}).onFormSubmit().create();
  w.gs.ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();
  w.gs.ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();
  w.gs.setup();
  eq(w.triggers.map((t) => t.fn).sort(), ['eveningEmail', 'hourlyCheck', 'morningEmail', 'onNewFormLead']);
  eq(w.triggers.find((t) => t.fn === 'morningEmail').spec, ['timeBased', 'atHour:7', 'nearMinute:0', 'everyDays:1', 'inTimezone:America/New_York']);
  eq(w.triggers.find((t) => t.fn === 'eveningEmail').spec[1], 'atHour:17');
});
test('first visit after deploying emails the link once; later strangers trigger nothing', () => {
  const w = makeWorld(NOW); w.gs.setup(); eq(w.mails.length, 0);
  w.url = 'https://script.google.com/macros/s/AKfake/dev'; w.gs.doGet({ parameter: {} }); eq(w.mails.length, 0, 'the /dev address must not be sent');
  w.url = EXEC; const page = w.gs.doGet({ parameter: {} });
  eq(w.mails.length, 1); eq(w.mails[0].to, 'owner@example.com,tigercustom@gmail.com');
  eq(w.mails[0].name, 'Tiger Roofing & Masonry'); assert(w.mails[0].body.includes('https://www.tigerroofingmasonry.co/app/#d=AKfake&k=' + w.props.TOKEN)); assert(!w.mails[0].body.includes('script.google.com')); assert(page.content.includes("This link isn't valid")); assert(!page.content.includes(w.props.TOKEN));
  w.gs.doGet({ parameter: {} }); w.gs.doGet({ parameter: { k: 'nope' } }); w.gs.doGet({}); w.gs.doGet(); eq(w.mails.length, 1);
  w.gs.setup(); eq(w.mails.length, 2, 'running setup again re-sends the link'); assert(w.mails[1].body.includes(w.props.TOKEN));
});
test('setup re-run still alerts a lead the trigger missed', () => {
  const w = ready(); w.form(formRow(LEAK, '', NOW, w)); w.active = w.me; w.gs.setup();
  eq(w.mails.filter((m) => m.subject.startsWith('New lead')).length, 1);
});
test('a leaked link: delete TOKEN, run setup, and only the new link works', () => {
  const w = ready(), old = w.k; w.mails.length = 0; delete w.props.TOKEN; eq(w.gs.getData(old).ok, false); w.active = w.me; w.gs.setup(); w.active = ''; assert(w.props.TOKEN && w.props.TOKEN !== old); eq(w.gs.getData(old).ok, false); eq(w.gs.getData(w.props.TOKEN).ok, true); assert(w.mails[0].body.includes(w.props.TOKEN));
});
test('setup with no form rows, and after the CRM tab was deleted', () => {
  const w = makeWorld(NOW); w.gs.setup(); eq(crmRows(w), 0);
  w.form(formRow(LEAK, '', NOW, w)); w.fire('onNewFormLead'); eq(crmRows(w), 1);
  w.sheets = w.sheets.filter((s) => s.name !== 'CRM'); w.gs.setup(); eq(crmRows(w), 1);
});

const cell = (w, id, head) => { const c = w.sheet('CRM'); return c.rows.find((x) => x[c.rows[0].indexOf('ID')] === id)[c.rows[0].indexOf(head)]; };
const PHONE = 'https://web.push.apple.com/QFake-endpoint-1';
const phoneOn = (w) => { eq(w.post({ k: w.k, api: 'call', fn: 'pushSubscribe', args: [{ endpoint: PHONE }, 'iPhone or iPad'] }), { ok: true }); };

// ---------------------------------------------------------------- the real form strings
test('parses what every form on the site really sends', () => {
  const w = makeWorld(NOW), p = (f, q) => { const a = w.gs.parseAddress_(formRow(f, q, NOW, w)[4]); return [a.town, a.problem, a.best, a.source].concat(a.wants ? [a.wants] : []); };
  eq(w.gs.parseAddress_('Media 19063. Water is coming in now. Call them: Morning, 8 to 12. From: Roof Leak Page (google / roof-leak)'),
    { town: 'Media 19063', problem: 'Water is coming in now', best: 'Morning, 8 to 12', wants: '', source: 'Roof Leak Page (google / roof-leak)', rest: 'Media 19063. Water is coming in now. Call them: Morning, 8 to 12' });
  let count = 0;
  for (const dir of ['roof-leak-repair', 'roof-replacement', 'storm-damage', 'check']) {
    const page = fs.readFileSync(path.join(__dirname, '..', '..', dir, 'index.html'), 'utf8');
    const source = page.match(/name="Lead Source" value="([^"]+)"/)[1];
    const options = (id) => [...page.match(new RegExp('<select id="' + id + '"[\\s\\S]*?</select>'))[0].matchAll(/<option>([^<]+)</g)].map((m) => m[1]);
    const times = options('time'); eq(times.length, 5);
    for (const problem of options('problem')) for (const Address of ['19063', '12 Oak St, Media', '4 St. Davids Rd., St. Davids', '9 W. Main St, W. Chester, 19380.']) {
      eq(p({ Address, 'Lead Source': source, problem, when: 'As soon as possible' }, '?gclid=1&utm_campaign=a.b'), [Address, problem, 'As soon as possible', source + ' (google ad / a.b)']);
      times.forEach((t, i) => { eq(p({ Address, 'Lead Source': source, problem, visit: 'Tue, Jan 5, 2027, ' + t }, '?gclid=1&utm_campaign=a.b'), [Address, problem, '', source + ' (google ad / a.b)', '2027-01-05 ' + ['08', '10', '12', '14', '16'][i] + ':00']); count++; });
    }
  }
  assert(count > 200);
  eq(p({ 'Project Details & Requirements': 'Slate roof.\r\nFrom: 1920. Call them: my wife. From: the road you see it.' }, ''), ['', 'Slate roof.\nFrom: 1920. Call them: my wife. From: the road you see it.', '', 'Website']);
  eq(p(SIGNUP, '?utm_source=facebook'), ['', '19073', '', 'Storm Alert Signup (facebook)']);
  eq(w.gs.parseAddress_('12 Example Rd, Media PA'), { town: '12 Example Rd, Media PA', problem: '', best: '', wants: '', source: '', rest: '12 Example Rd, Media PA' });
  eq(w.gs.parseAddress_('').town, '');
});
test('visit asked for: every day of two years reads back; anything odd is kept as words', () => {
  const w = makeWorld(NOW); // the same words landing.js builds
  for (let i = 0; i < 731; i++) { const d = new Date(Date.UTC(2027, 0, 1 + i)); eq(w.gs.wants_(d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + ', 12 PM to 2 PM'), d.toISOString().slice(0, 10) + ' 12:00'); }
  for (const bad of ['Tue, Feb 30, 2027, 10 AM to 12 PM', 'Tue, Jan 5, 2027, 9 AM to 11 AM', 'Tue, Jan 5, 2027, 10 AM to 2 PM', 'Tue, Jan 5, 2027', 'tomorrow', 'Invalid Date, 10 AM to 12 PM', '=1+1', '', 'Tue, Foo 5, 2027, 10 AM to 12 PM', 'undefined, undefined']) {
    const w = ready(); w.form(formRow(Object.assign({}, LEAK, { visit: bad || ' ' }), '', NOW, w)); w.fire('onNewFormLead'); const [l] = w.leads(); eq([l.name, l.wants, l.tel, l.address], ['Dana Fields', '', '+16105550101', 'Media 19063'], bad); assert(l.problem.startsWith('Water is coming in now') && l.problem.includes(bad), l.problem); eq(w.mails.length, 1); assert(!w.mails[0].body.includes('Call to confirm it'));
  }
});
test('visit asked for: in the Sheet, the email, the popup and the phone alert, and first in line', () => {
  const w = ready(); phoneOn(w); const go = (n, visit, name) => { w.form(formRow(Object.assign({}, LEAK, { 'Client Full Name': name, 'Phone Number': '610555018' + n, Address: n + ' Oak St, Media', visit }), '', w.now - 1000 * (9 - n), w)); w.fire('onNewFormLead'); };
  go(1, '', 'Waits Longest'); go(2, 'Wed, Jan 6, 2027, 8 AM to 10 AM', 'Wants Wednesday'); go(3, 'Tue, Jan 5, 2027, 10 AM to 12 PM', 'Nicole Sample');
  const l = w.leads().find((x) => x.name === 'Nicole Sample'); eq([l.wants, l.best, l.problem, l.address, cell(w, l.id, 'Visit asked for')], ['2027-01-05 10:00', '', 'Water is coming in now', '3 Oak St, Media', '2027-01-05 10:00']);
  const says = 'Wants a visit Tue, Jan 5, 10 AM to 12 PM', m = w.mails[2]; eq(m.subject, 'New lead: Nicole Sample (610) 555-0183'); assert(m.body.includes(says) && m.htmlBody.includes(says)); assert(w.events[2].description.includes(says)); assert(w.call('pushLatest').items.pop().body.startsWith(says));
  w.now = Date.parse('2026-12-31T12:05:00Z'); w.fire('morningEmail'); const at = (n) => w.mails[3].body.indexOf(n); assert(at('Nicole Sample') < at('Wants Wednesday') && at('Wants Wednesday') < at('Waits Longest') && at(says) > 0, w.mails[3].body);
  w.call('setStatus', req(), l.id, 'Called'); w.now += 86400000; w.fire('morningEmail'); assert(w.mails[4].body.includes('ASKED FOR A VISIT, NOT BOOKED YET')); eq(w.mails[4].subject, 'Today: 3 to call');
  w.call('bookVisit', req(), l.id, { date: '2027-01-05', time: '10:00' }); w.now += 86400000; w.fire('morningEmail'); assert(!w.mails[5].body.includes('Nicole Sample')); w.call('cancelVisit', req(), l.id); w.now = Date.parse('2027-01-05T15:00:00Z'); w.fire('morningEmail'); assert(!(w.mails[6] || { body: '' }).body.includes('Nicole Sample'), 'the time has passed');
  { const v = ready(); v.form(formRow(Object.assign({}, LEAK, { visit: 'Tue, Jan 5, 2027, 10 AM to 12 PM' }), '', NOW, v)); v.fire('onNewFormLead'); const id = v.leads()[0].id; v.call('bookVisit', req(), id, { date: '2027-01-06', time: '10:00' }); v.call('setStatus', req(), id, 'Called'); v.now += 86400000; v.mails.length = 0; v.fire('morningEmail'); eq(v.mails.length, 0, 'booked for another day, so no longer asking'); }
  eq(Object.keys(JSON.parse(w.gs.doGet({ parameter: { k: w.k, api: 'leads' } }).text).leads[0]), ['id', 'name', 'phone', 'address', 'problem', 'source', 'status', 'created'], 'StormStrike shape is untouched');
});

// ---------------------------------------------------------------- new leads
test('form submit: one lead, one email, one popup that rings within a couple of minutes', () => {
  const w = ready(); w.noMailInLock = true;
  w.form(formRow(LEAK, '?utm_source=google&utm_campaign=roof-leak', NOW, w));
  w.fire('onNewFormLead'); w.fire('onNewFormLead'); w.fire('hourlyCheck');
  const [l] = w.leads(); eq(w.leads().length, 1);
  eq([l.name, l.phone, l.tel, l.address, l.problem, l.best, l.source, l.status, l.email], ['Dana Fields', '(610) 555-0101', '+16105550101', 'Media 19063', 'Water is coming in now', 'Morning, 8 to 12', 'Roof Leak Page (google / roof-leak)', 'New', '']);
  eq(w.mails.length, 1); const m = w.mails[0];
  eq(m.subject, 'New lead: Dana Fields (610) 555-0101'); eq(m.to, 'owner@example.com,tigercustom@gmail.com');
  assert(m.htmlBody.includes('href="tel:+16105550101"')); assert(m.body.includes('&lead=' + l.id)); assert(m.body.includes('Water is coming in now')); assert(m.body.includes('Morning, 8 to 12'));
  eq(w.events.length, 1); const e = w.events[0]; eq(e.popups, [5]); const rings = (e.start - 5 * 60000 - w.now) / 60000; assert(rings > 0.5 && rings <= 2.5, 'rings in ' + rings); eq(e.guests, '');
});
test('a missed trigger is picked up when the app opens and alerted within the hour', () => {
  const w = ready(); w.form(formRow(LEAK, '', NOW, w)); eq(w.leads().length, 1); eq(w.mails.length, 0); w.fire('hourlyCheck'); eq(w.mails.length, 1);
});
test('email down: popup still goes, only the email is retried', () => {
  const w = ready(); w.mailDown = true; w.form(formRow(LEAK, '', NOW, w)); w.fire('onNewFormLead'); eq([w.mails.length, w.events.length], [0, 1]);
  w.mailDown = false; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq([w.mails.length, w.events.length], [1, 1]);
});
test('calendar down: email still goes, only the popup is retried', () => {
  const w = ready(); w.calendarDown = true; w.form(formRow(LEAK, '', NOW, w)); w.fire('onNewFormLead'); eq([w.mails.length, w.events.length], [1, 0]);
  w.calendarDown = false; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq([w.mails.length, w.events.length], [1, 1]);
});
test('a flood of leads goes out as one email', () => {
  const w = ready(); for (let i = 0; i < 40; i++) w.form(formRow(Object.assign({}, LEAK, { 'Phone Number': '61055501' + (10 + i) }), '', w.now + i, w));
  w.fire('onNewFormLead'); eq(w.leads().length, 40); eq(w.mails.length, 1); eq(w.mails[0].subject, '40 new leads to call');
});
test('storm signup: counted, not a lead, no email', () => {
  const w = ready(); w.form(formRow(SIGNUP, '?utm_source=facebook', NOW, w)); w.fire('onNewFormLead');
  const d = w.call('getData'); eq([d.leads.length, d.signups, w.mails.length], [0, 1, 0]);
  eq(w.sheet('Storm Signups').rows[1].slice(1), ['neighbor@example.com', '19073']);
});
test('sorting the form tab or moving CRM columns and rows does not lose or repeat leads', () => {
  const w = ready();
  for (let i = 0; i < 3; i++) w.form(formRow(Object.assign({}, LEAK, { 'Client Full Name': 'Person ' + i, 'Phone Number': '610555011' + i }), '', w.now + i * 1000, w));
  w.fire('onNewFormLead'); const first = w.leads()[0];
  w.sheets[0].rows = [w.sheets[0].rows[0], ...w.sheets[0].rows.slice(1).reverse()];
  const crm = w.sheet('CRM'); crm.rows = [crm.rows[0], ...crm.rows.slice(1).reverse()].map((x) => x.slice().reverse());
  w.fire('hourlyCheck'); eq(w.leads().length, 3);
  assert(w.call('setStatus', req(), first.id, 'Quoted').ok); eq(w.lead(first.id).status, 'Quoted'); eq(w.leads().filter((l) => l.status === 'Quoted').length, 1);
});

// ---------------------------------------------------------------- adding by hand
test('add by hand: name and phone are enough; both people are alerted', () => {
  const w = ready(); const l = add(w); eq([l.status, l.phone, l.source], ['New', '(610) 555-0102', 'Added by hand']); eq(w.mails.length, 0);
  w.call('sendAlerts'); w.call('sendAlerts'); eq(w.mails.length, 1);
  const t = add(w, { talked: true, phone: '610.555.0104' }); eq(t.status, 'Called'); w.call('sendAlerts'); w.fire('hourlyCheck'); eq(w.mails.length, 1);
});
test('add by hand: bad phone is refused; a repeated save makes one lead', () => {
  const w = ready(); eq(w.call('addLead', req(), { name: 'A', phone: '555' }), { ok: false, error: 'Check the phone number. It needs 10 digits.' }); eq(w.call('addLead', req(), null).ok, false); eq(crmRows(w), 0);
  const q = req(), a = w.call('addLead', q, { name: 'Pat', phone: '6105550102', source: 'Yard sign' }), b = w.call('addLead', q, { name: 'Pat Example', phone: '6105550102' });
  eq(a.lead.id, b.lead.id); eq([crmRows(w), b.lead.name, b.lead.source], [1, 'Pat Example', 'Yard sign']);
});
test('edit a lead', () => {
  const w = ready(), l = add(w); const x = w.call('updateLead', req(), l.id, { name: 'Pat Jones', phone: '6105550105', address: '9 Sample St' });
  eq([x.lead.name, x.lead.phone, x.lead.address, x.lead.source], ['Pat Jones', '(610) 555-0105', '9 Sample St', 'Added by hand']);
});

// ---------------------------------------------------------------- status, calls, notes, reminders
test('every status, in every order', () => {
  const w = ready(), l = add(w), all = ['New', 'Called', 'Visit booked', 'Quoted', 'Won', 'Lost'];
  for (const a of all) for (const b of all) { assert(w.call('setStatus', req(), l.id, a).ok); const x = w.call('setStatus', req(), l.id, b); eq(x.lead.status, b); eq(w.lead(l.id).status, b); }
  eq(w.call('setStatus', req(), l.id, 'Deleted').ok, false); eq(w.call('setStatus', req(), 'nope', 'Won').error, 'That lead is no longer in the Sheet.');
});
test('Won and Lost clear the reminder; Lost cancels an upcoming visit', () => {
  const w = ready(), l = add(w); w.call('remind', req(), l.id, 'tomorrow'); eq(w.call('setStatus', req(), l.id, 'Won').lead.followUp, '');
  w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '10:00' }); eq(w.lead(l.id).status, 'Won', 'booking a won job keeps it won');
  const x = w.call('setStatus', req(), l.id, 'Lost').lead; eq(x.visit, ''); eq(w.events.filter((e) => !e.deleted).length, 0);
});
test('did you reach them', () => {
  const w = ready(), l = add(w);
  let x = w.call('callResult', req(), l.id, 'no answer').lead; eq([x.status, x.followUp, x.notes[0].text], ['Called', '2026-12-31 08:00', 'Called, no answer']);
  w.now += 86400000; x = w.call('callResult', req(), l.id, 'reached').lead; eq([x.status, x.followUp], ['Called', '']);
  w.call('setStatus', req(), l.id, 'Quoted'); w.call('remind', req(), l.id, '3days'); x = w.call('callResult', req(), l.id, 'reached').lead; eq([x.status, x.followUp], ['Quoted', '2027-01-03 08:00']);
});
test('reminders: later, tomorrow, 3 days, a date, clear, and bad dates', () => {
  const w = ready(), l = add(w), at = (x) => w.call('remind', req(), l.id, x);
  eq(at('later').lead.followUp, '2026-12-30 13:00'); eq(at('tomorrow').lead.followUp, '2026-12-31 08:00'); eq(at('3days').lead.followUp, '2027-01-02 08:00'); eq(at('2027-02-28').lead.followUp, '2027-02-28 08:00'); eq(at('').lead.followUp, '');
  for (const x of ['2027-02-29', '2026-12-29', 'soon', '=1']) eq(at(x).ok, false, x);
  w.now = Date.parse('2026-12-30T21:30:00Z'); eq(at('later').lead.followUp, '2026-12-30 19:00'); w.now = Date.parse('2026-12-31T00:30:00Z'); eq(at('later').lead.followUp, '2026-12-30 20:30');
  w.now = Date.parse('2026-12-31T04:30:00Z'); eq(at('later').lead.followUp, '2026-12-31 08:00');
});
test('notes keep their dates, line breaks and order; a repeat adds nothing; a full cell still saves', () => {
  const w = ready(), l = add(w), q = req(); w.call('addNote', q, l.id, 'Gate code 4\nDog in yard'); const x = w.call('addNote', q, l.id, 'Gate code 4\nDog in yard');
  eq(x.lead.notes, [{ at: '2026-12-30 10:00', text: 'Gate code 4\nDog in yard' }]); eq(w.call('addNote', req(), l.id, '  ').ok, false);
  for (let i = 0; i < 60; i++) assert(w.call('addNote', req(), l.id, 'n' + i + 'x'.repeat(1900)).ok); assert(w.lead(l.id).notes[0].text.startsWith('n59'));
});

// ---------------------------------------------------------------- visits
test('book, rebook, cancel: always one event, never a stale one', () => {
  const w = ready(), l = add(w, { problem: 'Leak <b>bad</b>', address: '9 Sample St, Media' });
  let x = w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '14:30', address: '' }).lead; eq([x.status, x.visit, x.address], ['Visit booked', '2026-12-31 14:30', '9 Sample St, Media']);
  const e = w.events[0]; eq(new Date(e.start).toISOString(), '2026-12-31T19:30:00.000Z'); eq([e.title, e.location, e.guests, e.invited, e.popups], ['Roof visit: Pat Example (Tiger Roofing & Masonry)', '9 Sample St, Media', 'tigercustom@gmail.com', true, [60, 15]]);
  assert(e.description.includes('(610) 555-0102') && e.description.includes('Leak &lt;b&gt;'));
  x = w.call('bookVisit', req(), l.id, { date: '2027-01-04', time: '09:00', address: '10 Sample St' }).lead; eq(w.events.length, 1); eq(new Date(e.start).toISOString(), '2027-01-04T14:00:00.000Z'); eq(e.location, '10 Sample St');
  w.call('updateLead', req(), l.id, { name: 'Pat Jones', phone: '6105550105', address: '11 Sample St' }); eq([w.events.length, e.title, e.location], [1, 'Roof visit: Pat Jones (Tiger Roofing & Masonry)', '11 Sample St']);
  x = w.call('cancelVisit', req(), l.id).lead; eq([x.visit, x.status, e.deleted], ['', 'Called', true]); assert(w.call('cancelVisit', req(), l.id).ok);
});
test('event deleted by hand in Calendar: rebooking makes a new one, cancelling still works', () => {
  const w = ready(), l = add(w); w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '14:30' }); w.events[0].deleted = true;
  w.call('bookVisit', req(), l.id, { date: '2027-01-02', time: '10:00' }); eq(w.events.filter((e) => !e.deleted).length, 1);
  w.events[1].deleted = true; assert(w.call('cancelVisit', req(), l.id).ok);
});
test('a second visit after the first happened keeps the first on the calendar', () => {
  const w = ready(), l = add(w); w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '14:30' }); w.now += 3 * 86400000;
  w.call('bookVisit', req(), l.id, { date: '2027-01-05', time: '10:00' }); eq(w.events.filter((e) => !e.deleted).length, 2);
});
test('calendar down or Sheet down: nothing half-saved', () => {
  const w = ready(), l = add(w); w.calendarDown = true; let x = w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '14:30' }); assert(!x.ok && /calendar/.test(x.error)); eq([w.lead(l.id).visit, w.lead(l.id).status], ['', 'New']);
  w.calendarDown = false; w.sheetDown = true; eq(w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '14:30' }).ok, false); w.sheetDown = false; eq(w.events.filter((e) => !e.deleted).length, 0);
  w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '14:30' }); w.calendarDown = true; eq(w.call('cancelVisit', req(), l.id).ok, false); eq(w.lead(l.id).visit, '2026-12-31 14:30');
});
test('visit times that make no sense are refused', () => {
  const w = ready(), l = add(w); for (const v of [{ date: '2026-12-30', time: '09:00' }, { date: '', time: '09:00' }, { date: '2026-12-31', time: '25:00' }, null]) eq(w.call('bookVisit', req(), l.id, v).ok, false); eq(w.events.length, 0);
});

// ---------------------------------------------------------------- daily emails
test('7 AM email: only when there is something to do, once a day, both people', () => {
  const w = ready('2026-12-30T12:00:00Z'); w.fire('morningEmail'); eq(w.mails.length, 0);
  const a = add(w), b = add(w, { name: 'Lee Sample', phone: '6105550106', talked: true, address: '4 Sample St' }), c = add(w, { name: 'Kim Later', phone: '6105550107', talked: true });
  w.call('bookVisit', req(), b.id, { date: '2026-12-31', time: '10:00' }); w.call('remind', req(), c.id, 'tomorrow');
  w.now = Date.parse('2026-12-31T12:05:00Z'); w.fire('morningEmail'); w.fire('morningEmail'); eq(w.mails.length, 1);
  const m = w.mails[0]; eq(m.subject, 'Today: 2 to call, 1 visit'); eq(m.to, 'owner@example.com,tigercustom@gmail.com');
  for (const s of ['Pat Example', '10:00 AM, 4 Sample St', 'Kim Later', 'tel:+16105550106', 'Waiting 24 hours']) assert(m.htmlBody.includes(s), s);
  assert(a);
});
test('5 PM email: only for no call yet or an overdue follow-up', () => {
  const w = ready('2026-12-30T22:00:00Z'); const b = add(w, { talked: true }); w.call('remind', req(), b.id, 'tomorrow'); w.fire('eveningEmail'); eq(w.mails.length, 0);
  w.now += 86400000; w.fire('eveningEmail'); eq(w.mails.length, 1); eq(w.mails[0].subject, '1 person still needs a call');
  w.now += 86400000; w.call('setStatus', req(), b.id, 'Lost'); w.fire('eveningEmail'); eq(w.mails.length, 1); add(w); w.fire('eveningEmail'); eq(w.mails.length, 2);
});

// ---------------------------------------------------------------- storms
const P = { Delaware: '39.92,-75.39', Chester: '39.96,-75.61' };
const alert = (event, etn, onset, ends) => ({ properties: { event, id: 'urn:' + etn + onset, onset, ends, expires: ends, effective: onset, parameters: { VTEC: ['/O.NEW.KPHI.HW.W.' + etn + '.261230T2100Z-261231T2100Z/'] } } });
const report = (typetext, magnitude, city, county, valid) => ({ typetext, magnitude, city, county, state: 'PA', valid });
test('weather alert: one email and popup for the event, however often it is updated', () => {
  const w = ready(); w.fire('hourlyCheck'); eq(w.mails.length, 0); eq(w.call('getData').storm.good, w.now);
  w.alerts[P.Delaware] = w.alerts[P.Chester] = [alert('High Wind Warning', '0005', '2026-12-30T16:00:00-05:00', '2026-12-31T06:00:00-05:00')];
  w.fire('hourlyCheck'); eq([w.mails.length, w.events.length], [1, 1]);
  eq(w.mails[0].subject, 'Storm alert: High Wind Warning, Delaware and Chester counties'); for (const s of ['Turn on the storm ad campaign', 'Roofing-Master-Data', 'Dec 30, 4:00 PM']) assert(w.mails[0].body.includes(s), s); eq(w.events[0].popups, [5]);
  for (let i = 0; i < 24; i++) { w.now += 3600000; w.alerts[P.Delaware] = w.alerts[P.Chester] = w.now < Date.parse('2026-12-31T11:00:00Z') ? [alert('High Wind Warning', '0005', new Date(w.now).toISOString(), '2026-12-31T06:00:00-05:00')] : []; w.fire('hourlyCheck'); }
  eq([w.mails.length, w.events.length], [1, 1]); eq(w.call('getData').storm.alerts, []);
});
test('watch then warnings on the same day are one storm, past midnight too; a new storm alerts again', () => {
  const w = ready(); w.alerts[P.Delaware] = [alert('Tornado Watch', '0100', '2026-12-30T10:00:00-05:00', '2026-12-30T20:00:00-05:00')]; w.fire('hourlyCheck');
  w.alerts[P.Delaware].push(alert('High Wind Warning', '0006', '2026-12-30T19:00:00-05:00', '2026-12-31T04:00:00-05:00')); w.fire('hourlyCheck');
  w.now = Date.parse('2026-12-31T06:00:00Z'); w.fire('hourlyCheck'); eq(w.mails.length, 1);
  w.alerts[P.Delaware] = [alert('High Wind Warning', '0007', '2027-01-03T10:00:00-05:00', '2027-01-03T20:00:00-05:00')]; w.now = Date.parse('2027-01-02T15:00:00Z'); w.fire('hourlyCheck'); eq(w.mails.length, 2);
});
test('a warning extended into the next day is still the same storm', () => {
  const w = ready(); w.alerts[P.Delaware] = [alert('High Wind Warning', '0005', '2026-12-30T10:00:00-05:00', '2026-12-30T22:00:00-05:00')]; w.fire('hourlyCheck'); eq(w.mails.length, 1);
  w.alerts[P.Delaware] = [alert('High Wind Warning', '0005', '2026-12-30T10:00:00-05:00', '2026-12-31T22:00:00-05:00')]; w.now = Date.parse('2026-12-31T15:00:00Z'); w.fire('hourlyCheck'); eq(w.mails.length, 1);
});
test('alerts that do not count stay quiet', () => { const w = ready(); w.alerts[P.Delaware] = [alert('Wind Advisory', '0009', NOW, '2026-12-31T06:00:00Z')]; w.fire('hourlyCheck'); eq(w.mails.length, 0); });
test('damage reports: hail or five wind reports qualify, once per day, naming towns', () => {
  const w = ready(); w.reports = [1, 2, 3, 4].map((i) => report('TSTM WND DMG', null, i + ' N Media', 'Delaware', '2026-12-30T0' + i + ':00Z')).map((x) => ({ ...x, valid: x.valid.replace('T0', 'T1') })); w.fire('hourlyCheck'); eq(w.mails.length, 0, 'four are not enough');
  w.reports.push(report('HAIL', 0.75, 'Berwyn', 'Chester', '2026-12-30T14:30Z')); w.fire('hourlyCheck'); eq(w.mails.length, 0, 'small hail does not count');
  w.reports.push(report('NON-TSTM WND GST', 58, '1 S Nether Providence T', 'Delaware', '2026-12-30T14:40Z')); w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq(w.mails.length, 1);
  assert(w.mails[0].body.includes('Nether Providence') && w.mails[0].body.includes('Delaware County'), w.mails[0].body); eq(w.mails[0].subject, 'Storm hit Wed, Dec 30: wind damage near Media and Nether Providence');
  w.now += 86400000; w.reports.push(report('HAIL', 1.25, '2 NE Berwyn', 'Chester', '2026-12-31T14:30Z')); w.fire('hourlyCheck'); eq(w.mails[1].subject, 'Storm hit Thu, Dec 31: hail up to 1.25 inches near Berwyn'); eq(w.call('getData').storm.hit.day, '2026-12-31');
});
test('source down: silent, last good check stays, the other source still counts', () => {
  const w = ready(); w.fire('hourlyCheck'); const good = w.call('getData').storm.good; w.now += 3600000; w.weatherDown = true; w.fire('hourlyCheck'); eq(w.mails.length, 0); eq(w.call('getData').storm.good, good);
  w.reports = [report('HAIL', 1, 'Media', 'Delaware', '2026-12-30T14:30Z')]; w.fire('hourlyCheck'); eq(w.mails.length, 1); w.reportsDown = true; w.weatherDown = false; w.now += 3600000; w.fire('hourlyCheck'); eq(w.mails.length, 1); eq(w.call('getData').storm.good, good);
  w.reportsDown = false; w.http = () => { throw new Error('DNS error'); }; w.fire('hourlyCheck'); eq(w.mails.length, 1); assert(w.call('getData').ok);
});
test('storm email down: retried next hour without a second popup', () => {
  const w = ready(); w.mailDown = true; w.reports = [report('HAIL', 1, 'Media', 'Delaware', '2026-12-30T14:30Z')]; w.fire('hourlyCheck'); eq([w.mails.length, w.events.length], [0, 1]); w.mailDown = false; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq([w.mails.length, w.events.length], [1, 1]);
});
test('a wild storm day fits in the 9 KB a property can hold', () => {
  const w = ready(); w.alerts[P.Delaware] = Array.from({ length: 60 }, (_, i) => alert('Severe Thunderstorm Warning', String(1000 + i), '2026-12-30T16:00:00-05:00', '2026-12-31T06:00:00-05:00')); w.fire('hourlyCheck'); eq(w.mails.length, 1); assert(w.call('getData').storm.good === w.now);
});

// ---------------------------------------------------------------- locks, tokens, injection
test('every public function refuses a stranger', () => {
  const w = ready(); const l = add(w), snap = () => JSON.stringify([w.sheets.map((s) => s.rows), w.mails.length, w.events.length, w.triggers.length, w.props]);
  w.form(formRow(LEAK, '', NOW, w)); const before = snap(), pub = w.names.filter((x) => !x.endsWith('_'));
  eq(pub.sort(), ['addLead', 'addNote', 'bookVisit', 'callResult', 'cancelVisit', 'doGet', 'eveningEmail', 'getData', 'hourlyCheck', 'morningEmail', 'onNewFormLead', 'remind', 'sendAlerts', 'doPost', 'report', 'pushKey', 'pushSubscribe', 'pushTest', 'pushLatest', 'setStatus', 'setup', 'updateLead', 'stormEmails', 'sampleStormEmails'].sort());
  for (const fn of pub.filter((x) => x !== 'doGet' && x !== 'doPost')) for (const k of [undefined, null, '', 'x', w.k.slice(1), w.k + ' ', [w.k], { triggerUid: '1' }, {}, true]) {
    let out; try { out = w.gs[fn](k, req(), l.id, 'Lost'); } catch (e) { out = { threw: e.message }; }
    assert(out === undefined || out.threw || (out.ok === false && out.error === 'bad link'), fn + ' ' + JSON.stringify(out)); eq(snap(), before, fn);
  }
  w.gs.hourlyCheck({ triggerUid: w.triggers.find((t) => t.fn === 'morningEmail').id }); eq(snap(), before);
});
test('before setup, nothing opens', () => { const w = makeWorld(NOW); w.active = ''; for (const k of [undefined, null, '', 'null', 'undefined']) { eq(w.gs.getData(k), { ok: false, error: 'bad link' }); assert(w.gs.doGet({ parameter: { k } }).content.includes('valid')); } });
test('two phones at once: the second waits, then gets a clear message', () => { const w = ready(), l = add(w); w.lockBusy = true; eq(w.call('addNote', req(), l.id, 'hi'), { ok: false, error: 'Someone else is saving right now. Try again.' }); w.lockBusy = false; eq(w.locks, 0); });
test('formulas, HTML and line breaks typed by strangers stay plain text', () => {
  const w = ready(), evil = ['=IMPORTXML("http://x","//a")', '+1+1', '-1+1', '@SUM(1)', "'quoted", '<img src=x onerror=alert(1)>', '2026-01-01', '00123'];
  evil.forEach((v, i) => { w.form([new w.Date(w.now + i), v + '\r\nBcc: x@example.com', v, '610555012' + i, v + '. From: Website', v, '']); });
  w.fire('onNewFormLead');
  w.sheet('CRM').rows.slice(1).forEach((row) => row.forEach((c) => assert(!String(c).startsWith('#FORMULA!'), c)));
  eq(w.leads().map((l) => l.problem), evil.map((v) => v.replace(/^'/, ''))); // a typed leading quote is dropped, nothing else changes
  const l = add(w, { name: '=1+1', problem: '=2+2', address: '+3', source: '@x', email: '-4' }); w.call('addNote', req(), l.id, '=5+5'); w.call('updateLead', req(), l.id, { name: '=6', phone: '6105550102', address: '=7' }); w.sheet('CRM').rows.slice(1).forEach((row) => row.forEach((c) => assert(!String(c).startsWith('#FORMULA!'), c)));
  w.mails.length = 0; w.form([new w.Date(w.now + 99), '<b>Eve</b>\r\nBcc: x@example.com', '', '6105550130', '<script>alert(1)</script>. From: Website', '', '']); w.fire('onNewFormLead');
  const m = w.mails[w.mails.length - 1]; eq(m.subject, 'New lead: <b>Eve</b> Bcc: x@example.com (610) 555-0130'); assert(!/<script|<b>Eve/.test(m.htmlBody)); eq(m.to, 'owner@example.com,tigercustom@gmail.com');
});
test('no email or invite ever goes to a homeowner', () => {
  const w = ready(); w.form([new w.Date(), 'Homer Owner', 'homeowner@example.net', '6105550131', '1 Sample St', 'Need Help', '']); w.fire('onNewFormLead'); const l = w.leads()[0]; eq(l.email, 'homeowner@example.net');
  w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '10:00' }); w.call('cancelVisit', req(), l.id); w.call('remind', req(), l.id, 'tomorrow'); w.now += 86400000; w.fire('morningEmail'); w.now += 36000000; w.fire('eveningEmail'); assert(w.mails.length >= 3);
  w.mails.forEach((m) => { eq(m.to, 'owner@example.com,tigercustom@gmail.com'); assert(!m.cc && !m.bcc && !m.replyTo); }); w.events.forEach((e) => assert(['', 'tigercustom@gmail.com'].includes(e.guests)));
});

// ---------------------------------------------------------------- StormStrike
test('StormStrike gets exactly the agreed shape', () => {
  const w = ready(); w.form(formRow(LEAK, '', '2026-07-04T01:30:00Z', w)); w.form(formRow(SIGNUP, '', NOW, w)); w.fire('onNewFormLead'); const won = add(w), lost = add(w); w.call('setStatus', req(), won.id, 'Won'); w.call('setStatus', req(), lost.id, 'Lost');
  const get = (p) => { const o = w.gs.doGet({ parameter: p }); eq(o.mime, 'application/json'); return JSON.parse(o.text); };
  const x = get({ k: w.k, api: 'leads' }); eq(Object.keys(x), ['ok', 'leads']); eq(x.leads.length, 1); eq(Object.keys(x.leads[0]), ['id', 'name', 'phone', 'address', 'problem', 'source', 'status', 'created']); eq(x.leads[0].created, '2026-07-03T21:30:00-04:00'); eq(+new Date(x.leads[0].created), Date.parse('2026-07-04T01:30:00Z'));
  for (const k of ['bad', undefined, '']) eq(get({ k, api: 'leads' }), { ok: false, error: 'bad link' }); eq(get({ k: w.k, api: 'x' }).ok, false);
});
test('opening the script address with a good link shows one button to the app', () => {
  const w = ready(); const p = w.gs.doGet({ parameter: { k: w.k, lead: 'L123' } }).content; eq((p.match(/<a /g) || []).length, 1); assert(p.includes('href="https://www.tigerroofingmasonry.co/app/#d=AKfake&amp;k=' + w.k + '&amp;lead=L123"') && p.includes('target="_blank"'));
  assert(!w.gs.doGet({ parameter: { k: w.k, lead: '"><script>' } }).content.includes('<script'));
});

// ---------------------------------------------------------------- the web address the app and StormStrike post to
test('doPost runs only the listed functions and answers exactly what they return', () => {
  const w = ready(), l = add(w), call = (fn, ...args) => w.post({ k: w.k, api: 'call', fn, args });
  eq(call('getData'), w.gs.getData(w.k)); eq(call('setStatus', req(), l.id, 'Called').lead.status, 'Called'); eq(call('remind', req(), l.id, 'soon'), { ok: false, error: 'Pick a date.' });
  for (const fn of ['setup', 'hourlyCheck', 'doGet', 'doPost', 'mail_', 'readLeads_', 'constructor', '__proto__', 'toString', 'eval', '', null, 5, ['getData']]) eq(call(fn).error, 'Unknown request.', String(fn));
  for (const args of [undefined, null, 'x', {}]) eq(w.post({ k: w.k, api: 'call', fn: 'getData', args }).ok, false);
});
test('doPost: bad link, broken text, wrong types, too long: always a plain JSON answer, nothing changed', () => {
  const w = ready(), l = add(w), before = JSON.stringify([w.sheets.map((s) => s.rows), w.props]);
  for (const k of [undefined, null, '', 'x', [w.k], { a: 1 }, 5]) for (const api of ['call', 'add', 'status', 'x']) eq(w.post({ k, api, fn: 'getData', args: [], ref: 'a'.repeat(9), lead: { phone: '6105550102' } }), { ok: false, error: 'bad link' });
  for (const body of ['', '{', 'null', '[]', '"x"', '5', 'k=' + w.k, JSON.stringify({ k: w.k }), JSON.stringify({ k: w.k, api: 'leads' }), JSON.stringify({ k: w.k, api: 'add', x: 'x'.repeat(21000) }), { k: w.k, api: 'add' }, { k: w.k, api: 'add', ref: 'abcdefgh' }, { k: w.k, api: 'add', ref: 'abcdefgh', lead: [] }, { k: w.k, api: 'add', ref: 'abcdefgh', lead: { phone: 6105550102 } },
    { k: w.k, api: 'add', ref: 'short', lead: { phone: '6105550102' } }, { k: w.k, api: 'add', ref: 'has space', lead: { phone: '6105550102' } }, { k: w.k, api: 'add', ref: 'abcdefgh', lead: { phone: '555', name: 'x' } }, { k: w.k, api: 'status', id: l.id, status: 'Won' }, { k: w.k, api: 'status', req: 'r', id: 'nope', status: 'Won' }, { k: w.k, api: 'status', req: 'r', id: l.id, status: 'Junk' }, { k: w.k, api: 'status', req: 'r', id: l.id, status: 'toString' }, { k: w.k, api: 'status', req: 'r', id: { a: 1 }, status: 'Won' }]) {
    const x = w.post(body); eq(Object.keys(x), ['ok', 'error']); eq(x.ok, false); assert(/^[A-Z].*\.$/.test(x.error), x.error); assert(!/undefined|TypeError|Error:/.test(x.error), x.error);
  }
  for (const e of [undefined, null, {}, { postData: {} }]) eq(JSON.parse(w.gs.doPost(e).text).ok, false);
  eq(JSON.stringify([w.sheets.map((s) => s.rows), w.props]), before);
});
test('GET never changes anything', () => { const w = ready(), l = add(w), before = JSON.stringify([w.sheets.map((s) => s.rows), w.props, w.mails.length]); for (const api of ['leads', 'add', 'status', 'call', '']) w.gs.doGet({ parameter: { k: w.k, api, id: l.id, status: 'Won', ref: 'abcdefgh', fn: 'setStatus', req: 'abcdefgh' } }); eq(JSON.stringify([w.sheets.map((s) => s.rows), w.props, w.mails.length]), before); });
test('StormStrike adds a lead once per ref, for good, and the alert goes out', () => {
  const w = ready(), q = { k: w.k, api: 'add', ref: 'map-0001_a', lead: { name: 'Map Person', phone: '610-555-0141', address: '5 Sample Ave, Media', problem: 'Hail on Dec 29', source: 'StormStrike hail map' } };
  const a = w.post(q); eq(Object.keys(a), ['ok', 'id', 'status']); eq([a.ok, a.status, w.mails.length, w.events.length], [true, 'New', 1, 1]); eq(w.lead(a.id).source, 'StormStrike hail map');
  eq(w.sheet('CRM').rows[1][w.sheet('CRM').rows[0].indexOf('Form key')], 'ss:map-0001_a');
  w.cache = {}; w.now += 400 * 86400000; w.call('setStatus', req(), a.id, 'Quoted'); eq(w.post(q), { ok: true, id: a.id, status: 'Quoted' }); eq([w.leads().length, w.mails.length], [1, 1]);
  const b = w.post({ k: w.k, api: 'add', ref: 'map-0002', lead: { address: '7 Sample Ave, Media' } }); eq(b.ok, true); eq([w.lead(b.id).name, w.lead(b.id).phone, w.lead(b.id).source], ['No name yet', '', 'StormStrike']); eq(w.call('updateLead', req(), b.id, { name: 'Now Known', phone: '', address: '7 Sample Ave, Media' }).ok, true); eq(w.call('updateLead', req(), b.id, { phone: '', address: '' }).ok, false);
  w.fire('hourlyCheck'); eq(w.leads().length, 2);
});
test('StormStrike add: answers even if every alert fails, and the hourly check sends them', () => {
  const w = ready(); w.mailDown = w.calendarDown = true; const a = w.post({ k: w.k, api: 'add', ref: 'map-0003', lead: { phone: '6105550142' } }); eq(a.ok, true); w.mailDown = w.calendarDown = false; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq([w.mails.length, w.events.length], [1, 1]);
});
test('StormStrike add: two saves at once, one waits and its retry finds the first', () => {
  const w = ready(), q = { k: w.k, api: 'add', ref: 'map-0004', lead: { phone: '6105550143' } }; w.lockBusy = true; const busy = w.post(q); eq(busy, { ok: false, error: 'Someone else is saving right now. Try again.' }); w.lockBusy = false; const a = w.post(q), b = w.post(q); eq(a.id, b.id); eq(w.leads().length, 1); eq(w.locks, 0);
});
test('StormStrike status: same effects as a tap in the app; a repeated req does nothing new', () => {
  const w = ready(), l = add(w), other = add(w, { phone: '6105550149' }); w.call('bookVisit', req(), l.id, { date: '2026-12-31', time: '10:00' }); w.call('remind', req(), l.id, 'tomorrow');
  const q = { k: w.k, api: 'status', req: 'any text 1', id: l.id, status: 'Lost' }; eq(w.post(q), { ok: true, id: l.id, status: 'Lost' }); const x = w.lead(l.id); eq([x.visit, x.followUp, w.events.filter((e) => !e.deleted).length], ['', '', 0]); const notes = x.notes.length; eq(w.post(q).ok, true); eq(w.lead(l.id).notes.length, notes);
  eq(w.post(Object.assign({}, q, { id: other.id })), { ok: true, id: other.id, status: 'Lost' }); for (const s of ['New', 'Called', 'Visit booked', 'Quoted', 'Won']) eq(w.post({ k: w.k, api: 'status', req: 's-' + s, id: l.id, status: s }).status, s);
});

// ---------------------------------------------------------------- job price, first called, closed
test('a CRM tab made before the newer columns gets them, setup or not, and loses nothing', () => {
  for (const again of [true, false]) {
    const w = ready(), l = add(w); w.call('addNote', req(), l.id, 'Old note'); const c = w.sheet('CRM'); c.rows = c.rows.map((x) => x.slice(0, c.rows[0].indexOf('Job price'))); eq(c.rows[0].includes('Closed'), false);
    if (again) { w.active = w.me; w.gs.setup(); w.active = ''; eq(w.triggers.length, 4); }
    eq(w.leads().length, 1); eq(w.lead(l.id).notes[0].text, 'Old note'); eq(c.rows[0].slice(-4), ['Job price', 'First called', 'Closed', 'Visit asked for']);
    assert(w.call('setStatus', req(), l.id, 'Won', '$12,500').ok); eq([cell(w, l.id, 'Job price'), cell(w, l.id, 'First called'), cell(w, l.id, 'Closed')], [12500, '2026-12-30 10:00', '2026-12-30 10:00']);
  }
  { const w = ready(), l = add(w), c = w.sheet('CRM'); c.rows = c.rows.map((x) => x.slice(0, c.rows[0].indexOf('Visit asked for'))); w.form(formRow(Object.assign({}, LEAK, { visit: 'Tue, Jan 5, 2027, 10 AM to 12 PM' }), '', NOW, w)); w.fire('onNewFormLead'); eq(w.leads().map((x) => x.wants).sort(), ['', '2027-01-05 10:00'], 'a tab missing only the newest column'); assert(w.lead(l.id)); }
  const w = ready(); const c = w.sheet('CRM'); c.rows[0] = c.rows[0].slice(0, 16); eq(add(w).status, 'New', 'adding first also works');
});
test('First called is set once, by any route, and never by junk', () => {
  const routes = { status: (w, id) => w.call('setStatus', req(), id, 'Called'), api: (w, id) => w.post({ k: w.k, api: 'status', req: 'x' + id, id, status: 'Quoted' }), reached: (w, id) => w.call('callResult', req(), id, 'reached'), none: (w, id) => w.call('callResult', req(), id, 'no answer'), visit: (w, id) => w.call('bookVisit', req(), id, { date: '2027-01-04', time: '10:00' }) };
  for (const [name, go] of Object.entries(routes)) { const w = ready(), l = add(w); eq(cell(w, l.id, 'First called'), ''); go(w, l.id); eq(cell(w, l.id, 'First called'), '2026-12-30 10:00', name); w.now += 86400000; w.call('setStatus', req(), l.id, 'New'); w.call('setStatus', req(), l.id, 'Called'); eq(cell(w, l.id, 'First called'), '2026-12-30 10:00', name + ' again'); }
  const w = ready(), l = add(w); w.call('setStatus', req(), l.id, 'Junk'); eq(cell(w, l.id, 'First called'), ''); w.call('setStatus', req(), l.id, 'New'); eq(cell(w, l.id, 'First called'), ''); w.call('addNote', req(), l.id, 'x'); w.call('remind', req(), l.id, 'tomorrow'); eq(cell(w, l.id, 'First called'), '');
});
test('Closed is set on Won and Lost and cleared when reopened', () => { const w = ready(), l = add(w); w.call('setStatus', req(), l.id, 'Won'); eq(cell(w, l.id, 'Closed'), '2026-12-30 10:00'); w.call('setStatus', req(), l.id, 'Quoted'); eq(cell(w, l.id, 'Closed'), ''); w.call('setStatus', req(), l.id, 'Lost'); eq(cell(w, l.id, 'Closed'), '2026-12-30 10:00'); w.call('setStatus', req(), l.id, 'Junk'); eq(cell(w, l.id, 'Closed'), ''); });
test('job price: takes how people type it, refuses nonsense, can be cleared', () => {
  const w = ready(), l = add(w), set = (a) => w.call('setStatus', req(), l.id, 'Quoted', a); for (const [a, b] of [['$12,500', 12500], ['12500.50', 12500.5], [' 9 000 ', 9000], [750, 750], ['', '']]) { const x = set(a); eq(x.ok && x.lead.amount, b); }
  set('8000'); for (const a of ['-5', '-$5', 'lots', '12k', '1e9', '=1+1', '0', 'NaN', 'Infinity', '1.234', {}, [], true, '999999999999']) { if (Array.isArray(a)) continue; eq(set(a).ok, false, String(a)); } eq(w.lead(l.id).amount, 8000); w.call('setStatus', req(), l.id, 'Won'); eq(w.lead(l.id).amount, 8000, 'marking Won without a price keeps the quote');
  eq(w.call('updateLead', req(), l.id, { name: 'P', phone: '6105550102', amount: '$9,100' }).lead.amount, 9100); eq(w.call('updateLead', req(), l.id, { name: 'P', phone: '6105550102', amount: '-1' }).ok, false); eq(w.call('updateLead', req(), l.id, { name: 'P', phone: '6105550102' }).lead.amount, 9100);
  w.sheet('CRM').getRange(2, w.sheet('CRM').rows[0].indexOf('Job price') + 1).setValue("'$7,000"); eq(w.lead(l.id).amount, 7000, 'typed into the Sheet as text');
});

// ---------------------------------------------------------------- junk
test('junk leaves every list, count, email, report and StormStrike, stays in the Sheet, and can come back', () => {
  const w = ready('2026-12-30T12:00:00Z'), l = add(w); w.call('bookVisit', req(), l.id, { date: '2026-12-30', time: '10:00' }); w.call('remind', req(), l.id, 'later'); const x = w.call('setStatus', req(), l.id, 'Junk').lead; eq([x.status, x.visit, x.followUp, w.events.filter((e) => !e.deleted).length], ['Junk', '', '', 0]);
  w.call('sendAlerts'); eq(w.mails.length, 0); w.fire('morningEmail'); w.now += 36000000; w.fire('hourlyCheck'); w.fire('eveningEmail'); eq([w.mails.length, w.pushes.length], [0, 0]); const rep = w.call('report', 'week'); eq([rep.leads, rep.called, rep.visits, rep.sources], [0, 0, 0, []]); eq(JSON.parse(w.gs.doGet({ parameter: { k: w.k, api: 'leads' } }).text).leads, []); eq(crmRows(w), 1);
  eq(w.call('setStatus', req(), l.id, 'New').lead.status, 'New'); eq(w.call('report', 'week').leads, 1); w.fire('eveningEmail'); eq(w.mails.length, 1);
});

// ---------------------------------------------------------------- report and Monday
test('report: a week with nothing in it', () => { const w = ready(); for (const p of ['week', 'month', 'year']) { const x = w.call('report', p); eq([x.leads, x.gotVisit, x.called, x.visits, x.quotes, x.won, x.money, x.noPrice, x.firstCall, x.sources], [0, 0, 0, 0, 0, 0, 0, 0, null, []]); } for (const p of ['day', '', null, 'constructor', undefined]) eq(w.call('report', p).ok, false); });
test('report: right numbers, right days, right sources; imported leads do not skew the first-call time', () => {
  const w = ready('2026-12-28T15:00:00Z', (w) => { w.form(formRow(LEAK, '?utm_source=google&utm_campaign=roof-leak', '2025-06-01T15:00:00Z', w)); }); // Monday 10 AM
  const old = w.leads()[0]; w.call('callResult', req(), old.id, 'reached'); eq(w.call('report', 'week').firstCall, null); eq(w.call('report', 'week').called, 1); eq(w.call('report', 'week').leads, 0);
  const ids = [10, 30, 200].map((min, i) => { w.form(formRow(Object.assign({}, LEAK, { 'Phone Number': '610555015' + i }), i < 2 ? '?utm_source=google&utm_campaign=roof-leak' : '', w.now, w)); w.fire('onNewFormLead'); const l = w.leads().find((x) => x.status === 'New'); w.now += min * 60000; w.call('callResult', req(), l.id, 'reached'); return l.id; });
  add(w, { talked: true, source: 'Yard Sign', phone: '6105550160' }); add(w, { source: 'yard sign', phone: '6105550161' });
  let x = w.call('report', 'week'); eq([x.from, x.to, x.leads, x.called, x.firstCall], ['2026-12-28', '2026-12-28', 5, 5, 30]);
  w.call('bookVisit', req(), ids[0], { date: '2026-12-30', time: '10:00' }); w.call('bookVisit', req(), ids[0], { date: '2026-12-31', time: '10:00' }); w.call('setStatus', req(), ids[0], 'Quoted', '10000'); w.call('setStatus', req(), ids[0], 'Won', '$12,000'); w.call('setStatus', req(), ids[1], 'Won'); w.call('setStatus', req(), old.id, 'Won', '500.50');
  x = w.call('report', 'week'); eq([x.visits, x.gotVisit, x.leads, x.quotes, x.won, x.money, x.noPrice], [1, 1, 5, 1, 3, 12500.5, 1]);
  eq(x.sources, [{ name: 'Roof Leak Page', ad: 'google / roof-leak', leads: 2, won: 3 }, { name: 'Yard Sign', ad: '', leads: 2, won: 0 }, { name: 'Roof Leak Page', ad: '', leads: 1, won: 0 }]);
  w.now = Date.parse('2027-01-05T15:00:00Z'); x = w.call('report', 'week'); eq([x.from, x.leads, x.won, x.money], ['2027-01-04', 0, 0, 0]); x = w.call('report', 'year'); eq([x.from, x.leads], ['2027-01-01', 0]);
});
test('report: an older lead who books now counts as a visit, not in the share of new leads', () => { const w = ready('2026-12-24T15:00:00Z'), l = add(w); w.now = Date.parse('2026-12-29T15:00:00Z'); add(w, { phone: '6105550172' }); w.call('bookVisit', req(), l.id, { date: '2027-01-04', time: '10:00' }); const x = w.call('report', 'week'); eq([x.visits, x.leads, x.gotVisit], [1, 1, 0]); });
test('report: Sunday belongs to the week that began on Monday; late evening counts on the Eastern day', () => { const w = ready('2027-01-04T04:30:00Z'); add(w); const x = w.call('report', 'week'); eq([x.from, x.to, x.leads], ['2026-12-28', '2027-01-03', 1]); w.now += 3600000; eq(w.call('report', 'week').leads, 0); eq(w.call('report', 'month').leads, 1); });
test('report: a Won job with no closing date is mentioned, not counted', () => { const w = ready(), l = add(w); w.call('setStatus', req(), l.id, 'Won'); w.sheet('CRM').getRange(2, w.sheet('CRM').rows[0].indexOf('Closed') + 1).setValue(''); const x = w.call('report', 'year'); eq([x.won, x.undated], [0, 1]); });
test('Monday 7 AM: one email with last week in it, the same numbers as the report, even if nobody needs a call', () => {
  const w = ready('2026-12-30T15:00:00Z'), l = add(w), b = add(w, { phone: '6105550171' }); w.now += 45 * 60000; w.call('callResult', req(), l.id, 'reached'); w.call('setStatus', req(), l.id, 'Won', '4200'); w.now = Date.parse('2027-01-03T20:00:00Z'); const rep = w.call('report', 'week'); eq([rep.leads, rep.won, rep.money, rep.firstCall], [2, 1, 4200, 45]);
  w.now = Date.parse('2027-01-04T12:05:00Z'); w.fire('morningEmail'); eq(w.mails.length, 1); let m = w.mails[0]; eq(m.subject, 'Today: 1 to call'); for (const s of ['LAST WEEK, Mon, Dec 28 TO Sun, Jan 3', 'Visits booked: 0', 'New leads: 2 (0 got a visit)', 'Jobs won: 1, $4,200', 'Typical wait for a first call: 45 minutes', 'Added by hand: 2']) assert(m.body.includes(s), s + '\n' + m.body);
  w.call('setStatus', req(), b.id, 'Lost'); w.now += 14 * 86400000; w.fire('morningEmail'); eq(w.mails.length, 2); m = w.mails[1]; eq(m.subject, 'Last week: 0 visits booked, 0 new leads'); assert(!/NaN|undefined|null|Typical/.test(m.body), m.body); w.now += 86400000; w.fire('morningEmail'); eq(w.mails.length, 2, 'Tuesday stays quiet');
});

// ---------------------------------------------------------------- phone alerts
const crypto = require('crypto');
test('phone alerts: signed correctly, carry no customer details, and the phone can fetch them', () => {
  const w = ready(); phoneOn(w); const key = w.call('pushKey').key; eq(w.call('pushKey').key, key); w.form(formRow(LEAK, '', NOW, w)); w.fire('onNewFormLead'); eq([w.pushes.length, w.mails.length, w.events.length], [1, 1, 1]);
  const r = w.pushes[0]; eq(r.url, PHONE); eq(r.payload, null); const [, jwt, pub] = r.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/), [h, c, s] = jwt.split('.'); eq(pub, key); const claims = JSON.parse(Buffer.from(c, 'base64url')); eq(claims.aud, 'https://web.push.apple.com'); assert(claims.exp * 1000 > w.now && claims.exp * 1000 <= w.now + 86400000);
  const raw = Buffer.from(pub, 'base64url'), jwk = { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }; assert(crypto.verify('sha256', Buffer.from(h + '.' + c), { key: crypto.createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'signature');
  const [item] = w.call('pushLatest').items; eq([item.title, item.lead], ['New lead: Dana Fields (610) 555-0101', w.leads()[0].id]); assert(item.body.includes('Water is coming in now')); w.fire('hourlyCheck'); eq(w.pushes.length, 1);
});
test('phone alerts failing never hold up the email or popup; failing email never repeats the phone alert', () => {
  const w = ready(); phoneOn(w); w.pushCode = 'throw'; w.form(formRow(LEAK, '', NOW, w)); w.fire('onNewFormLead'); eq([w.mails.length, w.events.length], [1, 1]); w.pushCode = 201; w.mailDown = w.calendarDown = true; const l = add(w); w.call('sendAlerts'); eq(w.pushes.length, 1); w.mailDown = false; w.fire('hourlyCheck'); w.calendarDown = false; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq([w.pushes.length, w.mails.length, w.events.length], [1, 2, 2]); assert(l);
  w.gs.push_ = () => { throw new Error('boom'); }; add(w, { phone: '6105550172' }); w.call('sendAlerts'); eq(w.mails.length, 3);
});
test('phone alerts: storms, a phone that turned them off, strangers, odd addresses', () => {
  const w = ready(); phoneOn(w); w.reports = [report('HAIL', 1, 'Media', 'Delaware', '2026-12-30T14:30Z')]; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq(w.pushes.length, 1); assert(w.call('pushLatest').items[0].body.startsWith('Turn on the storm ad campaign.'));
  w.pushCode = 410; eq(w.call('pushTest').ok, false); w.pushCode = 201; eq(w.call('pushTest').error, 'No phone has alerts turned on yet.'); for (const u of ['https://evil.example.com/x', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.example.com/x', '', null, 5]) eq(w.call('pushSubscribe', { endpoint: u }, 'x').ok, false, String(u)); eq(w.call('pushSubscribe', null, null).ok, false);
});
test('a follow-up rings the phone once when its time comes', () => {
  const w = ready(); phoneOn(w); w.fire('hourlyCheck'); const l = add(w, { talked: true, problem: 'Slate price' }); w.call('remind', req(), l.id, 'later'); /* 1:00 PM */ for (let i = 0; i < 8; i++) { w.now += 3600000; w.fire('hourlyCheck'); } eq(w.pushes.length, 1); const [x] = w.call('pushLatest').items; eq([x.title, x.lead], ['Call back Pat Example', l.id]);
  w.call('remind', req(), l.id, 'tomorrow'); w.now += 86400000; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq(w.pushes.length, 2, 'a new time rings again'); w.call('remind', req(), l.id, 'tomorrow'); w.call('setStatus', req(), l.id, 'Won'); w.now += 86400000; w.fire('hourlyCheck'); eq(w.pushes.length, 2);
  for (let i = 0; i < 5; i++) w.call('remind', req(), add(w, { talked: true, phone: '610555018' + i }).id, 'tomorrow'); w.now += 86400000; w.fire('hourlyCheck'); eq(w.pushes.length, 3, 'many at once is one alert');
  const f = ready('2027-11-07T04:50:00Z'); phoneOn(f); for (let i = 0; i < 6; i++) { f.now += 1800000; f.fire('hourlyCheck'); } eq(f.pushes.length, 0);
});
test('picking today after 8 AM reminds later today', () => { const w = ready(), l = add(w); eq(w.call('remind', req(), l.id, '2026-12-30').lead.followUp, '2026-12-30 13:00'); });

// ---------------------------------------------------------------- clocks changing
test('daylight saving: visits and reminders keep their wall-clock time', () => {
  const w = ready('2027-03-13T17:00:00Z'), l = add(w); eq(w.call('remind', req(), l.id, 'tomorrow').lead.followUp, '2027-03-14 08:00'); eq(w.call('remind', req(), l.id, '3days').lead.followUp, '2027-03-16 08:00');
  w.call('bookVisit', req(), l.id, { date: '2027-03-13', time: '15:00' }); eq(new Date(w.events[0].start).toISOString(), '2027-03-13T20:00:00.000Z'); w.call('bookVisit', req(), l.id, { date: '2027-03-15', time: '15:00' }); eq(new Date(w.events[0].start).toISOString(), '2027-03-15T19:00:00.000Z');
  const f = ready('2027-11-06T16:00:00Z'), m = add(f); f.call('bookVisit', req(), m.id, { date: '2027-11-08', time: '09:00' }); eq(new Date(f.events[0].start).toISOString(), '2027-11-08T14:00:00.000Z'); eq(f.call('remind', req(), m.id, 'tomorrow').lead.followUp, '2027-11-07 08:00');
  f.now = Date.parse('2027-11-07T05:30:00Z'); const early = add(f); f.now = Date.parse('2027-11-07T06:30:00Z'); const late = add(f); eq(late.created - early.created, 3600000, 'the repeated 1:30 AM hour still counts as an hour of waiting');
});
// ---------------------------------------------------------------- the form again, and texts
test('the same phone number filling out the form again updates one lead and rings again', () => {
  const w = ready(), fill = (o, when) => { w.form(formRow(Object.assign({}, LEAK, o), '', when || new w.Date(w.now).toISOString(), w)); w.fire('onNewFormLead'); };
  fill({}); eq([w.leads().length, w.mails.length], [1, 1]); const id = w.leads()[0].id; w.call('callResult', req(), id, 'no answer');
  w.now += 3600000; fill({ 'Phone Number': '(610) 555 0101', 'ZIP Code': '12 Oak St, Media', visit: 'Tue, Jan 5, 2027, 10 AM to 12 PM' });
  const l = w.lead(id); eq([w.leads().length, l.wants, l.status, l.address], [1, '2027-01-05 10:00', 'Called', 'Media 19063']); assert(l.notes.some((n) => /again.*Asks for Tue, Jan 5.*12 Oak St/.test(n.text)), JSON.stringify(l.notes));
  eq(w.mails.length, 2); eq(w.mails[1].subject, 'Back again: Dana Fields (610) 555-0101'); assert(w.mails[1].body.includes('Wants a visit Tue, Jan 5')); eq(l.followUp.slice(0, 10), '2026-12-30');
  w.fire('hourlyCheck'); eq(w.mails.length, 2, 'only once');
  fill({ visit: 'Tue, Jan 5, 2027, 10 AM to 12 PM' }); eq(w.leads().length, 1);
  w.call('bookVisit', req(), id, { date: '2027-01-05', time: '10:00' }); fill({ visit: 'Wed, Jan 6, 2027, 8 AM to 10 AM' }); eq([w.lead(id).visit, w.lead(id).wants, w.lead(id).status], ['2027-01-05 10:00', '2027-01-05 10:00', 'Visit booked'], 'a booked visit is never moved by the form');
  w.call('setStatus', req(), id, 'Won'); w.now += 86400000; fill({}); eq(w.leads().length, 2, 'a finished job starts a new lead');
});
test('one person sending the form over and over rings once an hour, but a new visit time always rings', () => {
  const w = ready(), fill = (o) => { w.form(formRow(Object.assign({}, LEAK, o), '', new w.Date(w.now).toISOString(), w)); w.fire('onNewFormLead'); };
  fill({}); eq(w.mails.length, 1);
  for (let i = 0; i < 6; i++) { w.now += 5000; fill({ problem: 'Try ' + i }); }
  w.fire('hourlyCheck'); eq([w.leads().length, w.mails.length], [1, 1]); const id = w.leads()[0].id; eq(w.lead(id).notes.length, 6, 'every try is still written down');
  const visit = 'Tue, Jan 5, 2027, 10 AM to 12 PM'; w.now += 60000; fill({ visit }); eq(w.mails.length, 2, 'asking for a visit rings'); w.now += 60000; fill({ visit, problem: 'More' }); eq(w.mails.length, 2, 'the same visit does not');
  w.now += 2 * 3600000; fill({}); eq(w.mails.length, 3, 'later on it rings again');
});
test('a double tap on the form makes one lead and one alert; two people stay two', () => {
  const w = ready(); w.form(formRow(LEAK, '', '2026-12-30T14:59:00Z', w)); w.form(formRow(LEAK, '', '2026-12-30T14:59:03Z', w)); w.form(formRow(Object.assign({}, LEAK, { 'Client Full Name': 'Two', 'Phone Number': '6105550999' }), '', '2026-12-30T14:59:05Z', w)); w.fire('onNewFormLead');
  eq(w.leads().length, 2); eq(w.mails.length, 2); w.now += 5000; w.form(formRow(LEAK, '', '2026-12-30T15:00:04Z', w)); w.fire('onNewFormLead'); eq([w.leads().length, w.mails.length], [2, 2]);
});
test('texted: off the not-called list, back tomorrow if quiet; a reply clears it', () => {
  const w = ready(), l = add(w); w.call('callResult', req(), l.id, 'texted'); let x = w.lead(l.id); eq([x.status, x.followUp, x.notes[0].text], ['Called', '2026-12-31 08:00', 'Texted them']);
  w.now += 86400000; w.call('callResult', req(), l.id, 'replied'); x = w.lead(l.id); eq([x.followUp, x.notes.some((n) => n.text === 'They texted back')], ['', true]);
  w.call('remind', req(), l.id, '2027-01-09'); w.call('callResult', req(), l.id, 'texted'); eq(w.lead(l.id).followUp, '2027-01-09 08:00', 'a later reminder is kept'); assert(!w.call('callResult', req(), l.id, 'nope').ok);
});
// ---------------------------------------------------------------- storm planner
const signup = (w, email, zip, when) => w.form(formRow({ 'Email Address': email, 'ZIP Code': zip, 'Lead Source': 'Storm Alert Signup' }, '', when || '2026-12-29T15:00:00Z', w));
const blow = (w, mph, day, where) => { w.sky = (x, y) => ({ windGust: { values: [{ validTime: '2026-12-30T05:00:00+00:00/P6D', value: 30 }].concat(!where || where(x, y) ? [{ validTime: day + 'T20:00:00+00:00/PT3H', value: mph * 1.609344 }] : []) } }); };
const south = (x, y) => y <= 75; // around Garnet Valley and Media, not Collegeville
const letters = (w) => w.mails.filter((m) => m.replyTo);
test('storm coming: the right people get one email, open leads there are listed, owners hear once', () => {
  const w = ready(); w.noMailInLock = true; phoneOn(w); signup(w, 'near@example.com', '19060'); signup(w, 'far@example.com', '19426'); signup(w, 'away@example.com', '90210'); w.fire('onNewFormLead');
  const wet = add(w, { name: 'Wet Ceiling', phone: '6105550201', address: '9 Test Rd, Garnet Valley', problem: 'Water is coming in now' }), old = add(w, { name: 'Old Roof', phone: '6105550202', address: 'Glen Mills, PA', problem: 'Old roof' }), dry = add(w, { name: 'Dry Side', phone: '6105550203', address: 'Collegeville 19426' });
  w.post({ k: w.k, api: 'add', ref: 'map-0009x', lead: { name: 'Map Name', phone: '6105550204', address: '4 Test Rd, Garnet Valley', problem: 'Hail' } }); w.fire('hourlyCheck'); w.mails.length = 0; w.pushes.length = 0; w.now += 3 * 3600000;
  blow(w, 55, '2027-01-01', south); w.fire('hourlyCheck'); const own = w.mails.filter((m) => !m.replyTo), out = letters(w);
  eq(own.map((m) => m.subject), ['Storm coming Fri, Jan 1: gusts to 55 mph']); assert(/Hardest on roofs: Glen Mills, Garnet Valley/.test(own[0].body) && /2 people already asked/.test(own[0].body), own[0].body); eq(w.pushes.length, 1);
  eq(out.map((m) => m.to), ['near@example.com']); for (const s of ['forecast for Garnet Valley on Friday, January 1 has gusts to 55 mph', '(610) 656-3960', '/check/?utm_source=email&utm_campaign=before-2027-01-01', '1 Mailing Test Way', 'PA191413', '/stop/#d=AKfake&s=']) assert(out[0].body.includes(s), s + '\n' + out[0].body);
  eq(out[0].subject, 'Friday: gusts to 55 mph. Is your roof ready?'); assert(!/undefined|NaN|null|\[object/.test(out[0].body + out[0].htmlBody)); assert(!out[0].body.includes(w.k) && !out[0].htmlBody.includes(w.k), 'the private link never leaves');
  const p = w.call('getData').plan.before; eq([p.day, p.level, p.emailed, p.first.map((f) => f.id)], ['2027-01-01', 2, 1, [wet.id, old.id]]); eq(p.areas[0].town, 'Glen Mills'); assert(!p.areas.some((a) => a.town === 'Collegeville'));
  for (let i = 0; i < 8; i++) { w.now += 3600000; w.fire('hourlyCheck'); } eq([letters(w).length, w.mails.length], [1, 2], 'nothing repeats'); assert(dry);
});
test('storm emails: night, off switch, no app address, a failed send, and the day limit', () => {
  const go = (f) => { const w = ready(); signup(w, 'near@example.com', '19060'); w.fire('onNewFormLead'); blow(w, 55, '2027-01-01'); w.now += 3 * 3600000; f(w); w.fire('hourlyCheck'); return letters(w).length; };
  eq(go((w) => { w.now = Date.parse('2026-12-31T01:30:00Z'); }), 0); eq(go((w) => { eq(w.call('stormEmails', false).paused, true); }), 0); eq(go((w) => { delete w.props.APP_URL; }), 0); eq(go((w) => { w.quota = 26; }), 0, 'lead alerts come first'); eq(go(() => {}), 1);
  const w = ready(); signup(w, 'near@example.com', '19060'); w.fire('onNewFormLead'); blow(w, 55, '2027-01-01'); w.now += 3 * 3600000; w.mailDown = true; w.fire('hourlyCheck'); eq(w.call('getData').plan.before.emailed, 0); w.mailDown = false; w.now += 3600000; w.fire('hourlyCheck'); eq(letters(w).length, 1);
  w.now += 2 * 86400000; blow(w, 60, '2027-01-04'); w.fire('hourlyCheck'); eq(letters(w).length, 1, 'at most one a week'); w.now = Date.parse('2027-01-10T15:00:00Z'); w.sky = () => ({ windGust: { values: [{ validTime: '2027-01-11T20:00:00+00:00/PT3H', value: 100 }] } }); w.fire('hourlyCheck'); eq(letters(w).length, 2);
});
test('no mailing address, no storm emails; and the public file never holds one', () => {
  const w = ready(); delete w.props.MAIL_ADDRESS; signup(w, 'near@example.com', '19060'); w.fire('onNewFormLead'); blow(w, 55, '2027-01-01'); w.now += 3 * 3600000; w.fire('hourlyCheck'); eq(letters(w).length, 0);
  assert(/mailing address/.test(w.call('sampleStormEmails').error)); w.props.MAIL_ADDRESS = '1 Mailing Test Way'; w.now += 3600000; w.fire('hourlyCheck'); eq(letters(w).length, 1, 'goes out once there is one'); assert(letters(w)[0].htmlBody.includes('1 Mailing Test Way'));
  assert(/^const MAIL_ADDRESS = '';$/m.test(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8')), 'the public copy stays blank');
});
test('unsubscribe: needs only the code, works at once, and a new signup is a new yes', () => {
  const w = ready(); signup(w, 'NEAR@example.com', '19060'); signup(w, 'near@example.com', '19060', '2026-12-29T16:00:00Z'); w.fire('onNewFormLead'); blow(w, 55, '2027-01-01'); w.now += 3 * 3600000; w.fire('hourlyCheck'); eq(letters(w).length, 1, 'signed up twice, one email');
  const s = /&s=([0-9a-f]{32})/.exec(letters(w)[0].body)[1]; for (const x of [undefined, '', 'x', '0'.repeat(32), [s], s + '0']) eq(w.post({ api: 'stop', s: x }).ok, false); eq(w.post({ api: 'stop', s }), { ok: true }); eq(w.post({ api: 'stop', s }), { ok: true });
  w.now = Date.parse('2027-01-10T15:00:00Z'); w.sky = () => ({ windGust: { values: [{ validTime: '2027-01-11T20:00:00+00:00/PT3H', value: 100 }] } }); w.fire('hourlyCheck'); eq(letters(w).length, 1);
  signup(w, 'near@example.com', '19060', '2027-01-10T15:30:00Z'); w.now += 3600000; w.fire('onNewFormLead'); w.fire('hourlyCheck'); eq(letters(w).length, 2);
});
test('anything typed in the Unsubscribed column stops the emails', () => {
  for (const v of ['x', '1', 1, 0, 'yes', '2026-12-29', new Date('2026-12-29T05:00:00Z')]) { const w = ready(); signup(w, 'near@example.com', '19060'); w.fire('onNewFormLead'); const t = w.sheet('Storm Signups'); t.getRange(2, t.rows[0].indexOf('Unsubscribed') + 1).setValue(v); blow(w, 55, '2027-01-01'); w.now += 3 * 3600000; w.fire('hourlyCheck'); eq(letters(w).length, 0, String(v)); }
});
test('after a storm: people within 6 miles of a report, the next day, and leads there to text', () => {
  const w = ready(); signup(w, 'near@example.com', '19063'); signup(w, 'far@example.com', '19426'); w.fire('onNewFormLead'); const l = add(w, { name: 'By Media', phone: '6105550210', address: '3 Test St, Media', problem: 'Leak' }); add(w, { name: 'Not By', phone: '6105550211', address: 'Collegeville' });
  w.reports = [Object.assign(report('HAIL', 1.5, 'Media', 'Delaware', '2026-12-30T14:30Z'), { lat: 39.92, lon: -75.39 })]; w.fire('hourlyCheck'); eq(letters(w).length, 0, 'not the same day'); eq(w.call('getData').plan.after.first.map((f) => f.id), [l.id]);
  w.now += 86400000; w.fire('hourlyCheck'); w.fire('hourlyCheck'); eq(letters(w).map((m) => [m.to, m.subject]), [['near@example.com', "Did Wednesday's hail reach your roof?"]]); assert(letters(w)[0].body.includes('hail up to 1.5 inches was reported near Media')); assert(letters(w)[0].body.includes('utm_campaign=after-2026-12-30'));
});
test('forecast sources down: says so, keeps the last good word for a day, then drops it', () => {
  const w = ready(); blow(w, 55, '2027-01-02'); w.now += 3 * 3600000; w.fire('hourlyCheck'); assert(w.call('getData').plan.before); w.weatherDown = true; w.now += 4 * 3600000; w.fire('hourlyCheck'); assert(w.call('getData').plan.before); w.now += 25 * 3600000; w.fire('hourlyCheck'); eq(w.call('getData').plan.before, null);
  w.weatherDown = false; w.now += 3600000; w.badSquares = ['42,74']; w.fire('hourlyCheck'); assert(w.call('getData').plan.before, 'one square missing is fine'); w.badSquares = []; w.now += 3600000; w.fire('hourlyCheck'); const n = w.gridCalls; w.now += 3600000; w.fire('hourlyCheck'); eq(w.gridCalls, n, 'a good forecast is kept 3 hours'); assert(w.props.PLAN.length < 9000);
});
test('levels, amounts by day, and the severe storm outlook', () => {
  const g = ready().gs; eq([[44, 0, 0, 0, 0], [45, 0, 0, 0, 0], [50, 0, 0, 0, 0], [60, 0, 0, 0, 0], [45, 0, 1, 0, 0], [0, 0.25, 0, 0, 0], [0, 0, 1.5, 0, 0], [0, 0, 0, 10, 0], [0, 0, 0, 0, 1], [0, 0, 0, 0, 2], [60, 1, 5, 20, 4]].map((v) => g.roofLevel_(v)), [0, 1, 2, 3, 2, 2, 1, 2, 2, 3, 3]);
  eq(g.daily_({ values: [{ validTime: '2026-12-31T02:00:00+00:00/PT6H', value: 12 }, { validTime: '2027-01-01T05:00:00+00:00/P1DT0H', value: null }] }, 'sum'), { '2026-12-30': 6, '2026-12-31': 6 });
  const w = ready(); w.outlook[2] = [{ properties: { LABEL: 'SLGT', VALID_ISO: '2026-12-31T12:00:00+00:00' }, geometry: { type: 'Polygon', coordinates: [[[-76, 39.5], [-75, 39.5], [-75, 39.95], [-76, 39.95], [-76, 39.5]]] } }]; w.now += 3 * 3600000; w.fire('hourlyCheck'); const b = w.call('getData').plan.before; eq([b.day, b.what, b.level], ['2026-12-31', 'severe storms possible', 2]); assert(!b.areas.some((a) => a.town === 'Collegeville'));
});
test('addresses find their ZIP code', () => {
  const g = ready().gs, t = (a) => (g.place_(a) || {}).zip || ''; eq(['12 Oak St, Media', '12 West Chester Pike, Newtown Square', '19063 Example Rd, Glen Mills 19342', 'KING OF PRUSSIA', 'Springfield Rd, Darby', 'nowhere at all', '', '19060'].map(t), ['19063', '19073', '19342', '19406', '19023', '', '', '19060']);
  const z = g.zipList_(); eq(z.length, 200); assert(z.every((x) => /^1[89]\d{3}$/.test(x.zip) && x.town && x.county && x.spot >= 0 && x.spot < 22 && x.lat > 39.6 && x.lat < 40.7 && x.lon < -74.6 && x.lon > -76.2 && x.old >= 0));
});
test('sample emails go only to the owners', () => { const w = ready(); signup(w, 'near@example.com', '19060'); w.fire('onNewFormLead'); eq(w.call('sampleStormEmails').ok, true); eq(w.mails.length, 4); assert(w.mails.every((m) => ['owner@example.com', 'tigercustom@gmail.com'].includes(m.to) && m.subject.startsWith('SAMPLE: '))); });
test('dates Seth types straight into the Sheet are understood', () => {
  const w = ready(), l = add(w), crm = w.sheet('CRM'), c = (n) => crm.rows[0].indexOf(n) + 1; crm.getRange(2, c('Follow up')).setValue('2027-01-05'); crm.getRange(2, c('Visit')).setValue('2027-01-06 13:00'); crm.getRange(2, c('Status')).setValue('quoted');
  const x = w.lead(l.id); eq([x.followUp, x.visit, x.status], ['2027-01-05 08:00', '2027-01-06 13:00', 'Quoted']);
});
test('no secrets or private addresses in the public files', () => {
  const dir = path.join(__dirname, '..'); const files = ['../app/index.html', ...fs.readdirSync(dir), ...fs.readdirSync(__dirname).map((f) => 'test/' + f)].filter((f) => /\.\w+$/.test(f));
  assert(!/\b(Seth|Tom|he|his|him)\b/.test(fs.readFileSync(path.join(dir, 'Code.gs'), 'utf8').replace(/Tomorrow/g, '')), 'names in Code.gs');
  files.forEach((f) => { (fs.readFileSync(path.join(dir, f), 'utf8').match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []).forEach((a) => assert(/^tigercustom@gmail\.com$|@example\.(com|net)$|@google\.com$/.test(a), f + ': ' + a)); });
});

console.log(bad ? '\n' + bad + ' of ' + n + ' FAILED' : '\nAll ' + n + ' passed');
process.exitCode = bad ? 1 : 0;
