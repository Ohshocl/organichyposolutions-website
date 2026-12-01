// Part of the OHS test suite. Run all with: node tests/run-all.js
// @engines: node (plain Node, no browser)
// CLAIMS SCAN: keeps product claims within the EPA registration (Sani-TEST, EPA
// Reg. No. 97801-1) and the Change Request Part G rules. See docs/approved-claims.md
// for the wording that IS allowed.
//
// Each rule below is a kind of claim that is not allowed on the site. Problems that
// existed when the scan was added are recorded per page in claims-baseline.json;
// they are reported but don't fail. A NEW occurrence fails, and a page/rule that has
// been fixed must be removed from the baseline (the list only shrinks).
// Re-record after a deliberate fix:  CLAIMS_WRITE_BASELINE=1 node tests/run-all.js claims
// Print every matching sentence:     CLAIMS_SHOW=1 node tests/claims.test.js
//
// Not scanned: labels/ (physical labels), hoclsds.html (the Safety Data Sheet page,
// kept as issued), tests/, docs/.
const fs = require('fs'), path = require('path');
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
const BASELINE_FILE = path.join(__dirname, 'claims-baseline.json');

const { RULES, ALLOW, allowed, textOf: textOfIn, splitSentences } = require('./claims-rules');
const textOf = f => textOfIn(f, ROOT);

const FILES = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && f !== 'hoclsds.html').sort()
  .concat(['templates/standard-nav.html', 'templates/standard-footer.html', 'shop/js/product-catalog.js', 'google-merchant-feed.txt'])
  .filter(f => fs.existsSync(path.join(ROOT, f)));


const found = {};   // file -> rule -> [sentences]
for (const f of FILES) {
  const sentences = splitSentences(textOf(f));
  for (const [rule, { re }] of Object.entries(RULES)) {
    const hits = sentences.filter(x => re.test(x) && !allowed(rule, x)).map(x => x.trim().slice(0, 200));
    if (hits.length) (found[f] = found[f] || {})[rule] = hits;
  }
}

if (process.env.CLAIMS_SHOW) {
  for (const [f, rules] of Object.entries(found)) for (const [r, hits] of Object.entries(rules)) hits.forEach(h => console.log(`${f} [${r}] ${h}`));
}
if (process.env.CLAIMS_WRITE_BASELINE) {
  const pages = {}; for (const [f, rules] of Object.entries(found)) pages[f] = Object.fromEntries(Object.entries(rules).map(([r, h]) => [r, h.length]).sort());
  fs.writeFileSync(BASELINE_FILE, JSON.stringify({ note: 'Claims that existed when recorded (count of sentences per page and rule). The test fails on any increase and on counts that dropped without updating this file. Re-record only after a deliberate fix: CLAIMS_WRITE_BASELINE=1 node tests/run-all.js claims', recorded: new Date().toISOString().slice(0, 10), pages }, null, 2) + '\n');
  console.log('Baseline written: ' + BASELINE_FILE);
}
const base = fs.existsSync(BASELINE_FILE) ? (JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')).pages || {}) : {};
const added = [], fixed = [];
for (const f of new Set([...Object.keys(found), ...Object.keys(base)])) {
  for (const r of Object.keys(RULES)) {
    const now = (found[f] && found[f][r] || []).length, was = (base[f] && base[f][r]) || 0;
    if (now > was) added.push(`${f} [${r}] ${now - was} new — ${RULES[r].why}\n      e.g. "${found[f][r][found[f][r].length - 1]}"`);
    if (now < was) fixed.push(`${f} [${r}] ${was} -> ${now}`);
  }
}
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
ok(FILES.length > 30, `scanned ${FILES.length} files`);
ok(ALLOW.every(a => a.rule in RULES && a.contains && a.reason), `every reviewed exception names a rule, a sentence and a reason (${ALLOW.length})`);
ok(!added.length, 'no new disallowed claims' + (added.length ? ':\n   ' + added.join('\n   ') : ''));
ok(!fixed.length, 'claims-baseline.json is up to date' + (fixed.length ? ' — fixed now, re-record the baseline:\n   ' + fixed.join('\n   ') : ''));
const remaining = {}; for (const rules of Object.values(base)) for (const [r, n] of Object.entries(rules)) remaining[r] = (remaining[r] || 0) + n;
console.log('INFO known claims still to fix: ' + (Object.entries(remaining).map(([r, n]) => `${r} ${n}`).join(', ') || 'none'));
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0;
