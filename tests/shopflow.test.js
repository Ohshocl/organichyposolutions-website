// Part of the OHS browser test suite. Run all with: node tests/run-all.js
// Shopper journeys end to end with real clicks (QA 2026-12-03), in every engine:
//  1. Utah + "EPA Registered" filter, then the shipping state changes to Colorado: only the
//     incompatible filter is removed (URL too), compatible filters stay, the shopper is told
//     why, and all 6 eligible products show at once. Back to Utah: both EPA items return.
//  2. Clean session, no state: search "wipes", add one $15.99 pack, open the cart panel,
//     View Cart & Checkout -> cart page opens with no state pop-up (nothing in the cart is
//     Utah-only), neutral tax label, Secure Checkout hands Shopify exactly variant:1.
//  3. Colorado: retail (1 pack) and wholesale (20 packs) hand-offs carry the right variant,
//     quantity and price; tax label is not "Utah".
//  4. No state + a Utah-only item: the cart page asks for the state, checkout does not proceed.
// Shopify itself is never contacted: the hand-off URL is read from the request, which the
// test harness blocks (no cart or order is created).
const { chromium } = require('./engine'); const { route } = require('./lib');
const B = process.env.BASE_URL || 'http://localhost:8805';
const WIPES = '7249401315399', EPA = '7249401053255';
const WIPES_RETAIL = '41829069619271', WIPES_WHOLESALE = '41829069684807';

(async () => {
  const b = await chromium.launch(); let fails = 0;
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

  async function fresh(state, vp) {
    const c = await b.newContext({ viewport: vp || { width: 1280, height: 900 } }); await route(c);
    await c.addInitScript(st => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.clear(); localStorage.setItem('analytics_consent', 'denied'); if (st) localStorage.setItem('ohsUserState', st); }, state || null);
    const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    const shop = []; c.on('request', r => { if (/myshopify\.com\/cart\//.test(r.url())) shop.push(r.url()); });
    return { c, p, errs, shop };
  }
  const shown = p => p.evaluate(() => Array.from(document.querySelectorAll('#productSections [data-card-for]')).filter(x => !x.hidden && !x.closest('section[hidden]')).map(x => x.getAttribute('data-card-for')));
  const stateModalOpen = p => p.evaluate(() => Array.from(document.querySelectorAll('#globalStateModal, #stateModal, .state-modal')).some(m => m.classList.contains('show') || (getComputedStyle(m).display !== 'none' && m.offsetParent !== null)));
  const setState = async (p, code) => { await p.evaluate(s => window.setUserState(s), code); await p.waitForTimeout(500); };

  // ---------------------------------------------------------------- 1. state change vs filters
  { const { c, p, errs } = await fresh('UT');
    await p.goto(B + '/products.html?cert=epa', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
    ok((await shown(p)).length === 2, 'Utah + EPA Registered: the 2 EPA products');
    await setState(p, 'CO');
    const r = await p.evaluate(() => ({ url: location.search, cert: document.getElementById('filterCert').value, status: document.getElementById('filterStatus').textContent, empty: !document.getElementById('filterEmpty').hidden, notice: (n => n && !n.hidden ? n.textContent : '')(document.getElementById('filterNotice')) }));
    ok(r.cert === '' && !/cert=/.test(r.url), `switch to Colorado: EPA filter removed from the controls and the URL (url "${r.url}")`);
    ok((await shown(p)).length === 6 && !r.empty && /Showing all 6 products/.test(r.status), `Colorado: all 6 eligible products shown at once, no empty page ("${r.status}")`);
    ok(/EPA Registered products ship to Utah addresses only/.test(r.notice) && /Colorado/.test(r.notice), `shopper is told why ("${r.notice}")`);
    ok(await p.evaluate(() => { const n = document.getElementById('filterNotice'); return !!n && n.getAttribute('role') === 'status'; }), 'the notice is announced to screen readers (role=status)');
    await setState(p, 'UT');
    const ids = await shown(p);
    ok(ids.length === 8 && ids.includes(EPA) && ids.includes('7249401086023'), `back to Utah: both EPA items available again (${ids.length} shown)`);
    ok(await p.evaluate(() => Array.from(document.getElementById('filterCert').options).some(o => o.value === 'epa' && /\(2\)/.test(o.textContent))), 'back to Utah: "EPA Registered (2)" can be chosen again');
    ok(await p.evaluate(() => !document.getElementById('filterNotice') || document.getElementById('filterNotice').hidden), 'back to Utah: the notice is gone');
    ok(!errs.length, 'no page errors ' + errs.join('|')); await c.close(); }

  { const { c, p, errs } = await fresh('UT');
    await p.goto(B + '/products.html?q=gallon&cert=epa&sort=price-desc&view=all', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
    await setState(p, 'CO');
    const q = new URLSearchParams(await p.evaluate(() => location.search));
    ok(q.get('q') === 'gallon' && q.get('sort') === 'price-desc' && q.get('view') === 'all' && !q.get('cert'), `compatible filters kept (search, sort, view), only the EPA filter dropped (${await p.evaluate(() => location.search)})`);
    ok(await p.inputValue('#filterSearch') === 'gallon' && await p.inputValue('#filterSort') === 'price-desc', 'controls still show the kept filters');
    const ids = await shown(p);
    ok(ids.length > 0 && ids.every(id => id !== EPA && id !== '7249401086023'), `Colorado gallon search shows only nationwide gallon products (${ids.length})`);
    await p.selectOption('#filterSort', 'price-asc'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => !document.getElementById('filterNotice') || document.getElementById('filterNotice').hidden), 'the notice clears once the shopper changes a filter');
    ok(!errs.length, 'no page errors ' + errs.join('|')); await c.close(); }

  { const { c, p } = await fresh('UT');
    await p.goto(B + '/products.html?category=laundry', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
    await setState(p, 'CO');
    ok(/category=laundry/.test(await p.evaluate(() => location.search)) && await p.evaluate(() => !document.getElementById('filterNotice') || document.getElementById('filterNotice').hidden), 'a filter that still matches in Colorado (Laundry) is kept, with no notice');
    await c.close(); }

  // ---------------------------------------------------------------- 2. clean session, no state, wipes
  async function openCartPanel(p) {
    const floating = p.locator('#floatingCartBtn');
    if (await floating.isVisible().catch(() => false)) await floating.click();
    else await p.evaluate(() => window.toggleCart());
    await p.waitForTimeout(500);
  }
  async function checkout(c, p, shop) {
    let popup = null; const onPage = np => { popup = np; }; c.on('page', onPage);
    await p.click('#checkoutBtn'); await p.waitForTimeout(2500); c.off('page', onPage);
    return { popup, url: shop[shop.length - 1] || '' };
  }
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const tag = vp.width < 500 ? 'phone' : 'desktop';
    const { c, p, errs, shop } = await fresh(null, vp);
    await p.goto(B + '/index.html', { waitUntil: 'networkidle' });
    await p.goto(B + '/products.html', { waitUntil: 'networkidle' });
    await p.fill('#filterSearch', 'wipes'); await p.waitForTimeout(500);
    ok(JSON.stringify(await shown(p)) === JSON.stringify([WIPES]), `${tag}, no state: search "wipes" finds the wipes`);
    await p.locator(`[data-card-for="${WIPES}"] button:has-text("Add to Cart")`).first().click(); await p.waitForTimeout(500);
    const line = await p.evaluate(() => JSON.parse(localStorage.getItem('ohsCart') || '[]'));
    ok(line.length === 1 && line[0].quantity === 1 && line[0].price === 15.99 && String(line[0].variantId) === WIPES_RETAIL, `${tag}: one pack added at $15.99, retail variant ${WIPES_RETAIL}`);
    ok(!(await stateModalOpen(p)), `${tag}: adding a nationwide item does not ask for a state`);
    await openCartPanel(p);
    await p.locator('#cartPreview button:has-text("View Cart & Checkout")').click({ timeout: 5000 });
    await p.waitForURL(/cart\.html/, { timeout: 5000 }).catch(() => {});
    await p.waitForLoadState('networkidle').catch(() => {}); await p.waitForTimeout(600);
    ok(/cart\.html$/.test(p.url()), `${tag}: View Cart & Checkout opens the cart page (${p.url().replace(B, '')})`);
    ok(!(await stateModalOpen(p)), `${tag}: cart page does not block a nationwide-only cart with a state pop-up`);
    ok(await p.locator('#checkoutBtn').isVisible(), `${tag}: Secure Checkout is visible and usable`);
    const tax = await p.evaluate(() => document.getElementById('cartSummary').textContent);
    ok(/Tax at Checkout/.test(tax) && !/Utah Tax/.test(tax), `${tag}: tax label is destination-neutral`);
    const { url } = await checkout(c, p, shop);
    ok(new RegExp(`/cart/${WIPES_RETAIL}:1$`).test(url), `${tag}, no state: Secure Checkout hands Shopify exactly ${WIPES_RETAIL}:1 (${url || 'no hand-off'})`);
    ok(!errs.length, `${tag}: no page errors ` + errs.join('|')); await c.close();
  }

  // ---------------------------------------------------------------- 3. Colorado retail + wholesale
  for (const [qty, variant, price, label] of [[1, WIPES_RETAIL, 15.99, 'retail'], [20, WIPES_WHOLESALE, 12.99, 'wholesale']]) {
    const { c, p, errs, shop } = await fresh('CO');
    await p.goto(B + '/products.html?q=wipes', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
    await p.fill(`#qty-${WIPES}`, String(qty)); await p.dispatchEvent(`#qty-${WIPES}`, 'change'); await p.waitForTimeout(200);
    await p.locator(`[data-card-for="${WIPES}"] button:has-text("Add to Cart")`).first().click(); await p.waitForTimeout(500);
    const line = (await p.evaluate(() => JSON.parse(localStorage.getItem('ohsCart') || '[]')))[0] || {};
    ok(line.quantity === qty && line.price === price && String(line.variantId) === variant, `Colorado ${label}: cart line ${qty} x $${price}, variant ${variant} (got ${line.quantity} x $${line.price}, ${line.variantId})`);
    await p.goto(B + '/cart.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(600);
    ok(!(await stateModalOpen(p)), `Colorado ${label}: no state pop-up on the cart page`);
    const tax = await p.evaluate(() => document.getElementById('cartSummary').textContent);
    ok(!/Utah Tax/.test(tax), `Colorado ${label}: tax label does not say Utah`);
    const { url } = await checkout(c, p, shop);
    ok(url.endsWith(`/cart/${variant}:${qty}`), `Colorado ${label}: Secure Checkout hands Shopify exactly ${variant}:${qty} (${url || 'no hand-off'})`);
    ok(!errs.length, `Colorado ${label}: no page errors ` + errs.join('|')); await c.close();
  }

  // ---------------------------------------------------------------- 4. no state + Utah-only item
  { const { c, p, shop } = await fresh(null);
    await p.goto(B + '/cart.html', { waitUntil: 'networkidle' });
    await p.evaluate(id => window.addToCart(id, 1, false), EPA);
    await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(600);
    ok(await stateModalOpen(p), 'no state + Utah-only item: the cart page asks for the shipping state');
    await p.evaluate(() => { document.querySelectorAll('#globalStateModal, #stateModal, .state-modal').forEach(m => m.classList.remove('show')); });
    const { url } = await checkout(c, p, shop);
    ok(!url && await stateModalOpen(p), `...and Secure Checkout asks again instead of proceeding (hand-off: ${url || 'none'})`);
    await c.close(); }

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exitCode = fails ? 1 : 0; await b.close();
})();
