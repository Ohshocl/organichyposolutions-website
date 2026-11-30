// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// CONTACT INQUIRY FORM (QA 2026-11-29, D4). Bulk, wholesale and white-label inquiries used to
// dead-end at phone/email links. The form posts to the same form service as the booking form,
// which redirects back with ?sent=1 only after it has the message. Nothing is really sent here:
// external requests are blocked by tests/lib.js.
const { chromium } = require('./engine'); const { route } = require('./lib');
const fs = require('fs'), path = require('path');
const B = process.env.BASE_URL || 'http://localhost:8805';
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
(async () => {
  const b = await chromium.launch(); let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  const page = async (q) => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); await route(c);
    await c.addInitScript(() => { try { localStorage.setItem('analytics_consent', 'denied'); } catch (e) {} });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const posts = []; p.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
    await p.goto(B + '/contact.html' + q, { waitUntil: 'networkidle' }); return { c, p, errs, posts }; };

  { const { c, p, errs } = await page('');
    const f = await p.evaluate(() => { const f = document.getElementById('inquiryForm'); return f && { action: f.action, key: !!f.querySelector('[name=access_key]').value, required: [...f.querySelectorAll('[required]')].map(e => e.id), labelled: [...f.querySelectorAll('input:not([type=hidden]):not([name=botcheck]),select,textarea')].every(e => document.querySelector(`label[for="${e.id}"]`)) }; });
    ok(f && /api\.web3forms\.com\/submit/.test(f.action) && f.key, 'contact page has an inquiry form posting to the form service');
    ok(f && ['inq-type', 'inq-name', 'inq-email', 'inq-message'].every(id => f.required.includes(id)) && f.required.length === 4, `required: type, name, email, message only (${f && f.required.join(', ')})`);
    ok(f && f.labelled, 'every field has a visible label');
    ok(!errs.length, 'no JS errors ' + errs.join('|')); await c.close(); }

  { const { c, p, posts } = await page('');
    await p.click('#inq-submit'); await p.waitForTimeout(300);
    ok(!posts.length && p.url().endsWith('/contact.html'), 'empty form is not sent (browser asks for the required fields)');
    await c.close(); }

  { const { c, p } = await page('?type=white-label#inquiry');
    const v = await p.evaluate(() => [document.getElementById('inq-type').value, document.getElementById('inq-subject').value]);
    ok(v[0] === 'White label products' && /^White label products - /.test(v[1]), `?type=white-label preselects the type and the email subject (${v.join(' | ')})`);
    await c.close(); }

  { const { c, p } = await page('?type=bulk#inquiry');
    ok(await p.evaluate(() => document.getElementById('inq-type').value) === 'Bulk / wholesale order', '?type=bulk preselects "Bulk / wholesale order"');
    await c.close(); }

  { const { c, p } = await page('?sent=1#inquiry');
    const s = await p.evaluate(() => ({ msg: !document.getElementById('inquirySent').classList.contains('d-none'), formHidden: document.getElementById('inquiryForm').classList.contains('d-none') }));
    ok(s.msg && s.formHidden, 'after the form service redirects back (?sent=1): confirmation shown, form hidden');
    await c.close(); }

  const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  ok(/href="contact\.html\?type=white-label#inquiry"/.test(read('products.html')), 'products page white-label button opens the form with the type chosen');
  ok((read('hoclsds.html').match(/href="contact\.html\?type=bulk#inquiry"/g) || []).length === 2, 'SDS page "Bulk quote" links open the form with the type chosen');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0; await b.close();
})();
