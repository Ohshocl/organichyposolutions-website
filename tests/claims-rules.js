// Part of the OHS test suite (shared by claims.test.js and claims-rendered.test.js; not a suite itself).
// The claim rules, the reviewed exceptions and the page-text extractor.
const fs = require('fs'), path = require('path');

const RULES = {
  'kill-time': {
    why: 'EPA label: 10-minute wet contact time. No seconds-long kill or disinfection times.',
    re: /\b(?:10|ten)[- ]second|\b\d+\s?[-–]\s?\d+\s?sec(?:ond)?s?\b|under 30 seconds|within \d+[- ]?seconds?|seconds? (?:kill|contact)|instant(?:ly)? (?:kill|disinfect)/i
  },
  'unlisted-organism': {
    why: 'EPA label organisms: Staphylococcus aureus, Pseudomonas aeruginosa, Human Coronavirus 229E only.',
    re: /\b(?:MRSA|VRE|C\.? ?diff(?:icile)?|noroviru\w*|influenza|avian flu|bird flu|hepatitis|E\.? ?coli|salmonella|listeria|superbugs?|(?<!insecticide, )fung(?:i|al)\b|(?<!insecticide, )fungicid\w*|sporicid\w*|aspergillus|penicillium|fusarium|ringworm|dermatophytes?|SARS-CoV-2|COVID(?:-19)?|mycotoxins?|aflatoxins?|RSV|strep(?:tococc\w*)?|campylobacter|toxoplasma|pasteurella|giardia|enterococc\w*|botrytis|pythium|powdery mildew|fire blight|newcastle disease|mastitis|BRD|tuberculosis|legionella|klebsiella|acinetobacter|candida|rhinovirus|rotavirus|measles|HPAI|PEDv|parvo\w*|biofilms?|wild yeast)\b|\bspores?\b/i
  },
  'kills-mold': {
    why: 'No mold-killing claims. Allowed: "cleans mold and mildew stains" (EPA label cleaning directions).',
    re: /\b(?:kill\w*|eliminat\w*|destroy\w*|eradicat\w*|prevent\w*)\b[^.]{0,30}\bmo(?:u)?ld\b/i
  },
  'fda-medical': {
    why: 'No FDA approval / wound / eye / medical-device claims (not covered by the EPA registration; no FDA clearance for this product).',
    re: /FDA[- ](?:approv\w*|cleared)|cleared for|\bwounds?\b|eye (?:drops|irrigation|cleaning)|medical device disinfection/i
  },
  'safety-absolute': {
    why: '40 CFR 156.10(a)(5): no "safe", "non-toxic", "harmless" claims. Use label phrases: "Contains no toxic chemicals", "No harsh fumes", "Mild", "Use without gloves", "Worry free use in baby rooms and nurseries".',
    re: /\b100% safe|completely safe|\bsafe (?:for|to|around|in)\b(?! surfaces? (?:of|that))|\bnon-?toxic\b|zero risk|\bno (?:health )?risk\b|chemical-free|(?:food|pet|family|child|baby|kid)[- ]safe\b|safety rating|safe for inhalation|food[- ]contact[- ]safe|toxic fumes|not at risk|no respiratory hazard|no VOCs?\b|without (?:any )?risk to (?:your |the |our )?(?:animals?|pets?|horses?|livestock|family|famil(?:y|ies)|children|kids|babies)|any risk to (?:respiratory|animals?|pets?|horses?)/i
  },
  'comparison': {
    why: 'No efficacy comparisons with bleach or other products, star ratings, or resistance claims (not on the EPA label).',
    re: /\b\d+\s?[-–]?\s?\d*\s?x (?:more|faster|stronger|superior|better)\b|\b\d+ times (?:more|faster|stronger)|(?:more effective|faster|stronger|safer) than (?:bleach|traditional|conventional)|cannot develop resistance|no (?:antimicrobial )?resistance|resistance development|growing resistance|cannot adapt|★|\b(?:conventional|traditional) vs\.?\s|\bvs\.? (?:conventional|traditional|bleach)\b|(?:conventional|traditional) [\w ]{0,40}(?:harsh|hazardous|harmful|toxic)\b/i
  },
  'organic-pesticidal': {
    why: 'The USDA Certified Organic line is not EPA-registered: no disinfectant / antimicrobial / sanitizer / germ-killing claims for it.',
    re: /\borganic (?:disinfect\w*|antimicrobial\w*|sanitiz\w*|germ\w*)|USDA (?:Certified )?Organic (?:HOCl )?(?:[\w-]+ ){0,3}?(?:disinfect\w*|antimicrobial\w*|sanitiz\w*)/i
  },
  'dual-certification': {
    why: 'EPA registration and USDA organic certification belong to different product lines; never present one product as both.',
    re: /both EPA registration AND USDA|dual[- ]certified|EPA \+ USDA|triple[- ]certif\w*|only disinfectant with both|USDA (?:Certified )?Organic,\s+EPA[- ]Registered|EPA[- ]Registered,\s+USDA (?:Certified )?Organic|\b(?:is|are) USDA (?:Certified )?Organic (?:and|&) EPA[- ]Registered|single (?:certified )?product (?:that )?covers both|(?:both|two) certifications\s*(?:—|–|-)\s*one product|offers both from a single product|covers both EPA[- ]registered[^.]{0,60}USDA/i
  },
  'epa-certified': {
    why: 'EPA registers pesticide products; it does not certify them. Say "EPA-registered" (EPA Reg. No. 97801-1).',
    re: /EPA[- ]certified|EPA certification/i
  },
  'exclusivity': {
    why: '"World\'s only", "Utah\'s only", "no other company" and "patent pending" need proof on file (Brandon backlog item 13).',
    re: /world'?s (?:only|first)|(?:Utah|the state|Wasatch Front)'?s only\b|\bthe only (?:organic|USDA|dual|disinfect|sanitiz|HOCl)|no other (?:mold|company|provider|sanitiz|disinfect)\w*|patent[- ]pending/i
  },
  'unverified-badge': {
    why: 'WHO, FSIS and FCN 1811 credentials pending verification (FCN 1811 belongs to IET/EcoloxTech; FSIS use depends on conditions).',
    re: /WHO Essential Medicine|FSIS (?:compliant|approved|compliance)|FCN\s?(?:No\.\s?)?1811/i
  }
};

// Reviewed exceptions (tests/claims-allow.json): sentences that look like a claim but aren't
const ALLOW_FILE = path.join(__dirname, 'claims-allow.json');
const ALLOW = fs.existsSync(ALLOW_FILE) ? JSON.parse(fs.readFileSync(ALLOW_FILE, 'utf8')).allow || [] : [];
const allowed = (rule, sentence) => ALLOW.some(a => a.rule === rule && sentence.includes(a.contains));

function textOf(file, ROOT) {
  let s = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (file.endsWith('.html')) {
    // Text search engines and social cards show: <title>, meta descriptions, alt text, JSON-LD.
    const extra = [];
    s.replace(/<meta\b[^>]*\bcontent="([^"]*)"[^>]*>/gi, (m, c) => { if (/name="(?:description|keywords|twitter:[a-z]+)"|property="og:[a-z]+"/i.test(m)) extra.push(c + '.'); return m; });
    s.replace(/\balt="([^"]+)"/gi, (m, c) => { extra.push(c + '.'); return m; });
    s.replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi, (m, c) => { extra.push(c.replace(/[{}\[\]"]/g, ' ').replace(/,\s/g, '. ')); return m; });
    s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
         .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&rsquo;/g, "'").replace(/&mdash;/g, '—');
    s += ' ' + extra.join(' ').replace(/&amp;/g, '&').replace(/&mdash;/g, '—');
  }
  return s.replace(/\s+/g, ' ');
}

module.exports = { RULES, ALLOW, allowed, textOf, splitSentences: t => t.split(/(?<=[.!?|])\s+/) };
