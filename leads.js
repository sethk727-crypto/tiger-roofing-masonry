// Sends every form on the site. Loaded before script.js and landing.js.
// Each lead goes to two places at once, so one being down never loses it:
//   1. SheetMonkey -> Google Sheet (decides what the visitor sees)
//   2. Airtable webhook -> saves the lead and emails the owner
const SHEET_ENDPOINT = 'https://api.sheetmonkey.io/form/33RiaTBpV2HTTSmvNYuukX';
const LEAD_WEBHOOK = 'https://hooks.airtable.com/workflows/v1/genericWebhook/appCNUQl9ceWR2e4o/wfl2vEWPQG9ayk02g/wtrXRBfOAGUFBkN9G';

function sendLeadAlert(lead) {
  // Airtable doesn't answer cross-site requests, so "no-cors" sends without
  // reading the reply. keepalive lets it finish if the visitor leaves.
  fetch(LEAD_WEBHOOK, {
    method: 'POST',
    mode: 'no-cors',
    keepalive: true,
    body: new URLSearchParams({
      source: lead['Lead Source'] || '',
      name: lead['Client Full Name'] || lead['Lead Source'] || '',
      phone: lead['Phone Number'] || '',
      email: lead['Email Address'] || '',
      zip: lead['ZIP Code'] || '',
      message: lead['Project Details & Requirements'] || '',
      roi: lead['ROI Estimate'] || '',
      submitted: lead['Submitted At'] || ''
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
  sendLeadAlert(payload);

  const res = await fetch(SHEET_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error('SheetMonkey responded ' + res.status);
}
