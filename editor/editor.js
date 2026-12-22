/*!
 * BlurShot Pro — editor controller (canvas-based, 100% local)
 */
(function () {
  'use strict';

  var I = window.BlurShotI18n;
  var P = window.BlurShotPro;
  var F = window.BlurShotFrames;
  var C = window.BlurShotEditorCore;

  var state = {
    img: null,
    w: 0,
    h: 0,
    frameId: 'aurora',
    padding: 96,
    radius: 18,
    shadow: true,
    tool: 'none',
    marks: [],
    draft: null,
    lang: 'en',
    license: null,
    pro: false,
    highRes: false,
    captureMeta: null,
    dragging: false,
    dragStart: null,
    markSeq: 0,
    toastTimer: 0
  };

  var TOOL_HINT = { none: 'edToolSelectHint', mosaic: 'edToolMosaicHint', highlight: 'edToolHighlightHint' };
  var el = {};

  function $(id) { return document.getElementById(id); }

  function cacheEls() {
    el = {
      lang: $('lang'),
      proBadge: $('proBadge'),
      emptyState: $('emptyState'),
      canvasWrap: $('canvasWrap'),
      stageMeta: $('stageMeta'),
      preview: $('preview'),
      sizeLabel: $('sizeLabel'),
      frames: $('frames'),
      padding: $('padding'),
      paddingOut: $('paddingOut'),
      radius: $('radius'),
      radiusOut: $('radiusOut'),
      shadow: $('shadow'),
      tools: $('tools'),
      toolHint: $('toolHint'),
      undoBtn: $('undoBtn'),
      clearBtn: $('clearBtn'),
      marksCount: $('marksCount'),
      highRes: $('highRes'),
      highResLabel: $('highResLabel'),
      highResLock: $('highResLock'),
      watermarkNote: $('watermarkNote'),
      copyBtn: $('copyBtn'),
      downloadBtn: $('downloadBtn'),
      edProActive: $('edProActive'),
      edProInactive: $('edProInactive'),
      edKeyMasked: $('edKeyMasked'),
      edLicenseRemove: $('edLicenseRemove'),
      edLicenseInput: $('edLicenseInput'),
      edLicenseBtn: $('edLicenseBtn'),
      edGetPro: $('edGetPro'),
      toast: $('toast')
    };
  }

  function showToast(key) {
    el.toast.textContent = I.t(key, state.lang);
    el.toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 2400);
  }

  function maskKey(key) {
    if (!key) return '';
    return key.slice(0, 10) + '••••-' + key.slice(-4);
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
    renderFrames();
    renderProState();
    updateToolUi();
    updateMeta();
  }

  /* ------------------------------------------------------------------ */
  /*  Rendering                                                          */
  /* ------------------------------------------------------------------ */

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function applyMosaic(ctx, mark, scale, W, H) {
    var rx = Math.round(mark.x * scale);
    var ry = Math.round(mark.y * scale);
    var rw = Math.round(mark.w * scale);
    var rh = Math.round(mark.h * scale);
    rx = Math.max(0, Math.min(W - 1, rx));
    ry = Math.max(0, Math.min(H - 1, ry));
    rw = Math.min(rw, W - rx);
    rh = Math.min(rh, H - ry);
    if (rw < 2 || rh < 2) return;
    var block = Math.max(8 * scale, Math.round(Math.min(rw, rh) / 9));
    var bw = Math.max(1, Math.round(rw / block));
    var bh = Math.max(1, Math.round(rh / block));
    var tmp = document.createElement('canvas');
    tmp.width = bw;
    tmp.height = bh;
    var tctx = tmp.getContext('2d');
    tctx.imageSmoothingEnabled = true;
    tctx.drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, bw, bh);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, bw, bh, rx, ry, rw, rh);
    ctx.restore();
  }

  function drawWatermark(ctx, L, scale) {
    var text = 'Made with BlurShot Pro';
    var fs = Math.max(11 * scale, Math.min(20 * scale, L.pad * 0.19));
    ctx.save();
    ctx.font = '600 ' + fs + 'px Pretendard, -apple-system, "Segoe UI", Roboto, "Noto Sans KR", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    var tw = ctx.measureText(text).width;
    var padX = fs * 0.9;
    var boxH = fs * 1.9;
    var spark = fs * 1.05;
    var boxW = tw + padX * 2 + spark;
    var cy = L.imgY + L.imgH + L.pad / 2;
    if (L.pad < boxH + 6 * scale) cy = L.canvasH - boxH / 2 - 8 * scale;
    var bx = (L.canvasW - boxW) / 2;
    var by = cy - boxH / 2;
    roundRectPath(ctx, bx, by, boxW, boxH, boxH / 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    var sxc = bx + padX + fs * 0.35;
    var syc = cy;
    var sr = fs * 0.42;
    ctx.beginPath();
    ctx.moveTo(sxc, syc - sr);
    ctx.lineTo(sxc + sr * 0.28, syc - sr * 0.28);
    ctx.lineTo(sxc + sr, syc);
    ctx.lineTo(sxc + sr * 0.28, syc + sr * 0.28);
    ctx.lineTo(sxc, syc + sr);
    ctx.lineTo(sxc - sr * 0.28, syc + sr * 0.28);
    ctx.lineTo(sxc - sr, syc);
    ctx.lineTo(sxc - sr * 0.28, syc - sr * 0.28);
    ctx.closePath();
    ctx.fill();

    ctx.fillText(text, bx + padX + spark, cy + fs * 0.05);
    ctx.restore();
  }

  function compose(ctx, L, scale, marks, includeWatermark) {
    var frame = F.getFrame(state.frameId);

    ctx.save();
    ctx.clearRect(0, 0, L.canvasW, L.canvasH);
    F.drawBackground(ctx, frame, L.canvasW, L.canvasH);
    ctx.restore();

    var work = document.createElement('canvas');
    work.width = Math.max(1, Math.round(state.w * scale));
    work.height = Math.max(1, Math.round(state.h * scale));
    var wctx = work.getContext('2d');
    wctx.imageSmoothingEnabled = true;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(state.img, 0, 0, work.width, work.height);

    for (var i = 0; i < marks.length; i++) {
      if (marks[i].type === 'mosaic') applyMosaic(wctx, marks[i], scale, work.width, work.height);
    }

    // Shadow + white rounded card
    ctx.save();
    if (state.shadow) {
      ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
      ctx.shadowBlur = Math.max(8, L.pad * 0.5);
      ctx.shadowOffsetY = Math.max(4, L.pad * 0.22);
    }
    roundRectPath(ctx, L.imgX, L.imgY, L.imgW, L.imgH, L.radius);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    // Screenshot clipped to rounded corners
    ctx.save();
    roundRectPath(ctx, L.imgX, L.imgY, L.imgW, L.imgH, L.radius);
    ctx.clip();
    ctx.drawImage(work, L.imgX, L.imgY, L.imgW, L.imgH);

    // Highlights
    for (var j = 0; j < marks.length; j++) {
      var h = marks[j];
      if (h.type !== 'highlight') continue;
      var hx = L.imgX + h.x * scale;
      var hy = L.imgY + h.y * scale;
      var hw = h.w * scale;
      var hh = h.h * scale;
      ctx.fillStyle = 'rgba(255, 214, 10, 0.30)';
      ctx.fillRect(hx, hy, hw, hh);
      var lw = Math.max(2, 2.5 * scale);
      ctx.lineWidth = lw;
      ctx.strokeStyle = '#FFD60A';
      ctx.strokeRect(hx + lw / 2, hy + lw / 2, Math.max(0, hw - lw), Math.max(0, hh - lw));
    }
    ctx.restore();

    if (includeWatermark) drawWatermark(ctx, L, scale);
  }

  function previewMarks() {
    if (!state.draft || C.rectTooSmall(state.draft, 2)) return state.marks;
    var arr = state.marks.slice();
    arr.push(state.draft);
    return arr;
  }

  function exportScale() {
    return state.pro && state.highRes ? 2 : 1;
  }

  function renderPreview() {
    if (!state.img) return;
    var L = C.computeLayout(state.w, state.h, { padding: state.padding, radius: state.radius, scale: 1 });
    var canvas = el.preview;
    if (canvas.width !== L.canvasW) canvas.width = L.canvasW;
    if (canvas.height !== L.canvasH) canvas.height = L.canvasH;
    var ctx = canvas.getContext('2d');
    compose(ctx, L, 1, previewMarks(), !state.pro);
    updateMeta();
  }

  function updateMeta() {
    if (!state.img) {
      el.marksCount.textContent = '';
      return;
    }
    var s = exportScale();
    var L = C.computeLayout(state.w, state.h, { padding: state.padding, radius: state.radius, scale: s });
    el.sizeLabel.textContent = I.t('edSize', state.lang, { w: L.canvasW, h: L.canvasH }) + (s === 2 ? ' · 2×' : '');
    el.marksCount.textContent = I.t('edMarksCount', state.lang, { n: state.marks.length });
  }

  function showEmpty(show) {
    el.emptyState.hidden = !show;
    el.canvasWrap.hidden = show;
    el.stageMeta.hidden = show;
    el.copyBtn.disabled = show;
    el.downloadBtn.disabled = show;
  }

  /* ------------------------------------------------------------------ */
  /*  UI panels                                                          */
  /* ------------------------------------------------------------------ */

  function renderFrames() {
    el.frames.textContent = '';
    F.FRAMES.forEach(function (frame) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'frame-btn' + (frame.id === state.frameId ? ' active' : '');
      btn.setAttribute('data-frame', frame.id);
      var sw = document.createElement('span');
      sw.className = 'frame-swatch';
      sw.style.background = frame.swatch;
      var nm = document.createElement('span');
      nm.className = 'frame-name';
      nm.textContent = I.t(frame.nameKey, state.lang);
      btn.appendChild(sw);
      btn.appendChild(nm);
      btn.addEventListener('click', function () {
        state.frameId = frame.id;
        var all = el.frames.querySelectorAll('.frame-btn');
        for (var i = 0; i < all.length; i++) all[i].classList.toggle('active', all[i].getAttribute('data-frame') === frame.id);
        renderPreview();
      });
      el.frames.appendChild(btn);
    });
  }

  function updateToolUi() {
    var btns = el.tools.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('active', btns[i].getAttribute('data-tool') === state.tool);
    }
    el.toolHint.textContent = I.t(TOOL_HINT[state.tool] || 'edToolSelectHint', state.lang);
    el.preview.style.cursor = state.tool === 'none' ? 'default' : 'crosshair';
  }

  function renderProState() {
    var pro = state.pro;
    el.proBadge.textContent = I.t(pro ? 'proBadge' : 'freeBadge', state.lang);
    el.proBadge.classList.toggle('on', pro);
    el.edProActive.hidden = !pro;
    el.edProInactive.hidden = pro;
    if (pro && state.license) el.edKeyMasked.textContent = maskKey(state.license.key);
    el.highRes.disabled = !pro;
    el.highRes.checked = !!(pro && state.highRes);
    el.highResLabel.textContent = I.t(pro ? 'edHighRes' : 'edHighResLocked', state.lang);
    el.highResLock.hidden = pro;
    el.watermarkNote.textContent = I.t(pro ? 'edWatermarkPro' : 'edWatermarkFree', state.lang);
    el.watermarkNote.className = 'note' + (pro ? ' good' : '');
  }

  /* ------------------------------------------------------------------ */
  /*  Capture loading                                                    */
  /* ------------------------------------------------------------------ */

  function loadCapture() {
    return chrome.storage.session.get('bsCapture').then(function (res) {
      var cap = res && res.bsCapture;
      if (!cap || !cap.dataUrl) {
        showEmpty(true);
        return;
      }
      var img = new Image();
      img.onload = function () {
        state.img = img;
        state.w = img.naturalWidth;
        state.h = img.naturalHeight;
        state.captureMeta = cap.meta || {};
        state.marks = [];
        state.draft = null;
        showEmpty(false);
        renderPreview();
      };
      img.onerror = function () { showEmpty(true); };
      img.src = cap.dataUrl;
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Pointer drawing                                                    */
  /* ------------------------------------------------------------------ */

  function canvasPoint(ev) {
    var rect = el.preview.getBoundingClientRect();
    var L = C.computeLayout(state.w, state.h, { padding: state.padding, radius: state.radius, scale: 1 });
    return C.previewToImage(ev.clientX, ev.clientY, rect, L, state.w, state.h);
  }

  function onPointerDown(ev) {
    if (!state.img || state.tool === 'none') return;
    if (ev.button !== undefined && ev.button !== 0) return;
    ev.preventDefault();
    state.dragging = true;
    state.dragStart = canvasPoint(ev);
    state.draft = { type: state.tool, x: state.dragStart.x, y: state.dragStart.y, w: 0, h: 0 };
    try { el.preview.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    renderPreview();
  }

  function onPointerMove(ev) {
    if (!state.dragging || !state.dragStart) return;
    ev.preventDefault();
    var p = canvasPoint(ev);
    state.draft = Object.assign({ type: state.tool }, C.normalizeDrag(state.dragStart.x, state.dragStart.y, p.x, p.y));
    renderPreview();
  }

  function onPointerUp(ev) {
    if (!state.dragging) return;
    var p = canvasPoint(ev);
    var finalRect = Object.assign({ type: state.tool }, C.normalizeDrag(state.dragStart.x, state.dragStart.y, p.x, p.y));
    state.dragging = false;
    state.dragStart = null;
    state.draft = null;
    try { el.preview.releasePointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    var minSize = state.tool === 'mosaic' ? 6 : 4;
    if (!C.rectTooSmall(finalRect, minSize)) {
      state.marks.push({ id: ++state.markSeq, type: finalRect.type, x: finalRect.x, y: finalRect.y, w: finalRect.w, h: finalRect.h });
    }
    renderPreview();
  }

  /* ------------------------------------------------------------------ */
  /*  Export                                                             */
  /* ------------------------------------------------------------------ */

  function composeToCanvas(scale) {
    var L = C.computeLayout(state.w, state.h, { padding: state.padding, radius: state.radius, scale: scale });
    var canvas = document.createElement('canvas');
    canvas.width = L.canvasW;
    canvas.height = L.canvasH;
    var ctx = canvas.getContext('2d');
    compose(ctx, L, scale, state.marks, !state.pro);
    return canvas;
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) { canvas.toBlob(function (b) { resolve(b); }, 'image/png'); });
  }

  function triggerDownload(blob) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    a.href = url;
    a.download = 'blurshot-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  async function onDownload() {
    if (!state.img) return;
    var canvas = composeToCanvas(exportScale());
    var blob = await canvasToBlob(canvas);
    if (!blob) return;
    triggerDownload(blob);
    showToast('edDownloaded');
  }

  async function onCopy() {
    if (!state.img) return;
    var canvas = composeToCanvas(exportScale());
    var blob = await canvasToBlob(canvas);
    if (!blob) return;
    try {
      if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('no clipboard');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('edCopied');
    } catch (e) {
      triggerDownload(blob);
      showToast('edCopyFail');
    }
  }

  /* ------------------------------------------------------------------ */
  /*  License                                                            */
  /* ------------------------------------------------------------------ */

  function broadcastSync() {
    try {
      chrome.runtime.sendMessage({ type: 'BS_BROADCAST_SYNC' }, function () { void chrome.runtime.lastError; });
    } catch (e) { /* ignore */ }
  }

  function activateLicense() {
    var btn = el.edLicenseBtn;
    if (btn) btn.disabled = true;
    showToast('popLicenseChecking');
    return P.verifyLicense(el.edLicenseInput.value).then(function (res) {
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
      state.highRes = true;
      el.edLicenseInput.value = '';
      chrome.storage.local.set({ license: state.license });
      broadcastSync();
      showToast('popLicenseOk');
      renderProState();
      renderPreview();
    });
  }

  function removeLicense() {
    state.license = null;
    state.pro = false;
    state.highRes = false;
    chrome.storage.local.remove('license');
    broadcastSync();
    showToast('popLicenseRemoved');
    renderProState();
    renderPreview();
  }

  function onStorageChanged(changes, area) {
    if (area === 'session' && changes.bsCapture) {
      loadCapture();
      return;
    }
    if (area !== 'local') return;
    if (changes.uiLang) {
      state.lang = I.normalizeLang(changes.uiLang.newValue || I.detectLang());
      el.lang.value = state.lang;
      applyLang();
      renderPreview();
    }
    if ('license' in changes) {
      state.license = changes.license.newValue || null;
      state.pro = P.isPro(state.license);
      if (!state.pro) state.highRes = false;
      renderProState();
      renderPreview();
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Events & boot                                                      */
  /* ------------------------------------------------------------------ */

  function bindEvents() {
    el.lang.addEventListener('change', function () {
      state.lang = I.normalizeLang(el.lang.value);
      chrome.storage.local.set({ uiLang: state.lang });
      broadcastSync();
      applyLang();
      renderPreview();
    });

    el.padding.addEventListener('input', function () {
      state.padding = Number(el.padding.value) || 96;
      el.paddingOut.textContent = String(state.padding);
      renderPreview();
    });
    el.radius.addEventListener('input', function () {
      state.radius = Number(el.radius.value) || 0;
      el.radiusOut.textContent = String(state.radius);
      renderPreview();
    });
    el.shadow.addEventListener('change', function () {
      state.shadow = el.shadow.checked;
      renderPreview();
    });

    el.tools.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('button[data-tool]') : null;
      if (!btn) return;
      state.tool = btn.getAttribute('data-tool');
      updateToolUi();
    });

    el.undoBtn.addEventListener('click', function () {
      if (!state.marks.length) return;
      state.marks.pop();
      renderPreview();
    });
    el.clearBtn.addEventListener('click', function () {
      state.marks = [];
      renderPreview();
    });

    el.highRes.addEventListener('change', function () {
      if (!state.pro) { el.highRes.checked = false; return; }
      state.highRes = el.highRes.checked;
      renderPreview();
    });

    el.copyBtn.addEventListener('click', onCopy);
    el.downloadBtn.addEventListener('click', onDownload);
    el.edLicenseBtn.addEventListener('click', activateLicense);
    el.edLicenseInput.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); activateLicense(); }
    });
    el.edLicenseRemove.addEventListener('click', removeLicense);

    el.preview.addEventListener('pointerdown', onPointerDown);
    el.preview.addEventListener('pointermove', onPointerMove);
    el.preview.addEventListener('pointerup', onPointerUp);
    el.preview.addEventListener('pointercancel', onPointerUp);
  }

  async function init() {
    cacheEls();
    var stored = await chrome.storage.local.get(['uiLang', 'license']);
    state.lang = stored.uiLang ? I.normalizeLang(stored.uiLang) : I.detectLang();
    state.license = stored.license || null;
    state.pro = P.isPro(state.license);
    state.highRes = state.pro;

    buildLangSelect();
    bindEvents();
    el.edGetPro.href = P.PURCHASE_URL;
    applyLang();
    updateToolUi();
    showEmpty(true);
    await loadCapture();
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  document.addEventListener('DOMContentLoaded', init);

  /* Test / automation hook (used by the Playwright e2e suite). */
  window.__bsEditor = {
    getState: function () { return state; },
    composeToCanvas: composeToCanvas,
    exportScale: exportScale,
    renderPreview: renderPreview,
    loadCapture: loadCapture
  };
})();
