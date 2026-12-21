'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/lib/frames.js');
const I = require('../src/lib/i18n.js');

test('There are 6 gradient frames with unique ids', () => {
  assert.equal(F.FRAMES.length, 6);
  const ids = F.FRAMES.map((f) => f.id);
  assert.deepEqual(ids, ['aurora', 'sunset', 'ocean', 'forest', 'midnight', 'paper']);
  assert.equal(new Set(ids).size, 6);
});

test('Each frame is complete and localized in 5 languages', () => {
  for (const f of F.FRAMES) {
    assert.ok(Array.isArray(f.stops) && f.stops.length >= 2, f.id);
    assert.equal(typeof f.angle, 'number');
    assert.ok(f.swatch.startsWith('linear-gradient'), f.id);
    for (const lang of I.LANGS) {
      assert.notEqual(I.t(f.nameKey, lang), f.nameKey, `${f.id} ${lang}`);
    }
  }
});

test('getFrame falls back to the first frame', () => {
  assert.equal(F.getFrame('ocean').id, 'ocean');
  assert.equal(F.getFrame('nope').id, 'aurora');
  assert.equal(F.getFrame().id, 'aurora');
});

test('drawBackground paints gradient, blobs and stars using the 2D context', () => {
  const calls = [];
  let linStops = 0;
  const gradient = { addColorStop: (o, c) => calls.push(['stop', o, c]) };
  const linGradient = { addColorStop: (o, c) => { linStops++; calls.push(['stop', o, c]); } };
  const ctx = {
    save: () => calls.push(['save']),
    restore: () => calls.push(['restore']),
    createLinearGradient: (...a) => { calls.push(['lin', ...a]); return linGradient; },
    createRadialGradient: (...a) => { calls.push(['rad', ...a]); return gradient; },
    fillRect: (...a) => calls.push(['fillRect', ...a]),
    beginPath: () => calls.push(['beginPath']),
    arc: () => calls.push(['arc']),
    fill: () => calls.push(['fill']),
    fillStyle: '',
    globalAlpha: 1
  };
  for (const f of F.FRAMES) {
    calls.length = 0;
    linStops = 0;
    F.drawBackground(ctx, f, 800, 600);
    assert.ok(calls.some((c) => c[0] === 'lin'), f.id + ' linear gradient');
    assert.equal(linStops, f.stops.length, f.id + ' linear stops');
    assert.ok(calls.some((c) => c[0] === 'fillRect' && c[1] === 0 && c[2] === 0 && c[3] === 800 && c[4] === 600), f.id + ' fills canvas');
    if (f.stars) assert.ok(calls.some((c) => c[0] === 'arc'), 'midnight stars');
    else assert.ok(!calls.some((c) => c[0] === 'arc'), f.id + ' has no stars');
  }
});
