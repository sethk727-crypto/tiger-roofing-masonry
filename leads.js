// Sends every form on the site. Loaded before script.js and landing.js.
// Each lead goes to two places at once, so one being down never loses it:
//   1. The "Tiger Roofing & Masonry" Google Form -> its response sheet, and
//      Google emails the owner about each new response
//   2. SheetMonkey -> Google Sheet (decides what the visitor sees)
const SHEET_ENDPOINT = 'https://api.sheetmonkey.io/form/33RiaTBpV2HTTSmvNYuukX';
const GOOGLE_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSc6Nn-9UtByXHDt2HZIblwIRALdp62IZyx-bYD830-fGkDsgA/formResponse';

// Only the live site sends. Anywhere else (a test copy, a preview) the form shows its
// "please call" message, so a test can never ring anyone's phone.
const LIVE = /^(www\.)?tigerroofingmasonry\.co$/.test(window.location.hostname);

function sendToGoogleForm(lead) {
  const source = lead['Lead Source'] || 'Website';
  const details = [lead['Address'] || lead['ZIP Code'], lead['Project Details & Requirements'], 'From: ' + source];
  // Every question on the form is required, and the service has to be one of
  // the form's own choices. If the form's questions change, update this too.
  const page = source.split(' (')[0]; // without the ad name
  const service = /storm/i.test(page) ? 'Storm Damage' : /leak/i.test(page) ? 'Need Help' : 'Free inspection';
  // Google doesn't answer cross-site requests, so "no-cors" sends without
  // reading the reply. keepalive lets it finish if the visitor leaves.
  fetch(GOOGLE_FORM, {
    method: 'POST',
    mode: 'no-cors',
    keepalive: true,
    body: new URLSearchParams({
      'entry.77538640': lead['Client Full Name'] || source,
      'entry.277650936': lead['Email Address'] || 'none given',
      'entry.631030443': lead['Phone Number'] || 'none given',
      'entry.1674799395': details.filter(Boolean).join('. '),
      'entry.2047309544': service
    })
  }).catch(() => {});
}

// Which ad brought them, e.g. " (google / roof-leak)". Blank for normal visits.
function adSource() {
  const q = new URLSearchParams(window.location.search);
  const parts = [q.get('utm_source') || (q.get('gclid') ? 'google ad' : ''), q.get('utm_campaign')];
  const label = parts.filter(Boolean).join(' / ').slice(0, 80);
  return label ? ' (' + label + ')' : '';
}

// Named fields become sheet columns.
async function sendToSheet(formEl, extra) {
  if (!LIVE) throw new Error('Not the live site, so nothing was sent');
  const payload = {};
  new FormData(formEl).forEach((value, key) => {
    if (key === '_gotcha' || key.indexOf('x-sheetmonkey') === 0) return;
    if (typeof value === 'string' && value.trim() === '') return;
    payload[key] = value;
  });
  payload['Submitted At'] = new Date().toLocaleString('en-US', {
    timeZone: 'America/New_York',
    dateStyle: 'medium',
    timeStyle: 'short'
  }) + ' ET';
  Object.assign(payload, extra);
  payload['Lead Source'] = (payload['Lead Source'] || 'Website') + adSource();
  sendToGoogleForm(payload);

  const res = await fetch(SHEET_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('SheetMonkey responded ' + res.status);
}

// Numbers no US phone can have, like (610) 000-0000, get asked for again instead of alerting anyone.
document.querySelectorAll('input[type="tel"]').forEach((box) => {
  const check = () => {
    const digits = box.value.replace(/\s*(x|ext).*$/i, '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    const fine = !box.value.trim() || /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) || /^\s*\+(?!1)/.test(box.value);
    box.setCustomValidity(fine ? '' : 'Please check the phone number so we can call you back.');
  };
  box.addEventListener('input', check);
  box.addEventListener('change', check);
});
