/*!
 * BlurShot Pro — license verification.
 *
 *  - Gumroad license keys (XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX) are verified
 *    online with POST https://api.gumroad.com/v2/licenses/verify using the
 *    product_id of the live Goodpick Lab Gumroad product. Every real purchase
 *    uses this path.
 *  - Offline demo / reviewer keys (BLUR-XXXX-XXXX-CCCC, checksum) are still
 *    accepted without any network call — used by CWS reviewers and local
 *    tests (scripts/gen-key.mjs). They are not issued to buyers.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlurShotPro = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U (31 chars)
  var BODY_LEN = 8;
  var PURCHASE_URL = 'https://goodpicklab.gumroad.com/l/blurshot-pro';
  var GUMROAD_PRODUCT_ID = 'RT03CRMaFmyMH1v_VbfHnA==';
  var GUMROAD_VERIFY_URL = 'https://api.gumroad.com/v2/licenses/verify';
  var SALT = 'blurshot-pro-v1';

  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }

  function checksum(body) {
    var hex = fnv1a('BLUR-' + body + '-' + SALT).toString(16).toUpperCase();
    while (hex.length < 4) hex = '0' + hex;
    return hex.slice(-4);
  }

  function isBodyChar(ch) {
    return ALPHABET.indexOf(ch) !== -1;
  }

  function formatKey(body) {
    return 'BLUR-' + body.slice(0, 4) + '-' + body.slice(4, 8) + '-' + checksum(body);
  }

  /** Deterministically turn any seed (order id / email) into a valid offline key. */
  function generateKey(seed) {
    var state = fnv1a('blurshot-pro|' + String(seed == null ? '' : seed)) || 0x9e3779b9;
    function next() {
      state ^= (state << 13) >>> 0;
      state >>>= 0;
      state ^= state >>> 17;
      state ^= (state << 5) >>> 0;
      state >>>= 0;
      return state;
    }
    var body = '';
    for (var i = 0; i < BODY_LEN; i++) body += ALPHABET.charAt(next() % ALPHABET.length);
    return formatKey(body);
  }

  /** Offline demo key: returns {key, body, check} for a valid key, otherwise null. */
  function parseKey(input) {
    if (typeof input !== 'string') return null;
    var compact = input.trim().toUpperCase().replace(/[\s-]/g, '');
    if (compact.length !== 16) return null;
    if (compact.slice(0, 4) !== 'BLUR') return null;
    var body = compact.slice(4, 12);
    var check = compact.slice(12, 16);
    for (var i = 0; i < body.length; i++) {
      if (!isBodyChar(body.charAt(i))) return null;
    }
    if (!/^[0-9A-F]{4}$/.test(check)) return null;
    if (checksum(body) !== check) return null;
    return {
      key: 'BLUR-' + body.slice(0, 4) + '-' + body.slice(4, 8) + '-' + check,
      body: body,
      check: check
    };
  }

  /** Gumroad keys: 32 letters/digits, shown as XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX. */
  function normalizeGumroadKey(input) {
    if (typeof input !== 'string') return null;
    var compact = input.trim().toUpperCase().replace(/[\s-]/g, '');
    if (!/^[0-9A-Z]{32}$/.test(compact)) return null;
    return compact.slice(0, 8) + '-' + compact.slice(8, 16) + '-' + compact.slice(16, 24) + '-' + compact.slice(24, 32);
  }

  function isGumroadKey(input) {
    return normalizeGumroadKey(input) !== null;
  }

  /** True when the input is either a Gumroad key or a valid offline demo key. */
  function validateKey(input) {
    return parseKey(input) !== null || normalizeGumroadKey(input) !== null;
  }

  function interpretGumroadResponse(status, data, key) {
    if (status === 404 || status === 400 || status === 422) {
      return { ok: false, error: 'invalid', message: (data && data.message) || 'License not found' };
    }
    if (status === 429 || status >= 500) {
      return { ok: false, error: 'network', message: (data && data.message) || ('HTTP ' + status) };
    }
    if (!data || data.success !== true) {
      return { ok: false, error: 'invalid', message: (data && data.message) || 'License not valid' };
    }
    var p = data.purchase || {};
    if (p.refunded || p.chargebacked) {
      return { ok: false, error: 'refunded', message: 'Purchase refunded' };
    }
    return {
      ok: true,
      key: key,
      mode: 'gumroad',
      verifiedAt: new Date().toISOString(),
      purchase: {
        email: p.email || '',
        productName: p.product_name || '',
        createdAt: p.created_at || '',
        orderId: p.order_id || p.id || ''
      }
    };
  }

  /**
   * Verify a license key.
   *  - BLUR-XXXX-XXXX-CCCC (offline demo key) → resolves immediately, no network.
   *  - Gumroad key → POST https://api.gumroad.com/v2/licenses/verify
   *    (product_id, license_key, increment_uses_count=false).
   * Returns {ok:true, key, mode, verifiedAt, purchase} or {ok:false, error, message}
   * with error ∈ invalid | refunded | network.
   */
  function verifyLicense(input, opts) {
    opts = opts || {};

    var parsed = parseKey(input);
    if (parsed) {
      return Promise.resolve({ ok: true, key: parsed.key, mode: 'offline', verifiedAt: new Date().toISOString(), purchase: null });
    }

    var key = normalizeGumroadKey(input);
    if (!key) {
      return Promise.resolve({ ok: false, error: 'invalid', message: 'Malformed license key' });
    }

    var fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetchImpl) {
      return Promise.resolve({ ok: false, error: 'network', message: 'fetch unavailable' });
    }

    var verifyUrl = opts.verifyUrl || GUMROAD_VERIFY_URL;
    var productId = opts.productId || GUMROAD_PRODUCT_ID;
    var timeoutMs = opts.timeoutMs || 10000;
    var body = 'product_id=' + encodeURIComponent(productId) +
      '&license_key=' + encodeURIComponent(key) +
      '&increment_uses_count=false';

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs) : null;

    return Promise.resolve()
      .then(function () {
        return fetchImpl(verifyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
          body: body,
          signal: ctrl ? ctrl.signal : undefined
        });
      })
      .then(function (res) {
        var status = res && typeof res.status === 'number' ? res.status : (res && res.ok === false ? 400 : 200);
        var read = res && typeof res.text === 'function' ? res.text() : Promise.resolve('');
        return Promise.resolve(read).then(function (raw) {
          var data = null;
          try { data = raw ? JSON.parse(raw) : null; } catch (e) { data = null; }
          return interpretGumroadResponse(status, data, key);
        });
      })
      .catch(function (e) {
        return { ok: false, error: 'network', message: e && e.message ? e.message : String(e) };
      })
      .then(function (out) {
        if (timer) clearTimeout(timer);
        return out;
      });
  }

  /**
   * license = stored object {key, source:'gumroad'|'offline', activatedAt, verifiedAt}
   * - offline demo key → valid by checksum.
   * - Gumroad key → must have been verified online (source + verifiedAt stored on activation).
   */
  function isPro(license) {
    if (!license || typeof license.key !== 'string') return false;
    if (parseKey(license.key) !== null) return true;
    if (license.source === 'gumroad' && license.verifiedAt && normalizeGumroadKey(license.key) !== null) return true;
    return false;
  }

  return {
    ALPHABET: ALPHABET,
    PURCHASE_URL: PURCHASE_URL,
    GUMROAD_PRODUCT_ID: GUMROAD_PRODUCT_ID,
    GUMROAD_VERIFY_URL: GUMROAD_VERIFY_URL,
    generateKey: generateKey,
    formatKey: formatKey,
    parseKey: parseKey,
    normalizeGumroadKey: normalizeGumroadKey,
    isGumroadKey: isGumroadKey,
    validateKey: validateKey,
    verifyLicense: verifyLicense,
    isPro: isPro
  };
});
