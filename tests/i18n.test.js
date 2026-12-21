'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../src/lib/i18n.js');

test('Supports exactly the 5 required languages', () => {
  assert.deepEqual(I.LANGS, ['en', 'ko', 'vi', 'zh_TW', 'ja']);
  for (const l of I.LANGS) {
    assert.ok(I.LANG_LABELS[l]);
    assert.ok(I.MESSAGES[l]);
  }
});

test('Every language has the same keys as English', () => {
  const enKeys = Object.keys(I.MESSAGES.en).sort();
  for (const lang of I.LANGS) {
    const keys = Object.keys(I.MESSAGES[lang]).sort();
    assert.deepEqual(keys, enKeys, `key mismatch in ${lang}`);
  }
});

test('No empty or missing translations', () => {
  for (const lang of I.LANGS) {
    for (const [k, v] of Object.entries(I.MESSAGES[lang])) {
      assert.equal(typeof v, 'string', `${lang}.${k} must be string`);
      assert.ok(v.trim().length > 0, `${lang}.${k} is empty`);
    }
  }
});

test('Placeholders are preserved across languages', () => {
  const re = /\{(\w+)\}/g;
  for (const [k, en] of Object.entries(I.MESSAGES.en)) {
    const vars = [...en.matchAll(re)].map((m) => m[1]).sort();
    if (!vars.length) continue;
    for (const lang of I.LANGS) {
      const translated = [...I.MESSAGES[lang][k].matchAll(re)].map((m) => m[1]).sort();
      assert.deepEqual(translated, vars, `${lang}.${k} placeholder mismatch`);
    }
  }
});

test('Interpolation and fallback', () => {
  assert.equal(I.t('popDetected', 'en', { n: 5 }), 'Sensitive items blurred: 5');
  assert.equal(I.t('popDetected', 'ko', { n: 5 }), '민감정보 5개를 가렸어요');
  assert.equal(I.t('tbCount', 'ja', { n: 3 }), '3 件ぼかし');
  assert.equal(I.t('edSize', 'vi', { w: 100, h: 200 }), '100 × 200 px');
  assert.equal(I.t('does_not_exist', 'ko'), 'does_not_exist');
  assert.equal(I.t('popDetected', 'xx', { n: 1 }), 'Sensitive items blurred: 1');
  assert.equal(I.t('popDetected', 'en'), 'Sensitive items blurred: {n}');
});

test('normalizeLang / detectLang', () => {
  assert.equal(I.normalizeLang('ko-KR'), 'ko');
  assert.equal(I.normalizeLang('vi-VN'), 'vi');
  assert.equal(I.normalizeLang('zh-CN'), 'zh_TW');
  assert.equal(I.normalizeLang('zh-TW'), 'zh_TW');
  assert.equal(I.normalizeLang('zh-Hant'), 'zh_TW');
  assert.equal(I.normalizeLang('ja-JP'), 'ja');
  assert.equal(I.normalizeLang('en-US'), 'en');
  assert.equal(I.normalizeLang('fr-FR'), 'en');
  assert.equal(I.normalizeLang(''), 'en');
  assert.equal(I.detectLang('ko_KR'), 'ko');
});

test('apply() fills text, placeholder, title and aria-label attributes', () => {
  const mk = (attrs) => ({
    textContent: '',
    attrs,
    getAttribute(k) { return this.attrs[k] || null; },
    setAttribute(k, v) { this.attrs[k] = v; }
  });
  const nodes = {
    '[data-i18n]': [mk({ 'data-i18n': 'popCapture' })],
    '[data-i18n-placeholder]': [mk({ 'data-i18n-placeholder': 'popCustomPlaceholder' })],
    '[data-i18n-title]': [mk({ 'data-i18n-title': 'close' })],
    '[data-i18n-aria]': [mk({ 'data-i18n-aria': 'langLabel' })]
  };
  const root = { querySelectorAll: (sel) => nodes[sel] || [] };
  I.apply(root, 'ko');
  assert.equal(nodes['[data-i18n]'][0].textContent, '캡처 & 꾸미기');
  assert.equal(nodes['[data-i18n-placeholder]'][0].attrs.placeholder, '단어 또는 /정규식/ 입력 후 Enter');
  assert.equal(nodes['[data-i18n-title]'][0].attrs.title, '닫기');
  assert.equal(nodes['[data-i18n-aria]'][0].attrs['aria-label'], '언어');
});

test('All type_* labels exist in all languages', () => {
  for (const t of ['email', 'phone', 'card', 'account', 'ip', 'apiKey', 'amount', 'custom', 'field']) {
    for (const lang of I.LANGS) {
      const v = I.t('type_' + t, lang);
      assert.notEqual(v, 'type_' + t);
    }
  }
});

test('All 6 frame names exist in all languages', () => {
  for (const f of ['frame_aurora', 'frame_sunset', 'frame_ocean', 'frame_forest', 'frame_midnight', 'frame_paper']) {
    for (const lang of I.LANGS) {
      assert.notEqual(I.t(f, lang), f);
    }
  }
});
