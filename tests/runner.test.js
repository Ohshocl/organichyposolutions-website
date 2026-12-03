// Part of the OHS test suite. Run all with: node tests/run-all.js
// @engines: node (plain Node, reads files only)
// TEST COVERAGE GUARD (QA 2026-11-30, F12): the Firefox/WebKit job used a hand-typed list of
// 15 suites, so new suites (inquiry, conversions, pricing, claims-rendered) never ran outside
// Chromium. Now every suite runs in every browser unless its header says otherwise. This suite
// makes sure that stays true:
//  1. The cross-browser job runs `run-all.js --cross-browser` with no suite names typed in.
//  2. Every "@engines:" label is chromium or node, with a reason in brackets.
//  3. A suite labelled "node" really doesn't open a browser (no dodging cross-browser runs).
//  4. A suite labelled "chromium" really does open a browser.
//  5. The suites that used to be missing now run cross-browser.
//  6. Tests also run after merges to main.
const fs = require('fs'), path = require('path');
const DIR = __dirname, ROOT = path.join(DIR, '..');
let fails = 0;
const check = (ok, msg, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}${!ok && detail ? ' — ' + detail : ''}`); if (!ok) fails++; };

const yml = fs.readFileSync(path.join(ROOT, '.github/workflows/tests.yml'), 'utf8');
const xb = yml.slice(yml.indexOf('cross-browser:'));
const runLines = xb.split('\n').filter(l => /node tests\/run-all\.js/.test(l)).map(l => l.trim());
check(runLines.length === 1 && /^run: node tests\/run-all\.js --cross-browser$/.test(runLines[0]),
  'cross-browser job runs every suite (--cross-browser), no hand-typed list', JSON.stringify(runLines));
check(/^\s+workflow_call:/m.test(yml) && /uses: \.\/\.github\/workflows\/tests\.yml/.test(fs.readFileSync(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8')),
  'tests also run after every merge to main (deploy.yml runs tests.yml before publishing; see release.test.js)');

const suites = fs.readdirSync(DIR).filter(f => f.endsWith('.test.js')).map(f => f.replace(/\.test\.js$/, ''));
const label = {};
for (const s of suites) {
  const src = fs.readFileSync(path.join(DIR, s + '.test.js'), 'utf8');
  const head = src.split('\n').slice(0, 20).join('\n');
  const m = head.match(/^\/\/\s*@engines:\s*(\S+)\s*(.*)$/m);
  const usesBrowser = /require\(['"]\.\/engine['"]\)|require\(['"]playwright['"]\)/.test(src);
  if (!m) { label[s] = 'all'; check(usesBrowser, `${s}: no label, so it must be a browser suite (runs in all 3 engines)`); continue; }
  label[s] = m[1];
  check(['chromium', 'node'].includes(m[1]) && /\(.+\)/.test(m[2]), `${s}: label "@engines ${m[1]}" is valid and gives a reason`, m[0]);
  if (m[1] === 'node') check(!usesBrowser, `${s}: labelled node and really opens no browser`);
  if (m[1] === 'chromium') check(usesBrowser, `${s}: labelled chromium and really is a browser suite`);
}
for (const s of ['inquiry', 'conversions', 'pricing', 'claims-rendered', 'checkout', 'cartlines', 'smoke']) {
  if (suites.includes(s)) check(label[s] === 'all', `${s} runs on Firefox and WebKit too`, `label: ${label[s]}`);
}
const counts = Object.values(label).reduce((a, l) => (a[l] = (a[l] || 0) + 1, a), {});
console.log(`Suites: ${suites.length} (all engines: ${counts.all || 0}, Chromium-only: ${counts.chromium || 0}, plain Node: ${counts.node || 0})`);
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll runner checks passed');
process.exit(fails ? 1 : 0);
