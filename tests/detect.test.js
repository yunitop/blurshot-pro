'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/lib/detect.js');

function texts(str, settings) {
  return D.detect(str, settings).map((m) => m.type + ':' + m.text);
}
function byType(str, settings) {
  const out = {};
  for (const m of D.detect(str, settings)) (out[m.type] = out[m.type] || []).push(m.text);
  return out;
}

test('email addresses: detects common formats and ignores invalid ones', () => {
  const r = byType('Mail john.doe+tag@example.co.kr or sales@designgage.vn, not: foo@bar, bad..dots@x.com, a@b');
  assert.deepEqual(r.email, ['john.doe+tag@example.co.kr', 'sales@designgage.vn']);
});

test('email: subdomains and uppercase', () => {
  assert.deepEqual(byType('Team.Ops@Mail.Example.COM').email, ['Team.Ops@Mail.Example.COM']);
});

test('Korean phone numbers', () => {
  const input = '010-1234-5678 / 01012345678 / 010.1234.5678 / 011-123-4567 / 02-123-4567 / 02-1234-5678 / 031-123-4567 / 031-1234-5678 / +82 10-1234-5678';
  const r = byType(input);
  assert.deepEqual(r.phone, [
    '010-1234-5678', '01012345678', '010.1234.5678', '011-123-4567',
    '02-123-4567', '02-1234-5678', '031-123-4567', '031-1234-5678', '+82 10-1234-5678'
  ]);
});

test('Vietnamese phone numbers', () => {
  const input = '0901234567 · 091 234 5678 · 0912 345 678 · 038 765 4321 · 028 3822 1234 · 024 3822 1234 · +84 90 123 4567';
  const r = byType(input);
  assert.deepEqual(r.phone, [
    '0901234567', '091 234 5678', '0912 345 678', '038 765 4321',
    '028 3822 1234', '024 3822 1234', '+84 90 123 4567'
  ]);
});

test('International phone numbers', () => {
  const r = byType('US +1 415-555-0123, (415) 555-0123, UK +44 20 7946 0958');
  assert.deepEqual(r.phone, ['+1 415-555-0123', '(415) 555-0123', '+44 20 7946 0958']);
});

test('Card numbers (Luhn valid) are classified as card', () => {
  const r = byType('4242 4242 4242 4242 | 4242-4242-4242-4242 | 378282246310005 | 5555555555554444 | 4111 1111 1111 1111');
  assert.deepEqual(r.card, ['4242 4242 4242 4242', '4242-4242-4242-4242', '378282246310005', '5555555555554444', '4111 1111 1111 1111']);
  assert.equal(r.account, undefined);
});

test('Bank account formats are classified as account', () => {
  const r = byType('110-123-456789 / 1234-5678-9012-34 / account no: 19031234567890 / 계좌번호 123-45-678901 / số tài khoản 012345678901');
  assert.ok(r.account.includes('110-123-456789'));
  assert.ok(r.account.includes('1234-5678-9012-34'));
  assert.ok(r.account.includes('19031234567890'));
  assert.ok(r.account.includes('123-45-678901'));
  assert.ok(r.account.includes('012345678901'));
});

test('Ambiguous 02-1234-5678 is treated as a phone number, not an account', () => {
  const r = byType('Call 02-1234-5678 now');
  assert.deepEqual(r.phone, ['02-1234-5678']);
  assert.equal(r.account, undefined);
});

test('IP addresses: valid IPv4/IPv6 only', () => {
  const r = byType('server 192.168.0.1 and 8.8.8.8, bad 256.1.1.1, version 1.2.3, v6 2001:0db8:85a3:0000:0000:8a2e:0370:7334');
  assert.deepEqual(r.ip, ['192.168.0.1', '8.8.8.8', '2001:0db8:85a3:0000:0000:8a2e:0370:7334']);
});

test('API keys, tokens and secrets', () => {
  // Build the fake Google API key at runtime so secret scanners don't flag this fixture.
  const fakeGoogleKey = 'AIza' + 'SyA12345678901234567890123456789012';
  const input = [
    'sk-proj-abcdefghijklmnopqrstuvwxyz123456',
    'AKIAIOSFODNN7EXAMPLE',
    'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    fakeGoogleKey,
    'xoxb-1234567890-abcdefghijk',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcdefghijkl123',
    'api_key = "abcdef1234567890XYZ"',
    'password: hunter2secret',
    'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature123456'
  ].join(' ');
  const r = byType(input);
  assert.ok(r.apiKey.includes('sk-proj-abcdefghijklmnopqrstuvwxyz123456'));
  assert.ok(r.apiKey.includes('AKIAIOSFODNN7EXAMPLE'));
  assert.ok(r.apiKey.includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789'));
  assert.ok(r.apiKey.includes(fakeGoogleKey));
  assert.ok(r.apiKey.includes('xoxb-1234567890-abcdefghijk'));
  assert.ok(r.apiKey.includes('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcdefghijkl123'));
  assert.ok(r.apiKey.includes('api_key = "abcdef1234567890XYZ"'));
  assert.ok(r.apiKey.includes('password: hunter2secret'));
  assert.ok(r.apiKey.some((s) => s.startsWith('Bearer eyJhbGciOiJIUzI1NiJ9')));
});

test('Money amounts are opt-in (disabled by default)', () => {
  const input = '₩1,234,000 / 12,000원 / $1,234.56 / 250.000₫ / 1,200,000 VND / 3.5만원 / €99.99 / ¥1,200 / 1,200円';
  assert.equal(D.detect(input).length, 0);
  const r = byType(input, { amount: true });
  assert.deepEqual(r.amount, ['₩1,234,000', '12,000원', '$1,234.56', '250.000₫', '1,200,000 VND', '3.5만원', '€99.99', '¥1,200', '1,200円']);
});

test('Dates, times and version numbers are not flagged', () => {
  const input = 'Date 2026-12-21, time 12:30:45, release v1.2.3, year 2024';
  assert.equal(D.detect(input, { amount: true }).length, 0);
});

test('Overlaps are resolved once with priority (no double boxes)', () => {
  const r = D.detect('phone 010-1234-5678 and card 4242 4242 4242 4242 and mail a@b.co');
  assert.equal(r.length, 3);
  assert.deepEqual(r.map((m) => m.type), ['phone', 'card', 'email']);
  // ranges are non-overlapping
  for (let i = 1; i < r.length; i++) {
    assert.ok(r[i].index >= r[i - 1].index + r[i - 1].length);
  }
});

test('Settings toggles disable individual detectors', () => {
  assert.deepEqual(byType('a@b.co', { email: false }).email, undefined);
  assert.deepEqual(byType('010-1234-5678', { phone: false }).phone, undefined);
  assert.deepEqual(byType('4242 4242 4242 4242', { card: false }).card, undefined);
  assert.deepEqual(byType('8.8.8.8', { ip: false }).ip, undefined);
  assert.deepEqual(byType('AKIAIOSFODNN7EXAMPLE', { apiKey: false }).apiKey, undefined);
  assert.deepEqual(byType('110-123-456789', { account: false }).account, undefined);
  assert.deepEqual(byType('12,000원', { amount: false }).amount, undefined);
});

test('Custom keywords: literal (case-insensitive) and /regex/', () => {
  const r1 = D.detect('This is ProjectX confidential', { customKeywords: ['projectx'] });
  assert.deepEqual(r1.map((m) => m.type + ':' + m.text), ['custom:ProjectX']);

  const r2 = D.detect('order AB-1234 and AB-5678', { customKeywords: ['/AB-\\d{4}/'] });
  assert.deepEqual(r2.map((m) => m.text), ['AB-1234', 'AB-5678']);

  const r3 = D.detect('ProjectX again', { customKeywords: ['ProjectX'] });
  assert.equal(r3.length, 1);

  // invalid regex is ignored, not thrown
  assert.equal(D.detect('anything here', { customKeywords: ['/[unclosed/'] }).length, 0);
});

test('Custom keyword wins over built-in pattern on overlap', () => {
  const r = D.detect('john@example.com', { customKeywords: ['john@example.com'] });
  assert.equal(r.length, 1);
  assert.equal(r[0].type, 'custom');
});

test('validateCustomKeyword', () => {
  assert.equal(D.validateCustomKeyword('hello').ok, true);
  assert.equal(D.validateCustomKeyword('/ab+c/').ok, true);
  assert.equal(D.validateCustomKeyword('').ok, false);
  assert.equal(D.validateCustomKeyword('a').ok, false);
  assert.equal(D.validateCustomKeyword('/[bad/').ok, false);
  assert.equal(D.validateCustomKeyword('x'.repeat(201)).ok, false);
});

test('luhnCheck and classifyNumber helpers', () => {
  assert.equal(D.luhnCheck('4242424242424242'), true);
  assert.equal(D.luhnCheck('4532123456789010'), false);
  assert.equal(D.classifyNumber('4242 4242 4242 4242'), 'card');
  assert.equal(D.classifyNumber('110-123-456789'), 'account');
  assert.equal(D.classifyNumber('2026-12-21'), null);
  assert.equal(D.classifyNumber('000000000000'), null);
  assert.equal(D.classifyNumber('1234567890123456789012'), null);
});

test('normalizeSettings returns defaults for empty input', () => {
  const s = D.normalizeSettings(null);
  assert.deepEqual(s, { email: true, phone: true, card: true, account: true, ip: true, apiKey: true, amount: false, customKeywords: [] });
  const s2 = D.normalizeSettings({ email: false, amount: true, customKeywords: ['  x ', '', 5] });
  assert.equal(s2.email, false);
  assert.equal(s2.amount, true);
  assert.deepEqual(s2.customKeywords, ['x']);
});

test('Detected ranges round-trip to the original text', () => {
  const input = 'Contact me: jane@example.com or +1 415-555-0123.';
  for (const m of D.detect(input, { amount: true })) {
    assert.equal(input.slice(m.index, m.index + m.length), m.text);
  }
});
