// Part of the OHS test suite. Run all with: node tests/run-all.js
// @engines: node (plain Node, reads the workflow files only)
// Release gate (audit A04): a commit on main is published only after the full
// test workflow passed on that same commit. Before this, deploy.yml ran on every
// push with no link to the tests, and a623a91 was published while its tests failed.
//
// GitHub Actions can't be run here, so this checks the workflow wiring that
// GitHub enforces: the deploy job "needs" the test workflow (a needed job that
// fails, is cancelled or is skipped stops the deploy), nothing overrides that
// with always()/failure()/!cancelled(), and every blocking test job really blocks.
const fs = require('fs'), path = require('path');
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
let fails = 0;
const ok = (c, m, d) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (!c && d ? ' — ' + d : '')); if (!c) fails++; };

/** Top-level jobs of a workflow: { name: block text } (jobs are 2-space indented keys under "jobs:"). */
function jobsOf(yml) {
  const lines = yml.slice(yml.search(/^jobs:\s*$/m)).split('\n').slice(1);
  const jobs = {}; let cur = null;
  for (const l of lines) {
    const m = l.match(/^  ([A-Za-z0-9_-]+):\s*$/);
    if (m) { cur = m[1]; jobs[cur] = ''; continue; }
    if (/^\S/.test(l)) break;                     // left the jobs: section
    if (cur) jobs[cur] += l + '\n';
  }
  return jobs;
}
/** A job-level key (4-space indent) value, or null. */
const key = (block, k) => { const m = block.match(new RegExp('^    ' + k + ':\\s*(.*)$', 'm')); return m ? m[1].trim() : null; };
const needsOf = block => {
  const v = key(block, 'needs'); if (!v) return [];
  return v.replace(/[\[\]]/g, '').split(',').map(s => s.trim()).filter(Boolean);
};
const stripComments = y => y.split('\n').map(l => l.replace(/(^|\s)#.*$/, '')).join('\n');

const deploy = stripComments(fs.readFileSync(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8'));
const tests = stripComments(fs.readFileSync(path.join(ROOT, '.github/workflows/tests.yml'), 'utf8'));
const dj = jobsOf(deploy), tj = jobsOf(tests);

// --- tests.yml can be called by deploy.yml
const onBlock = tests.slice(tests.search(/^on:/m), tests.search(/^permissions:|^jobs:/m));
ok(/^\s+workflow_call:/m.test(onBlock), 'tests.yml can be run by another workflow (workflow_call)');
ok(/^\s+pull_request:/m.test(onBlock), 'tests.yml still runs on every pull request');
ok(!/^\s+push:/m.test(onBlock), 'tests.yml has no separate push run (the deploy runs it, so main is not tested twice)');

// --- deploy.yml runs it on the same commit and waits for it
ok(/^\s+push:\s*\n\s+branches:\s*\[\s*main\s*\]/m.test(deploy), 'deploy.yml runs on push to main');
const testJob = Object.keys(dj).find(j => key(dj[j], 'uses') === './.github/workflows/tests.yml');
ok(!!testJob, 'deploy.yml runs the test workflow from the same commit (uses: ./.github/workflows/tests.yml)', Object.keys(dj).join(', '));
ok(testJob && !/^\s+with:|ref:/m.test(dj[testJob]), 'the tests are not pointed at another ref (they test exactly the commit being deployed)');

const publishJobs = Object.keys(dj).filter(j => /actions\/(deploy-pages|upload-pages-artifact)@/.test(dj[j]));
ok(publishJobs.length === 1, `exactly one job publishes to Pages (${publishJobs.join(', ') || 'none'})`);
/** Every job a job waits on, directly or through other jobs. */
const upstream = (j, seen = new Set()) => { for (const n of needsOf(dj[j] || '')) if (!seen.has(n)) { seen.add(n); upstream(n, seen); } return seen; };
for (const j of publishJobs) {
  ok(upstream(j).has(testJob), `"${j}" waits for the tests ("needs" ${testJob}, directly or via another job)`, 'needs: ' + needsOf(dj[j]).join(', '));
  for (const u of [j, ...upstream(j)]) {
    const cond = key(dj[u], 'if') || '';
    ok(!/always\(\)|failure\(\)|cancelled\(\)/.test(cond), `"${u}" has no always()/failure()/!cancelled() that would run it after failed tests`, cond);
    ok(!/^    continue-on-error:/m.test(dj[u] || ''), `"${u}" has no job-level continue-on-error`);
  }
}
ok(!/^    continue-on-error:/m.test(dj[testJob] || ''), 'the test job in deploy.yml is not allowed to fail');

// --- inside tests.yml, every gating job can actually fail the run
for (const [name, block] of Object.entries(tj)) {
  ok(!/^    continue-on-error:/m.test(block), `tests.yml "${name}": no job-level continue-on-error (it would hide a failure from the deploy gate)`);
  ok(!/^    if:/m.test(block), `tests.yml "${name}": runs unconditionally (no job-level if:)`);
}
// Every browser gates (audit Q14-09): no step anywhere in tests.yml is allowed to fail,
// and the cross-browser job really runs Firefox and WebKit
const reportOnly = [...tests.matchAll(/^\s+continue-on-error:\s*(.*)$/gm)].map(m => m[1].trim());
ok(!reportOnly.length, `no report-only steps in tests.yml (${reportOnly.join(' | ') || 'none'})`);
const xb = Object.entries(tj).find(([, b]) => /OHS_BROWSER/.test(b));
const engines = xb ? ((xb[1].match(/browser:\s*\[([^\]]*)\]/) || [])[1] || '').split(',').map(x => x.trim()) : [];
ok(['firefox', 'webkit'].every(e => engines.includes(e)), `Firefox and WebKit both run and gate (matrix: ${engines.join(', ') || 'none'})`);
ok(!/report only|outcome == 'failure'/i.test(xb ? xb[1] : ''), 'no step turns a browser failure into a warning');
ok(/run: node tests\/run-all\.js\s*$/m.test(tj.test || ''), 'the Chromium job runs the full suite (node tests/run-all.js), with no step allowed to fail');
ok(!/continue-on-error/.test(tj.test || ''), 'nothing in the Chromium job is report-only');

// --- stale commits are not published over newer ones
const latestJob = Object.keys(dj).find(j => /commits\/main/.test(dj[j]) && /github\.sha/.test(dj[j]));
ok(!!latestJob && publishJobs.every(j => upstream(j).has(latestJob)), 'the deploy first checks this commit is still the newest on main');

// --- least privilege: only the publishing job can write to Pages
const top = deploy.slice(deploy.search(/^permissions:/m), deploy.search(/^jobs:/m));
ok(!/pages:\s*write|id-token:\s*write/.test(top), 'no workflow-wide Pages/id-token write permission');
for (const [j, block] of Object.entries(dj)) if (!publishJobs.includes(j)) ok(!/pages:\s*write|id-token:\s*write/.test(block), `"${j}" can't write to Pages`);

console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0;
