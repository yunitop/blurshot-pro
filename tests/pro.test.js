'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/lib/pro.js');

const FORMAT = /^BLUR-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[0-9A-F]{4}$/;
const GUMROAD_KEY = '6F0E4C97-8A1B4C2D-9E3F5A6B-7C8D9E0F';

function res(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { ok: status >= 200 && status < 300, status, text: async () => text, json: async () => JSON.parse(text) };
}

/* ---------- offline demo keys (CWS reviewer / local tests) ---------- */

test('generateKey produces correctly formatted keys', () => {
  for (const seed of ['order-1', 'user@example.com', 'gumroad-sale-0001', '']) {
    const k = P.generateKey(seed);
    assert.match(k, FORMAT, k);
    assert.equal(P.validateKey(k), true, k);
  }
});

test('generateKey is deterministic and seed-dependent', () => {
  assert.equal(P.generateKey('abc'), P.generateKey('abc'));
  assert.notEqual(P.generateKey('abc'), P.generateKey('abd'));
  const keys = new Set();
  for (let i = 0; i < 300; i++) {
    const k = P.generateKey('seed-' + i);
    assert.equal(P.validateKey(k), true, k);
    keys.add(k);
  }
  assert.ok(keys.size > 295, 'keys should be well distributed');
});

test('parseKey normalizes case, spaces and missing dashes', () => {
  const k = P.generateKey('normalize-me');
  const compact = k.replace(/-/g, '');
  assert.equal(P.parseKey(k).key, k);
  assert.equal(P.parseKey(k.toLowerCase()).key, k);
  assert.equal(P.parseKey('  ' + k + '  ').key, k);
  assert.equal(P.parseKey(compact).key, k);
  assert.equal(P.parseKey(k.replace(/-/g, ' ')).key, k);
});

test('tampered or malformed keys are rejected', () => {
  const k = P.generateKey('tamper');
  // flip last checksum char
  const last = k.slice(-1) === '0' ? '1' : '0';
  const bad = k.slice(0, -1) + last;
  assert.equal(P.validateKey(bad), false);
  // flip a body char
  const bodyChar = k.charAt(5) === '2' ? '3' : '2';
  const bad2 = k.slice(0, 5) + bodyChar + k.slice(6);
  assert.equal(P.validateKey(bad2), false);
  assert.equal(P.validateKey(''), false);
  assert.equal(P.validateKey(null), false);
  assert.equal(P.validateKey(undefined), false);
  assert.equal(P.validateKey(12345), false);
  assert.equal(P.validateKey('BLUR-AAAA-BBBB-CCCC'), false);
  assert.equal(P.validateKey('XXXX-AAAA-BBBB-CCCC'), false);
  assert.equal(P.validateKey(k + 'X'), false);
});

/* ---------- Gumroad license keys ---------- */

test('normalizeGumroadKey accepts XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX and normalizes it', () => {
  assert.equal(P.normalizeGumroadKey(GUMROAD_KEY), GUMROAD_KEY);
  assert.equal(P.normalizeGumroadKey(GUMROAD_KEY.toLowerCase()), GUMROAD_KEY);
  assert.equal(P.normalizeGumroadKey('  ' + GUMROAD_KEY + '  '), GUMROAD_KEY);
  assert.equal(P.normalizeGumroadKey(GUMROAD_KEY.replace(/-/g, '')), GUMROAD_KEY);
  assert.equal(P.normalizeGumroadKey(GUMROAD_KEY.replace(/-/g, ' ')), GUMROAD_KEY);
  assert.equal(P.isGumroadKey(GUMROAD_KEY), true);
  assert.equal(P.isGumroadKey('not-a-key'), false);
  assert.equal(P.normalizeGumroadKey('6F0E4C97-8A1B4C2D-9E3F5A6B'), null, 'too short');
  assert.equal(P.normalizeGumroadKey(GUMROAD_KEY + 'A'), null, 'too long');
  assert.equal(P.normalizeGumroadKey('6F0E4C97-8A1B4C2D-9E3F5A6B-7C8D9E0!'), null, 'symbol');
  assert.equal(P.normalizeGumroadKey(null), null);
  assert.equal(P.normalizeGumroadKey(12345), null);
  // an offline demo key is not a Gumroad key, and vice versa
  assert.equal(P.isGumroadKey(P.generateKey('x')), false);
  assert.equal(P.parseKey(GUMROAD_KEY), null);
  assert.equal(P.validateKey(GUMROAD_KEY), true);
});

test('verifyLicense accepts an offline demo key without any network call', async () => {
  const k = P.generateKey('reviewer');
  let called = false;
  const r = await P.verifyLicense(k, { fetchImpl: async () => { called = true; } });
  assert.equal(called, false);
  assert.equal(r.ok, true);
  assert.equal(r.key, k);
  assert.equal(r.mode, 'offline');
  assert.ok(r.verifiedAt);
});

test('verifyLicense posts product_id + key to Gumroad and accepts a valid purchase', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return res(200, {
      success: true,
      purchase: {
        email: 'buyer@example.com',
        product_name: 'BlurShot Pro',
        refunded: false,
        chargebacked: false,
        created_at: '2026-12-22T01:00:00Z',
        order_id: '9876'
      }
    });
  };
  const r = await P.verifyLicense('  ' + GUMROAD_KEY.toLowerCase() + ' ', { fetchImpl });
  assert.equal(r.ok, true);
  assert.equal(r.key, GUMROAD_KEY);
  assert.equal(r.mode, 'gumroad');
  assert.equal(r.purchase.email, 'buyer@example.com');
  assert.equal(r.purchase.productName, 'BlurShot Pro');
  assert.equal(r.purchase.orderId, '9876');
  assert.ok(r.verifiedAt);
  assert.equal(seen.url, 'https://api.gumroad.com/v2/licenses/verify');
  assert.equal(seen.init.method, 'POST');
  assert.ok(seen.init.headers['Content-Type'].includes('application/x-www-form-urlencoded'));
  const params = new URLSearchParams(seen.init.body);
  assert.equal(params.get('product_id'), 'RT03CRMaFmyMH1v_VbfHnA==');
  assert.equal(params.get('product_id'), P.GUMROAD_PRODUCT_ID);
  assert.equal(params.get('license_key'), GUMROAD_KEY);
  assert.equal(params.get('increment_uses_count'), 'false');
});

test('verifyLicense rejects malformed keys without any network call', async () => {
  let called = false;
  for (const bad of ['x', '', null, undefined, 'BLUR-AAAA-BBBB-0000', '12345678-12345678']) {
    const r = await P.verifyLicense(bad, { fetchImpl: async () => { called = true; } });
    assert.equal(r.ok, false, String(bad));
    assert.equal(r.error, 'invalid', String(bad));
  }
  assert.equal(called, false);
});

test('verifyLicense reports invalid, refunded and network errors', async () => {
  const invalid = await P.verifyLicense(GUMROAD_KEY, { fetchImpl: async () => res(404, { success: false, message: 'That license does not exist for the provided product.' }) });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error, 'invalid');

  const notSuccess = await P.verifyLicense(GUMROAD_KEY, { fetchImpl: async () => res(200, { success: false }) });
  assert.equal(notSuccess.error, 'invalid');

  const refunded = await P.verifyLicense(GUMROAD_KEY, {
    fetchImpl: async () => res(200, { success: true, purchase: { email: 'a@b.c', refunded: true } })
  });
  assert.equal(refunded.ok, false);
  assert.equal(refunded.error, 'refunded');

  const chargeback = await P.verifyLicense(GUMROAD_KEY, {
    fetchImpl: async () => res(200, { success: true, purchase: { chargebacked: true } })
  });
  assert.equal(chargeback.error, 'refunded');

  const network = await P.verifyLicense(GUMROAD_KEY, { fetchImpl: async () => { throw new Error('Failed to fetch'); } });
  assert.equal(network.ok, false);
  assert.equal(network.error, 'network');
  assert.ok(network.message.includes('Failed to fetch'));

  const server = await P.verifyLicense(GUMROAD_KEY, { fetchImpl: async () => res(503, 'unavailable') });
  assert.equal(server.error, 'network');

  const throttled = await P.verifyLicense(GUMROAD_KEY, { fetchImpl: async () => res(429, { message: 'slow down' }) });
  assert.equal(throttled.error, 'network');

  const badJson = await P.verifyLicense(GUMROAD_KEY, { fetchImpl: async () => res(200, '<html>oops</html>') });
  assert.equal(badJson.error, 'invalid');
});

test('verifyLicense accepts a custom product id for other stores', async () => {
  let body = '';
  const r = await P.verifyLicense(GUMROAD_KEY, {
    fetchImpl: async (url, init) => { body = init.body; return res(200, { success: true, purchase: {} }); },
    productId: 'custom-product-id'
  });
  assert.equal(r.ok, true);
  assert.equal(new URLSearchParams(body).get('product_id'), 'custom-product-id');
});

/* ---------- stored license objects ---------- */

test('isPro checks stored license objects', () => {
  const k = P.generateKey('pro-user');
  assert.equal(P.isPro({ key: k }), true);
  assert.equal(P.isPro({ key: k, activatedAt: 123 }), true);
  assert.equal(P.isPro({ key: 'BLUR-AAAA-BBBB-0000' }), false);
  // Gumroad key verified online
  assert.equal(P.isPro({ key: GUMROAD_KEY, source: 'gumroad', verifiedAt: '2026-12-22T01:00:00Z' }), true);
  // a raw Gumroad-shaped key without an online verification is not Pro
  assert.equal(P.isPro({ key: GUMROAD_KEY }), false);
  assert.equal(P.isPro({ key: GUMROAD_KEY, source: 'gumroad' }), false);
  assert.equal(P.isPro({ key: 'not-a-key', source: 'gumroad', verifiedAt: '2026-12-22T01:00:00Z' }), false);
  assert.equal(P.isPro(null), false);
  assert.equal(P.isPro({}), false);
});

test('purchase URL and product id point to the Goodpick Lab Gumroad product', () => {
  assert.equal(P.PURCHASE_URL, 'https://goodpicklab.gumroad.com/l/blurshot-pro');
  assert.equal(P.GUMROAD_PRODUCT_ID, 'RT03CRMaFmyMH1v_VbfHnA==');
  assert.equal(P.GUMROAD_VERIFY_URL, 'https://api.gumroad.com/v2/licenses/verify');
  assert.ok(!/yunitop\.gumroad\.com/.test(P.PURCHASE_URL));
});
