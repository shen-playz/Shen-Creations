import test from 'node:test';
import assert from 'node:assert/strict';
import {smoothProgress} from './motionSmooth';

test('smoothProgress matches across 60Hz and 120Hz frame rates', () => {
  let p60 = 0;
  for (let i = 0; i < 60; i++) {
    p60 = smoothProgress(p60, 1, 1 / 60);
  }
  let p120 = 0;
  for (let i = 0; i < 120; i++) {
    p120 = smoothProgress(p120, 1, 1 / 120);
  }
  assert.ok(Math.abs(p60 - p120) < 0.002, `expected 60Hz (${p60}) and 120Hz (${p120}) to match`);
});

test('smoothProgress clamps large frame gaps and snaps cleanly at target', () => {
  const jumped = smoothProgress(0, 1, 10);
  assert.ok(jumped < 0.3, 'large dt spike should clamp smoothly');
  assert.equal(smoothProgress(0.99998, 1, 1 / 60), 1);
});
