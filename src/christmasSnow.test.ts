import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAmbientWindX,
  computeFlakeAlpha,
  createSnowFlakes,
  resolveSnowParticleCount,
  resolveSnowPreference,
  stepSnowFlakes,
} from './christmasSnow';

function makeDeterministicRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('resolveSnowParticleCount scales appropriately across mobile, desktop, and software-GL', () => {
  const mobile = resolveSnowParticleCount(390, 844, false);
  const desktop = resolveSnowParticleCount(1440, 900, false);
  const softwareDesktop = resolveSnowParticleCount(1440, 900, true);

  assert.ok(mobile >= 36 && mobile <= 65, `mobile count ${mobile} out of range`);
  assert.ok(desktop >= 100 && desktop <= 130, `desktop count ${desktop} out of range`);
  assert.ok(softwareDesktop < desktop && softwareDesktop >= 32);
});

test('resolveSnowPreference honors saved choice before reduced-motion fallback', () => {
  assert.equal(resolveSnowPreference('1', true), true);
  assert.equal(resolveSnowPreference('0', false), false);
  assert.equal(resolveSnowPreference(null, false), true);
  assert.equal(resolveSnowPreference(null, true), false);
});

test('createSnowFlakes generates multi-layer snow with crystals and valid bounds', () => {
  const flakes = createSnowFlakes(1440, 900, 120, makeDeterministicRng(7));
  assert.equal(flakes.length, 120);

  const layers = new Set(flakes.map(f => f.layer));
  assert.deepEqual([...layers].sort(), [0, 1, 2]);

  const crystals = flakes.filter(f => f.kind === 'crystal');
  assert.ok(crystals.length >= 2, 'should include delicate crystal accent flakes');

  for (const f of flakes) {
    assert.ok(f.x >= 0 && f.x <= 1440);
    assert.ok(f.y >= 0 && f.y <= 900);
    assert.ok(f.speedY > 0);
    assert.ok(f.baseAlpha > 0 && f.baseAlpha <= 0.8);
  }
});

test('stepSnowFlakes advances steadily downward without scroll jumps and wraps seamlessly', () => {
  const flakes = createSnowFlakes(1000, 800, 10, makeDeterministicRng(99));
  flakes[0].y = 817;
  flakes[0].speedY = 60;
  flakes[0].layer = 1;
  const startY1 = flakes[1].y;
  flakes[1].layer = 2;

  stepSnowFlakes(flakes, 0.05, 1000, 800, {
    timeSec: 1.5,
    pointerActive: false,
    pointerX: 0,
    pointerY: 0,
    pointerVx: 0,
    pointerVy: 0,
  });

  // Flake 0 crosses 800 + margin (818) -> wraps back near top (-18..0)
  assert.ok(flakes[0].y >= -18 && flakes[0].y < 50, `wrapped y was ${flakes[0].y}`);
  // Flake 1 advances steadily downward
  assert.ok(flakes[1].y > startY1);

  // Zero elapsed time produces zero vertical jump
  const frozenY = 400;
  flakes[2].y = frozenY;
  flakes[2].layer = 2;
  stepSnowFlakes(flakes, 0, 1000, 800, {
    timeSec: 1.5,
    pointerActive: false,
    pointerX: 0,
    pointerY: 0,
    pointerVx: 0,
    pointerVy: 0,
  });
  assert.equal(flakes[2].y, frozenY);
});

test('pointer wake gently pushes nearby mid/near flakes away from cursor', () => {
  const flakes = createSnowFlakes(1200, 800, 1, makeDeterministicRng(5));
  flakes[0].layer = 2;
  flakes[0].x = 540;
  flakes[0].y = 400;
  flakes[0].wakeVx = 0;

  stepSnowFlakes(flakes, 0.04, 1200, 800, {
    timeSec: 0,
    pointerActive: true,
    pointerX: 500,
    pointerY: 400,
    pointerVx: 300,
    pointerVy: 0,
  });

  assert.ok(flakes[0].wakeVx > 0, `expected positive wakeVx pushing flake right, got ${flakes[0].wakeVx}`);
});

test('ambient wind and shimmer alpha stay within clean visual bounds', () => {
  const farWind = Math.abs(computeAmbientWindX(2.1, 0));
  const nearWind = Math.abs(computeAmbientWindX(2.1, 2));
  assert.ok(nearWind >= farWind);

  const [flake] = createSnowFlakes(800, 600, 1, makeDeterministicRng(12));
  const alpha = computeFlakeAlpha(flake, 3.7);
  assert.ok(alpha >= 0.03 && alpha <= 0.9);
});
