document.addEventListener('DOMContentLoaded', () => {
  
  // ==========================================
  // 1. SPA ROUTING ENGINE (TAB SWITCHING)
  // ==========================================
  const navLinks = document.querySelectorAll('.nav-route');
  const tabViews = document.querySelectorAll('.tab-view');

  navLinks.forEach(link => {
    link.addEventListener('click', function(e) {
      e.preventDefault();
      const targetId = this.getAttribute('data-target');

      // Update Nav Active States
      navLinks.forEach(nav => nav.classList.remove('active'));
      // Only highlight top links, not the CTA button
      if (!this.classList.contains('nav-cta') && !this.classList.contains('hero-btn') && !this.classList.contains('card-link')) {
        this.classList.add('active');
      }

      // Hide all views and reset animations
      tabViews.forEach(view => {
        view.classList.remove('active-view');
        view.style.animation = 'none'; 
      });

      // Show target view with hologram physics
      const targetView = document.getElementById(targetId);
      if (targetView) {
        targetView.classList.add('active-view');
        void targetView.offsetWidth; // Trigger reflow
        targetView.style.animation = 'hologramFadeIn 0.7s cubic-bezier(0.16, 1, 0.3, 1) forwards';
        
        // Smooth snap to top
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
  });

  // ==========================================
  // 2. 3D TILT PHYSICS (Cards & Stats)
  // ==========================================
  const glowItems = document.querySelectorAll('.glow-effect');
  glowItems.forEach(item => {
    item.addEventListener('mousemove', (e) => {
      const rect = item.getBoundingClientRect();
      const x = e.clientX - rect.left; 
      const y = e.clientY - rect.top;
      const rotateX = ((y - (rect.height / 2)) / (rect.height / 2)) * -6; 
      const rotateY = ((x - (rect.width / 2)) / (rect.width / 2)) * 6;
      item.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale3d(1.02, 1.02, 1.02)`;
    });
    item.addEventListener('mouseleave', () => { 
      item.style.transform = `perspective(1000px) rotateX(0deg) rotateY(0deg) scale3d(1, 1, 1)`; 
    });
  });

  // ==========================================
  // 3. DYNAMIC LIVE PROJECT COUNTER
  // ==========================================
  const counterEl = document.getElementById('live-project-counter');
  if (counterEl) {
    const targetCount = parseInt(counterEl.getAttribute('data-count'), 10) || 5280;
    const startCount = 4950;
    let currentCount = startCount;
    const duration = 2500; // ms
    const intervalTime = 30; // ms
    const step = Math.ceil((targetCount - startCount) / (duration / intervalTime));

    const counterTimer = setInterval(() => {
      currentCount += step;
      if (currentCount >= targetCount) {
        counterEl.textContent = targetCount.toLocaleString() + '+';
        clearInterval(counterTimer);
      } else {
        counterEl.textContent = currentCount.toLocaleString();
      }
    }, intervalTime);
  }

  // ==========================================
  // 4. INTERACTIVE ROI ESTIMATOR ENGINE
  // ==========================================
  const slider = document.getElementById('home-value-slider');
  const valDisplay = document.getElementById('val-display');
  const selectBtns = document.querySelectorAll('.roi-select-btn');
  const equityResult = document.getElementById('equity-result');
  const energyResult = document.getElementById('energy-result');
  const percentResult = document.getElementById('percent-result');
  const roiTransferBtn = document.getElementById('roi-transfer-btn');

  let activeRoi = 0.08; // default roofing ROI
  let activeEnergy = 420; // default annual savings
  let activeProjectName = "Architectural Roofing";

  function calculateROI() {
    if (!slider) return;
    const homeVal = parseInt(slider.value, 10);
    
    // Update Display
    valDisplay.textContent = '$' + homeVal.toLocaleString();

    // Calculations
    const addedValue = Math.round(homeVal * activeRoi);
    const percentage = (activeRoi * 100).toFixed(1);

    // Render results with animation
    if (equityResult) {
      equityResult.textContent = '$' + addedValue.toLocaleString();
    }
    if (percentResult) {
      percentResult.textContent = percentage + '% Appraised';
    }
    if (energyResult) {
      energyResult.textContent = activeEnergy > 0 ? '$' + activeEnergy + '/yr' : 'N/A (Structural)';
    }
  }

  // Slider Input Event
  if (slider) {
    slider.addEventListener('input', calculateROI);
  }

  // Selector Button Events
  selectBtns.forEach(btn => {
    btn.addEventListener('click', function() {
      selectBtns.forEach(b => b.classList.remove('active'));
      this.classList.add('active');

      activeRoi = parseFloat(this.getAttribute('data-roi'));
      activeEnergy = parseInt(this.getAttribute('data-energy'), 10);
      activeProjectName = this.textContent.trim();

      calculateROI();
    });
  });

  // ROI Transfer state (Seamless persuation bridge)
  if (roiTransferBtn) {
    roiTransferBtn.addEventListener('click', function(e) {
      e.preventDefault();
      if (!slider) return;

      const homeVal = parseInt(slider.value, 10);
      const addedValue = Math.round(homeVal * activeRoi);

      // Pre-fill description
      const clientDesc = document.getElementById('client-desc');
      if (clientDesc) {
        clientDesc.value = `ROI-CALCULATED GOAL:\nPrestige ${activeProjectName} project for my property currently valued at $${homeVal.toLocaleString()}.\nEstimated Appraisal Equity Added: $${addedValue.toLocaleString()}.\nLet's coordinate a priority inspection.`;
      }

      // Mirror the estimate into its own sheet column for easy lead scoring
      const roiHidden = document.getElementById('roi-hidden');
      if (roiHidden) {
        roiHidden.value = `$${addedValue.toLocaleString()} (${activeProjectName}, home value $${homeVal.toLocaleString()})`;
      }

      // Display custom ROI transferred badge on Contact Form
      const roiBadge = document.getElementById('contact-roi-badge');
      const roiValueDisplay = document.getElementById('contact-roi-value');
      if (roiBadge && roiValueDisplay) {
        roiValueDisplay.textContent = '$' + addedValue.toLocaleString();
        roiBadge.style.display = 'block';
        roiBadge.style.animation = 'hologramFadeIn 0.6s forwards';
      }

      // Switch view smoothly to Contact Tab
      const contactRoute = document.querySelector('.nav-route[data-target="view-contact"]');
      if (contactRoute) {
        contactRoute.click();
      }
    });
  }

  // Run initial calculation
  calculateROI();

  // ==========================================
  // 5. LIVE LEAD TRANSMISSION ENGINE (SheetMonkey)
  // ==========================================
  // Real async submission: every lead lands as a new row in the owner's
  // Google Sheet. Button states reflect the ACTUAL request outcome, the
  // honeypot silently drops bots, and a failed request keeps the visitor's
  // answers on screen so nothing is ever lost.
  const SHEET_ENDPOINT = 'https://api.sheetmonkey.io/form/33RiaTBpV2HTTSmvNYuukX';
  const FORM_BTN_DEFAULT = 'ACTIVATE MY EVALUATION & SECURE BLUEPRINT';
  const formBtn = document.getElementById('form-btn');
  const form = document.getElementById('tiger-form');

  // Instant alert: this webhook starts an Airtable automation that saves the
  // lead and emails the owners. It runs beside the Google Sheet, so if one
  // service is down the other still gets the lead.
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
    }).catch(() => {}); // the sheet request decides what the visitor sees
  }

  // Named fields become sheet columns. Shared by the contact and alert forms.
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
    sendLeadAlert(payload);

    const res = await fetch(SHEET_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error('SheetMonkey responded ' + res.status);
  }

  function setFormBtn(html, color, glow, disabled) {
    formBtn.innerHTML = html;
    formBtn.style.backgroundColor = color;
    formBtn.style.boxShadow = glow;
    formBtn.disabled = disabled;
  }

  if (form && formBtn) {
    // No-JS fallback: if this script never runs, the native POST still hits
    // SheetMonkey; this field bounces the visitor straight back to the site.
    const redirectField = form.querySelector('input[name="x-sheetmonkey-redirect"]');
    if (redirectField) redirectField.value = window.location.href;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (formBtn.disabled) return; // block double-fires mid-flight

      // Honeypot check: humans never see the field, bots fill everything.
      const trap = form.querySelector('input[name="_gotcha"]');
      if (trap && trap.value) { form.reset(); return; }

      setFormBtn(
        '<i class="fa-solid fa-circle-notch fa-spin"></i> TRANSMITTING COORDINATES...',
        '#4285F4', '0 0 30px rgba(66, 133, 244, 0.8)', true
      );

      try {
        await sendToSheet(form, { 'Lead Source': 'Website Contact Form' });

        setFormBtn(
          '<i class="fa-solid fa-check"></i> PROPOSAL LOCK SECURED',
          '#34A853', '0 0 30px rgba(52, 168, 83, 0.8)', true
        );
        form.reset();
        const roiBadge = document.getElementById('contact-roi-badge');
        if (roiBadge) roiBadge.style.display = 'none';
        setTimeout(() => setFormBtn(FORM_BTN_DEFAULT, '', '', false), 4000);
      } catch (err) {
        // Network/service failure: keep every field intact and surface the
        // hotline so the lead can still reach us immediately.
        setFormBtn(
          '<i class="fa-solid fa-triangle-exclamation"></i> CONNECTION ISSUE — CALL (610) 656-3960',
          '#ef4444', '0 0 30px rgba(239, 68, 68, 0.7)', false
        );
        setTimeout(() => {
          if (formBtn.innerHTML.indexOf('CONNECTION ISSUE') !== -1) {
            setFormBtn(FORM_BTN_DEFAULT, '', '', false);
          }
        }, 6000);
      }
    });
  }

  // ==========================================
  // 5b. STORM ALERT SIGNUP
  // ==========================================
  const alertForm = document.getElementById('alert-form');
  const alertBtn = document.getElementById('alert-btn');
  const alertStatus = document.getElementById('alert-status');

  if (alertForm && alertBtn && alertStatus) {
    alertForm.querySelector('input[name="x-sheetmonkey-redirect"]').value = window.location.href;

    alertForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (alertBtn.disabled) return;
      if (alertForm.querySelector('input[name="_gotcha"]').value) { alertForm.reset(); return; }

      alertBtn.disabled = true;
      alertBtn.textContent = 'Signing you up...';
      alertStatus.className = 'alert-status';
      alertStatus.textContent = '';
      try {
        // ZIP is repeated in a column the sheet already has, so it is kept
        // even if the sheet has no "ZIP Code" column.
        await sendToSheet(alertForm, {
          'Project Details & Requirements': 'Storm alert signup, ZIP ' + document.getElementById('alert-zip').value
        });
        alertForm.reset();
        alertStatus.className = 'alert-status ok';
        alertStatus.textContent = "You're on the list. We'll email you when a storm matters for your roof.";
      } catch (err) {
        alertStatus.className = 'alert-status bad';
        alertStatus.innerHTML = 'That didn\'t go through. Please try again, or call <a href="tel:6106563960">(610) 656-3960</a>.';
      }
      alertBtn.disabled = false;
      alertBtn.textContent = 'Send me alerts';
      alertStatus.scrollIntoView({ block: 'nearest' }); // keep it clear of the sticky phone bar
    });
  }

  // ==========================================
  // 6. SCROLL REVEAL ENGINE (IntersectionObserver)
  // ==========================================
  // Elements tagged .reveal start at translateY(30px)/opacity:0 (see style.css)
  // and glide into view. Once revealed, the classes are stripped so the reveal
  // transition never fights the 3D tilt or .glow-effect hover transforms.
  const revealEls = document.querySelectorAll('.reveal');

  if ('IntersectionObserver' in window && revealEls.length) {
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        el.classList.add('revealed');
        revealObserver.unobserve(el);

        // After the transition (0.8s) + any stagger delay, hand styling back
        // to the base stylesheet. Computed styles are identical, so no jump.
        const delayMs = (parseFloat(getComputedStyle(el).transitionDelay) || 0) * 1000;
        setTimeout(() => el.classList.remove('reveal', 'revealed'), 900 + delayMs);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    revealEls.forEach(el => revealObserver.observe(el));
  } else {
    // Legacy fallback: show everything immediately.
    revealEls.forEach(el => el.classList.remove('reveal'));
  }

  // ==========================================
  // 7. AUTO-SLIDING GOOGLE REVIEWS CAROUSEL
  // ==========================================
  const reviewCarousel = document.getElementById('review-carousel');
  const reviewTrack = document.getElementById('review-track');
  const dotsContainer = document.getElementById('carousel-dots');

  if (reviewCarousel && reviewTrack && dotsContainer) {
    const slides = reviewTrack.querySelectorAll('.review-slide');
    const slideCount = slides.length;
    let currentSlide = 0;
    let autoSlideTimer = null;

    // Build navigation dots
    slides.forEach((_, i) => {
      const dot = document.createElement('button');
      dot.className = 'carousel-dot' + (i === 0 ? ' active' : '');
      dot.setAttribute('aria-label', 'Show review ' + (i + 1));
      dot.addEventListener('click', () => {
        goToSlide(i);
        restartAutoSlide();
      });
      dotsContainer.appendChild(dot);
    });

    const dots = dotsContainer.querySelectorAll('.carousel-dot');

    function goToSlide(index) {
      currentSlide = (index + slideCount) % slideCount;
      // The track is a block-level flex container, so its width equals one
      // viewport (the slides overflow it) — translate -100% per slide.
      reviewTrack.style.transform = 'translateX(' + (-currentSlide * 100) + '%)';
      dots.forEach((d, i) => d.classList.toggle('active', i === currentSlide));
    }

    function startAutoSlide() {
      autoSlideTimer = setInterval(() => goToSlide(currentSlide + 1), 5000);
    }

    function restartAutoSlide() {
      clearInterval(autoSlideTimer);
      startAutoSlide();
    }

    // Pause on hover / touch so reviews stay readable
    reviewCarousel.addEventListener('mouseenter', () => clearInterval(autoSlideTimer));
    reviewCarousel.addEventListener('mouseleave', restartAutoSlide);
    reviewCarousel.addEventListener('touchstart', () => clearInterval(autoSlideTimer), { passive: true });
    reviewCarousel.addEventListener('touchend', restartAutoSlide);

    startAutoSlide();
  }
});
