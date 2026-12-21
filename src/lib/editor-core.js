/*!
 * BlurShot Pro — editor geometry helpers (pure functions, unit-tested in Node)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlurShotEditorCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = { padding: 96, radius: 18, scale: 1 };

  /**
   * Layout of the decorated output for a capture of imgW × imgH.
   * padding / radius are defined in base (1×) image pixels and multiply with scale.
   */
  function computeLayout(imgW, imgH, opts) {
    opts = opts || {};
    var padding = opts.padding != null ? opts.padding : DEFAULTS.padding;
    var radius = opts.radius != null ? opts.radius : DEFAULTS.radius;
    var scale = opts.scale != null ? opts.scale : DEFAULTS.scale;
    var pad = padding * scale;
    return {
      scale: scale,
      pad: pad,
      imgX: pad,
      imgY: pad,
      imgW: imgW * scale,
      imgH: imgH * scale,
      canvasW: Math.max(1, Math.round((imgW + padding * 2) * scale)),
      canvasH: Math.max(1, Math.round((imgH + padding * 2) * scale)),
      radius: Math.min(radius * scale, (Math.min(imgW, imgH) * scale) / 2)
    };
  }

  function normalizeDrag(x1, y1, x2, y2) {
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1)
    };
  }

  function clampRect(r, imgW, imgH) {
    var x = Math.max(0, Math.min(imgW, r.x));
    var y = Math.max(0, Math.min(imgH, r.y));
    var x2 = Math.max(0, Math.min(imgW, r.x + r.w));
    var y2 = Math.max(0, Math.min(imgH, r.y + r.h));
    return { x: Math.min(x, x2), y: Math.min(y, y2), w: Math.abs(x2 - x), h: Math.abs(y2 - y) };
  }

  /** Convert a pointer position on the preview canvas to base-image coordinates. */
  function previewToImage(clientX, clientY, canvasBox, layout, imgW, imgH) {
    var lx = ((clientX - canvasBox.left) / canvasBox.width) * layout.canvasW;
    var ly = ((clientY - canvasBox.top) / canvasBox.height) * layout.canvasH;
    var ix = (lx - layout.imgX) / layout.scale;
    var iy = (ly - layout.imgY) / layout.scale;
    return {
      x: Math.max(0, Math.min(imgW, ix)),
      y: Math.max(0, Math.min(imgH, iy))
    };
  }

  function rectTooSmall(r, min) {
    var m = min != null ? min : 4;
    return !r || r.w < m || r.h < m;
  }

  /** Watermark pill geometry (shared by editor + tests). */
  function watermarkLayout(canvasW, canvasH, layout, fs) {
    var padX = fs * 0.8;
    var boxH = fs * 1.25 + fs * 0.55;
    var cy = layout.imgY + layout.imgH + layout.pad / 2;
    return { cy: cy, boxH: boxH, padX: padX, margin: 10 };
  }

  return {
    DEFAULTS: DEFAULTS,
    computeLayout: computeLayout,
    normalizeDrag: normalizeDrag,
    clampRect: clampRect,
    previewToImage: previewToImage,
    rectTooSmall: rectTooSmall,
    watermarkLayout: watermarkLayout
  };
});
