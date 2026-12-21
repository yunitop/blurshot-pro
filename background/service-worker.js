/*!
 * BlurShot Pro — MV3 service worker
 * Responsibilities: default settings, captureVisibleTab orchestration, opening the editor.
 * No network access, no remote code.
 */
'use strict';

var DEFAULT_SETTINGS = {
  types: { email: true, phone: true, card: true, account: true, ip: true, apiKey: true, amount: false },
  blurStyle: 'blur',
  customKeywords: []
};

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

chrome.runtime.onInstalled.addListener(function () {
  chrome.storage.local.get(['settings', 'bsInstalledAt'], function (res) {
    var patch = {};
    if (!res.settings) patch.settings = DEFAULT_SETTINGS;
    if (!res.bsInstalledAt) patch.bsInstalledAt = Date.now();
    if (Object.keys(patch).length) chrome.storage.local.set(patch);
    // Set version marker for diagnostics (used by tests)
    chrome.storage.local.set({ bsVersion: chrome.runtime.getManifest().version });
  });
});

/** Store the capture and open (or refresh) the editor tab. */
async function openEditor(dataUrl, meta) {
  await chrome.storage.session.set({
    bsCapture: {
      dataUrl: dataUrl,
      meta: meta || {},
      ts: Date.now()
    }
  });
  await chrome.tabs.create({ url: chrome.runtime.getURL('editor/editor.html'), active: true });
}

/**
 * Capture the visible part of a tab.
 * opts: { tabId, windowId, meta }
 */
async function captureToEditor(opts) {
  var tabId = opts.tabId;
  var windowId = opts.windowId;
  var meta = opts.meta || {};
  if (tabId == null) return { ok: false, error: 'No tab' };

  // Hide the in-page toolbar/hover highlight right before capturing.
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'BS_PRE_CAPTURE' });
  } catch (e) { /* content script not injected — fine */ }

  try {
    await sleep(110);
    var dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    if (!dataUrl) throw new Error('captureVisibleTab returned empty');
    try { await chrome.tabs.sendMessage(tabId, { type: 'BS_POST_CAPTURE' }); } catch (e2) { /* ignore */ }
    await openEditor(dataUrl, meta);
    return { ok: true };
  } catch (err) {
    try { await chrome.tabs.sendMessage(tabId, { type: 'BS_POST_CAPTURE' }); } catch (e3) { /* ignore */ }
    return { ok: false, error: String((err && err.message) || err) };
  }
}

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg.type !== 'string') return;

  if (msg.type === 'BS_CAPTURE_EDIT') {
    // Popup passes the target tab explicitly; the in-page toolbar omits it and relies on sender.tab.
    var hasExplicit = msg.tabId != null;
    var tab = sender.tab;
    var req = {
      tabId: hasExplicit ? msg.tabId : (tab ? tab.id : null),
      windowId: hasExplicit ? msg.windowId : (tab ? tab.windowId : null),
      meta: msg.meta || (tab ? { title: tab.title || '', url: tab.url || '' } : {})
    };
    captureToEditor(req).then(function (res) { sendResponse(res); });
    return true;
  }

  if (msg.type === 'BS_PING') {
    sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
    return;
  }

  if (msg.type === 'BS_BROADCAST_SYNC') {
    broadcastSync();
    sendResponse({ ok: true });
    return;
  }
});

/** Ask every tab with BlurShot injected to reload settings / language / license from storage. */
function broadcastSync() {
  chrome.tabs.query({}, function (tabs) {
    (tabs || []).forEach(function (t) {
      try {
        var p = chrome.tabs.sendMessage(t.id, { type: 'BS_SYNC_FROM_STORAGE' });
        if (p && typeof p.catch === 'function') p.catch(function () { /* no content script in this tab */ });
      } catch (e) { /* ignore */ }
    });
  });
}

/**
 * Content scripts don't always receive chrome.storage.onChanged reliably, so the service worker
 * (which does) broadcasts a lightweight sync request to every tab that has BlurShot injected.
 */
chrome.storage.onChanged.addListener(function (changes, area) {
  if (area !== 'local') return;
  if (!changes.settings && !changes.uiLang && !changes.license) return;
  broadcastSync();
});
