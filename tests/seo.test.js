// Part of the OHS test suite. Run all with: node tests/run-all.js
// @engines: node (plain Node, no browser)
// SEO URL CHECKS (QA M10). Google Search Console showed pages left out of the index.
// Two mold city pages had canonical links to URLs that don't exist (404), which tells
// Google to index a missing page instead. This suite checks, for every public page:
//  - exactly one <link rel="canonical">, pointing to the page itself
//  - og:url (if present) matches the canonical
//  - every organichyposolutions.com URL in its JSON-LD points to a real file
//  - JSON-LD is valid JSON, and every Product has offers/review/aggregateRating
//  - the sitemap lists only real files, and every public page except utility ones
//  - no orphan pages: every public page is linked from at least one other page
// Not checked: cart.html (noindex on purpose), hoclsds.html (SDS, kept as issued),
// google*.html (Search Console verification).
const fs = require('fs'), path = require('path');
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
const SITE = 'https://organichyposolutions.com/';
const SKIP = f => f === 'cart.html' || f === 'hoclsds.html' || f.startsWith('google');
const exists = u => { if (!u.startsWith(SITE)) return true; let p = decodeURI(u.slice(SITE.length).split(/[?#]/)[0]); if (!p || p.endsWith('/')) p += 'index.html'; return fs.existsSync(path.join(ROOT, p)); };
const self = f => f === 'index.html' ? SITE : SITE + f;
const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !SKIP(f)).sort();
const problems = [];
for (const f of pages) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const can = [...s.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"/gi)].map(m => m[1]);
  if (can.length !== 1) problems.push(`${f}: ${can.length} canonical links (need exactly 1)`);
  else if (can[0] !== self(f)) problems.push(`${f}: canonical is ${can[0]}, should be ${self(f)}`);
  const og = (s.match(/<meta\s+property="og:url"\s+content="([^"]+)"/i) || [])[1];
  if (og && og !== self(f)) problems.push(`${f}: og:url is ${og}, should be ${self(f)}`);
  for (const b of s.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/gi) || []) {
    // Google requires offers, review or aggregateRating on every Product (Search Console
    // flagged the homepage's white-label entry, which had none).
    const json = b.replace(/^<script[^>]*>|<\/script>$/g, '');
    try { (function walk(o) { if (Array.isArray(o)) return o.forEach(walk); if (!o || typeof o !== 'object') return;
      if (o['@type'] === 'Product' && !o.offers && !o.review && !o.aggregateRating) problems.push(`${f}: JSON-LD Product "${o.name}" has no offers, review or aggregateRating`);
      Object.values(o).forEach(walk); })(JSON.parse(json)); } catch (e) { problems.push(`${f}: JSON-LD is not valid JSON (${e.message.slice(0, 60)})`); }
    for (const m of b.matchAll(/"(https:\/\/organichyposolutions\.com\/[^"]*)"/g))
      if (!/\.(png|jpe?g|webp|svg|gif|pdf)$/i.test(m[1]) && !exists(m[1])) problems.push(`${f}: JSON-LD link to missing page ${m[1]}`);
  }
}
const sm = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
locs.filter(u => !exists(u)).forEach(u => problems.push(`sitemap.xml lists a missing page: ${u}`));
pages.filter(f => !locs.includes(self(f))).forEach(f => problems.push(`sitemap.xml is missing ${self(f)}`));
// No orphan pages: Search Console listed 13 city pages as "Discovered - currently not
// indexed" (never crawled). Nothing linked to them; Google only knew them from the sitemap.
const linkedFrom = {};
for (const f of pages.concat(['templates/standard-nav.html', 'templates/standard-footer.html'])) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of s.matchAll(/href="(?:https:\/\/organichyposolutions\.com)?\/?([\w.-]+\.html)(?:[?#][^"]*)?"/g)) if (m[1] !== f) (linkedFrom[m[1]] = linkedFrom[m[1]] || new Set()).add(f);
}
pages.filter(f => f !== 'index.html' && !linkedFrom[f]).forEach(f => problems.push(`${f} is not linked from any other page (orphan: Google may never crawl it)`));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
ok(pages.length > 30, `checked ${pages.length} public pages and ${locs.length} sitemap URLs`);
ok(!problems.length, 'canonical, og:url, JSON-LD and sitemap URLs are correct' + (problems.length ? ':\n   ' + problems.join('\n   ') : ''));
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0;
