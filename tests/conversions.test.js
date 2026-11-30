// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// CONVERSION MEASUREMENT (QA 2026-11-29, D5). Reads the analytics queue (window.dataLayer);
// Google itself is blocked by tests/lib.js, so nothing is sent anywhere.
//  - generate_lead fires only after the form service confirmed receipt (redirect flag), once per
//    submission, only with analytics consent, and carries the form type only (no personal data)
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

  // Confirmed leads, with consent
  { const c = await ctx('granted');
    for (const [path, type] of [['/contact.html?sent=1&inquiry=white-label&t=1', 'contact_inquiry'], ['/book-service.html?success=true', 'service_booking'], ['/index.html?quote=sent', 'homepage_quote']]) {
      const [p, errs] = await load(c, path); const ev = await events(p, 'generate_lead');
      ok(ev.length === 1 && ev[0].lead_type === type, `${path}: one generate_lead (${type}) after the form service confirmed (${JSON.stringify(ev)})`);
      const keys = ev[0] ? Object.keys(ev[0]).filter(k => ev[0][k] !== undefined) : [];
      ok(keys.every(k => ['lead_type', 'inquiry_type', 'source_page'].includes(k)), `${path}: lead event carries the form type only, no personal data (${keys.join(', ')})`);
      ok(!errs.length, `${path}: no JS errors ` + errs.join('|'));
      await p.close();
    }
    const [p1] = await load(c, '/contact.html?sent=1&inquiry=white-label');
    const shownFirst = await p1.evaluate(() => !document.getElementById('inquirySent').classList.contains('d-none'));
    await p1.reload({ waitUntil: 'networkidle' }); await p1.waitForTimeout(300);
    ok(shownFirst && (await events(p1, 'generate_lead')).length === 0, 'confirmation shown, and reloading the page does not count the lead again');
    const [p2] = await load(c, '/contact.html');
    ok((await events(p2, 'generate_lead')).length === 0, 'just visiting the contact page is not a lead');
    await c.close(); }

  // No consent -> nothing recorded
  { const c = await ctx('denied'); const [p] = await load(c, '/contact.html?sent=1&inquiry=bulk');
    ok((await events(p, 'generate_lead')).length === 0, 'analytics declined: no lead event recorded'); await c.close(); }
  { const c = await ctx(null); const [p] = await load(c, '/book-service.html?success=true');
    ok((await events(p, 'generate_lead')).length === 0, 'no cookie choice yet: no lead event recorded'); await c.close(); }

  // Contact form puts the inquiry type into the confirmation redirect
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
