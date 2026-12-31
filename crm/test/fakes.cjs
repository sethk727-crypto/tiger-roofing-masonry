// Stand-ins for the Google services, strict in the places where the real ones bite.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const TZ = 'America/New_York';

// ---- dates, with a clock the tests can set
function parts(d, zone) {
  const o = {};
  new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' })
    .formatToParts(d).forEach((p) => { o[p.type] = p.value; });
  return o;
}
function offset(ms, zone) {
  const p = parts(new Date(ms), zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}
function formatDate(d, zone, f) {
  if (Object.prototype.toString.call(d) !== '[object Date]' || isNaN(d)) throw new Error('formatDate needs a real Date');
  const p = parts(d, zone), h = Number(p.hour), off = offset(d.getTime(), zone) / 60000;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.month - 1];
  const pad = (n) => String(n).padStart(2, '0');
  const map = { yyyy: p.year, MMM: mon, MM: p.month, dd: p.day, d: String(Number(p.day)), HH: p.hour, h: String(h % 12 || 12), mm: p.minute, ss: p.second, a: h < 12 ? 'AM' : 'PM', EEE: p.weekday,
    XXX: off === 0 ? 'Z' : (off < 0 ? '-' : '+') + pad(Math.floor(Math.abs(off) / 60)) + ':' + pad(Math.abs(off) % 60) };
  return f.replace(/'([^']*)'|yyyy|MMM|MM|dd|d|HH|h|mm|ss|a|EEE|XXX/g, (m, q) => (q !== undefined ? q : map[m]));
}
function parseDate(s, zone, f) {
  if (f !== 'yyyy-MM-dd HH:mm') throw new Error('fake parseDate only knows one format');
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(s);
  if (!m) throw new Error('Unparseable date: ' + s);
  const asUtc = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]);
  let t = asUtc - offset(asUtc, zone);
  t = asUtc - offset(t, zone);
  return new Date(t);
}

const signed = (buf) => [...buf].map((b) => (b > 127 ? b - 256 : b)); // Apps Script bytes run from -128 to 127

function makeWorld(now) {
  const w = {
    now: Date.parse(now), mails: [], quota: 100, mailDown: false, calendarDown: false, events: [], triggers: [], props: {}, cache: {},
    me: 'owner@example.com', active: 'owner@example.com', url: null, http: null, logs: [], lockBusy: false, locks: 0, uid: 1000
  };
  class FakeDate extends Date {
    constructor(...a) { if (a.length) super(...a); else super(w.now); }
    static now() { return w.now; }
  }
  w.Date = FakeDate;
  const back = (d) => new FakeDate(d.getTime());

  // ---- spreadsheet. Text is interpreted the way Sheets does it.
  function typed(v) {
    if (typeof v !== 'string') return v === undefined ? '' : v;
    if (v[0] === "'") return v.slice(1);
    if (/^[=+]/.test(v)) return '#FORMULA!' + v;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(v)) return back(parseDate(v.length > 10 ? v : v + ' 00:00', w.zone, 'yyyy-MM-dd HH:mm'));
    if (v.length > 50000) throw new Error('Your input contains more than the maximum of 50000 characters in a single cell.');
    return v;
  }
  w.zone = 'America/Los_Angeles'; // a Sheet set to the wrong zone must not matter
  class Sheet {
    constructor(name, rows) { this.name = name; this.rows = rows || []; this.maxRows = Math.max(3, this.rows.length); this.maxCols = 26; this.writes = 0; this.hidden = false; }
    getLastRow() { let n = this.rows.length; while (n && this.rows[n - 1].every((c) => c === '')) n--; return n; }
    getLastColumn() { return this.rows.reduce((m, r) => { let n = r.length; while (n && r[n - 1] === '') n--; return Math.max(m, n); }, 0); }
    getMaxRows() { return this.maxRows; }
    getMaxColumns() { return this.maxCols; }
    insertRowsAfter(_, n) { this.maxRows += n; }
    insertColumnsAfter(_, n) { this.maxCols += n; }
    deleteRows(r, n) { this.writes++; this.rows.splice(r - 1, n); }
    setFrozenRows() {}
    hideSheet() { this.hidden = true; }
    getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getRange(r, c, h = 1, k = 1) {
      if (r < 1 || c < 1 || h < 1 || k < 1 || r + h - 1 > this.maxRows || c + k - 1 > this.maxCols) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
      const s = this, rg = {
        getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: k }, (_, j) => { const v = (s.rows[r - 1 + i] || [])[c - 1 + j]; return v === undefined ? '' : v; })),
        setValues: (vals) => {
          if (vals.length !== h || vals.some((x) => x.length !== k)) throw new Error('The number of rows or columns in the data does not match the range.');
          if (w.sheetDown) throw new Error('Service Spreadsheets failed');
          s.writes++;
          vals.forEach((row, i) => row.forEach((v, j) => { while (s.rows.length < r + i) s.rows.push([]); const line = s.rows[r - 1 + i]; while (line.length < c + j) line.push(''); line[c - 1 + j] = typed(v); }));
          return rg;
        },
        setValue: (v) => rg.setValues([[v]]), setFontWeight: () => rg
      };
      return rg;
    }
  }
  w.Sheet = Sheet;
  w.sheets = [new Sheet('Form Responses 1', [['Timestamp', 'Name', 'Email', 'Phone Number', 'Address', 'What Service are you looking for?', 'Email Address']])];
  const ss = {
    getId: () => 'SHEET', getSheetByName: (n) => w.sheets.find((s) => s.name === n) || null, getNumSheets: () => w.sheets.length,
    insertSheet: (n) => { const s = new Sheet(n); w.sheets.push(s); return s; }, getSpreadsheetTimeZone: () => w.zone
  };
  w.sheet = (n) => ss.getSheetByName(n);
  w.form = (row) => { const f = w.sheets[0]; f.rows.push(row); f.maxRows = Math.max(f.maxRows, f.rows.length); };

  // ---- calendar
  const event = (title, start, end, o = {}) => {
    const e = { id: 'ev' + (w.events.length + 1) + '@google.com', title, start: +start, end: +end, location: o.location || '', description: o.description || '', guests: o.guests || '', invited: !!o.sendInvites, popups: [30], deleted: false };
    if (!(e.end > e.start)) throw new Error('Event start time must be before event end time.');
    e.api = {
      getId: () => e.id, removeAllReminders: () => { e.popups = []; return e.api; },
      addPopupReminder: (m) => { if (m < 5 || m > 40320) throw new Error('The reminder must be at least 5 minutes'); e.popups.push(m); return e.api; },
      setTime: (a, b) => { up(); e.start = +a; e.end = +b; return e.api; }, setTitle: (t) => { e.title = t; return e.api; },
      setLocation: (t) => { e.location = t; return e.api; }, setDescription: (t) => { e.description = t; return e.api; },
      deleteEvent: () => { up(); if (e.deleted) throw new Error('The calendar event does not exist, or it has already been deleted.'); e.deleted = true; }
    };
    return e;
  };
  const up = () => { if (w.calendarDown) throw new Error('Service invoked too many times: calendar'); };
  const cal = {
    getName: () => 'Owner', createEvent: (t, a, b, o) => { up(); const e = event(t, a, b, o); w.events.push(e); return e.api; },
    getEventById: (id) => { up(); const e = w.events.find((x) => x.id === id); return e ? e.api : null; }, // finds deleted ones too, like the real thing can
    getEvents: (a, b) => { up(); return w.events.filter((e) => !e.deleted && e.start < +b && e.end > +a).map((e) => e.api); }
  };

  // ---- everything else
  const builder = (fn) => {
    const t = { fn, spec: [], id: String(++w.uid) + '55501234567' };
    const b = {};
    ['forSpreadsheet', 'onFormSubmit', 'timeBased', 'everyHours', 'atHour', 'nearMinute', 'everyDays', 'inTimezone'].forEach((m) => { b[m] = (v) => { t.spec.push(m + (typeof v === 'object' || v === undefined ? '' : ':' + v)); return b; }; });
    t.getHandlerFunction = () => fn; t.getUniqueId = () => t.id;
    b.create = () => { w.triggers.push(t); return t; };
    return b;
  };
  const html = (content) => ({ content, metas: {}, setTitle(t) { this.title = t; return this; }, setFaviconUrl(u) { this.favicon = u; return this; },
    addMetaTag(n, v) { if (!['viewport', 'apple-mobile-web-app-capable', 'mobile-web-app-capable', 'google-site-verification'].includes(n)) throw new Error('The meta tag you specified is not allowed in this context.'); this.metas[n] = v; return this; } });
  const ctx = {
    Date: FakeDate,
    console: { log: (...a) => w.logs.push(a.join(' ')), warn: (...a) => w.logs.push('WARN ' + a.join(' ')), error: (...a) => w.logs.push('ERROR ' + a.join(' ')) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, openById: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => Object.assign({}, w.props), getProperty: (k) => (k in w.props ? w.props[k] : null), deleteProperty: (k) => { delete w.props[k]; },
      setProperty: (k, v) => { if (String(v).length > 9 * 1024) throw new Error('Argument too large: value'); w.props[k] = String(v); }
    }) },
    CacheService: { getScriptCache: () => ({ get: (k) => (k in w.cache ? w.cache[k] : null), put: (k, v) => { w.cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({
      tryLock: () => { if (w.lockBusy) return false; if (w.locks) throw new Error('lock taken twice'); w.locks++; return true; },
      releaseLock: () => { w.locks--; }
    }) },
    Session: { getActiveUser: () => ({ getEmail: () => w.active }), getEffectiveUser: () => ({ getEmail: () => w.me }) },
    MailApp: { getRemainingDailyQuota: () => w.quota, sendEmail: (m) => {
      const n = m.to.split(',').length;
      if (w.mailDown || w.quota < n) throw new Error('Service invoked too many times for one day: email.');
      if (/[\r\n]/.test(m.subject)) throw new Error('line break in subject');
      if (w.locks && w.noMailInLock) throw new Error('email sent while holding the lock');
      w.quota -= n; w.mails.push(m);
    } },
    CalendarApp: { getDefaultCalendar: () => cal },
    ScriptApp: { getProjectTriggers: () => w.triggers.slice(), deleteTrigger: (t) => { w.triggers = w.triggers.filter((x) => x !== t); }, newTrigger: builder, getService: () => ({ getUrl: () => w.url }) },
    UrlFetchApp: {
      fetch: (url) => w.http(url), fetchAll: (rs) => rs.map((r) => w.http(r.url, r))
    },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (t) => ({ text: t, setMimeType(m) { this.mime = m; return this; } }) },
    HtmlService: { createHtmlOutput: html, createTemplateFromFile: (f) => ({ evaluate() { return Object.assign(html('FILE ' + f), { k: this.k, lead: this.lead }); } }) },
    Utilities: {
      formatDate, parseDate: (...a) => back(parseDate(...a)), getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      newBlob: (t) => ({ getBytes: () => signed(Buffer.from(t)) }), base64EncodeWebSafe: (b) => Buffer.from(b.map((x) => x & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      computeDigest: (_, s) => signed(crypto.createHash('sha256').update(s).digest())
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
  w.gs = ctx;
  w.names = [...fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8').matchAll(/^function (\w+)/gm)].map((m) => m[1]);
  w.fire = (fn) => { const t = w.triggers.find((x) => x.fn === fn); if (!t) throw new Error('no trigger ' + fn); return ctx[fn]({ triggerUid: t.id }); };
  w.reply = (body, code = 200) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  w.post = (body) => { const o = ctx.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }); if (o.mime !== 'application/json') throw new Error('not JSON'); return JSON.parse(o.text); };
  w.alerts = {}; w.reports = []; w.weatherDown = false; w.reportsDown = false;
  w.pushes = []; w.pushCode = 201;
  // The forecast by square, in the units the Weather Service uses (km/h and mm). Calm unless a test says so.
  w.gridCalls = 0; w.badSquares = []; w.outlook = {};
  w.sky = () => ({ windGust: { values: [{ validTime: new Date(w.now).toISOString().slice(0, 13) + ':00:00+00:00/P7D', value: 30 }] } });
  w.http = (url, r) => {
    if (/push\.apple\.com|fcm\.googleapis\.com/.test(url)) { if (w.pushCode === 'throw') throw new Error('push host unreachable'); w.pushes.push(r); return w.reply('', w.pushCode); }
    const grid = /gridpoints\/PHI\/(\d+),(\d+)$/.exec(url), spc = /outlook\/day(\d)otlk/.exec(url);
    if (grid) { w.gridCalls++; return w.weatherDown || w.badSquares.includes(grid[1] + ',' + grid[2]) ? w.reply('down', 503) : w.reply({ properties: w.sky(Number(grid[1]), Number(grid[2])) }); }
    if (spc) return w.weatherDown ? w.reply('down', 503) : w.reply({ features: w.outlook[spc[1]] || [] });
    if (url.includes('api.weather.gov')) return w.weatherDown ? w.reply('down', 503) : w.reply({ features: w.alerts[url.split('point=')[1]] || [] });
    if (url.includes('mesonet')) return w.reportsDown ? w.reply('down', 502) : w.reply({ data: w.reports.filter((r) => r.valid >= url.match(/begints=([^&]+)/)[1] && r.valid < url.match(/endts=([^&]+)/)[1]) });
    throw new Error('unexpected address ' + url);
  };
  return w;
}

// The strings the website's own code sends, made by running leads.js itself.
function formRow(fields, query, when, w) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'leads.js'), 'utf8');
  let sent = null;
  const ctx = {
    URLSearchParams, Object, Error, window: { location: { search: query || '', hostname: 'www.tigerroofingmasonry.co' } }, document: { querySelectorAll: () => [] }, Date,
    FormData: class { constructor(f) { this.f = f; } forEach(cb) { Object.entries(this.f).forEach(([k, v]) => cb(v, k)); } },
    fetch: (url, o) => { if (url.includes('docs.google.com')) sent = o.body; return Promise.resolve({ ok: true }); }, JSON
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const extra = fields.problem ? { 'Project Details & Requirements': fields.problem + (fields.visit ? '. Wants a visit: ' + fields.visit : '. Call them: ' + fields.when) } : {};
  const form = Object.assign({}, fields); delete form.problem; delete form.when; delete form.visit;
  ctx.sendToSheet(form, extra);
  const g = (n) => sent.get('entry.' + n);
  return [new w.Date(when), g('77538640'), g('277650936'), g('631030443'), g('1674799395'), g('2047309544'), ''];
}

module.exports = { makeWorld, formRow, formatDate, parseDate, TZ };
