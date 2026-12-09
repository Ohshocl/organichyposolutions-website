// Part of the OHS test suite. Run all with: node tests/run-all.js
// @engines: node (plain Node, checks the claim rules against example sentences)
// Positive and negative examples for the claim rules in claims-rules.js (audit 2026-12-08 Q11),
// so a rule that stops catching a known paraphrase, or starts flagging approved label wording,
// fails here before it can miss or block a page.
const { RULES } = require('./claims-rules');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const MUST_MATCH = {
  'dual-certification': [
    'HOCl supports those operations with a single certified product that covers both EPA-registered disinfection and USDA Organic compliance.',
    'Both Certifications — One Product',
    'No other provider in Utah offers both from a single product.',
    'It covers both EPA-registered disinfection and USDA organic needs.',
    'OHS HOCl is USDA Certified Organic and EPA Registered.',
    'Our dual-certified solution',
  ],
  'organic-pesticidal': ['USDA Certified Organic HOCl disinfectant', 'an organic sanitizer for kitchens'],
  'exclusivity': ["The world's only HOCl", 'No other provider in Utah offers this', 'Patent pending formula'],
  'safety-absolute': ['completely safe for kids', 'non-toxic formula', 'zero risk', 'treats pet-contact surfaces without any risk to your animals', 'or any risk to respiratory-sensitive horses'],
  'kills-mold': ['kills mold on contact', 'prevents mold growth'],
};
const MUST_NOT_MATCH = {
  'dual-certification': [
    'Our EPA-registered disinfectant (EPA Reg. No. 97801-1) is the product for disinfection, used as its label directs. Our USDA Certified Organic cleaner is a separate product for everyday cleaning.',
    'OHS offers two separate HOCl product lines: an EPA-registered disinfectant and a USDA Certified Organic cleaner.',
  ],
  // Approved EPA label phrases (docs/approved-claims.md) must never be flagged
  'safety-absolute': ['can use HOCl without risk to their organic status', 'Contains no toxic chemicals', 'No harsh fumes', 'Use without gloves', 'Worry free use in baby rooms and nurseries', 'No worries about pet licking after cleaning'],
  'kills-mold': ['Cleans mold and mildew stains'],
  'exclusivity': ['OHS offers two separate HOCl product lines'],
};
for (const [rule, list] of Object.entries(MUST_MATCH)) for (const s of list) ok(RULES[rule].re.test(s), `${rule} catches: "${s.slice(0, 70)}"`);
for (const [rule, list] of Object.entries(MUST_NOT_MATCH)) for (const s of list) ok(!RULES[rule].re.test(s), `${rule} allows: "${s.slice(0, 70)}"`);
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0;
