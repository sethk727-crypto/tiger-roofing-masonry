// The Tiger Roofing & Masonry lead app. It lives in the Google Sheet behind the website form.
// Install steps are in README.md. Run `setup` once from the Apps Script editor.
//
// The screens are app/index.html on the website; they talk to doPost below.
//
// Functions whose names end in "_" are private. Every other function here could be
// called by anyone who has the web address, so each one checks first: the token
// for the app, the trigger's own ID for triggers, the owner's sign-in for setup.

const TZ = 'America/New_York';
const COMPANY = 'Tiger Roofing & Masonry';
const COMPANY_EMAIL = 'tigercustom@gmail.com';
const STORM_MAP = 'https://sethk727-crypto.github.io/Roofing-Master-Data/';
const APP = 'https://www.tigerroofingmasonry.co/app/';

const FORM_TAB = 'Form Responses 1'; // read only, never changed
const CRM_TAB = 'CRM';
const SIGNUP_TAB = 'Storm Signups';
const KEYS_TAB = 'CRM Imported'; // hidden: which form rows were already copied

const STATUSES = ['New', 'Called', 'Visit booked', 'Quoted', 'Won', 'Lost', 'Junk'];
// Sheet heading for each field. Columns can be moved around, but not renamed.
const COLS = {
  id: 'ID', created: 'Came in', name: 'Name', phone: 'Phone', email: 'Email', address: 'Address',
  problem: 'Problem', best: 'Best time to call', source: 'Source', status: 'Status',
  followUp: 'Follow up', visit: 'Visit', notes: 'Notes', eventId: 'Visit event', alert: 'Alert', key: 'Form key',
  amount: 'Job price', called: 'First called', closed: 'Closed', wants: 'Visit asked for'
};
const NEWER_COLS = ['amount', 'called', 'closed', 'wants']; // added to an older CRM tab by themselves
// Values of the Alert column that mean nothing more should go out.
const ALERT_DONE = ['sent', 'imported', 'already talked', 'skipped', 'not needed'];
// Leads whose first call says nothing about how fast new leads get called.
const NOT_TIMED = ['imported', 'already talked', 'not needed'];
// Start hours of the visit times offered on the website. Each lasts two hours.
const WINDOWS = [8, 10, 12, 14, 16];
const TRIGGERS = ['onNewFormLead', 'hourlyCheck', 'morningEmail', 'eveningEmail'];

// ---------------------------------------------------------------- setup

// Run this once. Running it again is safe: it repairs what is missing and
// emails the same link again.
function setup() {
  if (prop_('TOKEN') && !isOwner_()) throw new Error('Run setup from the Apps Script editor, signed in as the owner of this Sheet.');
  const ss = book_();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());

  const result = withLock_(function () {
    if (!prop_('TOKEN')) setProp_('TOKEN', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
    const fresh = !ss.getSheetByName(CRM_TAB);
    const crm = tab_(CRM_TAB, Object.keys(COLS).map(function (f) { return COLS[f]; }));
    tab_(SIGNUP_TAB, ['Signed up', 'Email', 'ZIP code', 'Unsubscribed', 'Before email', 'After email']);
    const keys = tab_(KEYS_TAB, ['Form key']);
    keys.hideSheet();
    if (fresh) { // new CRM tab, so copy everything in
      if (keys.getLastRow() > 1) keys.deleteRows(2, keys.getLastRow() - 1);
      const signups = ss.getSheetByName(SIGNUP_TAB);
      if (signups.getLastRow() > 1) signups.deleteRows(2, signups.getLastRow() - 1);
      PropertiesService.getScriptProperties().deleteProperty('IMPORTED');
    }
    crm.setFrozenRows(1);
    const first = !prop_('IMPORTED');
    const done = syncForm_(first);
    if (first) setProp_('IMPORTED', wall_(new Date()));
    return done;
  });

  // One trigger of each kind, never two.
  const have = {};
  ScriptApp.getProjectTriggers().forEach(function (t) {
    const fn = t.getHandlerFunction();
    // "newLead" is the older email-only script. This app replaces it.
    if (fn === 'newLead' || have[fn]) ScriptApp.deleteTrigger(t);
    else if (TRIGGERS.indexOf(fn) >= 0) have[fn] = true;
  });
  if (!have.onNewFormLead) ScriptApp.newTrigger('onNewFormLead').forSpreadsheet(ss).onFormSubmit().create();
  if (!have.hourlyCheck) ScriptApp.newTrigger('hourlyCheck').timeBased().everyHours(1).create();
  if (!have.morningEmail) ScriptApp.newTrigger('morningEmail').timeBased().atHour(7).nearMinute(0).everyDays(1).inTimezone(TZ).create();
  if (!have.eveningEmail) ScriptApp.newTrigger('eveningEmail').timeBased().atHour(17).nearMinute(0).everyDays(1).inTimezone(TZ).create();

  CalendarApp.getDefaultCalendar().getName(); // asks for calendar permission now, not at the first visit
  alertNewLeads_();
  try { planStorms_(); } catch (err) { console.error(err); }
  checkStorms_();
  const storm = stormState_();

  console.log('Copied in: ' + result.leads + ' leads, ' + result.signups + ' storm signups.' +
    (result.skipped.length ? ' Skipped as tests: ' + result.skipped.join(', ') + '.' : ''));
  console.log(planState_().good ? 'Forecast by ZIP code: working.' : 'Forecast by ZIP code: could not be read. It tries again every hour.');
  console.log(storm.errors.length ? 'Storm check could not reach: ' + storm.errors.join('; ') : 'Storm check: working.');
  if (prop_('APP_URL')) {
    emailLink_();
    console.log('Done. The private link was emailed to ' + recipients_().join(' and ') + '.');
  } else {
    console.log('Done. NEXT: Deploy > New deployment > Web app (Execute as: Me. Who has access: Anyone). ' +
      'Then open the web app URL once. It will say the link is not valid, and the private link will be emailed to ' + recipients_().join(' and ') + '.');
  }
}

function emailLink_() {
  const waiting = readLeads_().filter(function (l) { return l.status === 'New'; }).length;
  mail_('Your private link to the ' + COMPANY + ' app', [
    { big: 'Your ' + COMPANY + ' app is ready.' },
    { text: 'Open it on your phone, then add it to your Home Screen. After that it opens like any other app and can send alerts to your phone.' },
    { link: appUrl_(), label: 'Open the app' },
    { text: 'iPhone: open the link in Safari, tap Share, then Add to Home Screen.\nAndroid: open the link in Chrome, tap the three dots, then Add to Home screen.\nThen open it from the Home Screen and tap Turn on phone alerts.' },
    { text: 'Leads not called yet: ' + waiting + '.' },
    { text: 'Keep this link private. Anyone who has it can see customer names and phone numbers.' }
  ]);
  setProp_('LINK_SENT', wall_(new Date()));
}

// ---------------------------------------------------------------- web app

function doGet(e) {
  const p = (e && e.parameter) || {};
  const good = tokenOk_(p.k);
  if (p.api !== undefined) return json_(good ? api_(p.api) : { ok: false, error: 'bad link' });
  learnUrl_(good);
  const page = function (title, more) {
    return HtmlService.createHtmlOutput(
      '<body style="margin:0;background:#0a0a0c;color:#fff;font:600 20px/1.5 system-ui,sans-serif">' +
      '<div style="max-width:24rem;margin:20vh auto;padding:0 24px"><h1 style="font-size:28px;margin:0 0 8px">' + title + '</h1>' + more + '</div></body>')
      .setTitle(COMPANY).addMetaTag('viewport', 'width=device-width, initial-scale=1');
  };
  if (!good) return page('This link isn\'t valid', '<p style="margin:0;font-weight:400;color:#d5d8df">Use the link from your email.</p>');
  // The app itself lives on the website. This frame may only open links in a new tab.
  return page('The app has its own address', '<p style="margin:0 0 20px;font-weight:400;color:#d5d8df">Open it, then add it to your Home Screen.</p>' +
    '<a target="_blank" rel="noopener noreferrer" href="' + esc_(appUrl_(leadId_(p.lead))) + '" style="display:block;background:#f97316;color:#0a0a0c;font-weight:800;text-align:center;text-decoration:none;padding:18px;border-radius:10px">Open the app</a>');
}

// Everything that changes data comes in here, as JSON sent as plain text. Always
// answers with JSON, never an error page.
function doPost(e) {
  let out;
  try {
    out = answer_(String((e && e.postData && e.postData.contents) || ''));
  } catch (err) {
    if (!(err && err.friendly)) console.error(err && err.stack || err);
    out = { ok: false, error: err && err.friendly ? err.message : "That didn't work. Try again in a minute." };
  }
  return json_(out);
}

// The only functions the app may run by name.
function pageFunctions_() {
  return {
    getData: getData, addLead: addLead, sendAlerts: sendAlerts, updateLead: updateLead, setStatus: setStatus, callResult: callResult,
    addNote: addNote, remind: remind, bookVisit: bookVisit, cancelVisit: cancelVisit, report: report,
    stormEmails: stormEmails, sampleStormEmails: sampleStormEmails,
    pushKey: pushKey, pushSubscribe: pushSubscribe, pushTest: pushTest, pushLatest: pushLatest
  };
}

function answer_(body) {
  if (body.length > 20000) fail_('That request is too long.');
  let q = null;
  try { q = JSON.parse(body); } catch (err) { q = null; }
  if (!isObject_(q)) fail_('That request could not be read.');
  if (q.api === 'stop') return apiStop_(q); // the one request that needs no private link
  if (!tokenOk_(q.k)) return { ok: false, error: 'bad link' };
  if (q.api === 'call') {
    const allowed = pageFunctions_();
    if (typeof q.fn !== 'string' || !Object.prototype.hasOwnProperty.call(allowed, q.fn) || !Array.isArray(q.args)) fail_('Unknown request.');
    return allowed[q.fn].apply(null, [q.k].concat(q.args));
  }
  if (q.api === 'add') return apiAdd_(q);
  if (q.api === 'status') return apiStatus_(q);
  return fail_('Unknown request.');
}

// StormStrike adds a lead. The same `ref` never makes a second one.
function apiAdd_(q) {
  if (typeof q.ref !== 'string' || !/^[\w-]{8,60}$/.test(q.ref)) fail_('The ref must be 8 to 60 letters, numbers, dashes or underscores.');
  if (!isObject_(q.lead)) fail_('The lead is missing.');
  ['name', 'phone', 'address', 'problem', 'source'].forEach(function (f) {
    if (q.lead[f] !== undefined && q.lead[f] !== null && typeof q.lead[f] !== 'string') fail_('The lead\'s ' + f + ' must be text.');
  });
  const f = typed_(q.lead);
  if (digits_(f.phone).length < 10 && !f.address) fail_('A lead needs a 10-digit phone number or an address.');
  const key = 'ss:' + q.ref;
  const out = withLock_(function () {
    const old = readLeads_().filter(function (l) { return l.key === key; })[0];
    if (old) return { ok: true, id: old.id, status: old.status };
    const id = create_(f, { source: f.source || 'StormStrike', key: key });
    return { ok: true, id: id, status: 'New', added: true };
  });
  // The lead is safe by now. If an alert fails, the hourly check sends it.
  if (out.added) try { alertNewLeads_(); } catch (err) { console.error(err); }
  return { ok: true, id: out.id, status: out.status };
}

// StormStrike moves a lead along, exactly as a tap in the app would.
function apiStatus_(q) {
  if (typeof q.req !== 'string' || !q.req || q.req.length > 200) fail_('The req must be text.');
  if (typeof q.id !== 'string') fail_('The lead id must be text.');
  if (typeof q.status !== 'string' || q.status === 'Junk' || STATUSES.indexOf(q.status) < 0) fail_('The status must be New, Called, Visit booked, Quoted, Won or Lost.');
  const out = setStatus(q.k, 'api-' + hash_(q.req + '|' + q.id), q.id, q.status);
  return out.ok ? { ok: true, id: out.lead.id, status: out.lead.status } : out;
}

// The editor cannot be trusted to know the web app's real address, so the app
// notes it when it is opened. The first visit after setup emails the link.
function learnUrl_(good) {
  if (!prop_('TOKEN')) return;
  const mayLearn = good || !prop_('LINK_SENT');
  if (!mayLearn) return;
  const url = ScriptApp.getService().getUrl() || '';
  if (!/^https:\/\/script\.google\.com\/(?:.*\/)?s\/[\w-]+\/exec$/.test(url)) return;
  if (prop_('APP_URL') === url && prop_('LINK_SENT')) return;
  try {
    withLock_(function () {
      if (prop_('APP_URL') !== url) setProp_('APP_URL', url);
      if (!prop_('LINK_SENT')) emailLink_();
    });
  } catch (err) { console.error('Could not send the link: ' + err); }
}

// For StormStrike. Other code depends on this exact shape.
function api_(what) {
  if (what !== 'leads') return { ok: false, error: 'unknown request' };
  try {
    return {
      ok: true,
      leads: realLeads_().filter(function (l) { return l.status !== 'Won' && l.status !== 'Lost'; }).map(function (l) {
        return {
          id: l.id, name: l.name, phone: l.phone, address: l.address, problem: l.problem, source: l.source, status: l.status,
          created: l.created ? Utilities.formatDate(new Date(l.created), TZ, "yyyy-MM-dd'T'HH:mm:ssXXX") : ''
        };
      })
    };
  } catch (err) {
    console.error(err);
    return { ok: false, error: 'try again' };
  }
}

// Extra details must never stop the leads from loading.
function safely_(work) { try { return work(); } catch (err) { console.error(err && err.stack || err); return null; } }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- what the app calls

function getData(k) {
  return guarded_(k, function () {
    const form = book_().getSheetByName(FORM_TAB);
    // Safety net: if the form trigger missed a row, opening the app picks it up.
    if (form && String(form.getLastRow()) !== prop_('FORM_ROWS')) withLock_(function () { syncForm_(false); });
    const s = stormState_();
    const signups = book_().getSheetByName(SIGNUP_TAB);
    return {
      ok: true, now: Date.now(), leads: readLeads_().map(forPage_),
      signups: signups ? Math.max(0, signups.getLastRow() - 1) : 0,
      storm: { good: s.good, alerts: s.alerts, hit: s.hit }, plan: safely_(planForPage_)
    };
  });
}

// data: name, phone, address, problem, email, best, source, talked (true if already spoken to)
function addLead(k, req, data) {
  return guarded_(k, function () {
    const f = typed_(data);
    if (digits_(f.phone).length < 10) fail_('Check the phone number. It needs 10 digits.');
    return withLock_(function () {
      const before = seenReq_(req);
      if (before && findLead_(before)) return reply_(change_(before, edits_(f))); // a retry of a save that did go through
      const id = create_(f, { source: f.source || 'Added by hand', talked: !!data.talked });
      saveReq_(req, id);
      return reply_(findLead_(id));
    });
  });
}

// Adds one lead to the Sheet and returns its ID. Call it inside withLock_.
function create_(f, more) {
  const now = new Date(), id = newId_();
  append_(crmTab_(), [{
    id: id, created: now, name: f.name || 'No name yet', phone: f.phone, email: f.email, address: f.address, problem: f.problem, best: f.best,
    source: more.source, status: more.talked ? 'Called' : 'New', called: more.talked ? wall_(now) : '',
    notes: more.talked ? note_('', 'Added after talking to them') : '', alert: more.talked ? 'already talked' : '', key: more.key
  }]);
  return id;
}

// The page calls this right after a hand-added lead is saved, so saving stays quick.
function sendAlerts(k) {
  return guarded_(k, function () { alertNewLeads_(); return { ok: true }; });
}

function updateLead(k, req, id, data) {
  return guarded_(k, function () {
    const f = typed_(data);
    if (digits_(f.phone).length < 10 && (f.phone || !f.address)) fail_('Check the phone number. It needs 10 digits.');
    return write_(req, id, function (l) {
      const changes = edits_(f);
      if (data.amount !== undefined) changes.amount = money_(data.amount);
      if (l.visit && l.visit >= wall_(new Date())) {
        changes.eventId = saveVisitEvent_(Object.assign({}, l, changes), l.visit);
      }
      return changes;
    });
  });
}

// amount is optional: the job price, asked for when marking Quoted or Won.
function setStatus(k, req, id, status, amount) {
  return guarded_(k, function () {
    if (STATUSES.indexOf(status) < 0) fail_('Pick a status from the list.');
    const price = amount === undefined || amount === null ? undefined : money_(amount);
    return write_(req, id, function (l) {
      const changes = {};
      if (price !== undefined) changes.amount = price;
      if (l.status === status) return changes;
      changes.status = status;
      changes.notes = note_(l.notes, status === 'Junk' ? 'Marked not a real lead' : l.status === 'Junk' ? 'Brought back. Status: ' + status : 'Status: ' + status);
      if (status === 'Won' || status === 'Lost' || status === 'Junk') changes.followUp = '';
      if ((status === 'Lost' || status === 'Junk') && l.visit && l.visit >= wall_(new Date())) {
        dropVisitEvent_(l);
        changes.visit = ''; changes.eventId = '';
        changes.notes = note_(changes.notes, 'Visit cancelled');
      }
      return changes;
    });
  });
}

function callResult(k, req, id, result) {
  return guarded_(k, function () {
    if (['reached', 'no answer', 'texted', 'replied'].indexOf(result) < 0) fail_('Pick what happened.');
    return write_(req, id, function (l) {
      const today = ymd_(new Date());
      if (result === 'texted' || result === 'replied') {
        const out = { status: l.status === 'New' ? 'Called' : l.status, notes: note_(l.notes, result === 'texted' ? 'Texted them' : 'They texted back') };
        const quiet = !l.followUp || l.followUp.slice(0, 10) <= today;
        if (result === 'replied') { if (quiet) out.followUp = ''; } else if (quiet && !(l.visit && l.visit >= wall_(new Date()))) out.followUp = addDays_(today, 1) + ' 08:00'; // no reply by then? it comes back up
        return out;
      }
      const changes = { status: l.status === 'New' ? 'Called' : l.status };
      if (result === 'reached') {
        changes.notes = note_(l.notes, 'Called and reached them');
        if (l.followUp && l.followUp.slice(0, 10) <= today) changes.followUp = '';
      } else {
        changes.notes = note_(l.notes, 'Called, no answer');
        changes.followUp = addDays_(today, 1) + ' 08:00';
      }
      return changes;
    });
  });
}

function addNote(k, req, id, text) {
  return guarded_(k, function () {
    const t = clean_(text, 2000);
    if (!t) fail_('Type a note first.');
    return write_(req, id, function (l) { return { notes: note_(l.notes, t) }; });
  });
}

// when: 'later', 'tomorrow', '3days', a date like 2026-12-31, or '' to clear it
function remind(k, req, id, when) {
  return guarded_(k, function () {
    const now = new Date(), today = ymd_(now);
    let at = '';
    if (when === 'later') at = laterToday_(now);
    else if (when === 'tomorrow') at = addDays_(today, 1) + ' 08:00';
    else if (when === '3days') at = addDays_(today, 3) + ' 08:00';
    else if (when) {
      if (!realDate_(when)) fail_('Pick a date.');
      if (when < today) fail_('That date has already passed.');
      at = when + ' 08:00';
      if (at <= wall_(now)) at = laterToday_(now); // today, but 8 AM is gone
    }
    return write_(req, id, function () { return { followUp: at }; });
  });
}

// visit: date 2026-12-31, time 14:30, address
function bookVisit(k, req, id, visit) {
  return guarded_(k, function () {
    const v = visit || {};
    if (!realDate_(v.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time || '')) fail_('Pick a date and a time.');
    const at = v.date + ' ' + v.time;
    if (toDate_(at).getTime() <= Date.now()) fail_('That time has already passed.');
    const address = clean_(oneLine_(v.address), 300);
    let made = '';
    try { return write_(req, id, function (l) {
      const next = Object.assign({}, l, { address: address || l.address });
      const eventId = saveVisitEvent_(next, at);
      if (eventId !== l.eventId) made = eventId;
      const changes = {
        visit: at, eventId: eventId, address: next.address,
        notes: note_(l.notes, (l.visit ? 'Visit moved to ' : 'Visit booked for ') + nice_(at))
      };
      if (l.status !== 'Quoted' && l.status !== 'Won') changes.status = 'Visit booked';
      if (l.followUp && l.followUp.slice(0, 10) <= ymd_(new Date())) changes.followUp = '';
      return changes;
    }); } catch (err) {
      // The Sheet did not save, so do not leave a visit on the calendar that the app does not know about.
      if (made) try { CalendarApp.getDefaultCalendar().getEventById(made).deleteEvent(); } catch (e2) { console.error(e2); }
      throw err;
    }
  });
}

function cancelVisit(k, req, id) {
  return guarded_(k, function () {
    return write_(req, id, function (l) {
      if (!l.visit) return {};
      dropVisitEvent_(l);
      const changes = { visit: '', eventId: '', notes: note_(l.notes, 'Visit cancelled (was ' + nice_(l.visit) + ')') };
      if (l.status === 'Visit booked') changes.status = 'Called';
      return changes;
    });
  });
}

// ---------------------------------------------------------------- triggers

function onNewFormLead(e) {
  if (!mayRun_(e, 'onNewFormLead')) return;
  withLock_(function () { syncForm_(false); });
  alertNewLeads_();
}

function hourlyCheck(e) {
  if (!mayRun_(e, 'hourlyCheck')) return;
  // Each step stands alone, so one failing never stops the others.
  [function () { withLock_(function () { syncForm_(false); }); }, alertNewLeads_, followUpAlerts_, planStorms_, checkStorms_, stormEmails_].forEach(function (step) {
    try { step(); } catch (err) { console.error(err); }
  });
}

// One phone alert for each follow-up when its time comes: everything that came due
// since the last check. Emails cover the rest of the day.
function followUpAlerts_() {
  const now = wall_(new Date()), last = prop_('FOLLOW_UPS_SENT');
  if (last && last >= now) return; // also when the clocks go back
  setProp_('FOLLOW_UPS_SENT', now); // first, so a crash cannot repeat them
  if (!last) return;
  const due = realLeads_().filter(function (l) { return l.followUp > last && l.followUp <= now && l.status !== 'Won' && l.status !== 'Lost'; });
  if (due.length > 3) push_(due.length + ' people to call back', due.map(function (l) { return l.name; }).join(', '), '');
  else due.forEach(function (l) { push_('Call back ' + l.name, [l.phone, l.problem].filter(Boolean).join('. '), l.id); });
}

function morningEmail(e) {
  if (!mayRun_(e, 'morningEmail')) return;
  const now = new Date(), today = ymd_(now);
  if (prop_('SENT_AM') === today) return;
  const leads = realLeads_();
  const fresh = notCalled_(leads);
  const due = leads.filter(function (l) { return l.status !== 'New' && l.followUp && l.followUp.slice(0, 10) <= today; })
    .sort(function (a, b) { return a.followUp < b.followUp ? -1 : 1; });
  const visits = leads.filter(function (l) { return l.visit.slice(0, 10) === today; })
    .sort(function (a, b) { return a.visit < b.visit ? -1 : 1; });
  const asking = leads.filter(function (l) { return l.status === 'Called' && asks_(l) && due.indexOf(l) < 0 && (!l.followUp || l.followUp.slice(0, 10) > l.wants.slice(0, 10)); }).sort(function (a, b) { return a.wants < b.wants ? -1 : 1; });
  const calls = fresh.length + due.length + asking.length, busy = calls + visits.length > 0;
  const monday = Utilities.formatDate(now, TZ, 'EEE') === 'Mon';
  if (!busy && !monday) return;
  const week = monday ? numbers_(leads, addDays_(today, -7), addDays_(today, -1)) : null;
  mail_(busy ? 'Today: ' + [calls ? calls + ' to call' : '', visits.length ? count_(visits.length, 'visit') : ''].filter(Boolean).join(', ')
    : 'Last week: ' + count_(week.visits, 'visit') + ' booked, ' + count_(week.leads, 'new lead'),
    [{ big: busy ? 'Your day' : 'Nobody is waiting on a call' }]
      .concat(section_('Visits today', visits, function (l) { return time_(l.visit) + (l.address ? ', ' + l.address : ''); }))
      .concat(section_('Not called yet', fresh, function (l) { return [asks_(l), 'Waiting ' + ago_(l.created), l.problem].filter(Boolean).join('. '); }))
      .concat(section_('Asked for a visit, not booked yet', asking, function (l) { return asks_(l); }))
      .concat(section_('Follow up', due, function (l) { return 'Due ' + day_(l.followUp) + (l.problem ? '. ' + l.problem : ''); }))
      .concat(week ? weekInWords_(week) : [])
      .concat(appLink_()));
  setProp_('SENT_AM', today);
}

function eveningEmail(e) {
  if (!mayRun_(e, 'eveningEmail')) return;
  const now = new Date(), today = ymd_(now);
  if (prop_('SENT_PM') === today) return;
  const leads = realLeads_();
  const fresh = notCalled_(leads);
  const late = leads.filter(function (l) { return l.status !== 'New' && l.followUp && l.followUp < wall_(now); });
  const n = fresh.length + late.length;
  if (!n) return;
  mail_(n === 1 ? '1 person still needs a call' : n + ' people still need a call',
    [{ big: 'Still waiting on a call' }]
      .concat(section_('Not called yet', fresh, function (l) { return [asks_(l), 'Waiting ' + ago_(l.created), l.problem].filter(Boolean).join('. '); }))
      .concat(section_('Follow-up is overdue', late, function (l) { return 'Was due ' + day_(l.followUp) + (l.problem ? '. ' + l.problem : ''); }))
      .concat(appLink_()));
  setProp_('SENT_PM', today);
}

function notCalled_(leads) {
  // People asking for a visit come first, soonest day first; then whoever has waited longest.
  const rank = function (l) { return asks_(l) ? l.wants : '9'; };
  return leads.filter(function (l) { return l.status === 'New'; }).sort(function (a, b) { return rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : a.created - b.created; });
}

// ---------------------------------------------------------------- report

// period: 'week' (from Monday), 'month' or 'year', up to today
function report(k, period) {
  return guarded_(k, function () {
    const today = ymd_(new Date());
    const back = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;
    const from = { week: addDays_(today, -back), month: today.slice(0, 8) + '01', year: today.slice(0, 5) + '01-01' };
    if (typeof period !== 'string' || !Object.prototype.hasOwnProperty.call(from, period)) fail_('Pick week, month or year.');
    return Object.assign({ ok: true, period: period }, numbers_(realLeads_(), from[period], today));
  });
}

// The numbers for the days `from` to `to`, both included. The Report screen and the
// Monday email both use this. New leads count on the day they came in, wins on the
// day they were marked Won, and everything else on the day it was done.
function numbers_(leads, from, to) {
  const within = function (wall) { const d = (wall || '').slice(0, 10); return !!d && d >= from && d <= to; };
  const cameIn = function (l) { return !!l.created && within(ymd_(new Date(l.created))); };
  // Notes double as the history, so they say which day a visit was booked or a quote given.
  const did = function (l, what) { return notes_(l.notes).some(function (n) { return within(n.at) && what.test(n.text); }); };
  const booked = /^Visit booked for |^(Brought back\. )?Status: Visit booked$/;
  const won = leads.filter(function (l) { return l.status === 'Won' && within(l.closed); });
  const waits = leads.filter(function (l) { return l.created && within(l.called) && NOT_TIMED.indexOf(l.alert) < 0; })
    .map(function (l) { return Math.max(1, Math.round((toDate_(l.called).getTime() - l.created) / 60000)); }).sort(function (a, b) { return a - b; });
  const half = Math.floor(waits.length / 2), sources = {};
  leads.forEach(function (l) {
    const wins = won.indexOf(l) >= 0, isNew = cameIn(l);
    if (!wins && !isNew) return;
    const m = l.source.match(/^(.*?) \(([^()]+)\)$/); // "Roof Leak Page (google / roof-leak)"
    const name = oneLine_(m ? m[1] : l.source) || 'Not known', ad = m ? oneLine_(m[2]) : '', id = (name + '|' + ad).toLowerCase();
    const s = sources[id] = sources[id] || { name: name, ad: ad, leads: 0, won: 0 };
    if (isNew) s.leads++;
    if (wins) s.won++;
  });
  const list = Object.keys(sources).map(function (id) { return sources[id]; }).sort(function (a, b) { return b.leads - a.leads || b.won - a.won || (a.name < b.name ? -1 : 1); });
  const rest = list.splice(20);
  if (rest.length) list.push(rest.reduce(function (t, s) { t.leads += s.leads; t.won += s.won; return t; }, { name: 'Everywhere else', ad: '', leads: 0, won: 0 }));
  return {
    from: from, to: to,
    leads: leads.filter(cameIn).length,
    gotVisit: leads.filter(function (l) { return cameIn(l) && notes_(l.notes).some(function (n) { return booked.test(n.text); }); }).length, // of those new leads, ever booked
    called: leads.filter(function (l) { return within(l.called); }).length,
    visits: leads.filter(function (l) { return did(l, booked); }).length,
    quotes: leads.filter(function (l) { return did(l, /^(Brought back\. )?Status: Quoted$/); }).length,
    won: won.length,
    money: Math.round(won.reduce(function (sum, l) { return sum + (l.amount || 0); }, 0) * 100) / 100,
    noPrice: won.filter(function (l) { return l.amount === ''; }).length,
    undated: leads.filter(function (l) { return l.status === 'Won' && !l.closed; }).length, // marked Won before the app kept the date
    firstCall: waits.length ? (waits.length % 2 ? waits[half] : Math.round((waits[half - 1] + waits[half]) / 2)) : null, // minutes
    sources: list
  };
}

function weekInWords_(w) {
  const lines = ['Visits booked: ' + w.visits, 'New leads: ' + w.leads + (w.leads ? ' (' + w.gotVisit + ' got a visit)' : ''), 'Called for the first time: ' + w.called, 'Quotes given: ' + w.quotes,
    'Jobs won: ' + w.won + (w.won ? ', ' + dollars_(w.money) + (w.noPrice ? ' (' + w.noPrice + ' with no price yet)' : '') : '')];
  if (w.firstCall !== null) lines.push('Typical wait for a first call: ' + span_(w.firstCall));
  const from = w.sources.filter(function (s) { return s.leads; }).slice(0, 5).map(function (s) { return s.name + (s.ad ? ' (' + s.ad + ')' : '') + ': ' + s.leads; });
  return [{ text: 'LAST WEEK, ' + day_(w.from) + ' TO ' + day_(w.to) }, { text: lines.join('\n') }]
    .concat(from.length ? [{ text: 'Where new leads came from\n' + from.join('\n') }] : []);
}

// ---------------------------------------------------------------- copying in the form

// Copies any form rows not copied before. Call it inside withLock_.
// `first` is the import at setup: no alerts for old leads, and test rows are skipped.
function syncForm_(first) {
  const out = { leads: 0, signups: 0, again: 0, skipped: [] };
  const form = book_().getSheetByName(FORM_TAB);
  if (!form) { if (first) throw new Error('No tab called "' + FORM_TAB + '" in this Sheet.'); return out; }
  const rows = form.getDataRange().getValues();
  const head = rows.shift().map(function (h) { return String(h).trim().toLowerCase(); });
  const at = function (name) { return head.indexOf(name); };
  const col = {
    time: at('timestamp'), name: at('name'), email: at('email'), phone: at('phone number'), address: at('address'),
    email2: at('email address'), service: head.findIndex(function (h) { return h.indexOf('service') >= 0; })
  };
  const crm = book_().getSheetByName(CRM_TAB), keysTab = book_().getSheetByName(KEYS_TAB), signupTab = book_().getSheetByName(SIGNUP_TAB);
  if (!crm || !keysTab || !signupTab) throw new Error('A CRM tab is missing. Run setup again.');
  const known = {};
  keysTab.getDataRange().getValues().forEach(function (r) { known[text_(r[0])] = true; });
  readLeads_().forEach(function (l) { if (l.key) known[l.key] = true; });

  const open = first ? [] : readLeads_().filter(function (l) { return ['Won', 'Lost', 'Junk'].indexOf(l.status) < 0 && tel_(l.phone); });
  const leads = [], signups = [], keys = [];
  rows.forEach(function (r) {
    const get = function (i) { return i < 0 || r[i] === null || r[i] === undefined ? '' : r[i]; };
    const given = function (i) { const v = clean_(get(i), 2000); return /^none given$/i.test(v) ? '' : v; };
    const name = clean_(oneLine_(get(col.name)), 120), raw = String(get(col.address));
    const email = given(col.email) || given(col.email2), phone = given(col.phone);
    if (!name && !email && !phone && !raw.trim()) return;
    const when = isDate_(get(col.time)) ? get(col.time) : null;
    const key = hash_([when ? when.getTime() : String(get(col.time)), phone, email].join('|'));
    if (known[key]) return;
    known[key] = true;
    keys.push([safe_(key)]);
    const a = parseAddress_(raw);
    if (/^storm alert signup/i.test(name) && !phone) {
      signups.push([when || new Date(), safe_(email), safe_(clean_(a.rest, 40))]);
      out.signups++;
      return;
    }
    if (first && /^test/i.test(name)) { out.skipped.push(name); return; }
    // The same person again: keep one lead, add what is new, and ring the phone.
    const tel = tel_(phone_(phone)), same = function (l) { return tel && tel_(l.phone) === tel; };
    const waiting = !first && leads.filter(same)[0], old = !first && !waiting && open.filter(same)[0];
    if (waiting) { Object.assign(waiting, again_(waiting, a, when)); return; }
    if (old) { Object.assign(old, change_(old.id, again_(old, a, when))); out.again++; return; }
    leads.push({
      id: newId_(), created: when || new Date(), name: name || 'No name', phone: phone_(phone), email: clean_(email, 200),
      address: clean_(oneLine_(a.town), 300), problem: clean_(a.problem || given(col.service), 3000), best: clean_(a.best, 80),
      source: clean_(oneLine_(a.source || 'Google Form'), 160), status: 'New', followUp: '', visit: '', notes: '', eventId: '', amount: '', called: '', closed: '', wants: a.wants,
      alert: first ? 'imported' : '', key: key
    });
    out.leads++;
  });
  if (leads.length) append_(crm, leads);
  if (signups.length) appendRows_(signupTab, signups);
  if (keys.length) appendRows_(keysTab, keys);
  setProp_('FORM_ROWS', String(rows.length + 1));
  return out;
}

// Splits the one string the website sends (built in leads.js and landing.js):
//   ad pages:  "Media 19063. Water is coming in now. Call them: Morning, 8 to 12. From: Roof Leak Page (google / roof-leak)"
//   or:        "12 Oak St, Media. Water is coming in now. Wants a visit: Tue, Jan 5, 2027, 10 AM to 12 PM. From: ..."
//   home page: "whatever they typed. From: Website"
//   signups:   "19073. From: Storm Alert Signup"
// Someone filling in the Google Form itself just types an address.
function parseAddress_(raw) {
  const s = String(raw || '').replace(/\r\n?/g, '\n').trim();
  const m = s.match(/^([\s\S]*?)(?:^|\. )From: ((?:(?!\. From: )[\s\S])*)$/);
  if (!m) return { town: s, problem: '', best: '', wants: '', source: '', rest: s };
  const rest = m[1].trim(), source = m[2].trim();
  const b = /^Website\b/.test(source) ? null : rest.match(/^([\s\S]*)\. (Call them|Wants a visit): ?([^\n]*)$/);
  if (!b) return { town: '', problem: rest, best: '', wants: '', source: source, rest: rest };
  // The problem comes from a fixed list with no ". " in it, so towns like "St. Davids" survive.
  const cut = b[1].lastIndexOf('. ');
  const visit = b[2] === 'Wants a visit', wants = visit ? wants_(b[3]) : '';
  return {
    town: cut < 0 ? '' : b[1].slice(0, cut).trim(),
    problem: (cut < 0 ? b[1] : b[1].slice(cut + 2).trim()) + (visit && !wants ? ('. Wants a visit: ' + b[3]).trim() : ''), // a date that makes no sense is kept as words
    best: visit ? '' : b[3].trim(), wants: wants, source: source, rest: rest
  };
}

// "Tue, Jan 5, 2027, 10 AM to 12 PM" -> "2027-01-05 10:00", or '' if it is not one of our times.
function wants_(text) {
  const m = String(text).trim().match(/^(?:[A-Z][a-z]{2}, )?([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}) (AM|PM) to (\d{1,2}) (AM|PM)$/);
  if (!m) return '';
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(m[1]) + 1;
  const two = function (n) { return ('0' + n).slice(-2); }, hour = function (h, half) { return Number(h) % 12 + (half === 'PM' ? 12 : 0); };
  const day = m[3] + '-' + two(month) + '-' + two(m[2]), start = hour(m[4], m[5]);
  if (!month || !realDate_(day) || WINDOWS.indexOf(start) < 0 || hour(m[6], m[7]) !== start + 2) return '';
  return day + ' ' + two(start) + ':00';
}

// "Wants a visit Tue, Jan 5, 10 AM to 12 PM" while it is still ahead and not booked, else ''.
function asks_(l) {
  if (!l.wants || l.wants <= wall_(new Date()) || l.visit || (l.status !== 'New' && l.status !== 'Called')) return '';
  const start = toDate_(l.wants), hour = function (d) { return Utilities.formatDate(d, TZ, 'h a'); };
  return 'Wants a visit ' + day_(l.wants) + ', ' + hour(start) + ' to ' + hour(new Date(start.getTime() + 2 * 3600000));
}

// What changes on a lead when the same phone number fills out the form again.
function again_(l, a, when) {
  const now = wall_(new Date()), wants = a.wants && a.wants > now ? a.wants : '', ahead = l.visit && l.visit >= now;
  const twice = when && Math.abs(when.getTime() - l.created) < 10 * 60000 && a.problem === l.problem && a.wants === l.wants; // a double tap
  if (twice) return {};
  const asked = wants ? 'Asks for ' + nice_(wants) : '';
  const out = { notes: note_(l.notes, ['Filled out the form again', clean_(a.problem, 500), asked, a.town && l.address && a.town !== l.address && 'Address: ' + clean_(oneLine_(a.town), 300)].filter(Boolean).join('. ')) };
  if (!l.address && a.town) out.address = clean_(oneLine_(a.town), 300);
  if (wants && !ahead) out.wants = wants;
  if (l.status !== 'New') out.followUp = now; // on today's list, whatever stage they are at
  // Ring again at most once an hour for one person, unless they now ask for a visit time.
  // Whatever they add in between still lands on the lead.
  const rang = Math.max(l.created, (l.notes.match(/\[[\d: -]+\] Filled out the form again/g) || []).reduce(function (t, n) { return Math.max(t, toDate_(n.slice(1, 17)).getTime()); }, 0));
  if (l.alert && (Date.now() - rang >= 60 * 60000 || (out.wants && out.wants !== l.wants))) out.alert = 'again';
  return out;
}

// ---------------------------------------------------------------- alerts

// Emails and pops up every new lead that has not been announced. The Alert
// column remembers what went out, so a failed email is retried within the hour.
function alertNewLeads_() {
  const now = Date.now();
  const todo = withLock_(function () {
    return readLeads_().filter(function (l) {
      if (ALERT_DONE.indexOf(l.alert) >= 0) return false;
      const claim = l.alert.match(/^sending (\d+) ?(.*)$/);
      if (claim && now - Number(claim[1]) < 10 * 60000) return false; // another run has it
      l.done = claim ? claim[2] : l.alert;
      if (l.status !== 'New' && !/\bagain\b/.test(l.done)) { change_(l.id, { alert: 'skipped' }); return false; }
      change_(l.id, { alert: 'sending ' + now + ' ' + l.done });
      return true;
    });
  });
  if (!todo.length) return;

  // A pile-up goes out as one message, so it cannot use up the day's email limit.
  const groups = todo.length > 3 ? [todo] : todo.map(function (l) { return [l]; });
  groups.forEach(function (g) {
    const l = g[0], one = g.length === 1;
    const back = one && /\bagain\b/.test(l.done);
    const title = one ? (back ? 'Back again: ' : 'New lead: ') + [l.name, l.phone || 'no phone'].join(' ') : g.length + ' new leads to call';
    const done = notify_(l.done, title, one ? [
      { big: l.name },
      back && { text: 'They filled out the form again. Call them now.' },
      asks_(l) && { text: asks_(l) + '. Call to confirm it.' },
      l.phone ? { link: 'tel:' + tel_(l.phone), label: 'Call ' + l.phone } : { text: 'No phone number given.' },
      { text: details_(l) }
    ].filter(Boolean).concat(appLink_(l.id)) : section_('New leads', g, function (x) { return [asks_(x), x.problem].filter(Boolean).join('. '); }).concat(appLink_()),
      one ? (back ? 'Call back: ' : 'Call new lead: ') + [l.name, l.phone].filter(Boolean).join(' ') : title,
      one ? [asks_(l), l.phone && 'Phone: ' + l.phone, details_(l)].filter(Boolean).join('\n')
        : g.map(function (x) { return [x.name, x.phone].filter(Boolean).join(' '); }).join('\n'),
      one ? [asks_(l), l.problem, l.phone, l.best].filter(Boolean).join('. ') : g.map(function (x) { return x.name; }).join(', '), one ? l.id : '');
    withLock_(function () { g.forEach(function (x) { change_(x.id, { alert: done }); }); });
  });
}

function details_(l) {
  return [l.problem && 'Problem: ' + l.problem, l.best && 'Best time to call: ' + l.best, l.address && 'Address: ' + l.address,
    l.email && 'Email: ' + l.email, l.source && 'From: ' + l.source].filter(Boolean).join('\n');
}

// Sends the email, the calendar popup and the phone alert, each on its own so one
// failing never stops another. `done` lists what already went out, like "email push";
// returns the new list, or 'sent' once the email and popup are both out. The phone
// alert is tried only once.
function notify_(done, subject, blocks, popupTitle, popupText, pushText, leadId) {
  const out = done ? done.split(' ') : [];
  const step = function (name, work) {
    if (out.indexOf(name) >= 0) return;
    try { work(); out.push(name); } catch (err) { console.error(name + ' failed: ' + err); }
  };
  step('email', function () { mail_(subject, blocks); });
  step('popup', function () { popup_(popupTitle, popupText); });
  if (out.indexOf('push') < 0) {
    out.push('push');
    try { push_(subject, pushText, leadId || ''); } catch (err) { console.error('push failed: ' + err); }
  }
  return out.indexOf('email') >= 0 && out.indexOf('popup') >= 0 ? 'sent' : out.join(' ');
}

// Calendar will not remind less than 5 minutes ahead, so an event 7 minutes
// from now rings about 2 minutes from now.
function popup_(title, text) {
  const start = new Date(Date.now() + 7 * 60000);
  const ev = CalendarApp.getDefaultCalendar().createEvent(oneLine_(title).slice(0, 200), start, new Date(start.getTime() + 5 * 60000),
    { description: esc_(text + '\n' + COMPANY) });
  ev.removeAllReminders();
  ev.addPopupReminder(5);
}

// Alerts and reports go only to these people. The one other place email is sent is
// sendTo_, to people who signed up for storm emails.
function recipients_() {
  const me = Session.getEffectiveUser().getEmail();
  return me.toLowerCase() === COMPANY_EMAIL ? [COMPANY_EMAIL] : [me, COMPANY_EMAIL];
}

// blocks: {big}, {text}, {link, label}
function mail_(subject, blocks) {
  const plain = blocks.map(function (b) { return b.big || b.text || b.label + ': ' + b.link.replace(/^tel:/, ''); }).join('\n\n');
  const html = blocks.map(function (b) {
    if (b.big) return '<p style="font-size:22px;font-weight:bold;margin:0 0 12px">' + esc_(b.big) + '</p>';
    if (b.text) return '<p style="font-size:16px;line-height:1.5;margin:0 0 14px">' + esc_(b.text).replace(/\n/g, '<br>') + '</p>';
    return b.small
      ? '<p style="font-size:18px;margin:0 0 14px"><a style="color:#b04a00;font-weight:bold" href="' + esc_(b.link) + '">' + esc_(b.label) + '</a></p>'
      : '<p style="margin:0 0 16px"><a href="' + esc_(b.link) + '" style="display:inline-block;background:#f97316;color:#0a0a0c;font-size:18px;font-weight:bold;text-decoration:none;padding:14px 22px;border-radius:8px">' + esc_(b.label) + '</a></p>';
  }).join('');
  MailApp.sendEmail({
    to: recipients_().join(','), subject: oneLine_(subject).slice(0, 180), body: plain,
    htmlBody: '<div style="font-family:Arial,sans-serif;color:#111;max-width:560px">' + html + '</div>', name: COMPANY
  });
}

function section_(title, leads, line) {
  if (!leads.length) return [];
  const out = [{ text: title.toUpperCase() }];
  leads.slice(0, 15).forEach(function (l) {
    const more = line(l);
    out.push({ text: l.name + (more ? '\n' + short_(more) : '') });
    if (l.phone) out.push({ link: 'tel:' + tel_(l.phone), label: 'Call ' + l.phone, small: true });
  });
  if (leads.length > 15) out.push({ text: 'And ' + (leads.length - 15) + ' more in the app.' });
  return out;
}

// The private link. The part after # stays on the phone; it is never sent to the website.
function appUrl_(leadId) {
  const id = ((prop_('APP_URL') || '').match(/\/s\/([\w-]+)\/exec$/) || [])[1];
  return APP + '#d=' + id + '&k=' + prop_('TOKEN') + (leadId ? '&lead=' + leadId : '');
}

function appLink_(leadId) {
  return prop_('APP_URL') ? [{ link: appUrl_(leadId), label: leadId ? 'Open this lead in the app' : 'Open the app' }] : [];
}

// ---------------------------------------------------------------- phone notifications

// Web Push. Each phone that taps "Turn on phone alerts" gives an address at Apple,
// Google, Mozilla or Microsoft. We knock on it with no customer details; the phone
// then asks this script what is new, using its private link.
const PUSH_HOSTS = /^https:\/\/(?:[\w-]+\.)*(?:push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\/[^\s"<>]{1,1500}$/;
const SITE = 'https://www.tigerroofingmasonry.co';

function pushKey(k) {
  return guarded_(k, function () { return { ok: true, key: pushKeys_().pub }; });
}

function pushSubscribe(k, sub, label) {
  return guarded_(k, function () {
    const endpoint = String((sub || {}).endpoint || '');
    if (!PUSH_HOSTS.test(endpoint)) fail_("This browser's alerts don't work with the app. Try Safari or Chrome.");
    return withLock_(function () {
      const id = 'PHONE_' + hash_(endpoint), phones = phones_();
      if (!prop_(id) && phones.length >= 10) { // make room by dropping the one not opened for longest
        phones.sort(function (a, b) { return a.at - b.at; });
        PropertiesService.getScriptProperties().deleteProperty(phones[0].id);
      }
      setProp_(id, JSON.stringify({ endpoint: endpoint, label: clean_(oneLine_(label), 40), at: Date.now() }));
      return { ok: true };
    });
  });
}

function pushTest(k) {
  return guarded_(k, function () {
    if (!phones_().length) fail_('No phone has alerts turned on yet.');
    const sent = push_('Test alert', 'Phone alerts are working.', '');
    if (!sent) fail_("The alert didn't go out. Turn alerts off and on again on this phone.");
    return { ok: true, phones: sent };
  });
}

function pushLatest(k) {
  return guarded_(k, function () { return { ok: true, items: pushItems_() }; });
}

function pushItems_() { try { return JSON.parse(prop_('PUSH_LAST') || '[]'); } catch (err) { return []; } }

function phones_() {
  const all = PropertiesService.getScriptProperties().getProperties();
  return Object.keys(all).filter(function (id) { return id.indexOf('PHONE_') === 0; }).map(function (id) {
    try { return Object.assign(JSON.parse(all[id]), { id: id }); } catch (err) { return null; }
  }).filter(Boolean);
}

// Sends one alert to every phone. Returns how many took it. Never throws.
function push_(title, body, leadId) {
  try {
    const phones = phones_();
    if (!phones.length) return 0;
    withLock_(function () {
      const items = pushItems_(), last = items.length ? items[items.length - 1].at : 0;
      items.push({ title: oneLine_(title).slice(0, 120), body: short_(body), lead: leadId || '', at: Math.max(Date.now(), last + 1) });
      setProp_('PUSH_LAST', JSON.stringify(items.slice(-5)));
    });
    const keys = pushKeys_(), passes = {};
    const answers = UrlFetchApp.fetchAll(phones.map(function (p) {
      const host = p.endpoint.match(/^https:\/\/[^\/]+/)[0];
      passes[host] = passes[host] || pushPass_(host, keys);
      return { url: p.endpoint, method: 'post', muteHttpExceptions: true, headers: { TTL: '86400', Urgency: 'high', Authorization: 'vapid t=' + passes[host] + ', k=' + keys.pub } };
    }));
    let sent = 0;
    answers.forEach(function (res, i) {
      const code = res.getResponseCode();
      if (code >= 200 && code < 300) sent++;
      else if (code === 404 || code === 410) PropertiesService.getScriptProperties().deleteProperty(phones[i].id); // alerts were turned off there
      else console.error('Phone alert to ' + phones[i].label + ' answered ' + code + ': ' + short_(res.getContentText()));
    });
    return sent;
  } catch (err) {
    console.error('Phone alert failed: ' + err);
    return 0;
  }
}

// A signed pass (VAPID) that proves the alert comes from this app. Good for 12 hours.
function pushPass_(host, keys) {
  const part = function (o) { return b64_(Utilities.newBlob(JSON.stringify(o)).getBytes()); };
  const text = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: host, exp: Math.floor(Date.now() / 1000) + 43200, sub: SITE });
  return text + '.' + b64_(p256Sign_(text, keys.priv));
}

function pushKeys_() {
  const have = prop_('PUSH_KEYS');
  if (have) return JSON.parse(have);
  return withLock_(function () {
    if (prop_('PUSH_KEYS')) return JSON.parse(prop_('PUSH_KEYS'));
    const c = p256_(), d = c.mod(BigInt('0x' + random_() + random_()), c.n - c.one) + c.one;
    const p = c.times(d, c.g);
    const keys = { priv: hex64_(d), pub: b64_(fromHex_('04' + hex64_(p[0]) + hex64_(p[1]))) };
    setProp_('PUSH_KEYS', JSON.stringify(keys));
    return keys;
  });
}

// Apps Script cannot sign with this kind of key (P-256), so the math is here.
function p256_() {
  const B = function (h) { return BigInt('0x' + h); }, zero = BigInt(0), one = BigInt(1), two = BigInt(2), three = BigInt(3), four = BigInt(4), eight = BigInt(8);
  const p = B('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
  const n = B('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  const g = [B('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
  const mod = function (a, m) { const r = a % m; return r < zero ? r + m : r; };
  const inverse = function (a, m) {
    let r0 = m, r1 = mod(a, m), t0 = zero, t1 = one;
    while (r1 > zero) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [t0, t1] = [t1, t0 - q * t1]; }
    return mod(t0, m);
  };
  // Points are [X, Y, Z] with x = X/Z^2 and y = Y/Z^3, which avoids a slow division each step.
  const twice = function (P) {
    if (!P) return null;
    const X = P[0], Y = P[1], Z = P[2], zz = mod(Z * Z, p), yy = mod(Y * Y, p), s = mod(four * X * yy, p);
    const m = mod(three * (X - zz) * (X + zz), p), x = mod(m * m - two * s, p);
    return [x, mod(m * (s - x) - eight * yy * yy, p), mod(two * Y * Z, p)];
  };
  const plus = function (P, Q) { // Q is a plain [x, y]
    if (!P) return [Q[0], Q[1], one];
    const X = P[0], Y = P[1], Z = P[2], zz = mod(Z * Z, p), h = mod(Q[0] * zz - X, p), r = mod(Q[1] * zz * Z - Y, p);
    if (h === zero) return r === zero ? twice(P) : null;
    const hh = mod(h * h, p), hhh = mod(h * hh, p), v = mod(X * hh, p), x = mod(r * r - hhh - two * v, p);
    return [x, mod(r * (v - x) - Y * hhh, p), mod(Z * h, p)];
  };
  const times = function (k, Q) {
    let P = null;
    k.toString(2).split('').forEach(function (bit) { P = twice(P); if (bit === '1') P = plus(P, Q); });
    const zi = inverse(P[2], p), z2 = mod(zi * zi, p);
    return [mod(P[0] * z2, p), mod(P[1] * z2 * zi, p)];
  };
  return { p: p, n: n, g: g, one: one, zero: zero, mod: mod, inverse: inverse, times: times };
}

function p256Sign_(text, privHex) {
  const c = p256_(), d = BigInt('0x' + privHex);
  const z = BigInt('0x' + sha_(text));
  for (;;) {
    // A fresh secret number every time. Mixing in the key keeps it secret even if the random part were weak.
    const k = c.mod(BigInt('0x' + sha_(privHex + random_() + text) + sha_(random_() + privHex)), c.n - c.one) + c.one;
    const r = c.mod(c.times(k, c.g)[0], c.n);
    const s = c.mod(c.inverse(k, c.n) * (z + r * d), c.n);
    if (r !== c.zero && s !== c.zero) return fromHex_(hex64_(r) + hex64_(s));
  }
}

function sha_(s) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function random_() { return sha_([1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join('')); }
function hex_(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function hex64_(n) { return ('0'.repeat(64) + n.toString(16)).slice(-64); }
function fromHex_(h) { return h.match(/../g).map(function (x) { const v = parseInt(x, 16); return v > 127 ? v - 256 : v; }); }
function b64_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }

// ---------------------------------------------------------------- visits on the calendar

// Makes or moves the visit's calendar event and returns its ID.
function saveVisitEvent_(l, at) {
  const cal = CalendarApp.getDefaultCalendar();
  const start = toDate_(at), end = new Date(start.getTime() + 60 * 60000);
  const title = oneLine_('Roof visit: ' + l.name).slice(0, 160) + ' (' + COMPANY + ')';
  const text = esc_([l.phone && 'Phone: ' + l.phone, l.address && 'Address: ' + l.address, l.problem && 'Problem: ' + l.problem].filter(Boolean).join('\n'));
  const listed = function (id) { return cal.getEvents(start, end).some(function (ev) { return ev.getId() === id; }); };
  try {
    // A visit that already happened stays on the calendar; this is a new one.
    if (l.eventId && l.visit >= wall_(new Date())) {
      const old = cal.getEventById(l.eventId);
      if (old) {
        old.setTime(start, end);
        old.setTitle(title);
        old.setLocation(l.address);
        old.setDescription(text);
        // An event someone deleted by hand can still be "found", so make sure it shows.
        if (listed(l.eventId)) return l.eventId;
        try { old.deleteEvent(); } catch (err) { console.warn('Old event was already gone'); }
      }
    }
  } catch (err) {
    console.error('Could not move the old event: ' + err);
    if (l.eventId) try { const old = cal.getEventById(l.eventId); if (old) old.deleteEvent(); } catch (e2) { console.error(e2); }
  }
  try {
    const owner = Session.getEffectiveUser().getEmail().toLowerCase();
    const options = { location: l.address, description: text };
    if (owner !== COMPANY_EMAIL) { options.guests = COMPANY_EMAIL; options.sendInvites = true; }
    const ev = cal.createEvent(title, start, end, options);
    ev.removeAllReminders();
    ev.addPopupReminder(60);
    ev.addPopupReminder(15);
    return ev.getId();
  } catch (err) {
    console.error(err);
    return fail_("Couldn't reach the calendar, so nothing was saved. Try again.");
  }
}

function dropVisitEvent_(l) {
  if (!l.eventId || l.visit < wall_(new Date())) return;
  try {
    const cal = CalendarApp.getDefaultCalendar();
    const ev = cal.getEventById(l.eventId);
    if (!ev) return;
    const start = toDate_(l.visit);
    const listed = cal.getEvents(start, new Date(start.getTime() + 60 * 60000)).some(function (x) { return x.getId() === l.eventId; });
    try { ev.deleteEvent(); } catch (err) { if (listed) throw err; } // already deleted by hand
  } catch (err) {
    console.error(err);
    fail_("Couldn't reach the calendar, so the visit was not cancelled. Try again.");
  }
}

// ---------------------------------------------------------------- storms

// Same places and rules as storm-alerts/storm_check.py, without the gust grid
// and the severe outlook. If a rule changes there, change it here.
const PLACES = { Delaware: [39.92, -75.39], Montgomery: [40.12, -75.34], Chester: [39.96, -75.61], Bucks: [40.31, -75.13], Philadelphia: [39.95, -75.16] };
const HAIL_IN = 1.0;
const DAMAGE_REPORTS = 5;
const STORM_ALERTS = ['High Wind Watch', 'High Wind Warning', 'Severe Thunderstorm Watch', 'Severe Thunderstorm Warning',
  'Tornado Watch', 'Tornado Warning', 'Hurricane Watch', 'Hurricane Warning', 'Tropical Storm Watch', 'Tropical Storm Warning', 'Ice Storm Warning'];

function stormState_() {
  let s = {};
  try { s = JSON.parse(prop_('STORM') || '{}'); } catch (err) { console.error(err); }
  return { good: s.good || 0, errors: s.errors || [], alerts: s.alerts || [], hit: s.hit || null, seen: s.seen || {} };
}

function checkStorms_() {
  const s = stormState_(), now = new Date(), today = ymd_(now), errors = [];

  let alerts = null;
  try { alerts = fetchAlerts_(errors); } catch (err) { errors.push('weather alerts (' + short_(String(err)) + ')'); }
  // If the source is down, keep showing the last known alerts until they run out.
  if (alerts) s.alerts = alerts.map(function (a) { return { event: a.event, counties: a.counties, from: a.from, to: a.to }; });
  s.alerts = s.alerts.filter(function (a) { return a.to > now.getTime(); });

  // One message per storm: not again for an alert already sent (its official
  // event number), nor for other alerts on a day already covered.
  const cover = function (a) {
    s.seen[a.key] = now.getTime();
    for (let d = ymd_(new Date(a.from)), i = 0; d <= ymd_(new Date(a.to)) && i < 8; d = addDays_(d, 1), i++) s.seen['day ' + d] = now.getTime();
  };
  const fresh = (alerts || []).filter(function (a) {
    if (s.seen[a.key]) return false;
    if (!s.seen['day ' + ymd_(new Date(Math.max(a.from, now.getTime())))]) return true;
    cover(a); // part of a storm already sent, even if it runs past midnight
    return false;
  });
  if (fresh.length) {
    const counties = counties_(fresh.reduce(function (all, a) { return all.concat(a.counties); }, []));
    const names = unique_(fresh.map(function (a) { return a.event; }));
    const what = fresh.map(function (a) {
      return a.event + ': ' + counties_(a.counties) + '. ' + nice_(wall_(new Date(a.from))) + ' to ' + nice_(wall_(new Date(a.to))) + '.';
    }).join('\n');
    if (announce_(s, 'alert ' + fresh[0].key, 'Storm alert: ' + names.join(', ') + ', ' + counties, what +
      '\nNo damage reported by town yet. You get one more email if hail or wind damage is reported.')) {
      fresh.forEach(cover);
      setProp_('STORM', JSON.stringify(s));
    }
  }

  try {
    const days = fetchReports_(addDays_(today, -2), today);
    Object.keys(days).sort().filter(function (d) { return qualifies_(days[d]); }).forEach(function (d) {
      const h = hit_(d, days[d]);
      s.hit = { day: d, text: h.short };
      const plan = planState_(), big = days[d].filter(function (x) { return x.what === 'hail' && x.size >= HAIL_IN; });
      const use = big.length ? big : days[d].filter(function (x) { return x.what !== 'hail'; });
      // Where it hit, for the storm emails and the list of people to text.
      plan.hit = { day: d, hail: Math.max.apply(null, big.map(function (x) { return x.size; }).concat(0)), points: use.slice(0, 80).map(function (x) { return x.at; }) };
      setProp_('PLAN', JSON.stringify(plan));
      if (!s.seen['hit ' + d] && announce_(s, 'hit ' + d, h.subject, h.text)) {
        s.seen['hit ' + d] = now.getTime();
        setProp_('STORM', JSON.stringify(s)); // saved at once, so a crash cannot send it twice
      }
    });
  } catch (err) { errors.push('damage reports (' + short_(String(err)) + ')'); }
  if (s.hit && s.hit.day < addDays_(today, -3)) s.hit = null;

  Object.keys(s.seen).forEach(function (key) { if (now.getTime() - (parseInt(s.seen[key], 10) || now.getTime()) > 12 * 86400000) delete s.seen[key]; });
  s.errors = errors;
  if (!errors.length) s.good = now.getTime();
  else console.warn('Storm check could not reach: ' + errors.join('; '));
  setProp_('STORM', JSON.stringify(s));
}

// Returns true once both the email and the popup are out. A part that failed is
// remembered and only that part is tried again next hour.
function announce_(s, key, subject, what) {
  const part = 'part ' + key;
  const before = String(s.seen[part] || '').replace(/^\d+ ?/, '');
  const done = notify_(before, subject, [
    { big: subject }, { text: what }, { text: 'Turn on the storm ad campaign.' }, { link: STORM_MAP, label: 'Open StormStrike' }
  ].concat(appLink_()), subject, what + '\nTurn on the storm ad campaign.\n' + STORM_MAP,
    'Turn on the storm ad campaign. ' + what);
  if (done === 'sent') { delete s.seen[part]; return true; }
  s.seen[part] = Date.now() + ' ' + done;
  return false;
}

function fetchJson_(res) {
  if (res.getResponseCode() !== 200) throw new Error('answered ' + res.getResponseCode());
  return JSON.parse(res.getContentText());
}

// Active alerts for the five counties, one entry per storm event.
function fetchAlerts_(errors) {
  const names = Object.keys(PLACES), found = {};
  const res = UrlFetchApp.fetchAll(names.map(function (c) {
    return { url: 'https://api.weather.gov/alerts/active?point=' + PLACES[c].join(','), muteHttpExceptions: true };
  }));
  names.forEach(function (county, i) {
    try {
      fetchJson_(res[i]).features.forEach(function (f) {
        const p = f.properties;
        if (STORM_ALERTS.indexOf(p.event) < 0) return;
        const from = Date.parse(p.onset || p.effective), to = Date.parse(p.ends || p.expires);
        if (!from || !to) throw new Error('alert had no times');
        // e.g. /O.CON.KPHI.HW.W.0005.261230T2100Z-261231T2100Z/ -> KPHI.HW.W.0005, the same through every update
        const v = /\/\w\.\w{3}\.(\w{4}\.\w\w\.\w\.\d{4})\./.exec(((p.parameters || {}).VTEC || [''])[0]);
        const key = v ? v[1] + '.' + ymd_(new Date(to)).slice(0, 4) : p.id;
        const a = found[key] = found[key] || { key: key, event: p.event, counties: [], from: from, to: to };
        if (a.counties.indexOf(county) < 0) a.counties.push(county);
        a.from = Math.min(a.from, from);
        a.to = Math.max(a.to, to);
      });
    } catch (err) { errors.push('weather alerts for ' + county + ' (' + short_(String(err)) + ')'); }
  });
  return Object.keys(found).map(function (key) { return found[key]; });
}

// Hail and wind damage reports by day: { '2026-12-30': [{what, size, town, county}] }
function fetchReports_(since, until) {
  const utc = function (day) { return Utilities.formatDate(toDate_(day + ' 00:00'), 'UTC', "yyyy-MM-dd'T'HH:mm'Z'"); };
  const rows = fetchJson_(UrlFetchApp.fetch('https://mesonet.agron.iastate.edu/api/1/nws/lsrs_by_point.json?lat=40.05&lon=-75.4&radius_miles=60&begints=' +
    utc(since) + '&endts=' + utc(addDays_(until, 1)), { muteHttpExceptions: true })).data;
  const days = {}, seen = {};
  rows.forEach(function (r) {
    if (r.state !== 'PA' || !PLACES[r.county]) return;
    const kind = String(r.typetext).toUpperCase(), size = Number(r.magnitude) || 0;
    const what = kind === 'HAIL' ? 'hail' : kind.indexOf('WND DMG') >= 0 ? 'damage' : kind.indexOf('GST') >= 0 && size >= 58 ? 'gust' : '';
    const key = [r.valid, r.city, what, size].join('|');
    if (!what || seen[key]) return;
    seen[key] = true;
    const day = ymd_(new Date(r.valid));
    (days[day] = days[day] || []).push({ what: what, size: size, town: town_(r.city), county: r.county, at: [round_(Number(r.lat)), round_(Number(r.lon))] });
  });
  return days;
}

function qualifies_(rs) {
  return rs.some(function (r) { return r.what === 'hail' && r.size >= HAIL_IN; }) ||
    rs.filter(function (r) { return r.what !== 'hail'; }).length >= DAMAGE_REPORTS;
}

// Puts a day's reports into words.
function hit_(day, rs) {
  const big = rs.filter(function (r) { return r.what === 'hail' && r.size >= HAIL_IN; });
  const wind = rs.filter(function (r) { return r.what !== 'hail'; });
  const use = big.length ? big : wind;
  const n = {};
  use.forEach(function (r) { n[r.town] = (n[r.town] || 0) + 1; });
  const towns = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; });
  const top = Math.max.apply(null, big.map(function (r) { return r.size; }).concat(0));
  const thing = big.length ? 'Hail up to ' + top + (top === 1 ? ' inch' : ' inches') : 'Wind damage';
  const parts = [];
  if (big.length) parts.push('Hail of 1 inch or more: ' + count_(big.length, 'report') + ', largest ' + top + (top === 1 ? ' inch.' : ' inches.'));
  if (wind.length) parts.push('Wind damage or gusts of 58 mph or more: ' + count_(wind.length, 'report') + '.');
  return {
    subject: 'Storm hit ' + day_(day) + ': ' + thing.toLowerCase() + ' near ' + list_(towns.slice(0, 3)),
    short: thing + ' near ' + list_(towns.slice(0, 3)),
    text: parts.join('\n') + '\nWhere: ' + counties_(use.map(function (r) { return r.county; })) +
      '\nTowns: ' + towns.slice(0, 12).join(', ') + (towns.length > 12 ? ' and ' + (towns.length - 12) + ' more' : '')
  };
}

// '1 S Nether Providence T' -> 'Nether Providence'
function town_(name) {
  return String(name).trim().replace(/^\d+\s+[NSEW]{1,3}\s+/, '').replace(/\s+(Township|Townshi|Townsh|Towns|Town|Twp|Tw|T)\.?$/, '');
}

function counties_(names) {
  const have = Object.keys(PLACES).filter(function (c) { return names.indexOf(c) >= 0; });
  if (have.length === 1 && have[0] === 'Philadelphia') return 'Philadelphia';
  return list_(have) + (have.length === 1 ? ' County' : ' counties');
}

// ---------------------------------------------------------------- storm planner

// Looks a few days ahead, ZIP by ZIP, and works out where a storm is likely to be hard
// on roofs. Then: people who signed up for storm alerts get an email, and the app lists
// which open leads to text first. The levels are our own rule of thumb:
//          1 rough    2 hard on roofs    3 dangerous
const ROOF_RULES = {
  gust: [45, 50, 60],      // highest gust that day, mph
  ice: [0.1, 0.25, 0.5],   // inches in a day
  rain: [1.5, 2.5, 4],
  snow: [6, 10, 18],
  severe: [9, 1, 2]        // severe storm outlook: 1 slight, 2 enhanced or higher
};
const DAYS_AHEAD = 3;      // forecasts further out change too much to act on
const NEAR_MILES = 6;      // how close hail or damage has to be reported to count as "near you"
const EMAIL_LEVEL = 2;     // from this level up, storm emails go out
const KEEP_BACK = 25;      // of the 100 emails a day Gmail allows, left for lead alerts
// Mailing address at the bottom of storm emails; the law requires one. This file is public, so it is blank
// here and filled in only in the private copy. Once saved, later pastes of this file keep it.
const MAIL_ADDRESS = '';

// Forecast squares of the National Weather Service in Philadelphia: x, y, latitude, longitude.
const SPOTS = '47,81,40.01,-75.23|42,74,39.87,-75.39|51,86,40.10,-75.11|44,93,40.27,-75.26|57,90,40.18,-74.91|41,84,40.09,-75.39|38,95,40.35,-75.44|49,97,40.35,-75.10|30,79,40.02,-75.72|26,68,39.78,-75.89|44,105,40.53,-75.21|32,90,40.26,-75.62|50,79,39.95,-75.17|35,72,39.86,-75.60|38,81,40.04,-75.48|22,74,39.94,-75.97|28,82,40.10,-75.75|49,103,40.49,-75.09|51,94,40.28,-75.06|55,94,40.26,-74.94|40,101,40.46,-75.35|20,65,39.75,-76.07';
const ZIPS = (
  '18041,East Greenville,M,6,40.42,-75.51,186|18054,Green Lane,M,6,40.35,-75.44,340|' +
  '18073,Pennsburg,M,6,40.39,-75.47,1356|18074,Perkiomenville,M,6,40.32,-75.52,767|' +
  '18076,Red Hill,M,6,40.37,-75.48,282|18077,Riegelsville,B,10,40.57,-75.24,149|' +
  '18901,Doylestown,B,7,40.3,-75.15,2005|18902,Doylestown,B,7,40.35,-75.1,4314|18914,Chalfont,B,3,40.29,-75.21,2480|' +
  '18915,Colmar,M,3,40.27,-75.26,88|18917,Dublin,B,7,40.37,-75.2,148|18920,Erwinna,B,17,40.49,-75.09,28|' +
  '18923,Fountainville,B,7,40.35,-75.17,229|18925,Furlong,B,18,40.28,-75.06,909|' +
  '18929,Jamison,B,18,40.26,-75.08,1734|18930,Kintnersville,B,10,40.53,-75.21,211|' +
  '18932,Line Lexington,B,3,40.29,-75.25,0|18938,New Hope,B,7,40.35,-75.0,2129|18940,Newtown,B,19,40.26,-74.94,3383|' +
  '18942,Ottsville,B,17,40.47,-75.17,165|18944,Perkasie,B,7,40.4,-75.23,2259|18946,Pineville,B,18,40.29,-75.0,44|' +
  '18947,Pipersville,B,7,40.42,-75.12,875|18951,Quakertown,B,20,40.46,-75.35,4212|' +
  '18954,Richboro,B,19,40.23,-74.99,1029|18955,Richlandtown,B,20,40.48,-75.31,145|' +
  '18960,Sellersville,B,6,40.37,-75.33,1225|18962,Silverdale,B,3,40.34,-75.27,29|' +
  '18964,Souderton,M,3,40.3,-75.34,1258|18966,Southampton,B,4,40.19,-75.01,1655|18969,Telford,M,6,40.33,-75.37,1208|' +
  '18970,Trumbauersville,B,6,40.41,-75.38,54|18972,Upper Black Eddy,B,17,40.53,-75.12,223|' +
  '18974,Warminster,B,18,40.22,-75.07,2706|18976,Warrington,B,18,40.25,-75.14,2929|' +
  '18977,Washington Crossing,B,19,40.28,-74.87,519|19001,Abington,M,2,40.13,-75.13,73|' +
  '19002,Ambler,M,3,40.19,-75.22,2327|19003,Ardmore,D,0,40.0,-75.3,129|19004,Bala Cynwyd,M,0,40.01,-75.23,252|' +
  '19006,Huntingdon Valley,M,2,40.13,-75.06,606|19007,Bristol,B,4,40.12,-74.86,333|' +
  '19008,Broomall,D,0,39.97,-75.36,493|19009,Bryn Athyn,M,2,40.14,-75.06,24|19010,Bryn Mawr,D,0,40.02,-75.33,483|' +
  '19012,Cheltenham,M,2,40.06,-75.11,34|19013,Chester,D,1,39.84,-75.38,198|19014,Aston,D,1,39.87,-75.43,1514|' +
  '19015,Brookhaven,D,1,39.87,-75.39,211|19018,Clifton Heights,D,1,39.92,-75.3,431|' +
  '19020,Bensalem,B,4,40.11,-74.94,1795|19021,Croydon,B,4,40.09,-74.89,229|19022,Crum Lynne,D,1,39.86,-75.34,16|' +
  '19023,Darby,D,0,39.92,-75.27,61|19025,Dresher,M,2,40.15,-75.16,399|19026,Drexel Hill,D,0,39.95,-75.3,154|' +
  '19027,Elkins Park,M,2,40.07,-75.12,200|19029,Essington,D,1,39.86,-75.29,68|' +
  '19030,Fairless Hills,B,4,40.18,-74.83,305|19031,Flourtown,M,0,40.11,-75.22,69|19032,Folcroft,D,1,39.89,-75.28,62|' +
  '19033,Folsom,D,1,39.89,-75.33,104|19034,Fort Washington,M,2,40.13,-75.21,239|19035,Gladwyne,M,0,40.05,-75.28,249|' +
  '19036,Glenolden,D,1,39.9,-75.29,198|19038,Glenside,M,2,40.1,-75.17,347|19040,Hatboro,M,2,40.18,-75.11,339|' +
  '19041,Haverford,D,0,40.0,-75.32,95|19043,Holmes,D,1,39.9,-75.31,173|19044,Horsham,M,2,40.19,-75.15,384|' +
  '19046,Jenkintown,M,2,40.1,-75.11,155|19047,Langhorne,B,4,40.18,-74.91,2257|19050,Lansdowne,D,0,39.94,-75.26,184|' +
  '19052,Lenni,D,1,39.9,-75.44,33|19053,Feasterville Trevose,B,4,40.15,-74.97,888|' +
  '19054,Levittown,B,4,40.17,-74.82,156|19055,Levittown,B,4,40.15,-74.84,69|19056,Levittown,B,4,40.15,-74.89,293|' +
  '19057,Levittown,B,4,40.14,-74.86,210|19060,Garnet Valley,D,1,39.85,-75.49,2206|' +
  '19061,Marcus Hook,D,1,39.83,-75.43,981|19063,Media,D,1,39.92,-75.41,1576|19064,Springfield,D,1,39.93,-75.34,430|' +
  '19066,Merion Station,M,0,40.0,-75.25,39|19067,Morrisville,B,4,40.23,-74.86,3586|19070,Morton,D,1,39.91,-75.33,64|' +
  '19072,Narberth,M,0,40.02,-75.26,127|19073,Newtown Square,D,14,39.98,-75.43,1316|19074,Norwood,D,1,39.89,-75.3,57|' +
  '19075,Oreland,M,2,40.12,-75.19,69|19076,Prospect Park,D,1,39.89,-75.31,42|19078,Ridley Park,D,1,39.87,-75.32,77|' +
  '19079,Sharon Hill,D,12,39.9,-75.27,40|19081,Swarthmore,D,1,39.9,-75.35,13|19082,Upper Darby,D,0,39.96,-75.27,143|' +
  '19083,Havertown,D,0,39.98,-75.31,292|19085,Villanova,D,5,40.04,-75.35,288|19086,Wallingford,D,1,39.89,-75.37,263|' +
  '19087,Wayne,C,5,40.06,-75.4,858|19090,Willow Grove,M,2,40.15,-75.12,151|19094,Woodlyn,D,1,39.88,-75.35,59|' +
  '19095,Wyncote,M,2,40.09,-75.15,87|19096,Wynnewood,M,0,40.0,-75.27,142|19102,Philadelphia,P,12,39.95,-75.17,102|' +
  '19103,Philadelphia,P,12,39.95,-75.17,484|19104,Philadelphia,P,12,39.96,-75.2,220|' +
  '19106,Philadelphia,P,12,39.95,-75.14,423|19107,Philadelphia,P,12,39.95,-75.16,124|' +
  '19111,Philadelphia,P,2,40.06,-75.08,573|19114,Philadelphia,P,2,40.07,-75.0,1022|' +
  '19115,Philadelphia,P,2,40.09,-75.04,1117|19116,Philadelphia,P,2,40.12,-75.02,441|' +
  '19118,Philadelphia,P,0,40.07,-75.21,81|19119,Philadelphia,P,0,40.05,-75.19,322|' +
  '19120,Philadelphia,P,2,40.03,-75.12,312|19121,Philadelphia,P,12,39.98,-75.18,1056|' +
  '19122,Philadelphia,P,12,39.98,-75.15,241|19123,Philadelphia,P,12,39.96,-75.14,898|' +
  '19124,Philadelphia,P,12,40.02,-75.09,391|19125,Philadelphia,P,12,39.98,-75.12,250|' +
  '19126,Philadelphia,P,2,40.06,-75.14,92|19127,Philadelphia,P,0,40.03,-75.23,194|' +
  '19128,Philadelphia,P,0,40.05,-75.23,572|19129,Philadelphia,P,0,40.01,-75.19,280|' +
  '19130,Philadelphia,P,12,39.97,-75.17,470|19131,Philadelphia,P,0,39.99,-75.22,143|' +
  '19132,Philadelphia,P,0,40.0,-75.17,264|19133,Philadelphia,P,12,39.99,-75.14,167|' +
  '19134,Philadelphia,P,12,39.99,-75.11,267|19135,Philadelphia,P,12,40.02,-75.05,145|' +
  '19136,Philadelphia,P,2,40.04,-75.02,80|19137,Philadelphia,P,12,39.99,-75.07,149|' +
  '19138,Philadelphia,P,0,40.06,-75.16,57|19139,Philadelphia,P,0,39.96,-75.23,243|' +
  '19140,Philadelphia,P,12,40.01,-75.14,132|19141,Philadelphia,P,2,40.04,-75.14,24|' +
  '19142,Philadelphia,P,12,39.92,-75.23,170|19143,Philadelphia,P,12,39.94,-75.23,82|' +
  '19144,Philadelphia,P,0,40.03,-75.18,111|19145,Philadelphia,P,12,39.91,-75.19,705|' +
  '19146,Philadelphia,P,12,39.94,-75.18,934|19147,Philadelphia,P,12,39.94,-75.16,844|' +
  '19148,Philadelphia,P,12,39.91,-75.15,240|19149,Philadelphia,P,2,40.04,-75.07,167|' +
  '19150,Philadelphia,P,2,40.07,-75.17,449|19151,Philadelphia,P,0,39.98,-75.26,109|' +
  '19152,Philadelphia,P,2,40.06,-75.05,217|19153,Philadelphia,P,12,39.88,-75.24,6|' +
  '19154,Philadelphia,P,2,40.1,-74.98,597|19301,Paoli,C,14,40.04,-75.48,132|19310,Atglen,C,15,39.94,-75.97,306|' +
  '19311,Avondale,C,9,39.82,-75.77,1972|19312,Berwyn,C,14,40.03,-75.45,927|19317,Chadds Ford,C,13,39.86,-75.6,1209|' +
  '19319,Cheyney,D,1,39.93,-75.52,18|19320,Coatesville,C,8,39.96,-75.83,5421|' +
  '19330,Cochranville,C,9,39.87,-75.91,605|19333,Devon,C,14,40.04,-75.42,203|' +
  '19335,Downingtown,C,8,40.02,-75.72,5736|19341,Exton,C,8,40.04,-75.64,1421|19342,Glen Mills,D,1,39.91,-75.5,2302|' +
  '19343,Glenmoore,C,16,40.1,-75.75,965|19344,Honey Brook,C,16,40.08,-75.88,1639|' +
  '19348,Kennett Square,C,13,39.87,-75.72,2322|19350,Landenberg,C,9,39.76,-75.8,1629|' +
  '19352,Lincoln University,C,9,39.78,-75.89,1919|19355,Malvern,C,14,40.05,-75.53,1934|' +
  '19362,Nottingham,C,21,39.75,-76.07,860|19363,Oxford,C,9,39.79,-75.97,1765|19365,Parkesburg,C,15,39.97,-75.92,672|' +
  '19372,Thorndale,C,8,40.0,-75.76,140|19373,Thornton,D,13,39.9,-75.53,368|19374,Toughkenamon,C,9,39.83,-75.75,6|' +
  '19380,West Chester,C,8,39.99,-75.6,3703|19382,West Chester,C,13,39.93,-75.61,3793|' +
  '19390,West Grove,C,9,39.84,-75.84,1589|19401,Norristown,M,5,40.13,-75.33,512|' +
  '19403,Norristown,M,5,40.15,-75.38,2634|19405,Bridgeport,M,5,40.1,-75.33,118|' +
  '19406,King of Prussia,M,5,40.09,-75.39,813|19422,Blue Bell,M,5,40.16,-75.28,1682|' +
  '19425,Chester Springs,C,16,40.1,-75.64,2791|19426,Collegeville,M,5,40.19,-75.44,6309|' +
  '19428,Conshohocken,M,5,40.08,-75.3,942|19438,Harleysville,M,6,40.27,-75.39,3207|' +
  '19440,Hatfield,M,3,40.28,-75.29,1026|19444,Lafayette Hill,M,0,40.09,-75.25,684|' +
  '19446,Lansdale,M,3,40.23,-75.3,3910|19453,Mont Clare,M,5,40.14,-75.5,32|19454,North Wales,M,3,40.23,-75.24,3497|' +
  '19460,Phoenixville,C,14,40.13,-75.53,4154|19462,Plymouth Meeting,M,5,40.12,-75.28,525|' +
  '19464,Pottstown,M,11,40.26,-75.62,2766|19465,Pottstown,C,11,40.19,-75.69,1822|' +
  '19468,Royersford,M,11,40.21,-75.53,4395|19473,Schwenksville,M,6,40.26,-75.48,2673|' +
  '19475,Spring City,C,11,40.17,-75.6,940|19490,Worcester,M,3,40.2,-75.35,69|19520,Elverson,C,16,40.16,-75.8,661|' +
  '19525,Gilbertsville,M,11,40.31,-75.59,2319').split('|');

// zip, town, county, forecast square, latitude, longitude, owner-lived homes built 1990 to 2009
// (Census Bureau 2019 to 2023 survey), the ones whose first roof is getting old.
let zips_ = null;
function zipList_() {
  zips_ = zips_ || ZIPS.map(function (z) {
    const v = z.split(',');
    return { zip: v[0], town: v[1], county: { D: 'Delaware', M: 'Montgomery', C: 'Chester', B: 'Bucks', P: 'Philadelphia' }[v[2]], spot: Number(v[3]), lat: Number(v[4]), lon: Number(v[5]), old: Number(v[6]) };
  });
  return zips_;
}

// The ZIP code entry for an address, or null. A ZIP code wins; otherwise the last town named,
// so "12 West Chester Pike, Newtown Square" is Newtown Square.
function place_(address) {
  const text = String(address || ''), list = zipList_();
  const nums = (text.match(/\b1[89]\d{3}\b/g) || []).reverse();
  for (let i = 0; i < nums.length; i++) {
    const hit = list.filter(function (z) { return z.zip === nums[i]; })[0];
    if (hit) return hit;
  }
  let best = null, end = 0;
  const low = ' ' + text.toLowerCase().replace(/[^a-z]+/g, ' ') + ' ';
  list.forEach(function (z) {
    const name = ' ' + z.town.toLowerCase() + ' ', at = low.lastIndexOf(name), stop = at + name.length;
    if (at >= 0 && (stop > end || (stop === end && name.length > best.town.length + 2))) { best = z; end = stop; }
  });
  return best;
}

function planState_() {
  try { return Object.assign({ at: 0, good: 0, spots: [] }, JSON.parse(prop_('PLAN') || '{}')); } catch (err) { return { at: 0, good: 0, spots: [] }; }
}

// Every 3 hours: a fresh forecast. Runs before checkStorms_ each hour.
function planStorms_() {
  const plan = planState_(), now = Date.now();
  if (now - plan.at > 2.9 * 3600000) {
    const errors = [], got = forecast_(errors, plan);
    plan.spots = got.spots;
    if (got.missed <= 4) plan.good = now; // a square or two missing keeps what it last said
    if (errors.length) console.warn('Forecast could not be read: ' + errors.slice(0, 4).join('; ')); // tried again in an hour
    else plan.at = now;
    setProp_('PLAN', JSON.stringify(plan));
  }
  const storm = nextStorm_(plan);
  if (!storm || storm.level < EMAIL_LEVEL) return;
  const s = stormState_(), key = 'plan ' + storm.day;
  if (s.seen[key]) return;
  const first = textFirst_(storm), worst = storm.areas.slice(0, 5).map(function (a) { return a.town; });
  const part = 'part ' + key, before = String(s.seen[part] || '').replace(/^\d+ ?/, '');
  const subject = 'Storm coming ' + day_(storm.day) + ': ' + storm.what;
  const done = notify_(before, subject, [
    { big: subject },
    { text: 'Hardest on roofs: ' + list_(worst) + '.' },
    { text: first.length ? count_(first.length, 'person').replace('persons', 'people') + ' already asked us about a roof there. Text them before it hits. The words are ready in the app.' : 'No open leads in the way of it. Turn on the storm ads for those towns.' }
  ].concat(appLink_()), subject, 'Hardest on roofs: ' + list_(worst) + '.', (first.length ? 'Text ' + first.length + ' first. ' : '') + 'Hardest on roofs: ' + list_(worst.slice(0, 3)));
  const after = stormState_();
  if (done === 'sent') { after.seen[key] = Date.now(); delete after.seen[part]; } else after.seen[part] = Date.now() + ' ' + done;
  setProp_('STORM', JSON.stringify(after));
}

// For each forecast square: { 'yyyy-MM-dd': [level, gust, ice, rain, snow, severe] }, rough days only.
function forecast_(errors, old) {
  const today = ymd_(new Date()), last = addDays_(today, DAYS_AHEAD);
  const spots = SPOTS.split('|').map(function (s) { return s.split(',').map(Number); });
  const ask = function (list) {
    try {
      return UrlFetchApp.fetchAll(list.map(function (s) { return { url: 'https://api.weather.gov/gridpoints/PHI/' + s[0] + ',' + s[1], muteHttpExceptions: true }; }));
    } catch (err) { return list.map(function () { return { getResponseCode: function () { return 'nothing'; } }; }); }
  };
  const severe = severeOutlook_(errors, spots);
  const out = [], res = [];
  let missed = 0;
  for (let i = 0; i < spots.length; i += 8) ask(spots.slice(i, i + 8)).forEach(function (r) { res.push(r); }); // a few at a time, to be polite
  spots.forEach(function (s, i) {
    try {
      let p = null;
      try { p = fetchJson_(res[i]).properties; } catch (err) { p = fetchJson_(ask([s])[0]).properties; } // one more try
      const gust = daily_(p.windGust, 'max'), ice = daily_(p.iceAccumulation, 'sum'), rain = daily_(p.quantitativePrecipitation, 'sum'), snow = daily_(p.snowfallAmount, 'sum');
      if (!Object.keys(gust).length) throw new Error('no wind forecast');
      const days = {};
      for (let d = today; d <= last; d = addDays_(d, 1)) {
        const v = [Math.round((gust[d] || 0) / 1.609344), round_((ice[d] || 0) / 25.4), round_((rain[d] || 0) / 25.4), round_((snow[d] || 0) / 25.4), (severe[i] || {})[d] || 0];
        const level = roofLevel_(v);
        if (level) days[d] = [level].concat(v);
      }
      out.push(days);
    } catch (err) {
      missed++;
      errors.push('square ' + s[0] + ',' + s[1] + ' (' + short_(String(err)) + ')');
      out.push((old && old.spots[i]) || {}); // keep what we last knew
    }
  });
  return { spots: out, missed: missed };
}

function round_(n) { return Math.round(n * 100) / 100; }

function roofLevel_(v) {
  const step = function (rule, n) { return n >= rule[2] ? 3 : n >= rule[1] ? 2 : n >= rule[0] ? 1 : 0; };
  let level = Math.max(step(ROOF_RULES.gust, v[0]), step(ROOF_RULES.ice, v[1]), step(ROOF_RULES.rain, v[2]), step(ROOF_RULES.snow, v[3]), v[4] >= 2 ? 3 : v[4] ? 2 : 0);
  if (v[0] >= ROOF_RULES.gust[0] && v[2] >= 1) level++; // rain driven sideways gets under loose shingles
  return Math.min(3, level);
}

// A forecast series by Pennsylvania day. Amounts that span midnight are split by the hour.
function daily_(series, how) {
  const out = {};
  ((series && series.values) || []).forEach(function (x) {
    const m = /^(.+)\/P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/.exec(x.validTime || '');
    if (!m || x.value === null) return;
    const hours = Math.max(1, Number(m[2] || 0) * 24 + Number(m[3] || 0)), start = Date.parse(m[1]);
    for (let h = 0; h < hours; h++) {
      const d = ymd_(new Date(start + h * 3600000));
      out[d] = how === 'max' ? Math.max(out[d] || 0, x.value) : (out[d] || 0) + x.value / hours;
    }
  });
  return out;
}

// The Storm Prediction Center's severe thunderstorm outlook for the next 3 days.
function severeOutlook_(errors, spots) {
  const out = spots.map(function () { return {}; }), rank = { SLGT: 1, ENH: 2, MDT: 3, HIGH: 4 };
  let res = [];
  try {
    res = UrlFetchApp.fetchAll([1, 2, 3].map(function (n) { return { url: 'https://www.spc.noaa.gov/products/outlook/day' + n + 'otlk_cat.nolyr.geojson', muteHttpExceptions: true }; }));
  } catch (err) { errors.push('severe storm outlook (' + short_(String(err)) + ')'); }
  res.forEach(function (r, n) {
    try {
      fetchJson_(r).features.forEach(function (f) {
        const level = rank[f.properties.LABEL];
        if (!level) return;
        const day = ymd_(new Date(f.properties.VALID_ISO)), g = f.geometry;
        const shapes = g.type === 'Polygon' ? [g.coordinates] : g.coordinates || [];
        spots.forEach(function (s, i) {
          const inside = shapes.some(function (p) { return within_(s[3], s[2], p[0]) && !p.slice(1).some(function (hole) { return within_(s[3], s[2], hole); }); });
          if (inside) out[i][day] = Math.max(out[i][day] || 0, level);
        });
      });
    } catch (err) { errors.push('severe storm outlook, day ' + (n + 1) + ' (' + short_(String(err)) + ')'); }
  });
  return out;
}

function within_(x, y, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

// The next rough day. A day that is hard on roofs beats an earlier day that is only rough.
// { day, level, what, spots, areas: Delaware and Montgomery ZIP codes, worst first }
function nextStorm_(plan) {
  const now = wall_(new Date()), from = now.slice(11) < '15:00' ? now.slice(0, 10) : addDays_(now.slice(0, 10), 1);
  const best = {}, ours = zipList_().filter(function (z) { return z.county === 'Delaware' || z.county === 'Montgomery'; });
  if (Date.now() - plan.good > 24 * 3600000) return null; // too old to trust
  unique_(ours.map(function (z) { return z.spot; })).forEach(function (i) { const days = plan.spots[i] || {}; Object.keys(days).forEach(function (d) { if (d >= from) best[d] = Math.max(best[d] || 0, days[d][0]); }); });
  const days = Object.keys(best).sort();
  const day = days.filter(function (d) { return best[d] >= EMAIL_LEVEL; })[0] || days[0];
  if (!day) return null;
  const spots = plan.spots.map(function (d) { return d[day] || null; });
  const areas = ours.filter(function (z) { return spots[z.spot]; });
  const top = areas.map(function (z) { return spots[z.spot]; }).reduce(function (a, v) { return !v ? a : !a ? v : a.map(function (n, i) { return Math.max(n, v[i]); }); }, null);
  // Same danger? Then the ZIP code with more aging roofs comes first.
  areas.sort(function (a, b) { return spots[b.spot][0] - spots[a.spot][0] || b.old - a.old; });
  return { day: day, level: best[day], what: weatherWords_(top), spots: spots, areas: areas };
}

// [level, gust, ice, rain, snow, severe] -> "gusts to 55 mph and 2 inches of rain"
function weatherWords_(v) {
  const out = [], inches = function (n) { const r = n < 1 ? Math.round(n * 10) / 10 : Math.round(n * 2) / 2; return r + (r === 1 ? ' inch' : ' inches'); };
  if (v[5]) out.push('severe storms possible');
  if (v[1] >= ROOF_RULES.gust[0]) out.push('gusts to ' + v[1] + ' mph');
  if (v[2] >= ROOF_RULES.ice[0]) out.push(inches(v[2]) + ' of ice');
  if (v[4] >= ROOF_RULES.snow[0]) out.push(Math.round(v[4]) + ' inches of snow');
  if (v[3] >= 1) out.push(inches(v[3]) + ' of rain');
  return list_(out);
}

// Open leads to text first. Only people who asked us: never names added from the storm map,
// since they have not agreed to hear from us. Hottest first.
function textFirst_(storm, hit) {
  const now = Date.now(), wall = wall_(new Date());
  return readLeads_().filter(function (l) {
    return ['New', 'Called', 'Quoted'].indexOf(l.status) >= 0 && tel_(l.phone) && !forPage_(l).cold && !(l.visit && l.visit >= wall);
  }).map(function (l) {
    const z = place_(l.address);
    const level = hit ? (z && closeTo_(z, hit) ? 2 : 0) : z && storm.spots[z.spot] ? storm.spots[z.spot][0] : 0;
    const age = (now - l.created) / 86400000, p = l.problem.toLowerCase();
    const heat = (/coming in|leak|drip|stain|water/.test(p) ? 4 : /missing|loose|tree|branch|storm|hail|wind/.test(p) ? 3 : /old|worn|replace|new roof/.test(p) ? 2 : 0) +
      (l.status === 'Quoted' ? 3 : 0) + (l.wants ? 2 : 0) + (age < 14 ? 2 : age < 60 ? 1 : 0) + level * 2;
    return { id: l.id, level: level, town: z ? z.town : '', heat: heat, created: l.created };
  }).filter(function (x) { return x.level > 0; })
    .sort(function (a, b) { return b.heat - a.heat || b.created - a.created; });
}

function closeTo_(z, points) {
  return points.some(function (p) {
    const y = (p[0] - z.lat) * 69, x = (p[1] - z.lon) * 53; // miles, near enough this far north
    return x * x + y * y <= NEAR_MILES * NEAR_MILES;
  });
}

// What the app shows on Today, or null.
function planForPage_() {
  const plan = planState_(), storm = nextStorm_(plan), s = stormState_();
  const hit = plan.hit && plan.hit.day >= addDays_(ymd_(new Date()), -4) ? plan.hit : null;
  const people = subscribers_();
  const mails = function (column, day) { return people.filter(function (p) { return p[column].slice(0, 10) === day; }).length; };
  const names = function (list) { return list.slice(0, 12).map(function (x) { return { id: x.id, town: x.town }; }); };
  return {
    paused: prop_('STORM_EMAILS') === 'off',
    before: storm && {
      day: storm.day, level: storm.level, what: storm.what, emailed: mails('before', storm.day), first: names(textFirst_(storm)),
      areas: storm.areas.slice(0, 6).map(function (z) { return { zip: z.zip, town: z.town, homes: z.old, level: storm.spots[z.spot][0] }; })
    },
    after: hit && s.hit ? { day: hit.day, text: s.hit.text, emailed: mails('after', hit.day), first: names(textFirst_(null, hit.points)) } : null
  };
}

// ---------------------------------------------------------------- storm emails

// The Storm Signups tab, one entry per email address. Signing up again after
// unsubscribing counts as a new yes.
function subscribers_() {
  const sheet = tab_(SIGNUP_TAB, ['Signed up', 'Email', 'ZIP code', 'Unsubscribed', 'Before email', 'After email']);
  const rows = sheet.getDataRange().getValues(), head = rows.shift().map(String), people = {};
  const at = { when: head.indexOf('Signed up'), email: head.indexOf('Email'), zip: head.indexOf('ZIP code'), stop: head.indexOf('Unsubscribed'), before: head.indexOf('Before email'), after: head.indexOf('After email') };
  const zone = book_().getSpreadsheetTimeZone();
  const wall = function (v) { return isDate_(v) ? Utilities.formatDate(v, zone, 'yyyy-MM-dd HH:mm') : text_(v).trim(); };
  rows.forEach(function (r, i) {
    const email = text_(r[at.email]).trim().toLowerCase();
    if (!/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(email)) return;
    const p = people[email] = people[email] || { email: email, zip: '', signed: 0, stopped: 0, before: '', after: '' };
    const signed = isDate_(r[at.when]) ? r[at.when].getTime() : Date.parse(text_(r[at.when])) || 0;
    if (signed >= p.signed) { p.signed = signed; p.row = i + 2; p.zip = (text_(r[at.zip]).match(/\b\d{5}\b/) || [''])[0]; }
    const stop = !text_(r[at.stop]).trim() ? 0 : isDate_(r[at.stop]) ? Math.max(r[at.stop].getTime(), signed) : Date.now(); // anything typed there counts
    p.stopped = Math.max(p.stopped, stop);
    ['before', 'after'].forEach(function (f) { const v = wall(r[at[f]]); if (v > p[f]) p[f] = v; });
  });
  return Object.keys(people).map(function (e) { return Object.assign(people[e], { at: at }); });
}
function stopCode_(email) { return sha_(prop_('TOKEN') + '|stop|' + email).slice(0, 32); }

function mailAddress_() {
  if (MAIL_ADDRESS && prop_('MAIL_ADDRESS') !== MAIL_ADDRESS) setProp_('MAIL_ADDRESS', MAIL_ADDRESS);
  return MAIL_ADDRESS || prop_('MAIL_ADDRESS') || '';
}

// Sends what is due: one email per person before a storm and one after, at most one of each
// a week, only 8 AM to 7 PM. Whatever does not fit in today's email limit goes out later.
function stormEmails_() {
  const now = wall_(new Date()), today = now.slice(0, 10), hour = Number(now.slice(11, 13));
  if (!mailAddress_()) return console.error('Storm emails are waiting for a mailing address (MAIL_ADDRESS).');
  if (prop_('STORM_EMAILS') === 'off' || !prop_('APP_URL') || hour < 8 || hour >= 19) return; // no app address yet means no working unsubscribe link
  const plan = planState_(), storm = nextStorm_(plan);
  const hit = plan.hit && plan.hit.day >= addDays_(today, -4) && plan.hit.day < today ? plan.hit : null;
  if (!(storm && storm.level >= EMAIL_LEVEL) && !hit) return;
  // The cells hold "storm day, then a time stamp" as one date: the day tells which storm it was for.
  const recent = function (v, day) { return v && v.slice(0, 10) >= addDays_(day, -6); };
  const todo = withLock_(function () {
    let room = Math.min(40, MailApp.getRemainingDailyQuota() - KEEP_BACK);
    const out = [];
    subscribers_().forEach(function (p) {
      if (room <= 0 || p.stopped >= p.signed && p.stopped) return;
      const z = zipList_().filter(function (x) { return x.zip === p.zip; })[0];
      if (!z) return;
      let job = null;
      if (hit && closeTo_(z, hit.points) && !recent(p.after, hit.day)) job = { kind: 'after', day: hit.day, mail: afterMail_(hit, z) };
      else if (storm && storm.level >= EMAIL_LEVEL && storm.spots[z.spot] && storm.spots[z.spot][0] >= EMAIL_LEVEL && !recent(p.before, storm.day)) {
        job = { kind: 'before', day: storm.day, mail: beforeMail_(storm, z) };
      }
      if (!job) return;
      job.p = p; job.old = p[job.kind];
      // Written down first, so a crash can never send it twice.
      mark_(p, job.kind, job.day + ' ' + now.slice(11));
      out.push(job); room--;
    });
    return out;
  });
  let sent = 0;
  todo.forEach(function (job) {
    try { sendTo_(job.p.email, job.mail); sent++; } catch (err) {
      console.error('Storm email failed: ' + err);
      withLock_(function () { mark_(job.p, job.kind, job.old); });
    }
  });
  if (sent) console.log('Storm emails sent: ' + sent);
}

function mark_(p, column, value) { book_().getSheetByName(SIGNUP_TAB).getRange(p.row, p.at[column] + 1).setValue(value); }

function stormEmails(k, on) {
  return guarded_(k, function () { setProp_('STORM_EMAILS', on ? 'on' : 'off'); return { ok: true, paused: !on }; });
}

// Sends the owners both emails, filled in with a made-up storm, so they can see them.
function sampleStormEmails(k) {
  return guarded_(k, function () {
    if (!mailAddress_()) fail_('Storm emails need a mailing address first. Paste in the copy of the code that has it.');
    const z = place_('19060'), today = ymd_(new Date()), v = [2, 55, 0, 1.5, 0, 0];
    const both = [beforeMail_({ day: addDays_(today, 2), spots: { [z.spot]: v } }, z), afterMail_({ day: addDays_(today, -1), hail: 0, points: [] }, z)];
    recipients_().forEach(function (to) { both.forEach(function (m) { sendTo_(to, Object.assign({}, m, { subject: 'SAMPLE: ' + m.subject })); }); });
    return { ok: true };
  });
}

// From the page behind the unsubscribe link. No sign-in: the code in the link is the proof.
function apiStop_(q) {
  if (typeof q.s !== 'string' || !/^[0-9a-f]{32}$/.test(q.s)) fail_("That link isn't complete. Reply STOP to the email instead.");
  return withLock_(function () {
    const p = subscribers_().filter(function (x) { return stopCode_(x.email) === q.s; })[0];
    if (!p) fail_("That link isn't working. Reply STOP to the email instead.");
    if (!(p.stopped && p.stopped >= p.signed)) mark_(p, 'stop', new Date());
    return { ok: true };
  });
}

// ---- the words. Everything in them has to be true: the forecast, the reports and the deadline.

function scene_(v) {
  if (v[2] >= ROOF_RULES.ice[0]) return ['the ice starts to build. Gutters sag, and branches start to crack.', 'Ice like that finds the gutter, branch or shingle that was already weak.'];
  if (v[4] >= ROOF_RULES.snow[0]) return ['the snow keeps piling up. Then it starts to melt, and the water has to go somewhere.', 'Heavy snow and the melt after it find the spot that was already weak.'];
  if (v[5]) return ['the sky goes dark and the wind hits all at once.', 'Storms like that find the one shingle that was already loose.'];
  if (v[1] >= ROOF_RULES.gust[0]) return ['the wind picks up, and something on the roof starts to flap.', 'Wind like that finds the one shingle that was already loose.'];
  return ['the rain starts, and it doesn\'t let up.', 'Rain like that finds the one gap that was already there.'];
}

function beforeMail_(storm, z) {
  const v = storm.spots[z.spot], day = fullDay_(storm.day), short = day.split(',')[0], words = weatherWords_(v), scene = scene_(v);
  const soon = storm.day <= addDays_(ymd_(new Date()), 1);
  return {
    subject: short + ': ' + words + '. Is your roof ready?', campaign: 'before-' + storm.day,
    big: 'Picture ' + short + ' night.',
    text: ['It\'s late, and ' + scene[0] + ' You\'re lying there, listening for a drip.',
      'Now picture the same night, knowing somebody already checked your roof.',
      'The National Weather Service forecast for ' + z.town + ' on ' + day + ' has ' + words + '. ' + scene[1]],
    title: 'Here\'s what you get, free:',
    list: ['A check of your shingles, flashing, chimney and gutters', 'Photos of anything we find', 'A written price if something needs fixing. If your roof is fine, we\'ll tell you'],
    ps: 'P.S. The storm is the deadline. ' + (soon ? 'It\'s close, so calling is the fastest way to reach us.' : 'We\'ll get to as many roofs as we can before ' + short + '.') + ' If you\'ve seen a stain, a drip or a shingle in the yard, call today. And please don\'t climb up there yourself.'
  };
}

function afterMail_(hit, z) {
  const day = fullDay_(hit.day), short = day.split(',')[0], hail = hit.hail > 0;
  return {
    subject: 'Did ' + short + '\'s ' + (hail ? 'hail' : 'wind') + ' reach your roof?', campaign: 'after-' + hit.day,
    big: 'Storm damage is quiet at first.',
    text: ['A ' + (hail ? 'bruised' : 'lifted') + ' shingle can sit up there for weeks without a sound. Then one night it rains hard, and there\'s a stain on the ceiling.',
      'On ' + day + ', ' + (hail ? 'hail up to ' + hit.hail + (hit.hail === 1 ? ' inch' : ' inches') + ' was' : 'wind damage was') + ' reported near ' + z.town + '. Imagine knowing this week, for sure, that your roof came through fine.'],
    title: 'Look for these from the ground:',
    list: hail ? ['Dents in gutters, downspouts or vents', 'Dark spots on the shingles', 'Shingle grit where the downspouts empty']
      : ['Shingles in the yard, or lifted or missing on the roof', 'Bent metal around the chimney or vents', 'A new stain on a ceiling or in the attic'],
    ps: 'P.S. The check is free, and you get the photos. Insurance companies set deadlines for reporting storm damage, so it\'s better to know now than in the spring. Please stay off the roof and let us climb it.'
  };
}

function fullDay_(ymd) { return new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }); }

// To one homeowner who signed up. Nobody else ever gets these.
function sendTo_(email, m) {
  const id = ((prop_('APP_URL') || '').match(/\/s\/([\w-]+)\/exec$/) || [])[1];
  const book = SITE + '/check/?utm_source=email&utm_campaign=' + m.campaign, stop = SITE + '/stop/#d=' + id + '&s=' + stopCode_(email);
  const p = function (t, more) { return '<p style="margin:0 0 16px;font-size:16px;line-height:1.55;' + (more || '') + '">' + esc_(t) + '</p>'; };
  const button = function (href, label, back, color) { return '<a href="' + href + '" style="display:block;margin:0 0 12px;padding:16px;border:2px solid #f97316;border-radius:6px;background:' + back + ';color:' + color + ';font-size:18px;font-weight:bold;text-align:center;text-decoration:none">' + label + '</a>'; };
  MailApp.sendEmail({
    to: email, subject: oneLine_(m.subject).slice(0, 180), name: COMPANY, replyTo: COMPANY_EMAIL,
    body: [m.big].concat(m.text, m.title, m.list.map(function (x) { return '- ' + x; }).join('\n'), 'Call (610) 656-3960', 'Or pick a day: ' + book, m.ps,
      COMPANY + ', ' + mailAddress_() + '\nPA Home Improvement Contractor registration PA191413\nYou signed up for storm alerts on our website. Unsubscribe: ' + stop).join('\n\n'),
    htmlBody: '<div style="background:#ececef;padding:20px 10px"><div style="max-width:560px;margin:0 auto;background:#fff;color:#1c1c20;font-family:Arial,Helvetica,sans-serif">' +
      '<div style="background:#0a0a0c;padding:20px;border-bottom:4px solid #f97316;text-align:center"><img src="' + SITE + '/tiger-logo.png" width="104" alt="' + esc_(COMPANY) + '" style="border:0;color:#fff;font-size:18px;font-weight:bold"></div>' +
      '<div style="padding:28px 26px 12px"><h1 style="margin:0 0 14px;font-size:26px;line-height:1.25">' + esc_(m.big) + '</h1>' + m.text.map(function (t) { return p(t); }).join('') + p(m.title, 'font-weight:bold;margin-bottom:8px') +
      '<ul style="margin:0 0 20px;padding-left:22px;font-size:16px;line-height:1.6">' + m.list.map(function (x) { return '<li>' + esc_(x) + '</li>'; }).join('') + '</ul>' +
      button('tel:+16106563960', 'Call (610) 656-3960', '#f97316', '#0a0a0c') + button(esc_(book), 'Pick a day for my free check', '#ffffff', '#0a0a0c') + p(m.ps, 'margin-top:20px') + '</div>' +
      '<div style="padding:18px 26px;background:#f6f6f8;font-size:12px;line-height:1.6;color:#55555e">' + esc_(COMPANY) + ', ' + esc_(mailAddress_()) + '<br>PA Home Improvement Contractor registration PA191413<br>' +
      'You get this because you signed up for storm alerts on our website. <a href="' + esc_(stop) + '" style="color:#55555e">Unsubscribe</a></div></div></div>'
  });
}

// ---------------------------------------------------------------- the CRM tab

function book_() {
  return SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(prop_('SHEET_ID'));
}

// Gets a tab, making it or adding missing headings if needed.
function tab_(name, headings) {
  const ss = book_();
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name, ss.getNumSheets());
  const width = sheet.getLastColumn();
  const have = width ? sheet.getRange(1, 1, 1, width).getValues()[0].map(String) : [];
  const missing = headings.filter(function (h) { return have.indexOf(h) < 0; });
  if (missing.length) {
    const extra = have.length + missing.length - sheet.getMaxColumns();
    if (extra > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), extra);
    sheet.getRange(1, have.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sheet;
}

function columns_(head) {
  const at = {};
  Object.keys(COLS).forEach(function (f) {
    at[f] = head.map(String).indexOf(COLS[f]);
    if (at[f] < 0) throw new Error('The CRM tab has no "' + COLS[f] + '" column. Run setup again.');
  });
  return at;
}

// The CRM tab. One made before the newer columns existed gets them here, so new code
// works even if setup is not run again.
function crmTab_() {
  const sheet = book_().getSheetByName(CRM_TAB);
  if (!sheet) throw new Error('The CRM tab is missing. Run setup again.');
  const newer = NEWER_COLS.map(function (f) { return COLS[f]; });
  const head = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0].map(String);
  if (newer.some(function (h) { return head.indexOf(h) < 0; })) withLock_(function () { tab_(CRM_TAB, newer); });
  return sheet;
}

// Everyone except junk. Use this for anything that counts, lists or sends.
function realLeads_() { return readLeads_().filter(function (l) { return l.status !== 'Junk'; }); }

function readLeads_() {
  const sheet = crmTab_();
  const rows = sheet.getDataRange().getValues(), at = columns_(rows.shift()), zone = book_().getSpreadsheetTimeZone();
  const out = [];
  rows.forEach(function (r, i) {
    const l = { row: i + 2 };
    Object.keys(COLS).forEach(function (f) { l[f] = r[at[f]]; });
    if (!text_(l.id)) return;
    l.created = isDate_(l.created) ? l.created.getTime() : Date.parse(text_(l.created)) || 0;
    // A date typed straight into the Sheet comes back as a Date; keep the time as typed.
    ['followUp', 'visit', 'called', 'closed', 'wants'].forEach(function (f) {
      const v = isDate_(l[f]) ? Utilities.formatDate(l[f], zone, 'yyyy-MM-dd HH:mm') : text_(l[f]).trim();
      const m = v.match(/^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?$/);
      l[f] = !m ? '' : m[1] + ' ' + (m[2] && m[2] !== '00:00' ? m[2] : '08:00');
    });
    ['id', 'name', 'phone', 'email', 'address', 'problem', 'best', 'source', 'status', 'notes', 'eventId', 'alert', 'key'].forEach(function (f) { l[f] = text_(l[f]); });
    l.amount = typeof l.amount === 'number' && l.amount > 0 ? l.amount : Number(text_(l.amount).replace(/[$,\s]/g, '')) || '';
    l.status = STATUSES.filter(function (s) { return s.toLowerCase() === l.status.trim().toLowerCase(); })[0] || 'New';
    out.push(l);
  });
  return out;
}

function findLead_(id) {
  return readLeads_().filter(function (l) { return l.id === id; })[0] || null;
}

// Writes only the changed cells of one lead, found by ID. Call it inside withLock_.
function change_(id, changes) {
  const l = findLead_(id);
  if (!l) fail_('That lead is no longer in the Sheet.');
  if (changes.status && changes.status !== l.status) changes = Object.assign({}, changes, stamps_(l, changes.status));
  const sheet = book_().getSheetByName(CRM_TAB);
  const at = columns_(sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]);
  Object.keys(changes).forEach(function (f) {
    if (changes[f] !== undefined && changes[f] !== l[f]) sheet.getRange(l.row, at[f] + 1).setValue(safe_(changes[f]));
  });
  return Object.assign(l, changes);
}

// The two dates the report needs, set here so every way of changing a status sets them.
function stamps_(l, next) {
  const now = wall_(new Date()), out = {};
  if (!l.called && next !== 'New' && next !== 'Junk' && (l.status === 'New' || l.status === 'Junk')) out.called = now;
  out.closed = next === 'Won' || next === 'Lost' ? now : '';
  return out;
}

function append_(sheet, leads) {
  const head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0], at = columns_(head);
  appendRows_(sheet, leads.map(function (l) {
    const row = head.map(function () { return ''; });
    Object.keys(COLS).forEach(function (f) { row[at[f]] = safe_(l[f]); });
    return row;
  }));
}

function appendRows_(sheet, rows) {
  const start = sheet.getLastRow() + 1, extra = start + rows.length - 1 - sheet.getMaxRows();
  if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
  sheet.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
}

// Shared by every save on one lead: lock, find by ID, change, answer with the lead.
function write_(req, id, work) {
  return withLock_(function () {
    if (seenReq_(req) === id) { const again = findLead_(id); if (again) return reply_(again); }
    const l = findLead_(id);
    if (!l) fail_('That lead is no longer in the Sheet.');
    const saved = change_(id, work(l));
    saveReq_(req, id);
    return reply_(saved);
  });
}

// A phone on a weak signal may send the same save twice. Remember recent ones.
function seenReq_(req) { return /^[\w-]{8,60}$/.test(req || '') ? CacheService.getScriptCache().get('req ' + req) : null; }
function saveReq_(req, id) { if (/^[\w-]{8,60}$/.test(req || '')) CacheService.getScriptCache().put('req ' + req, id, 21600); }

function reply_(l) { return { ok: true, lead: forPage_(l) }; }

// What the page gets. Plain text and numbers only: Dates cannot be sent.
function forPage_(l) {
  return {
    id: l.id, created: isDate_(l.created) ? l.created.getTime() : l.created, name: l.name, phone: l.phone, tel: tel_(l.phone), email: l.email,
    address: l.address, problem: l.problem, best: l.best, source: l.source, status: l.status, followUp: l.followUp, visit: l.visit,
    amount: l.amount, wants: l.wants, cold: l.key.indexOf('ss:') === 0 || /^stormstrike/i.test(l.source), notes: notes_(l.notes)
  };
}

// Notes are kept in one cell, a line per note: "[2026-12-30 14:05] text"
function note_(notes, text) {
  let all = (notes ? notes + '\n' : '') + '[' + wall_(new Date()) + '] ' + text;
  while (all.length > 45000) all = all.slice(all.indexOf('\n[', 1) + 1 || 5000); // a cell holds 50,000
  return all;
}

function notes_(cell) {
  const out = [];
  String(cell || '').split('\n').forEach(function (line) {
    const m = line.match(/^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\] ?(.*)$/);
    if (m) out.push({ at: m[1], text: m[2] });
    else if (out.length) out[out.length - 1].text += '\n' + line;
    else if (line.trim()) out.push({ at: '', text: line });
  });
  return out.reverse();
}

// ---------------------------------------------------------------- checks and helpers

function prop_(name) { return PropertiesService.getScriptProperties().getProperty(name); }
function setProp_(name, value) { PropertiesService.getScriptProperties().setProperty(name, value); }

function tokenOk_(k) {
  const token = prop_('TOKEN');
  return typeof k === 'string' && !!token && token.length >= 32 && k === token;
}

function guarded_(k, work) {
  if (!tokenOk_(k)) return { ok: false, error: 'bad link' };
  try {
    return work();
  } catch (err) {
    if (err && err.friendly) return { ok: false, error: err.message };
    console.error(err && err.stack || err);
    return { ok: false, error: "That didn't work. Try again in a minute." };
  }
}

function fail_(message) {
  const err = new Error(message);
  err.friendly = true;
  throw err;
}

function isOwner_() {
  const active = Session.getActiveUser().getEmail();
  return !!active && active === Session.getEffectiveUser().getEmail();
}

// True for a real trigger (its ID is a long number nobody outside can see) or
// the owner running it by hand from the editor.
function mayRun_(e, name) {
  const uid = e && e.triggerUid ? String(e.triggerUid) : '';
  return isOwner_() || (!!uid && ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === name && String(t.getUniqueId()) === uid;
  }));
}

let locked_ = false;
function withLock_(work) {
  if (locked_) return work();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('Someone else is saving right now. Try again.');
  locked_ = true;
  try {
    const out = work();
    SpreadsheetApp.flush();
    return out;
  } finally {
    locked_ = false;
    lock.releaseLock();
  }
}

// Tidies what was typed on the Add and Edit screens, or sent by StormStrike.
function typed_(data) {
  const d = data || {}, f = {};
  f.name = clean_(oneLine_(d.name), 120);
  f.phone = phone_(clean_(oneLine_(d.phone), 40));
  f.email = clean_(oneLine_(d.email), 200);
  f.address = clean_(oneLine_(d.address), 300);
  f.problem = clean_(d.problem, 3000);
  f.best = clean_(oneLine_(d.best), 80);
  f.source = clean_(oneLine_(d.source), 160);
  return f;
}

// "$12,500" -> 12500. Blank is fine; anything else that is not a price is refused.
function money_(v) {
  const s = String(v === null || v === undefined ? '' : v).replace(/[$,\s]/g, '');
  if (!s) return '';
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s) || Number(s) === 0) fail_('Check the job price. Type it like 12500.');
  return Number(s);
}
function dollars_(n) { return '$' + n.toFixed(n % 1 ? 2 : 0).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function digits_(v) { return String(v || '').replace(/\D/g, ''); }
function isObject_(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function leadId_(v) { return typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : ''; }

function edits_(f) {
  const changes = { name: f.name || 'No name yet', phone: f.phone, email: f.email, address: f.address, problem: f.problem, best: f.best };
  if (f.source) changes.source = f.source;
  return changes;
}

function newId_() { return 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 14); }

function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).slice(0, 12)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

// A leading apostrophe makes Sheets store text exactly as typed: never a
// formula, date or number. Sheets does not show it or give it back.
function safe_(v) { return typeof v === 'string' && v !== '' ? "'" + v : v === undefined || v === null ? '' : v; }
function text_(v) { return v === undefined || v === null ? '' : String(v).replace(/^'/, ''); }

function clean_(v, max) {
  return String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, max);
}
function oneLine_(v) { return String(v === undefined || v === null ? '' : v).replace(/[\s\u0000-\u001f\u2028\u2029]+/g, ' ').trim(); }
function esc_(v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function short_(v) { const s = oneLine_(v); return s.length > 160 ? s.slice(0, 157) + '...' : s; }

function phone_(v) {
  const s = String(v || '').trim(), d = s.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : s;
}
function tel_(phone) {
  const m = String(phone).split(/\s*(?:x|ext)/i), d = m[0].replace(/\D/g, '');
  if (d.length < 7) return '';
  return d.length === 10 ? '+1' + d : d.length === 11 && d[0] === '1' ? '+' + d : d;
}

function isDate_(v) { return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime()); }
function count_(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
function unique_(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
function list_(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

// Dates are kept as Eastern wall-clock text, "2026-12-30 14:05", which sorts and
// compares correctly and does not drift when the clocks change.
function ymd_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function wall_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm'); }
function toDate_(wall) { return Utilities.parseDate(wall, TZ, 'yyyy-MM-dd HH:mm'); }
function nice_(wall) { return Utilities.formatDate(toDate_(wall), TZ, 'EEE, MMM d, h:mm a'); }
function time_(wall) { return Utilities.formatDate(toDate_(wall), TZ, 'h:mm a'); }
function day_(wall) { return Utilities.formatDate(toDate_(wall.slice(0, 10) + ' 12:00'), TZ, 'EEE, MMM d'); }

function addDays_(ymd, n) {
  const p = ymd.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}
function realDate_(s) { return typeof s === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && addDays_(s, 0) === s; }

// Three hours from now, but not past 7 PM. In the evening, one hour from now.
function laterToday_(now) {
  const today = ymd_(now), at = function (h) { return wall_(new Date(now.getTime() + h * 3600000)); };
  let t = at(3);
  if (t > today + ' 19:00') t = wall_(now) < today + ' 18:00' ? today + ' 19:00' : at(1);
  return t.slice(0, 10) === today ? t : addDays_(today, 1) + ' 08:00';
}

function ago_(created) { return span_(Math.round((Date.now() - created) / 60000)); }
function span_(minutes) {
  const m = Math.max(1, minutes);
  return m < 60 ? count_(m, 'minute') : m < 2880 ? count_(Math.floor(m / 60), 'hour') : count_(Math.floor(m / 1440), 'day');
}
