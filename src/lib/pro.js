/*!
 * BlurShot Pro — offline license key validation (no server, no network).
 * Key format: BLUR-XXXX-XXXX-CCCC  (body: Crockford-like alphabet, CCCC: checksum hex)
 * Generate keys with scripts/gen-key.mjs or generateKey(seed) below.
 * For a real Gumroad storefront, replace parseKey with a Gumroad /v2/licenses/verify call
 * (requires adding an optional host permission for api.gumroad.com).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlurShotPro = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U (31 chars)
  var BODY_LEN = 8;
  var PURCHASE_URL = 'https://yunitop.gumroad.com/l/blurshot-pro';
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

  /** Deterministically turn any seed (order id / email) into a valid license key. */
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

  /** Returns {key, body, check} for a valid key, otherwise null. */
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

  function validateKey(input) {
    return parseKey(input) !== null;
  }

  /** license = stored object {key, activatedAt} */
  function isPro(license) {
    return !!(license && typeof license.key === 'string' && parseKey(license.key) !== null);
  }

  return {
    ALPHABET: ALPHABET,
    PURCHASE_URL: PURCHASE_URL,
    generateKey: generateKey,
    formatKey: formatKey,
    parseKey: parseKey,
    validateKey: validateKey,
    isPro: isPro
  };
});
