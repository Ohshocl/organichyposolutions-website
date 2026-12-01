// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// Add-to-cart stock check (QA 2026-11-30, F07): the check must use the EXACT variant
// being bought (retail, wholesale, or a subscription variant), the COMBINED quantity
// (what's already in the cart + what's being added, which can cross the wholesale
// threshold), allow backorder ("continue selling when out of stock"), and never block
// when stock is unknown. Same rules on the products page and the homepage Quick Add.
// Uses SIMULATED Shopify Storefront answers; it does not prove the live store's stock.
const B = process.env.BASE_URL || 'http://localhost:8805';
const path = require('path');
const { chromium } = require('./engine'); const { route } = require('./lib');
global.window = {}; const _log = console.log; console.log = () => {};
require(path.join(process.env.SITE_ROOT || path.join(__dirname, '..'), 'shop/js/product-catalog.js'));
console.log = _log;
const CATALOG = global.window.PRODUCT_CATALOG; delete global.window;
const USDA = '7418569752647', SERUM = '7249401348167', WIPES = '7249401315399';
const v = (id, tier) => String(CATALOG[id].shopifyVariants[tier]);
const OUT = { available: false, quantity: 0 }, BACKORDER = { available: true, quantity: 0, notInStock: true };

// scenario: { [variantId]: { available, quantity, notInStock } }; anything not listed: 100 in stock
function mockShopify(ctx, scenario, down) {
  return ctx.route('**/api/*/graphql.json', async r => {
    if (down) return r.fulfill({ status: 503, body: 'down' });
    let body = {}; try { body = JSON.parse(r.request().postData() || '{}'); } catch (e) {}
    const nodes = ((body.variables && body.variables.ids) || []).map(gid => {
      const p = CATALOG[gid.split('/').pop()]; if (!p) return null;
      const edges = Object.values(p.shopifyVariants).map(vid => { const s = scenario[String(vid)] || { available: true, quantity: 100 };
        return { node: { id: 'gid://shopify/ProductVariant/' + vid, title: 'x', availableForSale: s.available, quantityAvailable: s.quantity, currentlyNotInStock: s.notInStock === true, sku: '' } }; });
      return { id: gid, title: p.name, availableForSale: true, totalInventory: 0, variants: { pageInfo: { hasNextPage: false }, edges } };
    });
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { nodes } }) });
  });
}

(async () => {
  const b = await chromium.launch(); let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

  // Opens a page with a clean cart (Utah, no analytics), the given simulated stock, and
  // optionally some of the product already in the cart. Seeding uses localStorage only.
  async function open(page, scenario, opts = {}) {
    const c = await b.newContext({ viewport: { width: 1280, height: 900 } }); await route(c);
    await mockShopify(c, scenario, opts.down);
    await c.addInitScript(() => { try { if (!localStorage.getItem('ohsTestSeeded')) { localStorage.setItem('ohsTestSeeded', '1'); localStorage.setItem('analytics_consent', 'denied'); localStorage.setItem('ohsUserState', 'UT'); localStorage.setItem('ohsCart', '[]'); } } catch (e) { /* frame without storage */ } });
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(B + page, { waitUntil: 'networkidle' }); await p.waitForTimeout(600);
    await p.evaluate(async ([ids, inCart]) => {
      if (window.fetchInventory) await window.fetchInventory(ids);
      (inCart || []).forEach(([id, qty, sub]) => window.addToCart(id, qty, sub));
      window.__notes = []; const orig = window.showNotification;
      window.showNotification = function (m, t) { window.__notes.push(String(m)); return orig && orig.apply(this, arguments); };
    }, [[USDA, SERUM, WIPES], opts.inCart]);
    return { c, p, errs };
  }
  const qtyIn = (p, id, sub) => p.evaluate(([id, sub]) => window.getCartItems().filter(l => String(l.productId) === id && !!l.isSubscription === sub).reduce((n, l) => n + l.quantity, 0), [id, !!sub]);
  const notes = p => p.evaluate(() => window.__notes.join(' | '));

  // ---- products page: addToCartLocal ----
  async function productsAdd(scenario, id, qty, sub, opts) {
    const { c, p, errs } = await open('/products.html', scenario, opts);
    const before = await qtyIn(p, id, sub);
    await p.evaluate(([id, qty, sub]) => { productQuantities[id] = qty; const cb = document.getElementById('subscribe-' + id); if (cb) cb.checked = sub; addToCartLocal(id); }, [id, qty, !!sub]);
    const r = { added: (await qtyIn(p, id, sub)) - before, notes: await notes(p), errs };
    await c.close(); return r;
  }
  let r;
  r = await productsAdd({ [v(USDA, 'retail')]: OUT }, USDA, 25, false);
  ok(r.added === 25, `products: retail sold out but wholesale in stock, buying 25 (wholesale) is allowed (added ${r.added}; ${r.notes})`);
  r = await productsAdd({ [v(USDA, 'wholesale')]: OUT }, USDA, 25, false);
  ok(r.added === 0 && /out of stock/i.test(r.notes), `products: wholesale sold out, buying 25 is refused with a message (added ${r.added}; ${r.notes})`);
  r = await productsAdd({ [v(USDA, 'retail')]: BACKORDER }, USDA, 1, false);
  ok(r.added === 1, `products: backorder (keep selling at 0) can be added (added ${r.added}; ${r.notes})`);
  r = await productsAdd({ [v(USDA, 'wholesale')]: OUT }, USDA, 5, false, { inCart: [[USDA, 20, false]] });
  ok(r.added === 0 && /out of stock/i.test(r.notes), `products: 20 in cart + 5 more crosses into wholesale, which is sold out: refused (added ${r.added}; ${r.notes})`);
  r = await productsAdd({ [v(USDA, 'retail')]: { available: true, quantity: 10 } }, USDA, 3, false, { inCart: [[USDA, 8, false]] });
  ok(r.added === 0 && /Only 10 available/.test(r.notes) && /8 .*cart/.test(r.notes), `products: 8 in cart + 3 more is over the 10 in stock: refused, says what's in the cart (added ${r.added}; ${r.notes})`);
  r = await productsAdd({ [v(USDA, 'retailSubscription')]: OUT }, USDA, 2, true);
  ok(r.added === 0 && /out of stock/i.test(r.notes), `products: Subscribe & Save variant sold out: refused even though one-time is in stock (added ${r.added}; ${r.notes})`);
  r = await productsAdd({}, USDA, 2, true);
  ok(r.added === 2, `products: subscription in stock: added (added ${r.added}; ${r.notes})`);
  r = await productsAdd({}, USDA, 3, false, { down: true });
  ok(r.added === 3 && !r.errs.length, `products: Shopify unreachable (stock unknown): never blocks (added ${r.added}; errors ${r.errs.join('|')})`);

  // ---- homepage: Quick Add ----
  async function quickAdd(scenario, id, qty, sub, opts = {}) {
    const { c, p, errs } = await open('/index.html', scenario, opts);
    const before = await qtyIn(p, id, sub);
    // set quantity and Subscribe & Save through the card's own controls (its state is private)
    await p.evaluate(([id, qty, sub, inactive]) => {
      for (let i = 1; i < qty; i++) window.ohsQuickAddQty(id, 1);
      const cb = document.getElementById('qa-sub-' + id); if (cb && sub) { cb.checked = true; window.ohsToggleSub(id); }
      if (inactive) window.PRODUCT_CATALOG[id].status = 'coming-soon';
      window.ohsQuickAdd(id);
    }, [id, qty, !!sub, !!opts.inactive]);
    const r = { added: (await qtyIn(p, id, sub)) - before, notes: await notes(p), errs };
    await c.close(); return r;
  }
  r = await quickAdd({ [v(SERUM, 'retail')]: OUT }, SERUM, 1, false);
  ok(r.added === 0 && /out of stock/i.test(r.notes), `quick add: sold out is refused with a message (added ${r.added}; ${r.notes})`);
  r = await quickAdd({ [v(WIPES, 'wholesale')]: OUT }, WIPES, CATALOG[WIPES].wholesaleThreshold, false);
  ok(r.added === 0 && /out of stock/i.test(r.notes), `quick add: wholesale quantity with wholesale sold out: refused (added ${r.added}; ${r.notes})`);
  r = await quickAdd({ [v(WIPES, 'retail')]: BACKORDER }, WIPES, 2, false);
  ok(r.added === 2, `quick add: backorder can be added (added ${r.added}; ${r.notes})`);
  r = await quickAdd({ [v(WIPES, 'retail')]: { available: true, quantity: 4 } }, WIPES, 2, false, { inCart: [[WIPES, 3, false]] });
  ok(r.added === 0 && /Only 4 available/.test(r.notes), `quick add: 3 in cart + 2 more is over the 4 in stock: refused (added ${r.added}; ${r.notes})`);
  r = await quickAdd({}, WIPES, 1, false, { inactive: true });
  ok(r.added === 0, `quick add: a product that isn't for sale (isProductActive false) is refused (added ${r.added}; ${r.notes})`);
  r = await quickAdd({}, WIPES, 2, false, { down: true });
  ok(r.added === 2 && !r.errs.length, `quick add: Shopify unreachable (stock unknown): never blocks (added ${r.added}; errors ${r.errs.join('|')})`);

  // ---- one shared rule ----
  { const { c, p } = await open('/index.html', {});
    const same = await p.evaluate(() => typeof window.checkAddToCart === 'function' && /checkAddToCart/.test(String(window.ohsQuickAdd)));
    await c.close();
    const { c: c2, p: p2 } = await open('/products.html', {});
    const same2 = await p2.evaluate(() => typeof window.checkAddToCart === 'function' && /checkAddToCart/.test(String(addToCartLocal)) && !/stockStatusFor/.test(String(addToCartLocal)));
    await c2.close();
    ok(same && same2, 'both pages use the one shared window.checkAddToCart from shopify-client.js'); }

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
