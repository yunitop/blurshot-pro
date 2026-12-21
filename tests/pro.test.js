'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/lib/pro.js');

const FORMAT = /^BLUR-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}-[0-9A-F]{4}$/;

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

test('isPro checks stored license objects', () => {
  const k = P.generateKey('pro-user');
  assert.equal(P.isPro({ key: k }), true);
  assert.equal(P.isPro({ key: k, activatedAt: 123 }), true);
  assert.equal(P.isPro({ key: 'BLUR-AAAA-BBBB-0000' }), false);
  assert.equal(P.isPro(null), false);
  assert.equal(P.isPro({}), false);
});

test('purchase URL is set', () => {
  assert.match(P.PURCHASE_URL, /^https:\/\//);
});
