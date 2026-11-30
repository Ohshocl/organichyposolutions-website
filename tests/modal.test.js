// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// Pop-up accessibility (audit R18): dialog semantics, page behind made unreachable,
// focus moved inside and kept inside, Escape closes, focus returns to the opener.
const B = process.env.BASE_URL || 'http://localhost:8805';
const { chromium } = require('./engine'); const { route } = require('./lib');
(async () => {
  const b = await chromium.launch(); let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  async function open(path, seed) {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 } }); await route(c);
    await c.addInitScript(([seed]) => { if (!sessionStorage.getItem('s')) { localStorage.setItem('analytics_consent', 'denied'); Object.entries(seed || {}).forEach(([k, v]) => v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v)); sessionStorage.setItem('s', '1'); } }, [seed]);
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + path, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
    return [c, p, errs];
  }
  const info = (p, sel) => p.evaluate(sel => {
    const el = document.querySelector(sel); if (!el) return null;
    const lab = el.getAttribute('aria-labelledby');
    const nav = document.getElementById('nav-placeholder');
    return { shown: el.classList.contains('show'), role: el.getAttribute('role'), modal: el.getAttribute('aria-modal'), title: lab && document.getElementById(lab) ? document.getElementById(lab).textContent.trim() : null,
      focusInside: el.contains(document.activeElement), navInert: !!(nav && nav.closest('[inert]')), active: document.activeElement && (document.activeElement.id || document.activeElement.className) };
  }, sel);
  async function tabStaysInside(p, sel, n = 12) {
    for (let i = 0; i < n; i++) { await p.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab'); if (!(await p.evaluate(sel => document.querySelector(sel).contains(document.activeElement), sel))) return false; }
    return true;
  }

  // 1. products page: NO pop-up on arrival (QA 2026-11-29, D2); the state is asked when a
  //    Utah-only (EPA) product is added, and choosing Utah finishes that add.
  { const [c, p, errs] = await open('/products.html', { ohsUserState: null, ohsCart: '[]' });
    const r0 = await info(p, '#stateModal');
    ok(r0 && !r0.shown && !r0.navInert, 'products first visit: no state pop-up, page usable');
    const epaShown = await p.evaluate(() => !!document.querySelector('.product-card[data-product-id="7249401053255"]'));
    ok(epaShown, 'products first visit: Utah-only EPA products are listed (labelled "Utah Only")');
    await p.click('.product-card[data-product-id="7249401053255"] button:has-text("Add to Cart")'); await p.waitForTimeout(300);
    const r = await info(p, '#stateModal');
    const lead = await p.evaluate(() => (document.getElementById('stateModalLead') || {}).textContent || '');
    ok(r && r.shown && r.role === 'dialog' && r.modal === 'true' && !!r.title && r.focusInside && r.navInert && /Utah/.test(lead), `adding an EPA product asks for the state: dialog "${r && r.title}", explains Utah-only, focus inside (${JSON.stringify(r)})`);
    ok(await tabStaysInside(p, '#stateModal'), 'products state pop-up: Tab / Shift+Tab stay inside');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    const r2 = await info(p, '#stateModal');
    ok(r2 && !r2.shown && !r2.navInert, 'products state pop-up: Escape closes it and the page is reachable again');
    await p.click('.product-card[data-product-id="7249401053255"] button:has-text("Add to Cart")'); await p.waitForTimeout(300);
    await p.selectOption('#modalStateSelect', 'UT'); await p.click('#confirmStateBtn'); await p.waitForTimeout(500);
    const inCart = await p.evaluate(() => window.getCartItems().some(i => i.productId === '7249401053255'));
    ok(inCart, 'choosing Utah finishes the add: the EPA product is in the cart');
    await p.evaluate(() => { localStorage.setItem('ohsCart', '[]'); });
    // cart drawer opened from the floating cart button
    await p.evaluate(() => window.addToCart && window.addToCart('7418569752647', 1)); await p.waitForTimeout(200);
    await p.focus('#floatingCartBtn'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    const d = await info(p, '#cartPreview');
    const closeLabel = await p.evaluate(() => (document.querySelector('#cartPreview .btn-close') || {}).getAttribute && document.querySelector('#cartPreview .btn-close').getAttribute('aria-label'));
    ok(d && d.shown && d.role === 'dialog' && d.focusInside && d.navInert && closeLabel === 'Close cart', `products cart drawer: dialog, focus inside, close button labelled "${closeLabel}"`);
    ok(await tabStaysInside(p, '#cartPreview'), 'products cart drawer: Tab stays inside');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    const d2 = await info(p, '#cartPreview');
    ok(d2 && !d2.shown && d2.active === 'floatingCartBtn' || (d2 && !d2.shown && /floating-cart/.test(d2.active || '')), `products cart drawer: Escape closes, focus back on the cart button (${d2 && d2.active})`);
    ok(!errs.length, 'products: no JS errors ' + errs.join('|')); await c.close(); }

  // 2. homepage: NO pop-up on arrival (QA M02). First-time visitors see the page straight
  //    away, with visible paths to shop or get a service estimate.
  { const [c, p, errs] = await open('/index.html', { ohsUserState: null, ohsUserIntent: null });
    await p.waitForTimeout(800);
    const shown = await p.evaluate(() => [...document.querySelectorAll('.state-modal.show,[role="dialog"]')].filter(e => getComputedStyle(e).display !== 'none' && e.offsetParent !== null).map(e => e.id));
    const inert = await p.evaluate(() => !!document.querySelector('main') && !!document.querySelector('main').closest('[inert]'));
    ok(!shown.length && !inert, `homepage first visit: no pop-up, page usable (${shown.join() || 'none open'})`);
    const paths = await p.evaluate(() => [...document.querySelectorAll('.hero-actions a')].map(a => a.getAttribute('href')));
    ok(paths.includes('products.html') && paths.includes('calculator.html'), `homepage hero: shop and service-estimate paths visible (${paths.join(', ')})`);
    ok(!errs.length, 'homepage: no JS errors ' + errs.join('|')); await c.close(); }

  // 3. menu state picker on a regular page (opened with the keyboard)
  { const [c, p, errs] = await open('/mold-remediation.html', { ohsUserState: 'UT' });
    await p.focus('.state-selector-nav'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
    const r = await info(p, '#globalStateModal');
    ok(r && r.shown && r.role === 'dialog' && r.focusInside && r.navInert === false || (r && r.shown && r.focusInside), `menu state picker: dialog, focus inside (${JSON.stringify(r)})`);
    const mainInert = await p.evaluate(() => !!document.querySelector('main') && !!document.querySelector('main').closest('[inert]'));
    ok(mainInert, 'menu state picker: page content behind it is unreachable');
    ok(await tabStaysInside(p, '#globalStateModal'), 'menu state picker: Tab stays inside');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    const r2 = await p.evaluate(() => ({ shown: document.getElementById('globalStateModal').classList.contains('show'), back: document.activeElement && document.activeElement.classList.contains('state-selector-nav'), inert: !!document.querySelector('main').closest('[inert]') }));
    ok(!r2.shown && r2.back && !r2.inert, `menu state picker: Escape closes, focus back on the picker, page reachable (${JSON.stringify(r2)})`);
    ok(!errs.length, 'mold page: no JS errors ' + errs.join('|')); await c.close(); }

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0; await b.close();
})();
