// Shows phone notifications for the lead app. The push itself is only a knock with
// no customer details in it; the details are fetched here with the private link.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const store = () => caches.open('tiger-link');
async function read(path) { const r = await (await store()).match(path); return r ? r.json() : null; }
async function write(path, value) { await (await store()).put(path, new Response(JSON.stringify(value))); }

async function latest() {
  const link = await read('/app/link');
  if (!link || !/^[\w-]+$/.test(link.d) || !/^\w{32,}$/.test(link.k)) return [];
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
  try {
    const res = await fetch('https://script.google.com/macros/s/' + link.d + '/exec', {
      method: 'POST', credentials: 'omit', signal: stop.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ k: link.k, api: 'call', fn: 'pushLatest', args: [] })
    });
    const j = await res.json();
    return j.ok ? j.items : [];
  } finally { clearTimeout(timer); }
}

// Every push must show something, or the phone turns alerts off.
async function show() {
  let items = [];
  try {
    const seen = await read('/app/seen') || 0;
    const all = await latest();
    items = all.filter(x => x.at > seen).sort((a, b) => a.at - b.at).slice(-3);
    if (items.length) await write('/app/seen', items[items.length - 1].at);
  } catch (e) { console.warn('Alert details: ' + e.message); }
  if (!items.length) items = [{ title: 'Tiger Roofing', body: 'Something new in the app. Tap to look.', at: 0, lead: '' }];
  await Promise.all(items.map(x => self.registration.showNotification(x.title, {
    body: x.body, tag: 'tiger-' + x.at, icon: '/app/icons/icon-192.png', badge: '/app/icons/badge-96.png',
    data: { lead: x.lead || '' }, requireInteraction: true
  })));
}
self.addEventListener('push', e => e.waitUntil(show()));

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const lead = (e.notification.data || {}).lead || '';
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => new URL(c.url).pathname.startsWith('/app/'));
    if (open) { await open.focus(); if (lead) open.postMessage({ lead }); return; }
    const link = await read('/app/link');
    await self.clients.openWindow('/app/' + (link ? '#d=' + link.d + '&k=' + link.k + (lead ? '&lead=' + lead : '') : ''));
  })());
});
