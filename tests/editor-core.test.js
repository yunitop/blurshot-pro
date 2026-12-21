'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/lib/editor-core.js');

test('computeLayout at 1x', () => {
  const L = C.computeLayout(1280, 800, { padding: 96, radius: 18, scale: 1 });
  assert.equal(L.canvasW, 1472);
  assert.equal(L.canvasH, 992);
  assert.equal(L.imgX, 96);
  assert.equal(L.imgY, 96);
  assert.equal(L.imgW, 1280);
  assert.equal(L.imgH, 800);
  assert.equal(L.radius, 18);
});

test('computeLayout at 2x doubles padding, image and radius', () => {
  const L = C.computeLayout(1280, 800, { padding: 96, radius: 18, scale: 2 });
  assert.equal(L.canvasW, 2944);
  assert.equal(L.canvasH, 1984);
  assert.equal(L.pad, 192);
  assert.equal(L.imgX, 192);
  assert.equal(L.imgW, 2560);
  assert.equal(L.imgH, 1600);
  assert.equal(L.radius, 36);
});

test('computeLayout clamps radius to half the shorter side and uses defaults', () => {
  const L = C.computeLayout(100, 50, { padding: 10, radius: 999, scale: 1 });
  assert.equal(L.radius, 25);
  const D = C.computeLayout(1280, 800);
  assert.equal(D.pad, 96);
  assert.equal(D.radius, 18);
  assert.equal(D.scale, 1);
});

test('normalizeDrag sorts reversed coordinates', () => {
  assert.deepEqual(C.normalizeDrag(30, 40, 10, 15), { x: 10, y: 15, w: 20, h: 25 });
  assert.deepEqual(C.normalizeDrag(10, 15, 30, 40), { x: 10, y: 15, w: 20, h: 25 });
});

test('clampRect keeps rectangles inside the image', () => {
  assert.deepEqual(C.clampRect({ x: -10, y: -5, w: 50, h: 60 }, 100, 100), { x: 0, y: 0, w: 40, h: 55 });
  assert.deepEqual(C.clampRect({ x: 80, y: 90, w: 100, h: 100 }, 100, 100), { x: 80, y: 90, w: 20, h: 10 });
});

test('previewToImage maps preview coordinates to base image coordinates', () => {
  const L = C.computeLayout(1280, 800, { padding: 96, radius: 18, scale: 1 });
  // preview canvas 1472x992 displayed at 736x496 with top-left at (100, 50)
  const box = { left: 100, top: 50, width: 736, height: 496 };
  // center of the displayed canvas → center of the image (640, 400)
  let p = C.previewToImage(100 + 368, 50 + 248, box, L, 1280, 800);
  assert.ok(Math.abs(p.x - 640) < 0.01);
  assert.ok(Math.abs(p.y - 400) < 0.01);
  // top-left corner of the image area: canvas coords (96, 96) → displayed (48, 48)
  p = C.previewToImage(100 + 48, 50 + 48, box, L, 1280, 800);
  assert.ok(Math.abs(p.x - 0) < 0.01);
  assert.ok(Math.abs(p.y - 0) < 0.01);
  // far outside → clamped to image bounds
  p = C.previewToImage(0, 0, box, L, 1280, 800);
  assert.deepEqual(p, { x: 0, y: 0 });
  p = C.previewToImage(9999, 9999, box, L, 1280, 800);
  assert.deepEqual(p, { x: 1280, y: 800 });
});

test('rectTooSmall', () => {
  assert.equal(C.rectTooSmall({ x: 0, y: 0, w: 2, h: 2 }), true);
  assert.equal(C.rectTooSmall({ x: 0, y: 0, w: 10, h: 10 }), false);
  assert.equal(C.rectTooSmall({ x: 0, y: 0, w: 5, h: 3 }, 6), true);
  assert.equal(C.rectTooSmall(null), true);
});

test('watermarkLayout places the pill inside the bottom padding', () => {
  const L = C.computeLayout(1280, 800, { padding: 96, radius: 18, scale: 1 });
  const wm = C.watermarkLayout(L.canvasW, L.canvasH, L, 16);
  assert.ok(wm.cy > L.imgY + L.imgH, 'below image');
  assert.ok(wm.cy < L.canvasH, 'inside canvas');
  assert.ok(wm.boxH < L.pad, 'fits in padding');
});
