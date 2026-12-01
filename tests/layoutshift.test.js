// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// @engines: chromium (measures CLS with Chrome's layout-shift PerformanceObserver API)
// LAYOUT SHIFT (CLS): Lighthouse measured CLS ~0.20 on every page (target <= 0.10).
// The cause was an always-running promo-banner shimmer that animated `left`, which
// re-runs layout on every frame. This suite keeps that from coming back:
//  1. No CSS @keyframes (stylesheets or inline <style>) may animate layout
//     properties (left/top/right/bottom/width/height/margin/padding/inset).
//     Animate transform or opacity instead.
//  2. The key pages, on a phone-sized screen, stay under CLS 0.05 over 5 seconds
//     (stricter than the 0.10 target: before the fix this measured ~0.065 here and
//     ~0.20 in Lighthouse, whose slow simulated phone lets more animation run)
//     (long enough for the 3-second banner animation to repeat).
const { chromium } = require('./engine'); const { route } = require('./lib');
const fs = require('fs'), path = require('path');
const B = process.env.BASE_URL || 'http://localhost:8805';
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
const LAYOUT = /^\s*(?:left|top|right|bottom|width|height|min-height|max-height|margin(?:-\w+)?|padding(?:-\w+)?|inset)\s*:/;
const css = [];
const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) { if (!/^(node_modules|tests|labels|\.git|docs)$/.test(e.name)) walk(p); }
  else if (/\.css$/.test(e.name)) css.push([path.relative(ROOT, p), fs.readFileSync(p, 'utf8')]);
  else if (/\.html$/.test(e.name)) { const s = fs.readFileSync(p, 'utf8'); (s.match(/<style[^>]*>[\s\S]*?<\/style>/gi) || []).forEach(b => css.push([path.relative(ROOT, p), b])); }
});
walk(ROOT);
const bad = [];
for (const [f, s] of css) {
  const re = /@keyframes\s+([\w-]+)\s*\{/g; let m;
  while ((m = re.exec(s))) {
    let depth = 1, i = re.lastIndex; while (depth && i < s.length) { if (s[i] === '{') depth++; else if (s[i] === '}') depth--; i++; }
    const body = s.slice(re.lastIndex, i - 1);
    body.split(/[;{}]/).forEach(decl => { if (LAYOUT.test(decl)) bad.push(`${f} @keyframes ${m[1]}: ${decl.trim()}`); });
  }
}
const PAGES = ['index.html', 'products.html', 'cart.html', 'calculator.html', 'book-service.html', 'commercial-residential-disinfection.html'];
(async () => {
  let fails = 0; const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };
  ok(css.length > 10, `read ${css.length} stylesheets / style blocks`);
  ok(!bad.length, 'no animation moves layout properties (use transform/opacity)' + (bad.length ? ':\n   ' + [...new Set(bad)].join('\n   ') : ''));
  const b = await chromium.launch();
  for (const p of PAGES) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await route(ctx);
    await ctx.addInitScript(() => {
      try { localStorage.setItem('ohsUserIntent', 'shop'); localStorage.setItem('ohsUserState', 'UT'); } catch (e) {}
      window.__cls = 0;
      new PerformanceObserver(l => l.getEntries().forEach(e => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: 'layout-shift', buffered: true });
    });
    const pg = await ctx.newPage();
    await pg.goto(`${B}/${p}`, { waitUntil: 'networkidle' }).catch(() => {});
    await pg.waitForTimeout(5000);
    const cls = await pg.evaluate(() => window.__cls);
    ok(cls <= 0.05, `${p}: layout shift ${cls.toFixed(3)} <= 0.05 over 5 s (phone)`);
    await ctx.close();
  }
  await b.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0;
})();
