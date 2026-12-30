// Appointment form on the ad pages (roof-leak-repair, storm-damage).
(() => {
  const form = document.getElementById('book-form');
  const btn = document.getElementById('book-btn');
  const status = document.getElementById('book-status');
  const label = btn.textContent;
  form.querySelector('input[name="x-sheetmonkey-redirect"]').value = window.location.href;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    if (form.querySelector('input[name="_gotcha"]').value) { form.reset(); return; }

    btn.disabled = true;
    btn.textContent = 'Sending...';
    status.className = 'book-status';
    status.textContent = '';
    try {
      // Everything Tom needs before calling, in one line.
      await sendToSheet(form, {
        'Project Details & Requirements': form.elements.problem.value +
          '. Call them: ' + form.elements.when.value +
          '. Location: ' + form.elements.town.value
      });
      form.reset();
      status.className = 'book-status ok';
      status.textContent = "Got it. We'll call you to set a time. If water is coming in now, call (610) 656-3960.";
    } catch (err) {
      status.className = 'book-status bad';
      status.innerHTML = 'That didn\'t go through. Please call <a href="tel:+16106563960">(610) 656-3960</a> or try again.';
    }
    btn.disabled = false;
    btn.textContent = label;
    status.scrollIntoView({ block: 'nearest' });
  });
})();
