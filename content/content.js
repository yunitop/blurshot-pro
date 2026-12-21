/*!
 * BlurShot Pro — content script (isolated world)
 * Injected on demand with: src/lib/detect.js, src/lib/i18n.js, src/lib/pro.js, content/content.js
 */
(function () {
  'use strict';

  var D = window.BlurShotDetect;
  var I = window.BlurShotI18n;
  var P = window.BlurShotPro;
  if (!D || !I) return;

  if (window.__blurShotPro) {
    try { window.__blurShotPro.onReinject(); } catch (e) { /* ignore */ }
    return;
  }

  var DEFAULT_SETTINGS = {
    types: { email: true, phone: true, card: true, account: true, ip: true, apiKey: true, amount: false },
    blurStyle: 'blur',
    customKeywords: []
  };

  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, TEXTAREA: 1, OPTION: 1, SELECT: 1,
    IFRAME: 1, CANVAS: 1, SVG: 1, HEAD: 1, TITLE: 1, META: 1, LINK: 1
  };

  var state = {
    autoOn: false,
    manualMode: false,
    preCapture: false,
    settings: normalizeAppSettings(null),
    uiLang: I.detectLang(),
    license: null,
    pro: false,
    records: [],
    manualEls: [],
    suppressed: Object.create(null),
    fieldSuppressed: typeof WeakSet !== 'undefined' ? new WeakSet() : null,
    count: 0,
    counts: {},
    toolbarHidden: false
  };

  var layer = null;        // fixed overlay layer (direct child of <html>)
  var boxesRoot = null;    // container for blur boxes
  var hoverBox = null;
  var toolbarHost = null;
  var toolbarEls = null;
  var boxRecord = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var observer = null;
  var rescanTimer = 0;
  var scrollRaf = 0;
  var hoverTarget = null;

  /* ------------------------------------------------------------------ */
  /*  Settings helpers                                                   */
  /* ------------------------------------------------------------------ */

  function normalizeAppSettings(s) {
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

  function detectSettings() {
    var types = state.settings.types;
    return {
      email: types.email,
      phone: types.phone,
      card: types.card,
      account: types.account,
      ip: types.ip,
      apiKey: types.apiKey,
      amount: types.amount,
      customKeywords: state.pro ? state.settings.customKeywords : []
    };
  }

  function loadStorage(cb) {
    try {
      chrome.storage.local.get(['settings', 'uiLang', 'license'], function (res) {
        applyStored(res || {});
        if (cb) cb();
      });
    } catch (e) {
      if (cb) cb();
    }
  }

  function syncFromStorage() {
    return new Promise(function (resolve) {
      loadStorage(function () {
        applyBoxStyle();
        if (state.autoOn) scanPage();
        else updateToolbar();
        resolve(getState());
      });
    });
  }

  function applyStored(res) {
    if (res.settings) state.settings = normalizeAppSettings(res.settings);
    if (res.uiLang) state.uiLang = I.normalizeLang(res.uiLang);
    if ('license' in res) {
      state.license = res.license || null;
      state.pro = !!(P && P.isPro(state.license));
    }
  }

  /* ------------------------------------------------------------------ */
  /*  DOM setup                                                          */
  /* ------------------------------------------------------------------ */

  function ensureDom() {
    if (!layer || !layer.isConnected) {
      layer = document.createElement('div');
      layer.id = 'blurshot-pro-layer';
      layer.className = 'blurshot-pro-layer';
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = 'position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;margin:0!important;padding:0!important;border:0!important;overflow:visible!important;background:transparent!important;pointer-events:none!important;z-index:2147483645!important;';
      document.documentElement.appendChild(layer);

      boxesRoot = document.createElement('div');
      boxesRoot.className = 'blurshot-pro-boxes';
      boxesRoot.style.cssText = 'position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;';
      layer.appendChild(boxesRoot);

      hoverBox = document.createElement('div');
      hoverBox.className = 'blurshot-pro-hover';
      hoverBox.style.cssText = 'position:fixed!important;display:none;pointer-events:none!important;z-index:5!important;border:2px solid #6366f1!important;background:rgba(99,102,241,0.14)!important;border-radius:4px!important;box-sizing:border-box!important;';
      layer.appendChild(hoverBox);
    }
    ensureToolbar();
  }

  function svgIcon(kind) {
    if (kind === 'logo') {
      return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><defs><linearGradient id="bslg" x1="0" y1="0" x2="24" y2="24"><stop stop-color="#6366F1"/><stop offset="1" stop-color="#EC4899"/></linearGradient></defs><rect width="24" height="24" rx="7" fill="url(#bslg)"/><rect x="5" y="6" width="9" height="2.4" rx="1.2" fill="white" opacity=".95"/><rect x="5" y="10.5" width="6" height="2.4" rx="1.2" fill="white" opacity=".65"/><g fill="white" opacity=".95"><rect x="13" y="13" width="3" height="3"/><rect x="16" y="13" width="3" height="3" opacity=".7"/><rect x="13" y="16" width="3" height="3" opacity=".7"/><rect x="16" y="16" width="3" height="3"/></g></svg>';
    }
    if (kind === 'eye') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.5 12s3.6-6.8 9.5-6.8S21.5 12 21.5 12s-3.6 6.8-9.5 6.8S2.5 12 2.5 12Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="currentColor"/></svg>';
    }
    if (kind === 'pick') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="6.5" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/></svg>';
    }
    if (kind === 'camera') {
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.4-2h4.8l1.4 2h1.7A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-8Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12.5" r="3.2" stroke="currentColor" stroke-width="2"/></svg>';
    }
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  }

  function toolbarCss() {
    return [
      ':host{all:initial;font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans KR","Noto Sans JP","PingFang TC","Microsoft YaHei",sans-serif;}',
      '.bar{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:14px;background:rgba(17,24,39,0.94);color:#f9fafb;box-shadow:0 12px 32px rgba(0,0,0,0.35),0 0 0 1px rgba(255,255,255,0.08) inset;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);font-size:13px;line-height:1;cursor:default;white-space:nowrap;user-select:none;}',
      '.brand{display:flex;align-items:center;gap:6px;padding:0 6px 0 2px;font-weight:700;letter-spacing:-0.01em;color:#fff;}',
      '.brand-name{font-size:13px;opacity:.92;}',
      '.btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border:0;border-radius:9px;background:rgba(255,255,255,0.08);color:#e5e7eb;font:inherit;font-weight:600;font-size:12.5px;cursor:pointer;transition:background .12s ease,color .12s ease,transform .06s ease;}',
      '.btn:hover{background:rgba(255,255,255,0.16);color:#fff;}',
      '.btn:active{transform:scale(0.97);}',
      '.btn .ico{display:inline-flex;align-items:center;}',
      '.btn.on{background:linear-gradient(135deg,#6366F1,#8B5CF6);color:#fff;box-shadow:0 4px 12px rgba(99,102,241,0.45);}',
      '.btn.on:hover{background:linear-gradient(135deg,#7377f5,#9a6bf8);}',
      '.count{font-size:12px;color:#c7d2fe;padding:0 4px;min-width:0;font-weight:600;}',
      '.count:empty{display:none;}',
      '.icon-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#9ca3af;cursor:pointer;}',
      '.icon-btn:hover{background:rgba(255,255,255,0.12);color:#fff;}'
    ].join('');
  }

  function ensureToolbar() {
    if (toolbarHost && toolbarHost.isConnected) return;
    toolbarHost = document.createElement('div');
    toolbarHost.id = 'blurshot-pro-root';
    toolbarHost.style.cssText = 'all:initial;position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important;';
    document.documentElement.appendChild(toolbarHost);

    var shadow = toolbarHost.attachShadow({ mode: 'open' });
    var style = document.createElement('style');
    style.textContent = toolbarCss();
    shadow.appendChild(style);

    var bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'BlurShot Pro');
    bar.innerHTML =
      '<div class="brand"><span class="logo">' + svgIcon('logo') + '</span><span class="brand-name">BlurShot</span></div>' +
      '<button type="button" class="btn" id="bs-auto"><span class="ico">' + svgIcon('eye') + '</span><span id="bs-auto-txt"></span></button>' +
      '<button type="button" class="btn" id="bs-pick"><span class="ico">' + svgIcon('pick') + '</span><span id="bs-pick-txt"></span></button>' +
      '<button type="button" class="btn" id="bs-shot"><span class="ico">' + svgIcon('camera') + '</span><span id="bs-shot-txt"></span></button>' +
      '<span class="count" id="bs-count"></span>' +
      '<button type="button" class="icon-btn" id="bs-close">' + svgIcon('close') + '</button>';
    shadow.appendChild(bar);

    toolbarEls = {
      bar: bar,
      autoBtn: bar.querySelector('#bs-auto'),
      autoTxt: bar.querySelector('#bs-auto-txt'),
      pickBtn: bar.querySelector('#bs-pick'),
      pickTxt: bar.querySelector('#bs-pick-txt'),
      shotBtn: bar.querySelector('#bs-shot'),
      shotTxt: bar.querySelector('#bs-shot-txt'),
      count: bar.querySelector('#bs-count'),
      closeBtn: bar.querySelector('#bs-close')
    };

    toolbarEls.autoBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setAuto(!state.autoOn);
    });
    toolbarEls.pickBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setManualMode(!state.manualMode);
    });
    toolbarEls.shotBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      requestCapture();
    });
    toolbarEls.closeBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      hideToolbar();
    });

    updateToolbar();
  }

  function updateToolbar() {
    if (!toolbarEls) return;
    var lang = state.uiLang;
    toolbarEls.autoTxt.textContent = I.t(state.autoOn ? 'tbAutoOn' : 'tbAutoOff', lang);
    toolbarEls.autoBtn.classList.toggle('on', state.autoOn);
    toolbarEls.autoBtn.title = I.t(state.autoOn ? 'autoHintOn' : 'autoHintOff', lang);
    toolbarEls.pickTxt.textContent = I.t(state.manualMode ? 'tbPickDone' : 'tbPick', lang);
    toolbarEls.pickBtn.classList.toggle('on', state.manualMode);
    toolbarEls.pickBtn.title = I.t('tbPickHint', lang);
    toolbarEls.shotTxt.textContent = I.t('tbShot', lang);
    toolbarEls.count.textContent = state.autoOn ? I.t('tbCount', lang, { n: state.count }) : '';
    toolbarEls.closeBtn.title = I.t('close', lang);
    toolbarHost.setAttribute('data-bs-auto', state.autoOn ? 'on' : 'off');
    toolbarHost.setAttribute('data-bs-pick', state.manualMode ? 'on' : 'off');
    toolbarHost.setAttribute('data-bs-count', String(state.count));
  }

  function hideToolbar() {
    state.toolbarHidden = true;
    if (toolbarHost) toolbarHost.style.display = 'none';
  }

  function showToolbar() {
    state.toolbarHidden = false;
    ensureToolbar();
    if (toolbarHost) toolbarHost.style.display = '';
    updateToolbar();
  }

  /* ------------------------------------------------------------------ */
  /*  Records & boxes                                                    */
  /* ------------------------------------------------------------------ */

  function computeRects(rec) {
    var out = [];
    if (rec.range) {
      try {
        if (!rec.range.startContainer || !rec.range.startContainer.isConnected) return out;
        var list = rec.range.getClientRects();
        for (var i = 0; i < list.length; i++) {
          var r = list[i];
          if (r.width >= 2 && r.height >= 2) out.push(r);
        }
      } catch (e) { /* detached range */ }
      return out;
    }
    if (rec.element) {
      if (!rec.element.isConnected) return out;
      var b = rec.element.getBoundingClientRect();
      if (b.width >= 2 && b.height >= 2) out.push(b);
    }
    return out;
  }

  function createBox(rec, rect) {
    var box = document.createElement('div');
    box.className = 'blurshot-pro-box' + (state.settings.blurStyle === 'mosaic' ? ' blurshot-pro-mosaic' : '');
    box.setAttribute('data-bs-type', rec.innerType || rec.type);
    box.title = I.t('type_' + (rec.innerType || rec.type), state.uiLang) + ' · BlurShot';
    box.style.cssText = 'position:fixed!important;box-sizing:border-box!important;';
    boxRecord.set(box, rec);
    boxesRoot.appendChild(box);
    return box;
  }

  function syncRecordBoxes(rec, vw, vh) {
    var rects = computeRects(rec);
    var visible = [];
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (r.bottom < -24 || r.right < -24 || r.top > vh + 24 || r.left > vw + 24) continue;
      visible.push(r);
    }
    var padX = rec.kind === 'auto' ? 2 : 3;
    var padY = rec.kind === 'auto' ? 1.5 : 3;

    if (rec.boxes.length > visible.length) {
      for (var d = rec.boxes.length - 1; d >= visible.length; d--) {
        var old = rec.boxes[d];
        if (old && old.parentNode) old.parentNode.removeChild(old);
        rec.boxes.splice(d, 1);
      }
    }
    while (rec.boxes.length < visible.length) {
      rec.boxes.push(createBox(rec, visible[rec.boxes.length]));
    }
    for (var j = 0; j < visible.length; j++) {
      var rc = visible[j];
      var b = rec.boxes[j];
      b.style.left = (rc.left - padX) + 'px';
      b.style.top = (rc.top - padY) + 'px';
      b.style.width = (rc.width + padX * 2) + 'px';
      b.style.height = (rc.height + padY * 2) + 'px';
    }
  }

  function renderAll() {
    ensureDom();
    // drop boxes of removed records
    for (var i = 0; i < allRendered.length; i++) {
      var prev = allRendered[i];
      if (state.records.indexOf(prev) === -1) {
        for (var k = 0; k < prev.boxes.length; k++) {
          var bx = prev.boxes[k];
          if (bx && bx.parentNode) bx.parentNode.removeChild(bx);
        }
        prev.boxes = [];
      }
    }
    allRendered = state.records.slice();
    layoutAll();
  }

  var allRendered = [];

  function layoutAll() {
    ensureDom();
    var vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    var vh = window.innerHeight || document.documentElement.clientHeight || 800;
    for (var i = 0; i < state.records.length; i++) {
      syncRecordBoxes(state.records[i], vw, vh);
    }
    // manual elements deleted from the page → drop them
    if (state.manualEls.length) {
      var before = state.manualEls.length;
      state.manualEls = state.manualEls.filter(function (el) { return el && el.isConnected; });
      if (state.manualEls.length !== before) scheduleRescan(60);
    }
  }

  function applyBoxStyle() {
    if (!boxesRoot) return;
    var boxes = boxesRoot.children;
    for (var i = 0; i < boxes.length; i++) {
      boxes[i].className = 'blurshot-pro-box' + (state.settings.blurStyle === 'mosaic' ? ' blurshot-pro-mosaic' : '');
    }
    if (layer) layer.classList.toggle('blurshot-pro-picking', state.manualMode);
  }

  /* ------------------------------------------------------------------ */
  /*  Scanning                                                           */
  /* ------------------------------------------------------------------ */

  function scanPage() {
    ensureDom();
    var records = [];
    var counts = {};
    var total = 0;

    if (state.autoOn && document.body) {
      var settings = detectSettings();
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: function (node) {
          var val = node.nodeValue;
          if (!val || val.length < 4) return NodeFilter.FILTER_REJECT;
          var p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (SKIP_TAGS[p.tagName]) return NodeFilter.FILTER_REJECT;
          if (p.closest && p.closest('#blurshot-pro-layer, #blurshot-pro-root')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });

      var node;
      var scanned = 0;
      while ((node = walker.nextNode()) && scanned < 20000) {
        scanned++;
        var val = node.nodeValue;
        if (val.length > 100000) continue;
        var matches = D.detect(val, settings);
        for (var i = 0; i < matches.length; i++) {
          var m = matches[i];
          var key = m.type + '|' + m.text;
          if (state.suppressed[key]) continue;
          var range;
          try {
            range = document.createRange();
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m.length);
          } catch (e) { continue; }
          records.push({ kind: 'auto', type: m.type, innerType: m.type, text: m.text, key: key, range: range, boxes: [] });
          counts[m.type] = (counts[m.type] || 0) + 1;
          total++;
        }
      }

      // Input fields whose value contains sensitive data → blur the whole field
      var fields = document.body.querySelectorAll('input, textarea');
      for (var f = 0; f < fields.length; f++) {
        var el = fields[f];
        if (state.fieldSuppressed && state.fieldSuppressed.has(el)) continue;
        var tag = el.tagName;
        var type = (el.getAttribute('type') || 'text').toLowerCase();
        if (tag === 'INPUT' && /^(password|hidden|checkbox|radio|file|submit|button|reset|range|color|date|datetime-local|time|month|week|image)$/.test(type)) continue;
        var v = el.value;
        if (!v || v.length < 4) continue;
        var fm = D.detect(v, settings);
        if (fm.length) {
          records.push({ kind: 'field', type: 'field', innerType: fm[0].type, text: fm[0].text, key: fm[0].type + '|' + fm[0].text, element: el, boxes: [] });
          counts[fm[0].type] = (counts[fm[0].type] || 0) + 1;
          total++;
        }
      }
    }

    // Manual element blurs (kept regardless of auto mode)
    for (var mi = 0; mi < state.manualEls.length; mi++) {
      var mel = state.manualEls[mi];
      if (mel && mel.isConnected) {
        records.push({ kind: 'manual', type: 'manual', innerType: 'custom', text: '', element: mel, boxes: [] });
      }
    }

    state.records = records;
    state.counts = counts;
    state.count = total;
    renderAll();
    updateToolbar();
  }

  function scheduleRescan(delay) {
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(function () {
      if (state.autoOn) scanPage();
      else layoutAll();
    }, delay == null ? 250 : delay);
  }

  function startObserver() {
    if (observer) return;
    var target = document.body || document.documentElement;
    if (!target || typeof MutationObserver === 'undefined') return;
    observer = new MutationObserver(function (muts) {
      if (!muts || !muts.length) return;
      for (var i = 0; i < muts.length; i++) {
        var t = muts[i].target;
        var el = t && t.nodeType === 1 ? t : (t && t.parentElement);
        if (el && el.closest && el.closest('#blurshot-pro-layer, #blurshot-pro-root')) continue;
        scheduleRescan(280);
        return;
      }
    });
    observer.observe(target, { childList: true, subtree: true, characterData: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clearTimeout(rescanTimer);
  }

  /* ------------------------------------------------------------------ */
  /*  Modes                                                              */
  /* ------------------------------------------------------------------ */

  function setAuto(on) {
    state.autoOn = !!on;
    ensureDom();
    if (state.autoOn) {
      startObserver();
    } else {
      stopObserver();
    }
    scanPage();
    updateToolbar();
  }

  function setManualMode(on) {
    state.manualMode = !!on;
    ensureDom();
    if (state.manualMode) {
      document.documentElement.classList.add('blurshot-pro-picking-active');
      showToolbar();
    } else {
      document.documentElement.classList.remove('blurshot-pro-picking-active');
      hideHover();
    }
    if (layer) layer.classList.toggle('blurshot-pro-picking', state.manualMode);
    updateToolbar();
  }

  function requestCapture() {
    try {
      chrome.runtime.sendMessage({ type: 'BS_CAPTURE_EDIT', meta: { title: document.title || '', url: location.href } }, function (res) {
        if (chrome.runtime.lastError) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ */
  /*  Hover & picking                                                    */
  /* ------------------------------------------------------------------ */

  function showHover(el) {
    if (!hoverBox) return;
    hoverTarget = el;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) { hideHover(); return; }
    hoverBox.style.display = 'block';
    hoverBox.style.left = (r.left - 2) + 'px';
    hoverBox.style.top = (r.top - 2) + 'px';
    hoverBox.style.width = (r.width + 4) + 'px';
    hoverBox.style.height = (r.height + 4) + 'px';
  }

  function hideHover() {
    hoverTarget = null;
    if (hoverBox) hoverBox.style.display = 'none';
  }

  function inToolbar(e) {
    if (!toolbarHost) return false;
    var path = e.composedPath ? e.composedPath() : null;
    if (path) return path.indexOf(toolbarHost) !== -1;
    return e.target === toolbarHost;
  }

  function onPointerMove(e) {
    if (!state.manualMode || state.preCapture) return;
    if (inToolbar(e)) { hideHover(); return; }
    var t = e.target;
    if (!t) return;

    if (t.nodeType === 1 && t.classList && t.classList.contains('blurshot-pro-box')) {
      var rec = boxRecord ? boxRecord.get(t) : null;
      if (rec && rec.element) showHover(rec.element);
      else hideHover();
      return;
    }
    if (t.nodeType !== 1) {
      t = t.parentElement;
      if (!t) { hideHover(); return; }
    }
    if (t === document.documentElement || t === document.body || (t.closest && t.closest('#blurshot-pro-layer, #blurshot-pro-root'))) {
      hideHover();
      return;
    }
    showHover(t);
  }

  function removeRecord(rec) {
    var idx = state.records.indexOf(rec);
    if (idx !== -1) state.records.splice(idx, 1);
  }

  function onPickClick(e) {
    if (!state.manualMode || state.preCapture) return;
    if (e.button !== 0 && e.pointerType !== undefined) { /* touch ok */ }
    if (e.button === 2) return;
    if (inToolbar(e)) return;

    var t = e.target;
    if (!t) return;

    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();

    // Clicking a blur box removes/dismisses it
    if (t.nodeType === 1 && t.classList && t.classList.contains('blurshot-pro-box')) {
      var rec = boxRecord ? boxRecord.get(t) : null;
      if (rec) {
        if (rec.kind === 'manual') {
          var mi = state.manualEls.indexOf(rec.element);
          if (mi !== -1) state.manualEls.splice(mi, 1);
          scanPage();
        } else if (rec.kind === 'field') {
          if (state.fieldSuppressed) state.fieldSuppressed.add(rec.element);
          scanPage();
        } else if (rec.kind === 'auto') {
          if (rec.key) state.suppressed[rec.key] = true;
          removeRecord(rec);
          renderAll();
          updateToolbarAfterDismiss(rec);
        }
      }
      return;
    }

    var el = t.nodeType === 1 ? t : t.parentElement;
    if (!el) return;
    if (el.closest && el.closest('#blurshot-pro-layer, #blurshot-pro-root')) return;
    if (el === document.documentElement || el === document.body) return;

    var existing = state.manualEls.indexOf(el);
    if (existing !== -1) {
      state.manualEls.splice(existing, 1);
    } else {
      state.manualEls.push(el);
    }
    scanPage();
  }

  function updateToolbarAfterDismiss(rec) {
    if (state.count > 0) state.count--;
    if (rec && state.counts[rec.type]) {
      state.counts[rec.type]--;
      if (state.counts[rec.type] <= 0) delete state.counts[rec.type];
    }
    updateToolbar();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && state.manualMode) {
      setManualMode(false);
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function onScroll() {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(function () {
      scrollRaf = 0;
      layoutAll();
      if (state.manualMode && hoverTarget && hoverTarget.isConnected) showHover(hoverTarget);
    });
  }

  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', function () {
    if (state.autoOn) scheduleRescan(220);
    onScroll();
  });
  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('mousemove', onPointerMove, true);
  document.addEventListener('click', onPickClick, true);
  document.addEventListener('keydown', onKeyDown, true);

  /* ------------------------------------------------------------------ */
  /*  Messaging                                                          */
  /* ------------------------------------------------------------------ */

  function getState() {
    return {
      injected: true,
      autoOn: state.autoOn,
      manualMode: state.manualMode,
      count: state.count,
      counts: state.counts,
      settings: state.settings,
      uiLang: state.uiLang,
      pro: state.pro,
      toolbarHidden: state.toolbarHidden
    };
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case 'BS_GET_STATE':
        sendResponse(getState());
        return;
      case 'BS_SET_AUTO':
        if (msg.settings) state.settings = normalizeAppSettings(msg.settings);
        setAuto(!!msg.on);
        sendResponse(getState());
        return;
      case 'BS_SET_MANUAL':
        setManualMode(!!msg.on);
        sendResponse(getState());
        return;
      case 'BS_UPDATE_SETTINGS':
        if (msg.settings) state.settings = normalizeAppSettings(msg.settings);
        applyBoxStyle();
        if (state.autoOn) scanPage();
        else updateToolbar();
        sendResponse(getState());
        return;
      case 'BS_SHOW_TOOLBAR':
        showToolbar();
        sendResponse(getState());
        return;
      case 'BS_PRE_CAPTURE':
        state.preCapture = true;
        hideHover();
        if (toolbarHost) toolbarHost.style.display = 'none';
        sendResponse({ ok: true });
        return;
      case 'BS_POST_CAPTURE':
        state.preCapture = false;
        if (toolbarHost) toolbarHost.style.display = state.toolbarHidden ? 'none' : '';
        sendResponse({ ok: true });
        return;
      case 'BS_SYNC_FROM_STORAGE':
        syncFromStorage().then(function (st) { sendResponse(st); });
        return true;
      default:
        return;
    }
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'local') return;
    var dirty = false;
    if (changes.settings) {
      state.settings = normalizeAppSettings(changes.settings.newValue);
      dirty = true;
    }
    if (changes.uiLang) {
      state.uiLang = I.normalizeLang(changes.uiLang.newValue || I.detectLang());
      updateToolbar();
      dirty = true;
    }
    if (changes.license) {
      state.license = changes.license.newValue || null;
      state.pro = !!(P && P.isPro(state.license));
      dirty = true;
    }
    if (dirty) {
      applyBoxStyle();
      if (state.autoOn) scanPage();
      else updateToolbar();
    }
  });

  /* ------------------------------------------------------------------ */
  /*  Boot                                                               */
  /* ------------------------------------------------------------------ */

  loadStorage(function () {
    ensureDom();
    updateToolbar();
  });

  window.__blurShotPro = {
    state: state,
    getState: getState,
    setAuto: setAuto,
    setManualMode: setManualMode,
    scanPage: scanPage,
    onReinject: function () {
      showToolbar();
    }
  };
})();
