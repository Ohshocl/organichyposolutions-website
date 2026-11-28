// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// RENDERED CLAIMS SCAN: claims.test.js reads the HTML source. Some text only exists
// after the page's JavaScript runs (product cards built from the catalog, modals,
// prices, filters). This suite loads every page in Chromium and checks the text the
// browser ends up with, hidden elements included (closed modals, collapsed FAQs),
// against the same rules (tests/claims-rules.js).
// A rendered claim fails unless its words are already in that page's source, the
// shared templates or the product catalog (where claims.test.js counts and holds it).
const { chromium } = require('./engine'); const { route } = require('./lib');
const fs = require('fs'), path = require('path');
const { RULES, allowed, textOf, splitSentences } = require('./claims-rules');
const B = process.env.BASE_URL || 'http://localhost:8805';
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
const norm = s => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
const SHARED = ['templates/standard-nav.html', 'templates/standard-footer.html', 'shop/js/product-catalog.js']
  .filter(f => fs.existsSync(path.join(ROOT, f))).map(f => norm(textOf(f, ROOT))).join(' ');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext(); await route(ctx);
  await ctx.addInitScript(() => { try { localStorage.setItem('ohsUserIntent', 'shop'); localStorage.setItem('ohsUserState', 'UT'); } catch (e) {} });
  const pg = await ctx.newPage();
  const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'hoclsds.html' && !f.startsWith('google')).sort();
  const problems = []; let scanned = 0;
  for (const p of pages) {
    const res = await pg.goto(`${B}/${p}`, { waitUntil: 'networkidle' }).catch(() => null);
    if (!res) continue; await pg.waitForTimeout(300);
    const text = await pg.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('script,style,noscript,template').forEach(e => e.remove()); return c.textContent.replace(/\s+/g, ' '); });
    scanned++;
    const own = norm(textOf(p, ROOT)) + ' ' + SHARED;
    for (const s of splitSentences(text)) for (const [rule, { re, why }] of Object.entries(RULES)) {
      if (!re.test(s) || allowed(rule, s)) continue;
      const m = s.match(re)[0];
      // Known if the claim's own words are in this page's source or the shared files
      // (counted and held by claims.test.js); otherwise a script added it.
      const known = own.includes(norm(m));
      if (!known) problems.push(`${p} [${rule}] "${s.trim().slice(0, 160)}" — ${why}`);
    }
  }
  let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  ok(scanned >= 30, `rendered ${scanned} pages`);
  ok(!problems.length, 'no disallowed claims added by page scripts' + (problems.length ? ':\n   ' + [...new Set(problems)].slice(0, 15).join('\n   ') : ''));
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0; await b.close();
})();
