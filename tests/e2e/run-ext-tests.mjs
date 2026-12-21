#!/usr/bin/env node
/**
 * BlurShot Pro — end-to-end test in real Chrome with the unpacked extension loaded
 * (--load-extension), driven by playwright-core.
 *
 * Flow: activeTab grant via CDP Extensions.triggerAction → popup auto blur → overlay checks →
 * element picker → Pro / custom keyword / amount option UI → toolbar capture → popup capture →
 * editor (frames, tools, export 1x & Pro 2x, watermark) → 5-language checks → screenshots.
 *
 * Env:
 *   CHROME_PATH      Chrome/Chromium binary (default: common locations)
 *   PW_CORE          path to playwright-core index.mjs
 *   HEADFUL=1        launch headed (no --single-process / --no-zygote)
 *   E2E_SHOTS_DIR    where screenshots are written (default ../downloads)
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const P = require('../../src/lib/pro.js');

const DOWNLOADS = path.resolve(ROOT, '..', 'downloads');
const OUT_DIR = process.env.E2E_SHOTS_DIR ? path.resolve(process.env.E2E_SHOTS_DIR) : DOWNLOADS;
fs.mkdirSync(OUT_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadPlaywright() {
  const candidates = [];
  if (process.env.PW_CORE) candidates.push(process.env.PW_CORE);
  candidates.push('playwright-core');
  candidates.push('/workspace/.tools/pw/node_modules/playwright-core/index.mjs');
  for (const c of candidates) {
    try { return await import(c); } catch (e) { /* try next */ }
  }
  throw new Error('playwright-core not found (set PW_CORE)');
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/workspace/.tools/chrome/chrome-linux64/chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('Chrome binary not found (set CHROME_PATH)');
}

function pngSize(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'not a PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/* ------------------------------------------------------------------ */
/*  Fixture server                                                     */
/* ------------------------------------------------------------------ */
const fixtureHtml = fs.readFileSync(path.join(__dirname, 'fixture.html'));
const server = http.createServer((req, res) => {
  if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(fixtureHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const fixtureUrl = `http://127.0.0.1:${server.address().port}/`;

/* ------------------------------------------------------------------ */
/*  Launch Chrome with the unpacked extension                          */
/* ------------------------------------------------------------------ */
const { chromium } = await loadPlaywright();
const chromePath = findChrome();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blurshot-e2e-'));
const headless = !process.env.HEADFUL;
const args = [
  '--no-sandbox',
  `--disable-extensions-except=${ROOT}`,
  `--load-extension=${ROOT}`,
  '--disable-gpu',
  '--disable-dev-shm-usage',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-translate',
  '--disable-default-apps',
  '--disable-breakpad',
  '--disable-crash-reporter',
  '--metrics-recording-only',
  '--mute-audio',
  '--enable-unsafe-extension-debugging',
  '--hide-scrollbars'
];
if (headless) args.push('--single-process', '--no-zygote');

const ctx = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath,
  headless,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  args,
  timeout: 45000
});
ctx.setDefaultTimeout(15000);

const consoleErrors = [];
function attachPage(p) {
  p.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[console.error] ${p.url()} :: ${m.text()}`);
  });
  p.on('pageerror', (e) => consoleErrors.push(`[pageerror] ${p.url()} :: ${e.message}`));
}
ctx.on('page', attachPage);
ctx.pages().forEach(attachPage);

let failures = 0;
const results = [];
async function step(name, fn) {
  try {
    const out = await fn();
    results.push({ name, ok: true, note: out || '' });
    console.log(`  ✔ ${name}${out ? ' — ' + out : ''}`);
  } catch (e) {
    failures++;
    results.push({ name, ok: false, note: String(e && e.message || e) });
    console.error(`  ✘ ${name}\n      ${String(e && e.stack || e).split('\n').slice(0, 4).join('\n      ')}`);
  }
}

const savedShots = {};
let popup = null;
let editor = null;
let page = null;
let fxTabId = null;
let extId = null;

try {
  /* -------- extension boot -------- */
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  extId = new URL(sw.url()).host;
  console.log('Extension loaded:', extId);
  try { await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `chrome-extension://${extId}` }); } catch (e) { /* optional */ }

  const browser = ctx.browser();
  const bcdp = await browser.newBrowserCDPSession();

  /* -------- fixture page + activeTab -------- */
  page = await ctx.newPage();
  await page.goto(fixtureUrl, { waitUntil: 'load' });
  const targets = await bcdp.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }, {}] });
  const tabTarget = targets.targetInfos.find((t) => t.type === 'tab' && t.url.startsWith(fixtureUrl));
  assert.ok(tabTarget, 'fixture tab target found');
  await bcdp.send('Extensions.triggerAction', { id: extId, targetId: tabTarget.targetId });
  await sleep(300);

  /* -------- popup page -------- */
  popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`, { waitUntil: 'load' });
  await popup.waitForFunction(() => window.__bsPopup && document.querySelectorAll('#lang option').length === 5);
  const fxTab = await popup.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => x.url && x.url.startsWith(u));
    return t ? { id: t.id, windowId: t.windowId, url: t.url } : null;
  }, fixtureUrl);
  assert.ok(fxTab, 'fixture tab visible with activeTab grant');
  fxTabId = fxTab.id;
  await popup.evaluate((id) => window.__bsPopup.attachTab(id), fxTabId);
  await popup.evaluate(() => window.__bsPopup.applyLanguage('en'));

  /* ================================================================ */
  /*  A. Auto blur                                                    */
  /* ================================================================ */
  await step('popup: Auto Blur toggle injects content script and turns ON', async () => {
    assert.equal(await popup.evaluate(() => !!window.__bsPopup.getState().tabState), false);
    await popup.evaluate(() => window.__bsPopup.toggleAuto());
    const st = await popup.evaluate(() => {
      const s = window.__bsPopup.getState();
      return { ts: s.tabState, unavailable: s.unavailable, btnText: document.getElementById('autoToggleTxt').textContent, btnOn: document.getElementById('autoToggle').classList.contains('on'), status: document.getElementById('statusText').textContent, statusCls: document.getElementById('statusLine').className };
    });
    assert.equal(st.unavailable, false);
    assert.equal(st.ts.autoOn, true);
    assert.equal(st.btnOn, true);
    assert.equal(st.btnText, 'Auto Blur: ON');
    assert.match(st.status, /\d+/);
    assert.match(st.statusCls, /\bon\b/);
    return `count=${st.ts.count}, status="${st.status}"`;
  });

  await step('page: blur overlay boxes cover sensitive items only (with mini toolbar)', async () => {
    await page.waitForSelector('#blurshot-pro-layer .blurshot-pro-box', { timeout: 5000 });
    const info = await page.evaluate(() => {
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const boxes = [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].map((b) => {
        const r = b.getBoundingClientRect();
        return { type: b.getAttribute('data-bs-type'), cls: b.className, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      });
      const targets = ['#email', '#phone-kr', '#phone-vn', '#card', '#account', '#ip', '#apikey', '#notify-email', '#email-footer', '#email-header', '#amount', '#clean', '#search'];
      const perTarget = {};
      for (const sel of targets) {
        const el = document.querySelector(sel);
        const r = el.getBoundingClientRect();
        perTarget[sel] = boxes.filter((b) => intersects(b, r)).map((b) => b.type);
      }
      const host = document.getElementById('blurshot-pro-root');
      const sr = host && host.shadowRoot;
      return {
        total: boxes.length,
        byType: boxes.reduce((acc, b) => { acc[b.type] = (acc[b.type] || 0) + 1; return acc; }, {}),
        perTarget,
        toolbar: sr ? { auto: host.getAttribute('data-bs-auto'), count: host.getAttribute('data-bs-count'), autoTxt: sr.querySelector('#bs-auto-txt').textContent, pickTxt: sr.querySelector('#bs-pick-txt').textContent, hasButtons: sr.querySelectorAll('button').length } : null,
        classes: [...new Set(boxes.map((b) => b.cls))],
        allBackdrop: boxes.every((b) => b.cls.includes('blurshot-pro-box'))
      };
    });
    assert.ok(info.total >= 10, 'expected >=10 boxes, got ' + info.total);
    for (const sel of ['#email', '#phone-kr', '#phone-vn', '#card', '#account', '#ip', '#apikey', '#notify-email', '#email-footer', '#email-header']) {
      assert.ok(info.perTarget[sel].length >= 1, `no overlay box over ${sel}: ${JSON.stringify(info.perTarget[sel])}`);
    }
    assert.equal(info.perTarget['#email'].includes('email'), true);
    assert.equal(info.perTarget['#phone-kr'].includes('phone'), true);
    assert.equal(info.perTarget['#phone-vn'].includes('phone'), true);
    assert.equal(info.perTarget['#card'].includes('card'), true);
    assert.equal(info.perTarget['#account'].includes('account'), true);
    assert.equal(info.perTarget['#ip'].includes('ip'), true);
    assert.equal(info.perTarget['#apikey'].includes('apiKey'), true);
    assert.equal(info.perTarget['#notify-email'].includes('email'), true);
    // clean / non-matching items must NOT be blurred
    assert.deepEqual(info.perTarget['#clean'], []);
    assert.deepEqual(info.perTarget['#search'], []);
    assert.deepEqual(info.perTarget['#amount'], []); // amount detection is off by default
    assert.ok(info.toolbar && info.toolbar.auto === 'on', 'mini toolbar shows auto ON');
    assert.equal(info.toolbar.count, String(info.total));
    assert.equal(info.toolbar.autoTxt, 'Auto blur ON');
    assert.equal(info.toolbar.pickTxt, 'Pick');
    assert.ok(info.toolbar.hasButtons >= 4);
    return `boxes=${info.total} ${JSON.stringify(info.byType)}`;
  });

  await step('screenshot: auto-blurred demo page saved', async () => {
    const p = path.join(OUT_DIR, 'blurshot-pro-1-auto-blur.png');
    await page.screenshot({ path: p });
    savedShots.autoBlur = p;
    const sz = pngSize(fs.readFileSync(p));
    assert.equal(sz.w, 1280);
    assert.equal(sz.h, 800);
    return p;
  });

  /* ================================================================ */
  /*  B. Settings: amount option toggles live                          */
  /* ================================================================ */
  await step('options: enabling Money amount blurs amounts live, disabling removes them', async () => {
    await popup.evaluate(() => window.__bsPopup.updateSettings({ types: { amount: true } }));
    await sleep(350);
    const hasAmount = await page.evaluate(() => {
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const el = document.querySelector('#amount');
      const r = el.getBoundingClientRect();
      return [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].filter((b) => intersects(b.getBoundingClientRect(), r)).map((b) => b.getAttribute('data-bs-type'));
    });
    assert.ok(hasAmount.includes('amount'), 'amount box should appear: ' + JSON.stringify(hasAmount));
    await popup.evaluate(() => window.__bsPopup.updateSettings({ types: { amount: false } }));
    await sleep(350);
    const after = await page.evaluate(() => {
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const el = document.querySelector('#amount');
      const r = el.getBoundingClientRect();
      return [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].filter((b) => intersects(b.getBoundingClientRect(), r)).length;
    });
    assert.equal(after, 0);
    return 'amount toggle ok';
  });

  /* ================================================================ */
  /*  C. Element picker                                               */
  /* ================================================================ */
  await step('picker: hover highlight → click adds manual blur → click again removes it', async () => {
    await popup.evaluate(() => window.__bsPopup.togglePick());
    let st = await popup.evaluate(() => window.__bsPopup.getState().tabState);
    assert.equal(st.manualMode, true);
    const box = await page.evaluate(() => {
      const r = document.querySelector('#secret-note').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    });

    // hover → highlight box appears around the element
    await page.mouse.move(box.x - 40, box.y);
    await page.mouse.move(box.x, box.y);
    await sleep(80);
    const hover = await page.evaluate(() => {
      const h = document.querySelector('#blurshot-pro-layer .blurshot-pro-hover');
      const r = h.getBoundingClientRect();
      return { display: getComputedStyle(h).display, w: r.width, h: r.height };
    });
    assert.equal(hover.display, 'block', 'hover outline visible');
    assert.ok(Math.abs(hover.w - box.w) < 12, 'hover width ~ element width');

    const countCustom = () => page.evaluate(() => [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].filter((b) => b.getAttribute('data-bs-type') === 'custom').length);
    const before = await countCustom();

    // click → manual blur box
    await page.mouse.click(box.x, box.y);
    await sleep(150);
    assert.equal(await countCustom(), before + 1, 'manual box added on click');
    const cover = await page.evaluate(() => {
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const r = document.querySelector('#secret-note').getBoundingClientRect();
      return [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].filter((b) => b.getAttribute('data-bs-type') === 'custom' && intersects(b.getBoundingClientRect(), r)).length;
    });
    assert.equal(cover, 1);

    // click again (hits the box) → removed
    await page.mouse.click(box.x, box.y);
    await sleep(150);
    assert.equal(await countCustom(), before, 'manual box removed on second click');

    // add it again and keep it for the capture
    await page.mouse.click(box.x, box.y);
    await sleep(150);
    assert.equal(await countCustom(), before + 1);
    return 'add/remove toggle ok';
  });

  await step('picker: clicking an auto blur box dismisses that match', async () => {
    const before = await popup.evaluate(() => window.__bsPopup.getState().tabState.count);
    await popup.evaluate(() => window.__bsPopup.refresh());
    const beforeCount = await popup.evaluate(() => window.__bsPopup.getState().tabState.count);
    const box = await page.evaluate(() => {
      const r = document.querySelector('#email-footer').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.mouse.click(box.x, box.y);
    await sleep(200);
    const after = await page.evaluate(() => {
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const r = document.querySelector('#email-footer').getBoundingClientRect();
      return [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].filter((b) => intersects(b.getBoundingClientRect(), r)).length;
    });
    assert.equal(after, 0, 'footer email box dismissed');
    const stillMain = await page.evaluate(() => {
      const r = document.querySelector('#email').getBoundingClientRect();
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box')].filter((b) => intersects(b.getBoundingClientRect(), r)).length;
    });
    assert.equal(stillMain, 1);
    return `count ${beforeCount} → ${beforeCount - 1} (before pick: ${before})`;
  });

  await step('picker: Esc exits picking mode, manual blur stays', async () => {
    await page.keyboard.press('Escape');
    await sleep(150);
    await popup.evaluate(() => window.__bsPopup.refresh());
    const st = await popup.evaluate(() => {
      const s = window.__bsPopup.getState();
      return { manualMode: s.tabState.manualMode, pickBtn: document.getElementById('pickBtnTxt').textContent };
    });
    assert.equal(st.manualMode, false);
    assert.equal(st.pickBtn, 'Pick & blur elements');
    const layerPicking = await page.evaluate(() => document.getElementById('blurshot-pro-layer').classList.contains('blurshot-pro-picking'));
    assert.equal(layerPicking, false);
    const manualStill = await page.evaluate(() => document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box[data-bs-type="custom"]').length);
    assert.ok(manualStill >= 1, 'manual blur persists after leaving picker');
    return 'esc ok';
  });

  /* ================================================================ */
  /*  D. Pro license + custom keyword (popup)                        */
  /* ================================================================ */
  const proKey = P.generateKey('blurshot-e2e-pro');

  await step('popup Pro: invalid key rejected, valid key activates, custom keyword blurs text', async () => {
    await popup.evaluate(() => window.__bsPopup.activateLicense('BLUR-AAAA-BBBB-0000'));
    let st = await popup.evaluate(() => ({ pro: window.__bsPopup.getState().pro, toast: document.getElementById('toast').textContent }));
    assert.equal(st.pro, false);
    assert.match(st.toast, /isn't valid|올바르지/);

    await popup.evaluate((k) => window.__bsPopup.activateLicense(k), proKey);
    st = await popup.evaluate(() => {
      const s = window.__bsPopup.getState();
      return {
        pro: s.pro,
        badge: document.getElementById('proBadge').textContent,
        activeVisible: !document.getElementById('proActiveBox').hidden,
        inactiveHidden: document.getElementById('proInactiveBox').hidden,
        customAreaVisible: !document.getElementById('customArea').hidden,
        lockedHidden: document.getElementById('customLocked').hidden,
        keyMasked: document.getElementById('proKeyMasked').textContent
      };
    });
    assert.equal(st.pro, true);
    assert.equal(st.badge, 'PRO');
    assert.equal(st.activeVisible, true);
    assert.equal(st.inactiveHidden, true);
    assert.equal(st.customAreaVisible, true);
    assert.equal(st.lockedHidden, true);
    assert.ok(st.keyMasked.endsWith(proKey.slice(-4)));

    // add a custom keyword → content rescans and blurs "Project Phoenix"
    await popup.evaluate(() => window.__bsPopup.addCustomKeyword('Project Phoenix'));
    await sleep(450);
    const customInfo = await page.evaluate(() => {
      const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const r = document.querySelector('#secret-note').getBoundingClientRect();
      const custom = [...document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box[data-bs-type="custom"]')];
      return { total: custom.length, overNote: custom.filter((b) => intersects(b.getBoundingClientRect(), r)).length };
    });
    assert.ok(customInfo.overNote >= 1, 'custom keyword box should cover secret note');
    const tags = await popup.evaluate(() => [...document.querySelectorAll('#customList .tag')].map((t) => t.textContent.replace('×', '')));
    assert.deepEqual(tags, ['Project Phoenix']);
    const storedKeywords = await popup.evaluate(async () => (await chrome.storage.local.get('settings')).settings.customKeywords);
    assert.deepEqual(storedKeywords, ['Project Phoenix']);

    // remove the keyword via its tag × → custom box disappears
    await popup.click('#customList .tag button');
    await sleep(450);
    const afterRemove = await page.evaluate(() => document.querySelectorAll('#blurshot-pro-layer .blurshot-pro-box[data-bs-type="custom"]').length);
    // one custom box remains: the manual blur from the picker
    assert.ok(afterRemove <= customInfo.total - 1 + 1);
    const tagsAfter = await popup.evaluate(() => document.querySelectorAll('#customList .tag').length);
    assert.equal(tagsAfter, 0);
    return 'pro + custom keyword ok';
  });

  await step('popup: removing license returns to Free plan', async () => {
    await popup.evaluate(() => window.__bsPopup.removeLicense());
    const st = await popup.evaluate(() => {
      const s = window.__bsPopup.getState();
      return { pro: s.pro, badge: document.getElementById('proBadge').textContent, lockedVisible: !document.getElementById('customLocked').hidden, customHidden: document.getElementById('customArea').hidden, note: document.getElementById('toast').textContent };
    });
    assert.equal(st.pro, false);
    assert.equal(st.badge, 'FREE');
    assert.equal(st.lockedVisible, true);
    assert.equal(st.customHidden, true);
    return 'free restored';
  });

  /* ================================================================ */
  /*  E. Toolbar "Capture" button (content script → background)      */
  /* ================================================================ */
  await step('toolbar: Capture button captures the tab and opens the editor', async () => {
    await popup.evaluate(async (id) => { await chrome.tabs.update(id, { active: true }); }, fxTabId);
    await sleep(250);
    const pagePromise = ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/editor/editor.html'), timeout: 15000 });
    await page.evaluate(() => document.getElementById('blurshot-pro-root').shadowRoot.querySelector('#bs-shot').click());
    const ed = await pagePromise;
    attachPage(ed);
    await ed.waitForLoadState('domcontentloaded');
    await ed.waitForFunction(() => window.__bsEditor && window.__bsEditor.getState().img, null, { timeout: 10000 });
    const dims = await ed.evaluate(() => { const s = window.__bsEditor.getState(); return { w: s.w, h: s.h }; });
    assert.equal(dims.w, 1280);
    assert.equal(dims.h, 800);
    await ed.close();
    await sleep(200);
    return `editor opened ${dims.w}x${dims.h}`;
  });

  /* ================================================================ */
  /*  F. Popup capture → main editor tests                           */
  /* ================================================================ */
  await step('popup: Capture & Decorate captures the visible tab (with overlays)', async () => {
    await popup.evaluate(async (id) => { await chrome.tabs.update(id, { active: true }); }, fxTabId);
    await sleep(250);
    const pagePromise = ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/editor/editor.html'), timeout: 15000 });
    await popup.evaluate(() => { window.__bsKeepOpen = true; return window.__bsPopup.capture(); });
    editor = await pagePromise;
    attachPage(editor);
    await editor.waitForLoadState('domcontentloaded');
    await editor.waitForFunction(() => window.__bsEditor && window.__bsEditor.getState().img, null, { timeout: 10000 });
    const capInfo = await popup.evaluate(async () => { const c = (await chrome.storage.session.get('bsCapture')).bsCapture; return c ? { len: c.dataUrl.length, prefix: c.dataUrl.slice(0, 22), meta: c.meta } : null; });
    assert.ok(capInfo && capInfo.len > 20000, 'capture stored in storage.session: ' + JSON.stringify(capInfo && capInfo.len));
    assert.ok(capInfo.prefix.startsWith('data:image/png;base64'));
    return `capture ${Math.round(capInfo.len / 1024)} KB`;
  });

  const canvasState = () => editor.evaluate(() => {
    const s = window.__bsEditor.getState();
    const c = document.getElementById('preview');
    return {
      w: s.w, h: s.h, frameId: s.frameId, padding: s.padding, radius: s.radius, shadow: s.shadow, tool: s.tool,
      marks: s.marks.map((m) => ({ type: m.type, x: m.x, y: m.y, w: m.w, h: m.h })),
      pro: s.pro, highRes: s.highRes, exportScale: window.__bsEditor.exportScale(),
      canvasW: c.width, canvasH: c.height,
      badge: document.getElementById('proBadge').textContent,
      highResDisabled: document.getElementById('highRes').disabled,
      highResChecked: document.getElementById('highRes').checked,
      highResLabel: document.getElementById('highResLabel').textContent,
      watermarkNote: document.getElementById('watermarkNote').textContent,
      watermarkGood: document.getElementById('watermarkNote').classList.contains('good'),
      sizeLabel: document.getElementById('sizeLabel').textContent,
      marksCount: document.getElementById('marksCount').textContent,
      toolHint: document.getElementById('toolHint').textContent,
      frameCount: document.querySelectorAll('#frames .frame-btn').length,
      activeFrame: (document.querySelector('#frames .frame-btn.active') || {}).getAttribute ? document.querySelector('#frames .frame-btn.active').getAttribute('data-frame') : null
    };
  });

  const pixelAt = (x, y) => editor.evaluate(([px, py]) => {
    const c = document.getElementById('preview');
    return [...c.getContext('2d').getImageData(px, py, 1, 1).data];
  }, [x, y]);

  const whiteInWatermarkBand = () => editor.evaluate(() => {
    const s = window.__bsEditor.getState();
    const c = document.getElementById('preview');
    const ctx = c.getContext('2d');
    const L = window.BlurShotEditorCore.computeLayout(s.w, s.h, { padding: s.padding, radius: s.radius, scale: 1 });
    const y0 = Math.floor(L.imgY + L.imgH + 4);
    const h = Math.max(1, Math.floor(L.pad - 8));
    const d = ctx.getImageData(0, y0, c.width, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 235 && d[i + 1] > 235 && d[i + 2] > 235 && d[i + 3] > 200) n++;
    return { white: n, y0, h, cw: c.width };
  });

  let freeWhite = 0;
  let freeCorner = null;

  await step('editor: opens free with 6 frames, 1472×992 canvas, watermark drawn', async () => {
    const st = await canvasState();
    assert.equal(st.canvasW, 1472);
    assert.equal(st.canvasH, 992);
    assert.equal(st.frameId, 'aurora');
    assert.equal(st.frameCount, 6);
    assert.equal(st.activeFrame, 'aurora');
    assert.equal(st.pro, false);
    assert.equal(st.badge, 'FREE');
    assert.equal(st.highResDisabled, true);
    assert.equal(st.exportScale, 1);
    assert.equal(st.tool, 'none');
    assert.match(st.sizeLabel, /1472 × 992/);
    assert.equal(st.watermarkGood, false);
    freeCorner = await pixelAt(8, 8);
    const wm = await whiteInWatermarkBand();
    freeWhite = wm.white;
    assert.ok(freeWhite > 80, `watermark text should be visible (white px=${freeWhite})`);
    // canvas is not blank: center pixel is the screenshot (not a solid background)
    const mid = await pixelAt(736, 496);
    assert.ok(mid[3] === 255);
    return `free watermark white px=${freeWhite}, corner rgb=${freeCorner.slice(0, 3).join(',')}`;
  });

  await step('editor: frame switch changes background (aurora → ocean → aurora)', async () => {
    await editor.click('#frames .frame-btn[data-frame="ocean"]');
    await sleep(120);
    let st = await canvasState();
    assert.equal(st.frameId, 'ocean');
    const oceanCorner = await pixelAt(8, 8);
    assert.notDeepEqual(oceanCorner, freeCorner, 'ocean frame differs from aurora at the corner');
    assert.ok(oceanCorner[2] > oceanCorner[0], 'ocean corner is bluish');
    await editor.click('#frames .frame-btn[data-frame="aurora"]');
    await sleep(100);
    st = await canvasState();
    assert.equal(st.frameId, 'aurora');
    const back = await pixelAt(8, 8);
    assert.deepEqual(back, freeCorner, 'aurora corner restored');
    return `ocean rgb=${oceanCorner.slice(0, 3).join(',')}`;
  });

  await step('editor: padding / radius / shadow controls re-render', async () => {
    await editor.evaluate(() => { const p = document.getElementById('padding'); p.value = '120'; p.dispatchEvent(new Event('input', { bubbles: true })); });
    let st = await canvasState();
    assert.equal(st.padding, 120);
    assert.equal(st.canvasW, 1520);
    assert.equal(st.canvasH, 1040);
    assert.match(st.sizeLabel, /1520 × 1040/);
    await editor.evaluate(() => { const p = document.getElementById('padding'); p.value = '96'; p.dispatchEvent(new Event('input', { bubbles: true })); });
    await editor.evaluate(() => { const r = document.getElementById('radius'); r.value = '32'; r.dispatchEvent(new Event('input', { bubbles: true })); });
    st = await canvasState();
    assert.equal(st.radius, 32);
    assert.equal(st.canvasW, 1472);
    await editor.evaluate(() => { const r = document.getElementById('radius'); r.value = '18'; r.dispatchEvent(new Event('input', { bubbles: true })); });
    await editor.click('#shadow');
    st = await canvasState();
    assert.equal(st.shadow, false);
    await editor.click('#shadow');
    st = await canvasState();
    assert.equal(st.shadow, true);
    return 'controls ok';
  });

  async function dragOnCanvas(rx1, ry1, rx2, ry2) {
    const box = await editor.locator('#preview').boundingBox();
    assert.ok(box && box.width > 100, 'canvas bounding box');
    const x1 = box.x + box.width * rx1, y1 = box.y + box.height * ry1;
    const x2 = box.x + box.width * rx2, y2 = box.y + box.height * ry2;
    await editor.mouse.move(x1, y1);
    await editor.mouse.down();
    await editor.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 4 });
    await editor.mouse.move(x2, y2, { steps: 4 });
    await editor.mouse.up();
    await sleep(80);
  }

  await step('editor: mosaic & highlight tools, undo, clear', async () => {
    await editor.click('#tools button[data-tool="mosaic"]');
    let st = await canvasState();
    assert.equal(st.tool, 'mosaic');
    assert.match(st.toolHint, /mosaic/i);
    await dragOnCanvas(0.60, 0.28, 0.82, 0.44);
    st = await canvasState();
    assert.equal(st.marks.length, 1);
    assert.equal(st.marks[0].type, 'mosaic');
    assert.ok(st.marks[0].w > 50 && st.marks[0].h > 30, 'mosaic mark has size');
    assert.match(st.marksCount, /1/);

    await editor.click('#tools button[data-tool="highlight"]');
    st = await canvasState();
    assert.equal(st.tool, 'highlight', 'highlight tool selected (got ' + st.tool + ')');
    assert.match(st.toolHint, /highlight/i);
    await dragOnCanvas(0.08, 0.06, 0.42, 0.16);
    st = await canvasState();
    assert.equal(st.marks.length, 2, 'after highlight drag marks=' + JSON.stringify(st.marks) + ' tool=' + st.tool);
    assert.equal(st.marks[1].type, 'highlight');

    await editor.click('#undoBtn');
    st = await canvasState();
    assert.equal(st.marks.length, 1);
    assert.equal(st.marks[0].type, 'mosaic');

    await editor.click('#clearBtn');
    st = await canvasState();
    assert.equal(st.marks.length, 0);

    // tiny drags are ignored
    await editor.click('#tools button[data-tool="highlight"]');
    await dragOnCanvas(0.5, 0.5, 0.502, 0.502);
    st = await canvasState();
    assert.equal(st.marks.length, 0);

    // final marks for the exported preview: highlight the sensitive profile area + mosaic the notes
    await dragOnCanvas(0.10, 0.075, 0.44, 0.155);
    await editor.click('#tools button[data-tool="mosaic"]');
    await dragOnCanvas(0.56, 0.60, 0.72, 0.72);
    await editor.click('#tools button[data-tool="none"]');
    st = await canvasState();
    assert.equal(st.marks.length, 2);
    assert.equal(st.tool, 'none');
    return 'marks: ' + st.marks.map((m) => m.type).join(', ');
  });

  await step('editor: free PNG download is 1472×992', async () => {
    const [dl] = await Promise.all([
      editor.waitForEvent('download', { timeout: 15000 }),
      editor.click('#downloadBtn')
    ]);
    const p = await dl.path();
    const buf = fs.readFileSync(p);
    const sz = pngSize(buf);
    assert.equal(sz.w, 1472);
    assert.equal(sz.h, 992);
    assert.match(dl.suggestedFilename(), /^blurshot-\d{8}-\d{6}\.png$/);
    const toast = await editor.evaluate(() => document.getElementById('toast').textContent);
    assert.equal(toast, 'PNG downloaded!');
    return `${dl.suggestedFilename()} ${(buf.length / 1024).toFixed(0)} KB`;
  });

  await step('editor: Copy image (clipboard, falls back to download if blocked)', async () => {
    await editor.evaluate(() => { const t = document.getElementById('toast'); t.textContent = ''; t.classList.remove('show'); });
    await editor.click('#copyBtn');
    await editor.waitForFunction(() => {
      const t = document.getElementById('toast');
      return t.classList.contains('show') && /Copied|Clipboard|복사|클립보드/.test(t.textContent);
    }, null, { timeout: 8000 });
    const toast = await editor.evaluate(() => document.getElementById('toast').textContent);
    assert.ok(toast === 'Copied to clipboard!' || toast === 'Clipboard blocked — downloaded instead.', 'unexpected toast: ' + toast);
    return toast;
  });

  await step('editor Pro: activate license → 2×, watermark removed, badge PRO', async () => {
    await editor.fill('#edLicenseInput', proKey);
    await editor.click('#edLicenseBtn');
    await sleep(200);
    const st = await canvasState();
    assert.equal(st.pro, true);
    assert.equal(st.badge, 'PRO');
    assert.equal(st.exportScale, 2);
    assert.equal(st.highResDisabled, false);
    assert.equal(st.highResChecked, true);
    assert.equal(st.watermarkGood, true);
    assert.match(st.sizeLabel, /2944 × 1984/);
    const wm = await whiteInWatermarkBand();
    assert.ok(freeWhite - wm.white > 100, `watermark should be gone (free=${freeWhite}, pro=${wm.white})`);
    // 2x compose canvas
    const dims = await editor.evaluate(() => { const c = window.__bsEditor.composeToCanvas(2); return { w: c.width, h: c.height }; });
    assert.deepEqual(dims, { w: 2944, h: 1984 });
    return `free white=${freeWhite} → pro white=${wm.white}; 2x canvas ${dims.w}×${dims.h}`;
  });

  await step('editor Pro: PNG download is 2944×1984 (saved as sample export)', async () => {
    const [dl] = await Promise.all([
      editor.waitForEvent('download', { timeout: 15000 }),
      editor.click('#downloadBtn')
    ]);
    const p = await dl.path();
    const buf = fs.readFileSync(p);
    const sz = pngSize(buf);
    assert.equal(sz.w, 2944);
    assert.equal(sz.h, 1984);
    const samplePath = path.join(OUT_DIR, 'blurshot-pro-sample-2x.png');
    fs.copyFileSync(p, samplePath);
    savedShots.sample2x = samplePath;
    return `${sz.w}×${sz.h} ${(buf.length / 1024).toFixed(0)} KB → ${samplePath}`;
  });

  await step('i18n: editor switches to Korean (UI text updates), back to English', async () => {
    await editor.selectOption('#lang', 'ko');
    await sleep(120);
    const ko = await editor.evaluate(() => ({
      download: document.getElementById('downloadBtn').textContent,
      frame: document.querySelector('#frames .frame-btn[data-frame="aurora"] .frame-name').textContent,
      label: document.getElementById('highResLabel').textContent,
      htmlLang: document.documentElement.lang
    }));
    assert.equal(ko.download, 'PNG 다운로드');
    assert.equal(ko.frame, '오로라');
    assert.match(ko.label, /고해상도 2배/);
    assert.equal(ko.htmlLang, 'ko');
    await editor.selectOption('#lang', 'en');
    await sleep(120);
    assert.equal(await editor.evaluate(() => document.getElementById('downloadBtn').textContent), 'Download PNG');
    return ko.download + ' / ' + ko.frame;
  });

  await step('i18n: popup ↔ content toolbar switch language together (ko → en)', async () => {
    await popup.selectOption('#lang', 'ko');
    await popup.waitForFunction(() => document.getElementById('autoToggleTxt').textContent === '자동 가리기 ON', null, { timeout: 5000 });
    const ko = await popup.evaluate(() => document.getElementById('autoToggleTxt').textContent);
    assert.equal(ko, '자동 가리기 ON');
    await page.waitForFunction(() => {
      const h = document.getElementById('blurshot-pro-root');
      return h && h.shadowRoot && h.shadowRoot.querySelector('#bs-auto-txt').textContent === '자동 가리기 ON';
    }, null, { timeout: 5000 });
    const tbKo = await page.evaluate(() => document.getElementById('blurshot-pro-root').shadowRoot.querySelector('#bs-auto-txt').textContent);
    assert.equal(tbKo, '자동 가리기 ON');
    await popup.selectOption('#lang', 'en');
    await popup.waitForFunction(() => document.getElementById('autoToggleTxt').textContent === 'Auto Blur: ON', null, { timeout: 5000 });
    const en = await popup.evaluate(() => document.getElementById('autoToggleTxt').textContent);
    assert.equal(en, 'Auto Blur: ON');
    await page.waitForFunction(() => {
      const h = document.getElementById('blurshot-pro-root');
      return h && h.shadowRoot && h.shadowRoot.querySelector('#bs-auto-txt').textContent === 'Auto blur ON';
    }, null, { timeout: 5000 });
    const tbEn = await page.evaluate(() => document.getElementById('blurshot-pro-root').shadowRoot.querySelector('#bs-auto-txt').textContent);
    assert.equal(tbEn, 'Auto blur ON');
    return 'ko: ' + ko + ' / en: ' + en;
  });

  await step('editor: language dropdown shows all 5 languages', async () => {
    const labels = await editor.evaluate(() => [...document.querySelectorAll('#lang option')].map((o) => o.value + ':' + o.textContent));
    assert.deepEqual(labels, ['en:English', 'ko:한국어', 'vi:Tiếng Việt', 'zh_TW:繁體中文', 'ja:日本語']);
    // sanity-check translation switching for VI / ZH-TW / JA
    for (const [code, expected] of [['vi', 'Tải PNG'], ['zh_TW', '下載 PNG'], ['ja', 'PNG をダウンロード']]) {
      await editor.selectOption('#lang', code);
      await sleep(100);
      assert.equal(await editor.evaluate(() => document.getElementById('downloadBtn').textContent), expected, code);
    }
    await editor.selectOption('#lang', 'en');
    await sleep(100);
    return 'vi / zh_TW / ja switch ok';
  });

  /* -------- screenshots -------- */
  await step('screenshot: editor (Pro, aurora frame, marks)', async () => {
    await editor.bringToFront();
    await editor.evaluate(() => {
      document.querySelector('.panel').scrollTop = 0;
      const t = document.getElementById('toast');
      t.classList.remove('show');
      t.textContent = '';
    });
    await editor.mouse.move(10, 400);
    await sleep(250);
    const p = path.join(OUT_DIR, 'blurshot-pro-2-editor.png');
    await editor.screenshot({ path: p });
    savedShots.editor = p;
    const sz = pngSize(fs.readFileSync(p));
    assert.equal(sz.w, 1280);
    assert.equal(sz.h, 800);
    return p;
  });

  await step('screenshot: popup close-up (Pro active, auto blur ON)', async () => {
    await popup.bringToFront();
    await popup.evaluate(() => window.__bsPopup.refresh());
    await sleep(200);
    const st = await popup.evaluate(async () => {
      const s = window.__bsPopup.getState();
      let direct = null;
      try { direct = await chrome.tabs.sendMessage(s.tab.id, { type: 'BS_GET_STATE' }); } catch (e) { direct = String(e); }
      return { autoOn: s.tabState && s.tabState.autoOn, count: s.tabState && s.tabState.count, pro: s.pro, tabId: s.tab && s.tab.id, ts: s.tabState ? { autoOn: s.tabState.autoOn, count: s.tabState.count, injected: s.tabState.injected } : null, direct: direct ? { autoOn: direct.autoOn, count: direct.count, injected: direct.injected } : direct, unavailable: s.unavailable };
    });
    assert.equal(st.autoOn, true, 'popup tabState: ' + JSON.stringify(st));
    assert.equal(st.pro, true, 'popup pro state: ' + JSON.stringify(st));
    await popup.evaluate(() => {
      const m = document.querySelector('.main');
      if (m) m.scrollTop = 0;
      const t = document.getElementById('toast');
      t.classList.remove('show');
      t.textContent = '';
    });
    await sleep(120);
    const p = path.join(OUT_DIR, 'blurshot-pro-3-popup.png');
    await popup.locator('#app').screenshot({ path: p });
    savedShots.popup = p;
    const sz = pngSize(fs.readFileSync(p));
    assert.equal(sz.w, 360);
    assert.equal(sz.h, 600);
    return `${p} (count=${st.count})`;
  });

  await step('console: zero console errors / page errors across all pages', async () => {
    assert.deepEqual(consoleErrors, [], 'console errors:\n' + consoleErrors.join('\n'));
    return '0 errors';
  });
} catch (err) {
  failures++;
  console.error('FATAL:', err);
} finally {
  try { await ctx.close(); } catch (e) { /* ignore */ }
  try { server.close(); } catch (e) { /* ignore */ }
}

console.log('\n================ BlurShot Pro e2e summary ================');
console.log(`passed: ${results.filter((r) => r.ok).length} / ${results.length}, failed: ${failures}`);
for (const r of results.filter((x) => !x.ok)) console.log('  FAIL:', r.name, '—', r.note);
if (Object.keys(savedShots).length) console.log('screenshots:', JSON.stringify(savedShots, null, 2));
process.exit(failures ? 1 : 0);
