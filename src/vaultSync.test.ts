import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefaultPortfolio} from './portfolioConfig';
import {
  type AdminVaultRecord,
  hydratePortfolioFromVault,
  isPortfolioAtFactoryDefaults,
  isServerPortfolioTextDefault,
  planVaultRestore,
} from './vaultSync';

test('isServerPortfolioTextDefault detects default vs customized portfolio text', () => {
  const def = createDefaultPortfolio();
  assert.equal(isServerPortfolioTextDefault(def), true);

  const editedField = createDefaultPortfolio();
  editedField.fields.l1 = 'MY STUDIO';
  assert.equal(isServerPortfolioTextDefault(editedField), false);

  const editedContact = createDefaultPortfolio();
  editedContact.contact.email = 'custom@studio.lk';
  assert.equal(isServerPortfolioTextDefault(editedContact), false);

  const editedWorkTitle = createDefaultPortfolio();
  editedWorkTitle.works[2].title = 'Custom Poster';
  assert.equal(isServerPortfolioTextDefault(editedWorkTitle), false);

  const editedReel = createDefaultPortfolio();
  editedReel.reels[0].youtubeUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  assert.equal(isServerPortfolioTextDefault(editedReel), false);

  const editedVolume = createDefaultPortfolio();
  editedVolume.backgroundMusic = {src: '', fileName: '', custom: false, volume: 0.4};
  assert.equal(isServerPortfolioTextDefault(editedVolume), false);

  const editedFont = createDefaultPortfolio();
  editedFont.heroFont = 'bodoni-moda';
  assert.equal(isServerPortfolioTextDefault(editedFont), false);
});

test('planVaultRestore restores missing custom logo, music, uploads, reels, and texts when server is at defaults', () => {
  const server = createDefaultPortfolio();
  const vaultPortfolio = createDefaultPortfolio();
  vaultPortfolio.fields.l1 = 'SHEN';
  vaultPortfolio.brandLogo = {src: '/uploads/logo-1.png', fileName: 'logo.png', custom: true};
  vaultPortfolio.backgroundMusic = {
    src: '/uploads/music-1.mp3',
    fileName: 'jingle.mp3',
    custom: true,
    volume: 0.45,
  };
  vaultPortfolio.works[0] = {
    slot: 0,
    title: 'Real Estate RAK',
    src: '/uploads/work-0.png',
    kind: 'image',
    custom: true,
    fileName: 'rak.png',
  };
  vaultPortfolio.reels[2] = {
    slot: 2,
    title: 'Brand Reel',
    caption: 'Commercial · 2026',
    thumbnailSrc: '/uploads/reel-2.png',
    thumbnailFileName: 'reel2.png',
    youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
  };

  const fakeBlob = new Blob(['test'], {type: 'image/png'});
  const fakeAudioBlob = new Blob(['audio'], {type: 'audio/mpeg'});
  const vault: AdminVaultRecord = {
    portfolio: vaultPortfolio,
    logoMedia: {blob: fakeBlob, fileName: 'logo.png', mimeType: 'image/png'},
    musicMedia: {blob: fakeAudioBlob, fileName: 'jingle.mp3', mimeType: 'audio/mpeg'},
    workMedia: {
      0: {blob: fakeBlob, fileName: 'rak.png', mimeType: 'image/png'},
    },
    reelMedia: {
      2: {blob: fakeBlob, fileName: 'reel2.png', mimeType: 'image/png'},
    },
    savedAt: new Date().toISOString(),
  };

  const plan = planVaultRestore(server, vault);
  assert.equal(plan.restoreLogo, true);
  assert.equal(plan.restoreMusic, true);
  assert.deepEqual(plan.restoreWorkSlots, [0]);
  assert.deepEqual(plan.restoreReelSlots, [2]);
  assert.equal(plan.restoreText, true);
});

test('planVaultRestore does not overwrite existing custom server slots or newer server text', () => {
  const server = createDefaultPortfolio();
  server.fields.l1 = 'NEWER SERVER TEXT';
  server.brandLogo = {src: '/uploads/srv-logo.png', fileName: 'srv.png', custom: true};
  server.works[0] = {
    slot: 0,
    title: 'Server Work 1',
    src: '/uploads/srv-0.png',
    kind: 'image',
    custom: true,
    fileName: 'srv0.png',
  };

  const vaultPortfolio = createDefaultPortfolio();
  vaultPortfolio.fields.l1 = 'OLD VAULT TEXT';
  vaultPortfolio.brandLogo = {src: '/uploads/old-logo.png', fileName: 'old.png', custom: true};
  vaultPortfolio.works[0].custom = true;
  vaultPortfolio.works[1].custom = true;

  const fakeBlob = new Blob(['test'], {type: 'image/png'});
  const vault: AdminVaultRecord = {
    portfolio: vaultPortfolio,
    logoMedia: {blob: fakeBlob, fileName: 'old.png', mimeType: 'image/png'},
    workMedia: {
      0: {blob: fakeBlob, fileName: 'old0.png', mimeType: 'image/png'},
      1: {blob: fakeBlob, fileName: 'old1.png', mimeType: 'image/png'},
    },
    savedAt: new Date().toISOString(),
  };

  const plan = planVaultRestore(server, vault);
  assert.equal(plan.restoreLogo, false);
  assert.deepEqual(plan.restoreWorkSlots, [1]);
  assert.equal(plan.restoreText, false);
});

test('isPortfolioAtFactoryDefaults and hydratePortfolioFromVault hydrate blobs and clean stale blob URLs', () => {
  const def = createDefaultPortfolio();
  assert.equal(isPortfolioAtFactoryDefaults(def), true);

  const customWork = createDefaultPortfolio();
  customWork.works[0].custom = true;
  assert.equal(isPortfolioAtFactoryDefaults(customWork), false);

  const cleanVault: AdminVaultRecord = {
    portfolio: createDefaultPortfolio(),
    logoMedia: null,
    workMedia: {},
    savedAt: new Date().toISOString(),
  };
  assert.equal(hydratePortfolioFromVault(cleanVault, () => 'blob:mock'), null);

  const vaultPortfolio = createDefaultPortfolio();
  vaultPortfolio.fields.l1 = 'CUSTOM BRAND';
  vaultPortfolio.brandLogo = {src: 'blob:http://stale/old-logo', fileName: 'logo.png', custom: true};
  vaultPortfolio.backgroundMusic = {
    src: 'blob:http://stale/old-music',
    fileName: 'song.mp3',
    custom: true,
    volume: 0.55,
  };
  vaultPortfolio.works[1] = {
    slot: 1,
    title: 'Poster 2',
    src: 'blob:http://stale/old-work',
    kind: 'image',
    custom: true,
    fileName: 'poster2.png',
  };
  vaultPortfolio.works[2] = {
    slot: 2,
    title: 'Missing Blob Slot',
    src: 'blob:http://stale/missing-blob',
    kind: 'image',
    custom: true,
    fileName: 'missing.png',
  };
  vaultPortfolio.reels[0] = {
    slot: 0,
    title: 'Showreel One',
    caption: '2026',
    thumbnailSrc: 'blob:http://stale/old-reel',
    thumbnailFileName: 'reel0.png',
    youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
  };

  let counter = 0;
  const fakeImgBlob = new Blob(['img'], {type: 'image/png'});
  const fakeAudioBlob = new Blob(['aud'], {type: 'audio/mpeg'});
  const hydrated = hydratePortfolioFromVault(
    {
      portfolio: vaultPortfolio,
      logoMedia: {blob: fakeImgBlob, fileName: 'logo.png', mimeType: 'image/png'},
      musicMedia: {blob: fakeAudioBlob, fileName: 'song.mp3', mimeType: 'audio/mpeg'},
      workMedia: {1: {blob: fakeImgBlob, fileName: 'poster2.png', mimeType: 'image/png'}},
      reelMedia: {0: {blob: fakeImgBlob, fileName: 'reel0.png', mimeType: 'image/png'}},
      savedAt: new Date().toISOString(),
    },
    () => `blob:fresh-${++counter}`,
  );

  assert.ok(hydrated);
  assert.equal(hydrated.fields.l1, 'CUSTOM BRAND');
  assert.equal(hydrated.brandLogo.src, 'blob:fresh-1');
  assert.equal(hydrated.backgroundMusic?.src, 'blob:fresh-2');
  assert.equal(hydrated.backgroundMusic?.volume, 0.55);
  assert.equal(hydrated.works[1].src, 'blob:fresh-3');
  assert.equal(hydrated.works[1].custom, true);
  // Missing blob falls back cleanly to default video instead of keeping stale blob: URL
  assert.equal(hydrated.works[2].custom, false);
  assert.equal(hydrated.reels[0].thumbnailSrc, 'blob:fresh-4');
});

