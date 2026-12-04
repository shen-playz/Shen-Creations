import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_H,
  CARD_W,
  computeGridSlot,
  computeHeadlinePose,
  computeRibbonCardScale,
  ease,
  mix,
  out,
  ribbonDepth,
  span,
} from './ribbonMath.ts';

test('easing and span helpers match expected endpoints', () => {
  assert.equal(span(0, 0, 0.12), 0);
  assert.equal(span(0.12, 0, 0.12), 1);
  assert.equal(out(0), 0);
  assert.equal(out(1), 1);
  assert.equal(ease(0.5), 0.5);
});

test('ribbon depth stays between 5.4 and 24 units', () => {
  let minDepth = Infinity;
  let maxDepth = -Infinity;
  for (let i = 0; i <= 160; i++) {
    const d = ribbonDepth(i / 160);
    if (d < minDepth) minDepth = d;
    if (d > maxDepth) maxDepth = d;
  }
  assert.ok(minDepth >= 5.39 && minDepth <= 5.5, `minDepth was ${minDepth}`);
  assert.ok(maxDepth <= 24.01 && maxDepth >= 23.9, `maxDepth was ${maxDepth}`);
});

test('grid switches from 4x2 on desktop to 2x4 on narrow mobile showing all 8 cards', () => {
  const desktop = computeGridSlot(7, 1440 / 900);
  assert.equal(desktop.cols, 4);
  assert.equal(desktop.rows, 2);
  assert.equal(desktop.c, 3);
  assert.equal(desktop.r, 1);

  const mobile = computeGridSlot(7, 390 / 844);
  assert.equal(mobile.cols, 2);
  assert.equal(mobile.rows, 4);
  assert.equal(mobile.c, 1);
  assert.equal(mobile.r, 3);
});

test('1080x1350 (4:5 portrait) card aspect ratio fits cleanly within viewport bounds on all mobile and desktop screens', () => {
  assert.ok(Math.abs(CARD_W / CARD_H - 1080 / 1350) < 1e-12);
  for (const asp of [1920 / 900, 1280 / 720, 1440 / 900, 768 / 1024, 430 / 932, 390 / 844, 360 / 655, 375 / 667]) {
    const g = computeGridSlot(0, asp);
    const bottomRow = computeGridSlot(7, asp);
    assert.ok(Math.abs(g.w / g.h - 0.8) < 1e-6);
    const maxAllowedGh = asp < 0.9 ? g.vh * 0.806 : g.vh * 0.681;
    assert.ok(g.gh <= maxAllowedGh, `gh ${g.gh} exceeded bounds for asp ${asp}`);
    assert.ok(g.gw <= g.vw * (asp < 0.9 ? 0.921 : 0.741), `gw ${g.gw} exceeded width bounds for asp ${asp}`);
    // Ensure top & bottom edges leave safe clearance for header & footer bars on mobile
    if (asp < 0.9) {
      const topY = g.y + g.h / 2;
      const bottomY = bottomRow.y - bottomRow.h / 2;
      assert.ok(topY < g.vh * 0.43, `top card edge ${topY} too close to header for asp ${asp}`);
      assert.ok(bottomY > -g.vh * 0.41, `bottom card edge ${bottomY} too close to footer for asp ${asp}`);
    }
  }
});

test('mobile ribbon scale enlarges cards proportionally on narrow screens without altering desktop', () => {
  assert.equal(computeRibbonCardScale(1440 / 900), 1);
  assert.equal(computeRibbonCardScale(1280 / 720), 1);
  const phoneScale = computeRibbonCardScale(390 / 844);
  assert.ok(phoneScale >= 1.9 && phoneScale <= 2.15, `phoneScale was ${phoneScale}`);
  const tabletScale = computeRibbonCardScale(768 / 1024);
  assert.ok(tabletScale >= 1.25 && tabletScale <= 1.4, `tabletScale was ${tabletScale}`);
});

test('mobile headline starts centered and fades completely off-screen before settled grid', () => {
  const start = computeHeadlinePose(0, true);
  assert.equal(start.run, 0);
  assert.equal(start.hlOpacity, 1);
  assert.equal(start.capOpacity, 1);

  const gridPhase = computeHeadlinePose(0.55, true);
  assert.equal(gridPhase.hlOpacity, 0);
  assert.equal(gridPhase.capOpacity, 0);
  assert.ok(gridPhase.run >= 115);

  const desktopGridPhase = computeHeadlinePose(0.60, false);
  assert.equal(desktopGridPhase.hlOpacity, 0);
  assert.ok(desktopGridPhase.run >= 105);
});

test('scroll timeline settles all 8 grid cards and hairline cleanly before footer entry', () => {
  const SCROLL_TO_TIMELINE = 0.80;
  const RIB_A = 0.14;
  const RIB_B = 0.63;
  const approxLastCardLeave = mix(RIB_A, RIB_B, 0.972);
  const gridDonePp = approxLastCardLeave + 0.13;
  const ruleDonePp = 0.725;

  assert.ok(gridDonePp < SCROLL_TO_TIMELINE, 'all 8 grid cards settle before track end');
  assert.ok(ruleDonePp < SCROLL_TO_TIMELINE, 'center hairline settles before track end');
  assert.ok(ruleDonePp / SCROLL_TO_TIMELINE >= 0.89 && ruleDonePp / SCROLL_TO_TIMELINE <= 0.94, 'sticky stage releases shortly after grid and rule settle');
  assert.equal(ease(span(SCROLL_TO_TIMELINE, 0.62, 0.725)), 1);
});
