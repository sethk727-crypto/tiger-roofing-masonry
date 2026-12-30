// Visit form on the ad pages (roof-leak-repair, roof-replacement, storm-damage, check).
(() => {
  const form = document.getElementById('book-form');
  const btn = document.getElementById('book-btn');
  const status = document.getElementById('book-status');
  const label = btn.textContent;
  form.querySelector('input[name="x-sheetmonkey-redirect"]').value = window.location.href;

  // Offer the next 12 working days, Monday to Saturday, starting tomorrow in Pennsylvania.
  // Tom's app reads these words back into a date, so keep the wording the same there.
  const day = form.elements.day, time = form.elements.time;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).split('-').map(Number);
  const choices = document.createDocumentFragment();
  choices.append(new Option('Choose a day', ''));
  for (let i = 1, n = 0; n < 12; i++) {
    const d = new Date(Date.UTC(today[0], today[1] - 1, today[2] + i));
    const holiday = ['1/1', '7/4', '12/25'].includes((d.getUTCMonth() + 1) + '/' + d.getUTCDate());
    if (d.getUTCDay() === 0 || holiday) continue;
    const show = (o) => d.toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }, o));
    choices.append(new Option(show(), show({ year: 'numeric' })));
    n++;
  }
  day.prepend(choices);
  day.value = '';
  const showTime = () => {
    time.disabled = !day.value || day.value === 'call'; // a hidden time is not sent
    document.getElementById('time-field').hidden = time.disabled;
  };
  showTime();
  day.addEventListener('change', showTime);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    if (form.querySelector('input[name="_gotcha"]').value) { form.reset(); return; }

    btn.disabled = true;
    btn.textContent = 'Sending...';
    status.className = 'book-status';
    status.textContent = '';
    const visit = day.value === 'call' ? '' : day.value + ', ' + time.value;
    try {
      // Everything Tom needs before calling, in one line.
      await sendToSheet(form, {
        'Visit Day': visit ? day.value : 'Call to set a day',
        'Project Details & Requirements': form.elements.problem.value +
          (visit ? '. Wants a visit: ' + visit : '. Call them: As soon as possible')
      });
      const said = visit ? day.selectedOptions[0].text + ', ' + time.value : '';
      form.reset();
      showTime();
      status.className = 'book-status ok';
      status.textContent = (said ? "Got it. We'll call to confirm " + said + '.' : "Got it. We'll call you to set a day.") +
        ' If water is coming in now, call (610) 656-3960.';
    } catch (err) {
      status.className = 'book-status bad';
      status.innerHTML = 'That didn\'t go through. Please call <a href="tel:+16106563960">(610) 656-3960</a> or try again.';
    }
    btn.disabled = false;
    btn.textContent = label;
    status.scrollIntoView({ block: 'nearest' });
  });
})();

// While the National Weather Service has a storm alert out for Delaware or Montgomery
// County, say so at the top of the page. No alert, or no answer: nothing is shown.
(async () => {
  const kinds = ['High Wind Watch', 'High Wind Warning', 'Wind Advisory', 'Severe Thunderstorm Watch', 'Severe Thunderstorm Warning', 'Tornado Watch',
    'Tornado Warning', 'Hurricane Watch', 'Hurricane Warning', 'Tropical Storm Watch', 'Tropical Storm Warning', 'Ice Storm Warning', 'Winter Storm Warning'];
  const places = { Delaware: '39.92,-75.39', Montgomery: '40.12,-75.34' };
  try {
    const found = {};
    await Promise.all(Object.keys(places).map(async (county) => {
      const r = await fetch('https://api.weather.gov/alerts/active?point=' + places[county]);
      if (!r.ok) return;
      (await r.json()).features.forEach(({ properties: p }) => {
        const ends = Date.parse(p.ends || p.expires);
        if (!kinds.includes(p.event) || !(ends > Date.now())) return;
        const a = found[p.event] = found[p.event] || { event: p.event, counties: [], ends };
        if (!a.counties.includes(county)) a.counties.push(county);
        a.ends = Math.max(a.ends, ends);
      });
    }));
    // Warnings before watches and advisories.
    const a = Object.values(found).sort((x, y) => / Warning$/.test(y.event) - / Warning$/.test(x.event))[0];
    if (!a) return;
    const until = new Date(a.ends).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'long', hour: 'numeric' });
    const bar = document.createElement('div'), inside = document.createElement('div'), call = document.createElement('a');
    bar.className = 'storm-now';
    inside.className = 'wrap';
    call.href = 'tel:+16106563960';
    call.textContent = 'Call (610) 656-3960';
    inside.append(a.event + ' until ' + until + ' for ' + a.counties.sort().join(' and ') + (a.counties.length > 1 ? ' counties' : ' County') + '. Worried about your roof? ', call);
    bar.append(inside);
    document.querySelector('.top').after(bar);
  } catch (e) { /* the page works the same without it */ }
})();
