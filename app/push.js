// Phone notifications for the lead app. The page calls TigerPush; sw.js shows the alerts.
(function () {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

  // iPhones save the page's current address, private link included, only when the
  // manifest names no start page. Android needs a start page and shares its storage.
  const m = document.createElement('link');
  m.rel = 'manifest';
  m.href = ios ? '/app/manifest-ios.webmanifest' : '/app/manifest.webmanifest';
  document.head.appendChild(m);

  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const SAVED = 'tiger-push';
  const get = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch (e) { return {}; } };
  const put = o => { try { localStorage.setItem(SAVED, JSON.stringify(o)); } catch (e) { /* private mode */ } };
  let link = null, starting = null;

  function start() {
    if (!starting) starting = navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).then(() => navigator.serviceWorker.ready)
      .catch(e => { starting = null; throw e; });
    return starting;
  }

  const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const same = (a, b) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

  async function subscribe(call) {
    const reg = await start(), answer = await call('pushKey', []);
    if (!answer || !answer.ok) throw new Error((answer && answer.error) || 'No key');
    const key = bytes(answer.key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !same(sub.options.applicationServerKey, key)) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const label = (ios ? 'iPhone or iPad' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Computer');
    const saved = await call('pushSubscribe', [{ endpoint: sub.endpoint }, label]);
    if (!saved || !saved.ok) throw new Error((saved && saved.error) || 'Not saved');
    put({ d: link && link.d, at: Date.now() });
  }

  window.TigerPush = {
    // Call after the private link is known to work.
    async ready(l, call) {
      link = l;
      if (!can) return;
      try {
        // The service worker cannot read localStorage, so it finds the link here.
        await (await caches.open('tiger-link')).put('/app/link', new Response(JSON.stringify({ d: l.d, k: l.k })));
        await start();
        // Phones change their push address now and then, so save it again twice a day.
        const s = get();
        if (call && Notification.permission === 'granted' && (s.d !== l.d || Date.now() - s.at > 432e5)) await subscribe(call);
      } catch (e) { console.warn('Alerts: ' + e.message); }
    },
    async state() {
      if (ios && !installed) return 'needs-home-screen';
      if (!can) return 'unsupported';
      if (Notification.permission === 'denied') return 'blocked';
      if (Notification.permission !== 'granted' || !get().at) return 'off';
      try { return await (await start()).pushManager.getSubscription() ? 'on' : 'off'; } catch (e) { return 'off'; }
    },
    // Call straight from a tap: iPhones only show the permission question then.
    async enable(call) {
      const answer = await Notification.requestPermission();
      if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'off';
      await subscribe(call);
      return 'on';
    }
  };

  // A tapped alert opens its lead in the app that is already open.
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
    const lead = e.data && e.data.lead;
    if (!/^[\w-]{1,40}$/.test(lead || '')) return;
    const h = new URLSearchParams(location.hash.slice(1));
    h.delete('lead');
    history.replaceState(null, '', '#' + h); // so tapping the same lead twice still counts as a change
    h.set('lead', lead);
    location.hash = h.toString();
  });
})();
