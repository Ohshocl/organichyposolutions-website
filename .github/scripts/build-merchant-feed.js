// GOOGLE MERCHANT FEED, generated from the product catalog.
//
//   node .github/scripts/build-merchant-feed.js          rewrite google-merchant-feed.txt
//   node .github/scripts/build-merchant-feed.js --check  exit 1 if the file is out of date
//
// shop/js/product-catalog.js is the ONE source of product data (names, prices, SKUs,
// images, certifications, state restrictions). The feed used to be typed by hand and
// drifted: all 8 image links pointed to files that never existed, the wipes were listed
// at the wholesale price, 4 IDs didn't match the Shopify SKUs, and the wipes and serum
// were called "USDA Certified" although the catalog doesn't certify them (QA 2026-11-29).
// tests/units.test.js runs --check, so an edited catalog without a regenerated feed fails CI.
//
// Rules:
// - one row per ACTIVE product (no coming-soon, no subscriptions: retail price only)
// - id / mpn = the Shopify retail SKU; price = catalog retail price (matches the site and Shopify)
// - "USDA Certified Organic" only for products whose catalog type is usda-only
// - image must be a real PNG/JPEG/WebP file on the site, or the product is LEFT OUT with a
//   reason (Google rejects items without a valid image; e.g. the 1 gal organic image is a PDF)
// - no shipping column: shipping is calculated at checkout in Shopify (not free), so Merchant
//   Center must take rates from its account shipping settings / the Shopify channel, never from
//   a price typed here. Utah-only shipping for EPA products is enforced by Shopify's
//   'EPA – Utah only' delivery profile and the site's cart.
// - shipping_label (a label, not a price): 'utah-only' for products the catalog restricts to
//   Utah (restrictions.states = ['UT'], i.e. the EPA products), 'nationwide' for everything else.
//   Merchant Center's shipping policies use these labels so Google shows EPA products to Utah
//   shoppers only (Brandon, 2026-12-03).
// - no GTIN: identifier_exists = no (brand + MPN identify the product)
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SITE = 'https://organichyposolutions.com/';
const OUT = path.join(ROOT, 'google-merchant-feed.txt');

// Feed-only fields the catalog doesn't carry (Google taxonomy, grouping)
const META = {
  epa:              { category: 'Home & Garden > Household Supplies > Household Cleaning Supplies', type: 'Cleaner & Disinfectant' },
  'usda-only':      { category: 'Home & Garden > Household Supplies > Household Cleaning Supplies', type: 'Organic Cleaner' },
  'non-registered': { category: 'Home & Garden > Household Supplies > Household Cleaning Supplies', type: 'Cleaner' },
};
const BY_USE = [  // first match wins, on the product name
  [/laundry/i, { category: 'Home & Garden > Household Supplies > Laundry Supplies', type: 'Laundry Booster' }],
  [/wipes/i,   { category: 'Home & Garden > Household Supplies > Household Cleaning Supplies', type: 'Cleaning Wipes' }],
  [/serum|skin/i, { category: 'Health & Beauty > Personal Care > Cosmetics > Skin Care', type: 'Skin Care' }],
];

function loadCatalog() {
  const ctx = { window: {}, console: { log() {}, warn() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'shop/js/product-catalog.js'), 'utf8'), ctx);
  return ctx.window;
}
function imageProblem(rel) {
  const f = path.join(ROOT, rel);
  if (!fs.existsSync(f)) return 'image file missing';
  const b = fs.readFileSync(f).subarray(0, 12);
  const png = b[0] === 0x89 && b[1] === 0x50, jpg = b[0] === 0xff && b[1] === 0xd8, webp = b.toString('latin1', 8, 12) === 'WEBP';
  return png || jpg || webp ? null : 'image is not a PNG/JPEG/WebP (' + b.toString('latin1', 0, 4).replace(/[^\x20-\x7e]/g, '?') + ')';
}
const clean = s => String(s || '').replace(/[\t\r\n]+/g, ' ').trim();
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const utahOnly = p => { const s = p.restrictions && p.restrictions.states; return Array.isArray(s) && s.length === 1 && s[0] === 'UT'; };

function build() {
  const w = loadCatalog();
  const active = Object.values(w.PRODUCT_CATALOG).filter(p => (w.isProductActive ? w.isProductActive(p) : p.status === 'active'));
  const cols = ['id', 'title', 'description', 'link', 'image_link', 'availability', 'price', 'brand', 'condition', 'identifier_exists', 'mpn',
                'google_product_category', 'product_type', 'shipping_weight', 'shipping_label', 'item_group_id'];
  const rows = [], skipped = [];
  for (const p of active) {
    const problem = imageProblem(p.image);
    if (problem) { skipped.push({ id: p.id, name: p.name, reason: problem + ': ' + p.image }); continue; }
    const sku = p.skus && p.skus.retail, price = p.pricing && p.pricing.retail;
    if (!sku || typeof price !== 'number') { skipped.push({ id: p.id, name: p.name, reason: 'no retail SKU or price in the catalog' }); continue; }
    const meta = (BY_USE.find(([re]) => re.test(p.name)) || [null, META[p.type] || META['non-registered']])[1];
    rows.push({
      id: sku, title: clean(p.name), description: clean(p.description), link: SITE + 'products.html',
      image_link: SITE + p.image.split('/').map(encodeURIComponent).join('/'), availability: 'in stock',
      price: price.toFixed(2) + ' USD', brand: 'Organic HypoSolutions', condition: 'new', identifier_exists: 'no', mpn: sku,
      google_product_category: meta.category, product_type: meta.type,
      shipping_weight: p.weight ? p.weight + ' lb' : '', shipping_label: utahOnly(p) ? 'utah-only' : 'nationwide',
      item_group_id: 'ohs-' + slug(p.shortName || p.name),
    });
  }
  const text = [cols.join('\t')].concat(rows.map(r => cols.map(c => clean(r[c])).join('\t'))).join('\n') + '\n';
  return { text, rows, skipped, active };
}

if (require.main === module) {
  const { text, rows, skipped } = build();
  const check = process.argv.includes('--check');
  const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  skipped.forEach(s => console.log(`LEFT OUT ${s.name} (${s.id}): ${s.reason}`));
  if (check) {
    if (current !== text) { console.log('google-merchant-feed.txt is out of date: run node .github/scripts/build-merchant-feed.js'); process.exit(1); }
    console.log(`google-merchant-feed.txt is up to date (${rows.length} products)`);
  } else {
    fs.writeFileSync(OUT, text);
    console.log(`Wrote google-merchant-feed.txt: ${rows.length} products`);
  }
}
module.exports = { build };
