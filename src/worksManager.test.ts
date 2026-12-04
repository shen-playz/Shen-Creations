import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCoverScale,
  computeInstagramDrawRect,
  INSTAGRAM_POST_ASPECT,
  INSTAGRAM_POST_HEIGHT,
  INSTAGRAM_POST_WIDTH,
  isSupportedMediaType,
  resolveOutputImageFormat,
  shouldNormalizeImageDimensions,
  titleFromFilename,
} from './worksManager';

test('titleFromFilename cleans extensions and separators', () => {
  assert.equal(titleFromFilename('my-3d-reel.mp4'), 'my 3d reel');
  assert.equal(titleFromFilename('portrait_v2.png'), 'portrait v2');
  assert.equal(titleFromFilename('.png'), 'Untitled Work');
});

test('isSupportedMediaType accepts video and image MIME types only', () => {
  assert.equal(isSupportedMediaType('video/mp4'), 'video');
  assert.equal(isSupportedMediaType('image/webp'), 'image');
  assert.equal(isSupportedMediaType('application/pdf'), null);
});

test('computeCoverScale preserves aspect ratio inside 1080x1350 (4:5 portrait) card bounds', () => {
  const [sxExact, syExact] = computeCoverScale(1080, 1350, 1.44, 1.8);
  assert.ok(Math.abs(sxExact - 1) < 1e-6 && Math.abs(syExact - 1) < 1e-6);

  const [sxHiRes, syHiRes] = computeCoverScale(1620, 2025, 1.44, 1.8);
  assert.ok(Math.abs(sxHiRes - 1) < 1e-6 && Math.abs(syHiRes - 1) < 1e-6);

  const [sx1, sy1] = computeCoverScale(1920, 1080, 1.44, 1.8);
  assert.ok(sx1 < 1 && sy1 === 1);
  const [sx2, sy2] = computeCoverScale(1080, 2400, 1.44, 1.8);
  assert.ok(sx2 === 1 && sy2 < 1);
});

test('Instagram 1080x1350 (4:5) dimensions and draw rect math cover and contain correctly', () => {
  assert.equal(INSTAGRAM_POST_WIDTH, 1080);
  assert.equal(INSTAGRAM_POST_HEIGHT, 1350);
  assert.equal(INSTAGRAM_POST_ASPECT, 0.8);

  assert.equal(shouldNormalizeImageDimensions(1080, 1350), false);
  assert.equal(shouldNormalizeImageDimensions(1620, 2025), true);
  assert.equal(shouldNormalizeImageDimensions(1920, 1080), true);

  // Exact 4:5 hi-res (1620x2025) maps cleanly to 1080x1350 with zero offset
  const exact45 = computeInstagramDrawRect(1620, 2025, 'cover');
  assert.equal(exact45.dw, 1080);
  assert.equal(exact45.dh, 1350);
  assert.equal(exact45.dx, 0);
  assert.equal(exact45.dy, 0);

  // Landscape 1920x1080 in cover mode fills height (1350) and crops width centered
  const coverWide = computeInstagramDrawRect(1920, 1080, 'cover');
  assert.equal(coverWide.dh, 1350);
  assert.ok(coverWide.dw > 1080);
  assert.ok(coverWide.dx < 0);
  assert.equal(coverWide.dy, 0);

  // Landscape 1920x1080 in contain mode fits width (1080) and centers vertically
  const containWide = computeInstagramDrawRect(1920, 1080, 'contain');
  assert.equal(containWide.dw, 1080);
  assert.equal(containWide.dh, 607.5);
  assert.equal(containWide.dx, 0);
  assert.equal(containWide.dy, (1350 - 607.5) / 2);
});

test('resolveOutputImageFormat preserves png/webp and maps others to jpeg', () => {
  assert.deepEqual(resolveOutputImageFormat('image/png'), {mime: 'image/png', ext: '.png'});
  assert.deepEqual(resolveOutputImageFormat('image/webp'), {mime: 'image/webp', ext: '.webp'});
  assert.deepEqual(resolveOutputImageFormat('image/jpeg'), {mime: 'image/jpeg', ext: '.jpg'});
});
