/*!
 * BlurShot Pro — gradient background frames (6)
 * UMD: window.BlurShotFrames in the browser, module.exports in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BlurShotFrames = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FRAMES = [
    {
      id: 'aurora',
      nameKey: 'frame_aurora',
      angle: 135,
      stops: ['#4F46E5', '#8B5CF6', '#EC4899'],
      blobs: [
        { x: 0.12, y: 0.15, r: 0.55, color: 'rgba(125,211,252,0.55)' },
        { x: 0.88, y: 0.85, r: 0.6, color: 'rgba(253,186,116,0.45)' }
      ],
      swatch: 'linear-gradient(135deg,#4F46E5,#8B5CF6 55%,#EC4899)'
    },
    {
      id: 'sunset',
      nameKey: 'frame_sunset',
      angle: 150,
      stops: ['#FF7E5F', '#F45B8A', '#FFB88C'],
      blobs: [
        { x: 0.2, y: 0.85, r: 0.6, color: 'rgba(255,214,102,0.55)' },
        { x: 0.85, y: 0.15, r: 0.5, color: 'rgba(139,92,246,0.35)' }
      ],
      swatch: 'linear-gradient(150deg,#FF7E5F,#F45B8A 55%,#FFB88C)'
    },
    {
      id: 'ocean',
      nameKey: 'frame_ocean',
      angle: 140,
      stops: ['#0B486B', '#1E88E5', '#5CE1E6'],
      blobs: [
        { x: 0.85, y: 0.2, r: 0.55, color: 'rgba(255,255,255,0.35)' },
        { x: 0.1, y: 0.9, r: 0.55, color: 'rgba(45,212,191,0.35)' }
      ],
      swatch: 'linear-gradient(140deg,#0B486B,#1E88E5 55%,#5CE1E6)'
    },
    {
      id: 'forest',
      nameKey: 'frame_forest',
      angle: 150,
      stops: ['#0B6E4F', '#12A594', '#9FE870'],
      blobs: [
        { x: 0.15, y: 0.15, r: 0.5, color: 'rgba(250,204,21,0.35)' },
        { x: 0.9, y: 0.85, r: 0.55, color: 'rgba(6,95,70,0.45)' }
      ],
      swatch: 'linear-gradient(150deg,#0B6E4F,#12A594 55%,#9FE870)'
    },
    {
      id: 'midnight',
      nameKey: 'frame_midnight',
      angle: 160,
      stops: ['#0B1026', '#1E293B', '#3B3FB8'],
      blobs: [
        { x: 0.8, y: 0.15, r: 0.55, color: 'rgba(129,140,248,0.4)' },
        { x: 0.15, y: 0.9, r: 0.5, color: 'rgba(56,189,248,0.22)' }
      ],
      stars: true,
      swatch: 'linear-gradient(160deg,#0B1026,#1E293B 55%,#3B3FB8)'
    },
    {
      id: 'paper',
      nameKey: 'frame_paper',
      angle: 135,
      stops: ['#F7F2E8', '#EDE3D2', '#DDCFB6'],
      blobs: [
        { x: 0.15, y: 0.2, r: 0.55, color: 'rgba(255,255,255,0.7)' },
        { x: 0.9, y: 0.9, r: 0.55, color: 'rgba(180,150,110,0.28)' }
      ],
      swatch: 'linear-gradient(135deg,#F7F2E8,#EDE3D2 55%,#DDCFB6)'
    }
  ];

  function getFrame(id) {
    for (var i = 0; i < FRAMES.length; i++) if (FRAMES[i].id === id) return FRAMES[i];
    return FRAMES[0];
  }

  /** Draw the gradient frame onto a 2D canvas context. */
  function drawBackground(ctx, frame, W, H) {
    if (!frame) frame = FRAMES[0];
    ctx.save();

    var rad = (frame.angle * Math.PI) / 180;
    var dx = Math.sin(rad);
    var dy = -Math.cos(rad);
    var len = Math.abs(W * dx) + Math.abs(H * dy);
    var cx = W / 2;
    var cy = H / 2;
    var g = ctx.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
    for (var i = 0; i < frame.stops.length; i++) {
      g.addColorStop(frame.stops.length === 1 ? 0 : i / (frame.stops.length - 1), frame.stops[i]);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    if (frame.blobs) {
      for (var b = 0; b < frame.blobs.length; b++) {
        var blob = frame.blobs[b];
        var bx = blob.x * W;
        var by = blob.y * H;
        var br = blob.r * Math.max(W, H);
        var rg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        rg.addColorStop(0, blob.color);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, W, H);
      }
    }

    if (frame.stars) {
      // Deterministic star field so exports are reproducible.
      var seed = 20261221;
      function rnd() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      }
      var unit = Math.min(W, H) / 800;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (var s = 0; s < 110; s++) {
        var sx = rnd() * W;
        var sy = rnd() * H;
        var sr = (0.5 + rnd() * 1.4) * unit;
        ctx.globalAlpha = 0.2 + rnd() * 0.6;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  return {
    FRAMES: FRAMES,
    getFrame: getFrame,
    drawBackground: drawBackground
  };
});
