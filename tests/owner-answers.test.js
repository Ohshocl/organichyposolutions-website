// Part of the OHS test suite. Run all with: node tests/run-all.js
// @engines: node (plain Node, reads files only)
// Owner answers (QA round 2, Brandon, 2026-12-03) that the site must keep following.
// Each check names the questionnaire item it comes from. labels/ is the printed label
// record and is not checked here.
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const ROOT = process.env.SITE_ROOT || path.join(__dirname, '..');
let fails = 0;
const ok = (c, m, d) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (!c && d ? ' — ' + d : '')); if (!c) fails++; };

let files;
try { files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n'); }
catch (e) { files = fs.readdirSync(ROOT); }
const site = files.filter(f => /\.(html|js|txt|xml|json)$/.test(f) && !/^(labels|tests|\.github|docs|node_modules)\//.test(f) && fs.existsSync(path.join(ROOT, f)));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const hits = (re) => site.flatMap(f => (read(f).match(re) || []).map(m => `${f}: ${m.slice(0, 80)}`));

// #8 USDA certificate (rule G7): no number, no dates, no record link, no download
ok(!hits(/Z-699995-2008|8150019050/g).length, '#8: no USDA certificate number anywhere on the site', hits(/Z-699995-2008|8150019050/g).join(' | '));
ok(!hits(/organic\.ams\.usda\.gov\/Integrity\/CP\/[^"' ]*/gi).length, '#8: no link to the certificate record (it is in the supplier\'s name)', hits(/organic\.ams\.usda\.gov\/Integrity\/CP\/[^"' ]*/gi).join(' | '));
ok(!hits(/usda organic\.pdf/gi).length && !fs.existsSync(path.join(ROOT, 'documents/certifications/usda organic.pdf')), '#8: the certificate PDF is not published or linked');
ok(!hits(/Valid through: January 1, 2026|Certified: April 26, 2022|Anniversary Date/g).length, '#8: no certificate dates');
ok(/organic\.ams\.usda\.gov\/integrity\//.test(read('science-certifications.html')) && /Certificate available upon request/.test(read('science-certifications.html')), '#8: science page says "Certificate available upon request" and links the USDA database search page');

// #13 "World's only" / "Patent pending": not on pages or listings with EPA products (rule G9)
const epaSurfaces = ['products.html', 'google-merchant-feed.txt', 'shop/js/product-catalog.js'];
for (const f of epaSurfaces) ok(!/world'?s (only|first)|world&#39;s only|patent/i.test(read(f)), `#13: no "world's only" / "patent pending" in ${f}`);

// 3a social-share preview
const SHARE = 'Mold remediation, HVAC duct cleaning and fogging services across Utah. Free assessment.';
const idx = read('index.html');
ok(idx.includes(`property="og:description" content="${SHARE}"`) && idx.includes(`name="twitter:description" content="${SHARE}"`), '3a: homepage share preview uses the approved text');
// 3b homepage top paragraph
ok(/We match the strength of our HOCl solution to the job: a stronger concentration for mold remediation, and a lighter everyday concentration for disinfection, HVAC and fogging services\./.test(idx), '3b: homepage top paragraph uses the approved sentence');
const hero = (idx.match(/<p class="hero-subtitle">[\s\S]*?<\/p>/) || [''])[0];
ok(!/harsh chemical/i.test(hero) && !/\bppm\b/i.test(hero), '3b: no "no harsh chemicals" and no ppm in the homepage top paragraph');

// 4 response times: same business day, next business day after hours
ok(!hits(/within 2 hours during business hours|respond within 2 hours|within 1 business day/gi).length, '4: no "within 2 hours" or "within 1 business day" promises', hits(/within 2 hours during business hours|respond within 2 hours|within 1 business day/gi).join(' | '));
ok(/same business day/.test(read('contact.html')) && /next business day/.test(read('contact.html')), '4: contact page promises same business day, next business day after hours');

// #2 mold jobs: walk through about an hour after fogging (service practice)
const moldPages = site.filter(f => /^mold-remediation[\w-]*\.html$/.test(f));
ok(moldPages.length >= 5, '#2: found the mold pages (' + moldPages.length + ')');
for (const f of moldPages) {
  const s = read(f);
  ok(!/\b2 hours\b|\btwo hours\b|2-hour|~2 hours|>2 Hours</i.test(s), `#2: ${f} has no 2-hour walk-through or re-entry promise`, (s.match(/.{0,40}(\b2 hours\b|\btwo hours\b|2-hour|2 Hours).{0,40}/i) || [''])[0]);
  ok(/about an hour after fogging/.test(s), `#2: ${f} says "about an hour after fogging"`);
}
ok(!/walk-through ready in about 2 hours/i.test(idx), '#2: homepage mold line has no 2-hour walk-through');
// #1 no EPA product claim attached to the fogging step
ok(!hits(/fogged with (our |the )?EPA[- ]registered/gi).length, '#1: no "fogged with our EPA-registered" wording', hits(/fogged with (our |the )?EPA[- ]registered/gi).join(' | '));

// #1 (approved 2026-12-07): the mold service is described without EPA product claims
for (const f of moldPages) {
  const s = read(f).replace(/<!-- =+ SDS SECTION[\s\S]*?(?=<!-- =+ CTA)/, '') // SDS data is a document excerpt
    .replace(/Founded Organic HypoSolutions to bring EPA-registered and USDA Certified Organic HOCl products/, ''); // company bio, not a service claim
  ok(!/EPA[- ]registered|EPA Registered|hospital disinfectant|EPA Reg\.? (No\.|#)|97801/i.test(s), `#1: ${f} makes no EPA product claim for the mold service`, (s.match(/.{0,50}(EPA[- ]registered|EPA Registered|hospital disinfectant|97801).{0,30}/i) || [''])[0]);
}
// PPE and re-entry wording stays (owner, 2026-12-08): "No PPE required" is on the label's allowed phrases.

// Residential sanitization uses the EPA-registered product (Anthony 2026-12-09; audit Q04):
// no USDA organic claims for that service (the SDS download blurb "EPA reg, USDA cert" is a document list)
for (const f of site.filter(f => /^residential-sanitization[\w-]*\.html$/.test(f))) {
  const s = read(f).replace(/EPA reg, USDA cert, efficacy data/g, '');
  ok(!/USDA|OTCO|Certified Organic/i.test(s) && /EPA-registered HOCl disinfectant/.test(s), `Q04: ${f} describes the EPA product, no USDA organic claims`, (s.match(/.{0,40}(USDA|OTCO|Certified Organic).{0,40}/i) || [''])[0]);
}

console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0;
