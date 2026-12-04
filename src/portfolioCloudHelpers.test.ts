import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultPortfolio, REEL_SLOT_COUNT} from './portfolioConfig.ts';
import {
  CLOUD_CHUNK_SIZE_CHARS,
  CLOUD_JSON_MAX_CHARS,
  extractAssetIdsFromPortfolioDoc,
  fromFirestorePortfolioDoc,
  reelAssetId,
  sanitizeClientDisplayUrl,
  splitBase64IntoChunks,
  toFirestorePortfolioBody,
  workAssetId,
} from './portfolioCloudHelpers.ts';

test('workAssetId and reelAssetId clamp slots safely to s0..s7 bounds', () => {
  assert.equal(workAssetId(0), 'work_0');
  assert.equal(workAssetId(7), 'work_7');
  assert.equal(workAssetId(-4), 'work_0');
  assert.equal(workAssetId(99), 'work_7');

  assert.equal(reelAssetId(0), 'reel_0');
  assert.equal(reelAssetId(REEL_SLOT_COUNT - 1), 'reel_7');
  assert.equal(reelAssetId(-1), 'reel_0');
  assert.equal(reelAssetId(42), 'reel_7');
});

test('sanitizeClientDisplayUrl permits safe blob, data:image, relative, and https URLs while blocking javascript/html vectors', () => {
  assert.equal(
    sanitizeClientDisplayUrl('blob:https://example.com/123e4567-e89b-12d3-a456-426614174000'),
    'blob:https://example.com/123e4567-e89b-12d3-a456-426614174000',
  );
  assert.equal(sanitizeClientDisplayUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(sanitizeClientDisplayUrl('data:audio/mpeg;base64,AAAA'), 'data:audio/mpeg;base64,AAAA');
  assert.equal(sanitizeClientDisplayUrl('https://cdn.example.com/logo.png'), 'https://cdn.example.com/logo.png');
  assert.equal(sanitizeClientDisplayUrl('/uploads/logo.png'), '/uploads/logo.png');
  assert.equal(sanitizeClientDisplayUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeClientDisplayUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeClientDisplayUrl(null), '');
});

test('splitBase64IntoChunks splits payloads into bounded chunks cleanly', () => {
  const payload = 'A'.repeat(CLOUD_CHUNK_SIZE_CHARS * 2 + 123);
  const chunks = splitBase64IntoChunks(payload, CLOUD_CHUNK_SIZE_CHARS);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, CLOUD_CHUNK_SIZE_CHARS);
  assert.equal(chunks[1].length, CLOUD_CHUNK_SIZE_CHARS);
  assert.equal(chunks[2].length, 123);
  assert.equal(chunks.join(''), payload);
});

test('toFirestorePortfolioBody and fromFirestorePortfolioDoc round-trip custom logo, copy, contact, 8 works, and 8 reels', () => {
  const portfolio = createDefaultPortfolio();
  portfolio.fields.logo = 'SHEN';
  portfolio.fields.l1 = 'MOTION';
  portfolio.fields.l2 = 'DIRECTION';
  portfolio.fields.showreel = 'Watch Reels';
  portfolio.contact.email = 'shehan200518@gmail.com';
  portfolio.brandLogo = {
    src: '/uploads/brand-logo.png',
    fileName: 'shen-logo.png',
    custom: true,
  };
  portfolio.works[0] = {
    slot: 0,
    title: 'Benchmark Launch',
    src: '/uploads/work-0.png',
    kind: 'image',
    custom: true,
    fileName: 'benchmark.png',
  };
  portfolio.works[3] = {
    slot: 3,
    title: 'Remote CDN Reel',
    src: 'https://cdn.example.com/reel-3.mp4',
    kind: 'video',
    custom: true,
    fileName: 'reel-3.mp4',
  };
  portfolio.reels[0] = {
    slot: 0,
    title: 'Main 2026 Reel',
    caption: 'Commercial Direction',
    thumbnailSrc: '/uploads/reel-0.png',
    thumbnailFileName: 'thumb-0.png',
    youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  };

  const firestoreBody = toFirestorePortfolioBody(portfolio);

  assert.equal(firestoreBody.brandLogo.assetId, 'logo');
  assert.equal(firestoreBody.brandLogo.custom, true);
  assert.equal(firestoreBody.brandLogo.externalSrc, '');

  assert.equal(typeof firestoreBody.worksJson, 'string');
  assert.ok(firestoreBody.worksJson.length >= 2 && firestoreBody.worksJson.length <= CLOUD_JSON_MAX_CHARS);
  assert.equal(typeof firestoreBody.reelsJson, 'string');
  assert.ok(firestoreBody.reelsJson.length >= 2 && firestoreBody.reelsJson.length <= CLOUD_JSON_MAX_CHARS);

  const parsedWorks = JSON.parse(firestoreBody.worksJson) as Array<Record<string, unknown>>;
  assert.equal(parsedWorks[0].assetId, 'work_0');
  assert.equal(parsedWorks[0].externalSrc, '');
  assert.equal(parsedWorks[3].assetId, '');
  assert.equal(parsedWorks[3].externalSrc, 'https://cdn.example.com/reel-3.mp4');

  const parsedReels = JSON.parse(firestoreBody.reelsJson) as Array<Record<string, unknown>>;
  assert.equal(parsedReels[0].assetId, 'reel_0');
  assert.equal(parsedReels[0].youtubeUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  const extracted = extractAssetIdsFromPortfolioDoc({...firestoreBody});
  assert.deepEqual(extracted.sort(), ['logo', 'reel_0', 'work_0']);

  // Reconstruct on another host/deploy from resolved blob URLs
  const hydrated = fromFirestorePortfolioDoc(
    {
      ...firestoreBody,
      updatedAt: '2026-12-02T22:00:00.000Z',
    },
    {
      logo: 'blob:https://shared.example.app/logo-blob',
      work_0: 'blob:https://shared.example.app/work-0-blob',
      reel_0: 'blob:https://shared.example.app/reel-0-blob',
    },
  );

  assert.equal(hydrated.fields.logo, 'SHEN');
  assert.equal(hydrated.contact.email, 'shehan200518@gmail.com');
  assert.equal(hydrated.brandLogo?.custom, true);
  assert.equal(hydrated.brandLogo?.src, 'blob:https://shared.example.app/logo-blob');
  assert.equal(hydrated.works[0].custom, true);
  assert.equal(hydrated.works[0].src, 'blob:https://shared.example.app/work-0-blob');
  assert.equal(hydrated.works[3].src, 'https://cdn.example.com/reel-3.mp4');
  assert.equal(hydrated.reels[0].thumbnailSrc, 'blob:https://shared.example.app/reel-0-blob');
  assert.equal(hydrated.reels[0].youtubeUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(hydrated.reels.length, 8);
});

test('toFirestorePortfolioBody enforces string max lengths matching firestore.rules bounds', () => {
  const portfolio = createDefaultPortfolio();
  portfolio.fields.logo = 'X'.repeat(200);
  portfolio.fields.l1 = 'Y'.repeat(200);
  portfolio.fields.cap = 'Z'.repeat(500);
  portfolio.fields.botp = 'B'.repeat(700);
  portfolio.contact.email = `${'a'.repeat(180)}@example.com`;
  portfolio.brandLogo = {
    src: 'blob:https://example.com/123',
    fileName: `${'n'.repeat(300)}.png`,
    custom: true,
  };

  const body = toFirestorePortfolioBody(portfolio);
  assert.ok(body.fields.logo.length <= 40);
  assert.ok(body.fields.l1.length <= 80);
  assert.ok(body.fields.cap.length <= 240);
  assert.ok(body.fields.botp.length <= 320);
  assert.ok(body.contact.email.length <= 120);
  assert.ok(body.brandLogo.fileName.length <= 160);
});

test('fromFirestorePortfolioDoc never substitutes default R2 videos for custom works when resolvedUrls is empty', () => {
  const portfolio = createDefaultPortfolio();
  portfolio.fields.logo = 'SHEN';
  portfolio.brandLogo = {
    src: '/uploads/shen-logo.png',
    fileName: 'shen-logo.png',
    custom: true,
  };
  portfolio.works[0] = {
    slot: 0,
    title: 'Custom Poster',
    src: '/uploads/custom-0.png',
    kind: 'image',
    custom: true,
    fileName: 'custom-0.png',
  };

  const firestoreBody = toFirestorePortfolioBody(portfolio);
  const hydratedWithoutBlobs = fromFirestorePortfolioDoc({...firestoreBody}, {});

  assert.equal(hydratedWithoutBlobs.brandLogo.custom, true);
  assert.equal(hydratedWithoutBlobs.brandLogo.src, '');
  assert.equal(hydratedWithoutBlobs.works[0].custom, true);
  assert.equal(hydratedWithoutBlobs.works[0].kind, 'image');
  assert.equal(hydratedWithoutBlobs.works[0].src, '');
});

