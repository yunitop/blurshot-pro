'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

test('Manifest V3 with minimal permissions only', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage']);
  // The only host permission is Gumroad's license API, used solely to verify a Pro key.
  assert.deepEqual(manifest.host_permissions, ['https://api.gumroad.com/*']);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.ok(manifest.background && manifest.background.service_worker);
  assert.equal(manifest.action.default_popup, 'popup/popup.html');
});

test('Referenced files exist', () => {
  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.icons['16'], manifest.icons['48'], manifest.icons['128'],
    manifest.action.default_icon['16'], manifest.action.default_icon['48'], manifest.action.default_icon['128'],
    'popup/popup.js', 'popup/popup.css',
    'editor/editor.html', 'editor/editor.js', 'editor/editor.css',
    'content/content.js', 'content/content.css',
    'src/lib/detect.js', 'src/lib/i18n.js', 'src/lib/pro.js', 'src/lib/frames.js', 'src/lib/editor-core.js',
    'background/service-worker.js',
    'privacy.html', 'STORE_LISTING.md', 'README.md', 'LICENSE'
  ];
  for (const f of files) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), 'missing file: ' + f);
  }
});

test('Icons are PNGs with the right dimensions', () => {
  for (const [size, rel] of Object.entries(manifest.icons)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], rel);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.equal(w, Number(size), rel + ' width');
    assert.equal(h, Number(size), rel + ' height');
  }
});

test('Locales exist for all 5 UI languages with valid messages', () => {
  const locales = ['en', 'ko', 'vi', 'zh_TW', 'ja'];
  for (const loc of locales) {
    const p = path.join(ROOT, '_locales', loc, 'messages.json');
    assert.ok(fs.existsSync(p), loc);
    const msg = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const key of ['extName', 'extDesc', 'actionTitle', 'commandDesc']) {
      assert.ok(msg[key] && typeof msg[key].message === 'string' && msg[key].message.length > 0, `${loc}.${key}`);
    }
    assert.ok(msg.extDesc.message.length <= 132, `${loc} description too long`);
    assert.ok(msg.extName.message.length <= 75, `${loc} name too long`);
  }
});

test('No inline scripts in extension HTML pages (MV3 CSP)', () => {
  for (const f of ['popup/popup.html', 'editor/editor.html', 'privacy.html']) {
    const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'inline <script> in ' + f);
    assert.ok(!/\son\w+\s*=\s*["']/i.test(html), 'inline event handler in ' + f);
  }
});

test('No remote code or eval in runtime sources', () => {
  const runtimeFiles = [
    'background/service-worker.js', 'content/content.js',
    'popup/popup.js', 'editor/editor.js',
    'src/lib/detect.js', 'src/lib/i18n.js', 'src/lib/pro.js', 'src/lib/frames.js', 'src/lib/editor-core.js'
  ];
  for (const f of runtimeFiles) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/\bWebSocket\b/.test(code), 'WebSocket used in ' + f);
    assert.ok(!/\beval\s*\(/.test(code), 'eval used in ' + f);
    assert.ok(!/new Function\s*\(/.test(code), 'new Function used in ' + f);
  }
});

test('Network calls happen only in src/lib/pro.js and only to the Gumroad license API', () => {
  const noNetworkFiles = [
    'background/service-worker.js', 'content/content.js',
    'popup/popup.js', 'editor/editor.js',
    'src/lib/detect.js', 'src/lib/i18n.js', 'src/lib/frames.js', 'src/lib/editor-core.js'
  ];
  for (const f of noNetworkFiles) {
    const code = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/\bfetch\s*\(/.test(code), 'fetch() used in ' + f);
    assert.ok(!/XMLHttpRequest/.test(code), 'XHR used in ' + f);
  }
  const pro = fs.readFileSync(path.join(ROOT, 'src/lib/pro.js'), 'utf8');
  assert.ok(!/XMLHttpRequest/.test(pro), 'XHR used in pro.js');
  const urls = [...pro.matchAll(/https?:\/\/[^\s'"]+/g)].map((m) => m[0]);
  assert.ok(urls.includes('https://api.gumroad.com/v2/licenses/verify'), 'Gumroad verify endpoint missing');
  assert.ok(urls.includes('https://goodpicklab.gumroad.com/l/blurshot-pro'), 'purchase URL missing');
  for (const u of urls) {
    assert.ok(
      u.startsWith('https://api.gumroad.com/') || u.startsWith('https://goodpicklab.gumroad.com/'),
      'unexpected URL in pro.js: ' + u
    );
  }
});
