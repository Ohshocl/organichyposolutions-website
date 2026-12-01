// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// CONVERSION MEASUREMENT (QA 2026-11-29, D5). Reads the analytics queue (window.dataLayer);
// Google itself is blocked by tests/lib.js, so nothing is sent anywhere.
//  - generate_lead fires only when the form service ANSWERS that it received the message (the
//    forms send with fetch, QA 2026-11-30 F02), once per submission (random ID, no personal data),
//    only with analytics consent. A failed send counts nothing, shows an error and keeps the input.
//    The no-JavaScript fallback (redirect back with ?quote=sent etc.) shows a confirmation but is
//    never counted. The form service is SIMULATED here; nothing is really sent.
//  - begin_checkout fires when the Shopify checkout actually opens
//  - SDS band links (data-cta) are measured; the SDS page loads analytics like every other page
const { chromium } = require('./engine'); const { route } = require('./lib');
const B = process.env.BASE_URL || 'http://localhost:8805';
const USDA = '7418569752647';
(async () => {
  const b = await chromium.launch(); let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  async function ctx(consent) {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 } }); await route(c);
    await c.addInitScript(([consent]) => { try { if (consent) localStorage.setItem('analytics_consent', consent); else localStorage.removeItem('analytics_consent'); localStorage.setItem('ohsUserState', 'CA'); } catch (e) {} }, [consent]);
    return c;
  }
  const events = (p, name) => p.evaluate(n => (window.dataLayer || []).filter(a => a && a[0] === 'event' && a[1] === n).map(a => a[2] || {}), name);
  const load = async (c, path) => { const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); await p.goto(B + path, { waitUntil: 'networkidle' }); await p.waitForTimeout(300); return [p, errs]; };

  // Simulated form service. mode: 'ok' | 'refused' (service says no) | 'down' (no answer)
  async function forms(c, mode) {
    const posts = [];
    await c.route('https://api.web3forms.com/**', r => {
      posts.push(r.request().postData() || '');
      if (mode === 'down') return r.abort();
      if (mode === 'refused') return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Invalid' }) });
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'Email sent successfully!' }) });
    });
    return posts;
  }
  const FORMS = {
    home: { path: '/index.html#contact', type: 'homepage_quote', fill: async p => { await p.fill('#hq-name', 'Test Person'); await p.fill('#hq-phone', '801-555-0100'); await p.selectOption('#hq-service', 'Mold remediation'); },
      submit: p => p.click('#homeQuoteForm button[type="submit"]'), shown: p => p.evaluate(() => !document.getElementById('homeQuoteSuccess').classList.contains('d-none')),
      error: p => p.evaluate(() => !document.getElementById('homeQuoteError').classList.contains('d-none')), kept: p => p.inputValue('#hq-name') },
    contact: { path: '/contact.html?type=white-label#inquiry', type: 'contact_inquiry', detail: 'white-label', fill: async p => { await p.fill('#inq-name', 'Test Person'); await p.fill('#inq-email', 'test@example.com'); await p.fill('#inq-message', 'Hello'); },
      submit: p => p.click('#inq-submit'), shown: p => p.evaluate(() => !document.getElementById('inquirySent').classList.contains('d-none')),
      error: p => p.evaluate(() => !document.getElementById('inquiryError').classList.contains('d-none')), kept: p => p.inputValue('#inq-name') },
    booking: { path: '/book-service.html', type: 'service_booking', detail: 'commercial', fill: async p => { await p.click('#card-commercial'); await p.fill('#firstName', 'Test'); await p.fill('#lastName', 'Person'); await p.fill('#email', 'test@example.com'); await p.fill('#phone', '(801) 555-0100'); await p.fill('#address', '123 Main St, Provo UT 84601');
        const t = new Date(); t.setDate(t.getDate() + 7); await p.evaluate(d => { document.getElementById('preferredDate').value = d; }, t.toISOString().slice(0, 10)); },
      submit: p => p.evaluate(() => { const f = document.getElementById('serviceBookingForm'); f.requestSubmit(); }), shown: p => p.evaluate(() => document.getElementById('successBanner').style.display !== 'none'),
      error: p => p.evaluate(() => !document.getElementById('bookingSendError').classList.contains('d-none')), kept: p => p.inputValue('#firstName') }
  };
  const PII = ['Test Person', 'Test', 'Person', 'test@example.com', '801-555-0100', '(801) 555-0100', '123 Main St'];

  // Confirmed by the form service -> one lead each, form type + random ID only
  for (const [name, F] of Object.entries(FORMS)) {
    const c = await ctx('granted'); const posts = await forms(c, 'ok'); const [p, errs] = await load(c, F.path);
    ok((await events(p, 'generate_lead')).length === 0, `${name}: opening the form is not a lead`);
    await F.fill(p); await F.submit(p); await p.waitForTimeout(800);
    const ev = await events(p, 'generate_lead'); const e = ev[0] || {};
    ok(ev.length === 1 && e.lead_type === F.type && (!F.detail || e.inquiry_type === F.detail), `${name}: one generate_lead (${F.type}) after the form service confirmed (${JSON.stringify(ev)})`);
    const keys = Object.keys(e).filter(k => e[k] !== undefined);
    ok(keys.every(k => ['lead_type', 'inquiry_type', 'source_page', 'lead_id'].includes(k)) && !PII.some(v => JSON.stringify(e).includes(v)), `${name}: lead event carries the form type and a random ID only, no personal data (${keys.join(', ')})`);
    const body = posts[0] || '';
    ok(posts.length === 1 && !!e.lead_id && body.includes(e.lead_id) && /submission_id/.test(body) && !/name="redirect"/.test(body), `${name}: sent once, with the same submission ID as the lead event, without the no-JS redirect`);
    ok(await F.shown(p) && !(await F.error(p)), `${name}: confirmation shown`);
    ok(!errs.length, `${name}: no JS errors ` + errs.join('|'));
    await c.close();
  }

  // Two real submissions are two leads (the old page-address de-dup merged them)
  { const c = await ctx('granted'); await forms(c, 'ok'); const [p] = await load(c, FORMS.home.path);
    await FORMS.home.fill(p); await FORMS.home.submit(p); await p.waitForTimeout(600);
    await FORMS.home.fill(p); await FORMS.home.submit(p); await p.waitForTimeout(600);
    const ev = await events(p, 'generate_lead');
    ok(ev.length === 2 && ev[0].lead_id !== ev[1].lead_id, `two real submissions from the same page: two leads with different IDs (${ev.length})`);
    await c.close(); }

  // Service refuses or doesn't answer -> nothing counted, error shown, typing kept
  for (const mode of ['refused', 'down']) for (const [name, F] of Object.entries(FORMS)) {
    const c = await ctx('granted'); await forms(c, mode); const [p] = await load(c, F.path);
    await F.fill(p); await F.submit(p); await p.waitForTimeout(800);
    const kept = await F.kept(p);
    ok((await events(p, 'generate_lead')).length === 0 && await F.error(p) && !(await F.shown(p)) && /Test/.test(kept),
      `${name}: form service ${mode === 'down' ? 'unreachable' : 'refused'}: no lead, error shown, input kept ("${kept}")`);
    await c.close();
  }

  // No-JavaScript fallback: the service redirects back with a flag -> confirmation, never counted
  { const c = await ctx('granted');
    for (const [path, shown] of [['/index.html?quote=sent', FORMS.home.shown], ['/contact.html?sent=1&inquiry=white-label', FORMS.contact.shown], ['/book-service.html?success=true', FORMS.booking.shown]]) {
      const [p] = await load(c, path);
      ok(await shown(p) && (await events(p, 'generate_lead')).length === 0, `${path}: confirmation shown, not counted as a lead (address flags can be reloaded or shared)`);
      await p.close();
    }
    await c.close(); }

  // No consent -> sent and confirmed, but nothing recorded
  for (const consent of ['denied', null]) {
    const c = await ctx(consent); await forms(c, 'ok'); const [p] = await load(c, FORMS.contact.path);
    await FORMS.contact.fill(p); await FORMS.contact.submit(p); await p.waitForTimeout(800);
    ok(await FORMS.contact.shown(p) && (await events(p, 'generate_lead')).length === 0, `${consent ? 'analytics declined' : 'no cookie choice yet'}: message sent and confirmed, no lead event recorded`);
    await c.close();
  }

  // No-JavaScript path: contact form still puts the inquiry type into the confirmation redirect
  { const c = await ctx('granted'); const [p] = await load(c, '/contact.html?type=white-label#inquiry');
    const r = await p.evaluate(() => document.getElementById('inq-redirect').value);
    ok(/contact\.html\?sent=1&inquiry=white-label#inquiry$/.test(r), `contact form redirect carries the inquiry type (${r})`); await c.close(); }

  // begin_checkout when Shopify checkout opens
  { const c = await ctx('granted'); const [p] = await load(c, '/cart.html');
    await p.evaluate(id => { localStorage.setItem('ohsCart', '[]'); window.addToCart(id, 2, false); if (typeof updateCartDisplay === 'function') updateCartDisplay(); }, USDA);
    await p.waitForTimeout(300); c.on('page', np => np.close().catch(() => {}));
    await p.click('#checkoutBtn'); await p.waitForTimeout(300);
    const ev = await events(p, 'begin_checkout');
    ok(ev.length === 1 && ev[0].currency === 'USD' && ev[0].items && ev[0].items.length === 1, `begin_checkout recorded when checkout opens (${ev.length})`);
    await c.close(); }
  { const c = await ctx('denied'); const [p] = await load(c, '/cart.html');
    await p.evaluate(id => { localStorage.setItem('ohsCart', '[]'); window.addToCart(id, 1, false); }, USDA);
    c.on('page', np => np.close().catch(() => {})); await p.click('#checkoutBtn'); await p.waitForTimeout(300);
    ok((await events(p, 'begin_checkout')).length === 0, 'analytics declined: no begin_checkout'); await c.close(); }

  // SDS page: analytics loaded, band clicks measured, SDS printable without the banner
  { const c = await ctx('granted'); const [p, errs] = await load(c, '/hoclsds.html');
    await p.evaluate(() => document.addEventListener('click', e => e.preventDefault()));
    await p.click('.ohs-band-top a[data-cta="sds-shop"]'); await p.waitForTimeout(100);
    const ev = await events(p, 'cta_click');
    ok(ev.some(e => e.cta_id === 'sds-shop'), 'SDS band "Shop" click recorded as cta_click sds-shop');
    ok(!errs.length, 'SDS page: no JS errors with analytics ' + errs.join('|')); await c.close(); }
  { const c = await ctx(null); const [p] = await load(c, '/hoclsds.html');
    const shown = await p.evaluate(() => !!document.getElementById('cookieBanner'));
    await p.emulateMedia({ media: 'print' });
    const printed = await p.evaluate(() => { const e = document.getElementById('cookieBanner'); return !!e && getComputedStyle(e).display !== 'none'; });
    ok(shown && !printed, 'SDS page: cookie choice offered on screen, never printed'); await c.close(); }

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0; await b.close();
})();
