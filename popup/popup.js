/*!
 * BlurShot Pro — popup controller
 */
(function () {
  'use strict';

  var I = window.BlurShotI18n;
  var P = window.BlurShotPro;
  var D = window.BlurShotDetect;

  var DEFAULT_SETTINGS = {
    types: { email: true, phone: true, card: true, account: true, ip: true, apiKey: true, amount: false },
    blurStyle: 'blur',
    customKeywords: []
  };

  var CONTENT_FILES = ['src/lib/detect.js', 'src/lib/i18n.js', 'src/lib/pro.js', 'content/content.js'];

  var state = {
    lang: 'en',
    settings: normalizeSettings(null),
    license: null,
    pro: false,
    tab: null,
    tabState: null,
    unavailable: false,
    toastTimer: 0
  };

  var el = {};

  function normalizeSettings(s) {
    var out = {
      types: { email: true, phone: true, card: true, account: true, ip: true, apiKey: true, amount: false },
      blurStyle: 'blur',
      customKeywords: []
    };
    if (s && typeof s === 'object') {
      if (s.types && typeof s.types === 'object') {
        Object.keys(out.types).forEach(function (k) {
          if (typeof s.types[k] === 'boolean') out.types[k] = s.types[k];
        });
      }
      if (s.blurStyle === 'mosaic' || s.blurStyle === 'blur') out.blurStyle = s.blurStyle;
      if (Array.isArray(s.customKeywords)) {
        out.customKeywords = s.customKeywords.filter(function (x) { return typeof x === 'string' && x.trim(); });
      }
    }
    return out;
  }

  function $(id) { return document.getElementById(id); }

  function cacheEls() {
    el = {
      lang: $('lang'),
      autoToggle: $('autoToggle'),
      autoToggleTxt: $('autoToggleTxt'),
      statusLine: $('statusLine'),
      statusText: $('statusText'),
      typeChips: $('typeChips'),
      blurStyle: $('blurStyle'),
      pickBtn: $('pickBtn'),
      pickBtnTxt: $('pickBtnTxt'),
      pickHint: $('pickHint'),
      captureBtn: $('captureBtn'),
      customLocked: $('customLocked'),
      customArea: $('customArea'),
      customList: $('customList'),
      customEmpty: $('customEmpty'),
      customInput: $('customInput'),
      customAdd: $('customAdd'),
      proBadge: $('proBadge'),
      proActiveBox: $('proActiveBox'),
      proInactiveBox: $('proInactiveBox'),
      proKeyMasked: $('proKeyMasked'),
      licenseInput: $('licenseInput'),
      licenseBtn: $('licenseBtn'),
      licenseRemove: $('licenseRemove'),
      getProLink: $('getProLink'),
      privacyLink: $('privacyLink'),
      toast: $('toast')
    };
  }

  function buildLangSelect() {
    el.lang.textContent = '';
    I.LANGS.forEach(function (code) {
      var opt = document.createElement('option');
      opt.value = code;
      opt.textContent = I.LANG_LABELS[code];
      el.lang.appendChild(opt);
    });
    el.lang.value = state.lang;
  }

  function applyLang() {
    document.documentElement.lang = state.lang === 'zh_TW' ? 'zh-Hant' : state.lang;
    I.apply(document, state.lang);
  }

  function fillControls() {
    var boxes = el.typeChips.querySelectorAll('input[type="checkbox"]');
    for (var i = 0; i < boxes.length; i++) {
      var t = boxes[i].getAttribute('data-type');
      boxes[i].checked = !!state.settings.types[t];
    }
    el.blurStyle.value = state.settings.blurStyle;
  }

  function maskKey(key) {
    if (!key) return '';
    return key.slice(0, 10) + '••••-' + key.slice(-4);
  }

  function showToast(key, vars) {
    el.toast.textContent = I.t(key, state.lang, vars);
    el.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 2400);
  }

  function showToastRaw(text) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 2600);
  }

  function renderCustomList() {
    el.customList.textContent = '';
    var list = state.pro ? (state.settings.customKeywords || []) : [];
    el.customEmpty.hidden = !state.pro || list.length > 0;
    list.forEach(function (kw) {
      var tag = document.createElement('span');
      tag.className = 'tag';
      var txt = document.createElement('span');
      txt.textContent = kw;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-label', 'remove');
      btn.textContent = '×';
      btn.addEventListener('click', function () { removeCustomKeyword(kw); });
      tag.appendChild(txt);
      tag.appendChild(btn);
      el.customList.appendChild(tag);
    });
  }

  function render() {
    var lang = state.lang;
    var ts = state.tabState;
    var injected = !!(ts && ts.injected);
    var autoOn = !!(injected && ts.autoOn);

    el.autoToggle.classList.toggle('on', autoOn);
    el.autoToggle.setAttribute('aria-pressed', autoOn ? 'true' : 'false');
    el.autoToggleTxt.textContent = I.t(autoOn ? 'autoOnLabel' : 'autoOffLabel', lang);

    var statusText;
    var statusCls = '';
    if (state.unavailable) {
      statusText = I.t('popUnavailable', lang);
      statusCls = 'warn';
    } else if (autoOn) {
      if (ts.count > 0) {
        statusText = I.t('popDetected', lang, { n: ts.count });
        statusCls = 'on';
      } else {
        statusText = I.t('popDetectedNone', lang);
      }
    } else {
      statusText = I.t('popIdle', lang);
    }
    el.statusText.textContent = statusText;
    el.statusLine.className = 'status ' + statusCls;

    var picking = !!(injected && ts.manualMode);
    el.pickBtn.classList.toggle('on', picking);
    el.pickBtnTxt.textContent = I.t(picking ? 'popPickStop' : 'popPick', lang);
    el.pickHint.hidden = !picking;

    var pro = state.pro;
    el.customLocked.hidden = pro;
    el.customArea.hidden = !pro;
    renderCustomList();

    el.proBadge.textContent = I.t(pro ? 'proBadge' : 'freeBadge', lang);
    el.proBadge.classList.toggle('on', pro);
    el.proActiveBox.hidden = !pro;
    el.proInactiveBox.hidden = pro;
    if (pro && state.license) el.proKeyMasked.textContent = maskKey(state.license.key);

    el.lang.value = state.lang;
    var boxes = el.typeChips.querySelectorAll('input[type="checkbox"]');
    for (var i = 0; i < boxes.length; i++) {
      boxes[i].checked = !!state.settings.types[boxes[i].getAttribute('data-type')];
    }
    el.blurStyle.value = state.settings.blurStyle;
  }

  function saveSettings() {
    try { chrome.storage.local.set({ settings: state.settings }); } catch (e) { /* ignore */ }
  }

  async function pushSettingsToTab() {
    if (!state.tab || !state.tabState || !state.tabState.injected) return;
    try {
      var res = await chrome.tabs.sendMessage(state.tab.id, { type: 'BS_UPDATE_SETTINGS', settings: state.settings });
      if (res) state.tabState = res;
    } catch (e) { /* tab may have navigated */ }
    render();
  }

  /** Ask the content script to reload settings/language/license from chrome.storage.local. */
  async function syncTabFromStorage() {
    if (!state.tab || !state.tabState || !state.tabState.injected) return;
    try {
      var res = await chrome.tabs.sendMessage(state.tab.id, { type: 'BS_SYNC_FROM_STORAGE' });
      if (res && res.injected) state.tabState = res;
    } catch (e) { /* ignore */ }
    render();
  }

  async function injectContent(tabId) {
    await chrome.scripting.executeScript({ target: { tabId: tabId }, files: CONTENT_FILES });
    try {
      await chrome.scripting.insertCSS({ target: { tabId: tabId }, files: ['content/content.css'] });
    } catch (e) { /* CSS injection can fail on restricted pages after JS succeeded */ }
  }

  async function refreshTabState() {
    if (!state.tab) { state.tabState = null; return; }
    try {
      var res = await chrome.tabs.sendMessage(state.tab.id, { type: 'BS_GET_STATE' });
      if (res && res.injected) {
        state.tabState = res;
        state.unavailable = false;
      } else {
        state.tabState = null;
      }
    } catch (e) {
      state.tabState = null;
    }
  }

  async function onAutoToggle() {
    if (!state.tab) return;
    var tabId = state.tab.id;
    var ts = state.tabState;
    var next = !(ts && ts.injected && ts.autoOn);
    el.autoToggle.disabled = true;
    try {
      if (next) {
        if (!(ts && ts.injected)) await injectContent(tabId);
        var res = await chrome.tabs.sendMessage(tabId, { type: 'BS_SET_AUTO', on: true, settings: state.settings });
        state.tabState = res || null;
        state.unavailable = false;
        if (res && res.toolbarHidden) {
          res = await chrome.tabs.sendMessage(tabId, { type: 'BS_SHOW_TOOLBAR' });
          state.tabState = res || state.tabState;
        }
      } else {
        var res2 = await chrome.tabs.sendMessage(tabId, { type: 'BS_SET_AUTO', on: false });
        state.tabState = res2 || null;
      }
    } catch (err) {
      state.tabState = null;
      state.unavailable = true;
    }
    el.autoToggle.disabled = false;
    render();
  }

  async function onPick() {
    if (!state.tab) return;
    var tabId = state.tab.id;
    try {
      var ts = state.tabState;
      var picking = !!(ts && ts.injected && ts.manualMode);
      if (!(ts && ts.injected)) await injectContent(tabId);
      var res = await chrome.tabs.sendMessage(tabId, { type: 'BS_SET_MANUAL', on: !picking });
      state.tabState = res || null;
      state.unavailable = false;
    } catch (err) {
      state.tabState = null;
      state.unavailable = true;
    }
    render();
  }

  async function onCapture() {
    if (!state.tab) return;
    var tab = state.tab;
    el.captureBtn.disabled = true;
    try {
      var res = await chrome.runtime.sendMessage({
        type: 'BS_CAPTURE_EDIT',
        tabId: tab.id,
        windowId: tab.windowId,
        meta: { title: tab.title || '', url: tab.url || '' }
      });
      if (res && res.ok) {
        if (!window.__bsKeepOpen) {
          setTimeout(function () { window.close(); }, 80);
        }
      } else {
        showToastRaw(res && res.error ? res.error : I.t('popUnavailable', state.lang));
      }
    } catch (e) {
      showToastRaw(String((e && e.message) || e));
    }
    el.captureBtn.disabled = false;
  }

  function addCustomKeyword() {
    if (!state.pro) { showToast('popCustomProRequired'); return; }
    var v = D.validateCustomKeyword(el.customInput.value);
    if (!v.ok) { showToast('popCustomInvalid'); return; }
    var list = state.settings.customKeywords.slice();
    var exists = list.some(function (k) { return k.toLowerCase() === v.normalized.toLowerCase(); });
    if (exists) { showToast('popCustomExists'); return; }
    list.push(v.normalized);
    state.settings.customKeywords = list;
    el.customInput.value = '';
    saveSettings();
    pushSettingsToTab();
    render();
  }

  function removeCustomKeyword(kw) {
    state.settings.customKeywords = state.settings.customKeywords.filter(function (k) { return k !== kw; });
    saveSettings();
    pushSettingsToTab();
    render();
  }

  function activateLicense() {
    var btn = el.licenseBtn;
    if (btn) btn.disabled = true;
    showToast('popLicenseChecking');
    return P.verifyLicense(el.licenseInput.value).then(function (res) {
      if (btn) btn.disabled = false;
      if (!res || !res.ok) {
        var toastKey = res && res.error === 'network' ? 'popLicenseNetwork'
          : (res && res.error === 'refunded' ? 'popLicenseRefunded' : 'popLicenseInvalid');
        showToast(toastKey);
        return;
      }
      state.license = {
        key: res.key,
        source: res.mode,
        activatedAt: Date.now(),
        verifiedAt: res.verifiedAt || new Date().toISOString()
      };
      state.pro = true;
      el.licenseInput.value = '';
      chrome.storage.local.set({ license: state.license });
      showToast('popLicenseOk');
      render();
      syncTabFromStorage();
    });
  }

  function removeLicense() {
    state.license = null;
    state.pro = false;
    try { chrome.storage.local.remove('license'); } catch (e) { /* ignore */ }
    showToast('popLicenseRemoved');
    render();
    syncTabFromStorage();
  }

  function onStorageChanged(changes, area) {
    if (area !== 'local') return;
    if (changes.uiLang) {
      state.lang = I.normalizeLang(changes.uiLang.newValue || I.detectLang());
      applyLang();
    }
    if (changes.settings) state.settings = normalizeSettings(changes.settings.newValue);
    if ('license' in changes) {
      state.license = changes.license.newValue || null;
      state.pro = P.isPro(state.license);
    }
    render();
  }

  function bindEvents() {
    el.lang.addEventListener('change', function () {
      state.lang = I.normalizeLang(el.lang.value);
      chrome.storage.local.set({ uiLang: state.lang });
      applyLang();
      render();
      syncTabFromStorage();
    });

    el.typeChips.addEventListener('change', function (ev) {
      var target = ev.target;
      if (!target || target.type !== 'checkbox') return;
      var t = target.getAttribute('data-type');
      if (!t) return;
      state.settings.types[t] = !!target.checked;
      saveSettings();
      pushSettingsToTab();
    });

    el.blurStyle.addEventListener('change', function () {
      state.settings.blurStyle = el.blurStyle.value === 'mosaic' ? 'mosaic' : 'blur';
      saveSettings();
      pushSettingsToTab();
    });

    el.autoToggle.addEventListener('click', onAutoToggle);
    el.pickBtn.addEventListener('click', onPick);
    el.captureBtn.addEventListener('click', onCapture);
    el.customAdd.addEventListener('click', addCustomKeyword);
    el.customInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addCustomKeyword(); }
    });
    el.licenseBtn.addEventListener('click', activateLicense);
    el.licenseInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); activateLicense(); }
    });
    el.licenseRemove.addEventListener('click', removeLicense);
  }

  async function init() {
    cacheEls();
    var stored = await chrome.storage.local.get(['uiLang', 'settings', 'license']);
    state.lang = stored.uiLang ? I.normalizeLang(stored.uiLang) : I.detectLang();
    state.settings = normalizeSettings(stored.settings);
    state.license = stored.license || null;
    state.pro = P.isPro(state.license);

    buildLangSelect();
    applyLang();
    fillControls();
    bindEvents();
    el.getProLink.href = P.PURCHASE_URL;
    el.privacyLink.href = chrome.runtime.getURL('privacy.html');

    try {
      var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      state.tab = tabs && tabs[0] ? tabs[0] : null;
    } catch (e) {
      state.tab = null;
    }
    await refreshTabState();
    render();
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  document.addEventListener('DOMContentLoaded', init);

  /* Test / automation hook (used by the Playwright e2e suite). */
  window.__bsPopup = {
    getState: function () { return state; },
    attachTab: async function (tabId) {
      state.tab = await chrome.tabs.get(tabId);
      state.unavailable = false;
      await refreshTabState();
      render();
      return state.tab;
    },
    refresh: async function () {
      try {
        var stored = await chrome.storage.local.get(['uiLang', 'settings', 'license']);
        if (stored.uiLang) {
          state.lang = I.normalizeLang(stored.uiLang);
          applyLang();
        }
        if (stored.settings) state.settings = normalizeSettings(stored.settings);
        state.license = stored.license || null;
        state.pro = P.isPro(state.license);
      } catch (e) { /* ignore */ }
      await refreshTabState();
      render();
    },
    toggleAuto: onAutoToggle,
    togglePick: onPick,
    capture: onCapture,
    addCustomKeyword: function (kw) { el.customInput.value = kw; addCustomKeyword(); },
    activateLicense: function (k) { el.licenseInput.value = k; return activateLicense(); },
    removeLicense: removeLicense,
    applyLanguage: function (code) {
      state.lang = I.normalizeLang(code);
      el.lang.value = state.lang;
      applyLang();
      render();
    },
    updateSettings: async function (patch) {
      if (patch.types) Object.keys(patch.types).forEach(function (k) { state.settings.types[k] = !!patch.types[k]; });
      if (patch.blurStyle) state.settings.blurStyle = patch.blurStyle;
      if (patch.customKeywords) state.settings.customKeywords = patch.customKeywords.slice();
      saveSettings();
      await pushSettingsToTab();
      render();
    },
    injectContent: injectContent
  };
})();
