import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  hashPasscode,
  signAdminToken,
  verifyAdminToken,
  verifyFirebaseIdTokenWithCerts,
  verifyPasscodeHash,
} from './authHelpers';
import {
  createDefaultPortfolio,
  DEFAULT_HERO_FONT,
  getHeroFontOption,
  HERO_FONT_OPTIONS,
  normalizeHeroFont,
  sanitizeLinkUrl,
  sanitizePortfolioUpdate,
} from './portfolioConfig';
import {PortfolioStore} from './portfolioStore';

test('sanitizeLinkUrl allows safe URLs and blocks javascript/data schemes', () => {
  assert.equal(sanitizeLinkUrl('https://vante.studio/contact'), 'https://vante.studio/contact');
  assert.equal(sanitizeLinkUrl('mailto:hello@vante.studio'), 'mailto:hello@vante.studio');
  assert.equal(sanitizeLinkUrl('/work'), '/work');
  assert.equal(sanitizeLinkUrl('javascript:alert(1)'), '#');
  assert.equal(sanitizeLinkUrl('data:text/html,<script>'), '#');
  assert.equal(sanitizeLinkUrl('//evil.example.com'), '#');
});

test('sanitizePortfolioUpdate normalizes single-line fields and updates links, titles & heroFont', () => {
  const base = createDefaultPortfolio();
  const updated = sanitizePortfolioUpdate(base, {
    fields: {l1: 'STUDIO\nWORK', cap: 'Line 1\r\nLine 2'},
    heroFont: 'playfair-display',
    links: {talkUrl: 'mailto:hi@studio.com', menuUrl: 'javascript:void(0)'},
    works: [{slot: 0, title: 'Custom\nTitle'}],
  });
  assert.equal(updated.fields.l1, 'STUDIO WORK');
  assert.equal(updated.fields.cap, 'Line 1\nLine 2');
  assert.equal(updated.heroFont, 'playfair-display');
  assert.equal(updated.links.talkUrl, 'mailto:hi@studio.com');
  assert.equal(updated.links.menuUrl, '#');
  assert.equal(updated.works[0].title, 'Custom Title');

  assert.equal(normalizeHeroFont('syne'), 'syne');
  assert.equal(normalizeHeroFont('unknown-font'), DEFAULT_HERO_FONT);
  assert.equal(getHeroFontOption('invalid').id, DEFAULT_HERO_FONT);
  assert.ok(HERO_FONT_OPTIONS.length >= 8);
});

test('authHelpers hash/verify passcodes and sign/verify tokens', () => {
  const hash = hashPasscode('secret-pass-123');
  assert.equal(verifyPasscodeHash('secret-pass-123', hash), true);
  assert.equal(verifyPasscodeHash('wrong-pass', hash), false);

  const secret = 'test-signing-secret';
  const token = signAdminToken(secret, 1000);
  assert.equal(verifyAdminToken(token, secret, 2000), true);
  assert.equal(verifyAdminToken(token, 'other-secret', 2000), false);
  assert.equal(verifyAdminToken(token, secret, 1000 + 1000 * 60 * 60 * 13), false);
});

test('PortfolioStore persists updates, handles uploads safely, and locks one-time claim', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vante-store-'));
  try {
    const store = new PortfolioStore(tmpDir);
    const initial = store.readPortfolio();
    assert.equal(initial.works.length, 8);

    const next = store.updatePortfolio({fields: {l1: 'SHEHAN', l2: 'DESIGN'}});
    assert.equal(next.fields.l1, 'SHEHAN');
    assert.equal(store.readPortfolio().fields.l2, 'DESIGN');

    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const afterUpload = store.saveWorkUpload(0, fakePng, 'image/png', 'my-hero-shot.png');
    assert.equal(afterUpload.works[0].kind, 'image');
    assert.equal(afterUpload.works[0].custom, true);
    assert.equal(afterUpload.works[0].title, 'my hero shot');
    assert.ok(afterUpload.works[0].src.startsWith('/uploads/'));

    // Path traversal rejection
    assert.equal(store.resolveUploadPath('../portfolio.json'), null);
    assert.equal(store.resolveUploadPath('sub/file.png'), null);
    assert.ok(store.resolveUploadPath(path.basename(afterUpload.works[0].src)));

    // Reset slot removes custom upload
    const afterReset = store.resetWorkSlot(0);
    assert.equal(afterReset.works[0].custom, false);
    assert.equal(fs.existsSync(store.resolveUploadPath(path.basename(afterUpload.works[0].src))!), false);

    // One-time admin claim
    assert.equal(store.claimAdminCredential(hashPasscode('pass1234')), true);
    assert.equal(store.claimAdminCredential(hashPasscode('pass9999')), false);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('PortfolioStore preserves saved texts and custom uploaded images across schema upgrades', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vante-migrate-'));
  try {
    const store = new PortfolioStore(tmpDir);
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const uploaded = store.saveWorkUpload(0, fakePng, 'image/png', 'kept-poster.png');
    const savedImgFile = path.basename(uploaded.works[0].src);

    // Simulate an older portfolio.json saved before contact/copyright fields were added
    const legacyPayload = {
      fields: {...uploaded.fields, l1: 'MY SAVED TITLE', logo: 'MY BRAND'},
      links: uploaded.links,
      works: uploaded.works,
      updatedAt: '2026-11-30T00:00:00.000Z',
    };
    fs.writeFileSync(store.portfolioFile, JSON.stringify(legacyPayload, null, 2), 'utf8');

    const migrated = store.readPortfolio();
    assert.equal(migrated.fields.l1, 'MY SAVED TITLE');
    assert.equal(migrated.fields.logo, 'MY BRAND');
    assert.equal(migrated.works[0].custom, true);
    assert.equal(migrated.works[0].src, `/uploads/${savedImgFile}`);
    assert.equal(migrated.brandLogo.custom, false);
    assert.ok(migrated.contact.copyright.includes('Vante Studio'));
    assert.ok(migrated.contact.email.includes('@'));
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('PortfolioStore persists custom brand logo, sanitizes SVG, and recovers from shadow backup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vante-logo-'));
  try {
    const store = new PortfolioStore(tmpDir);
    const unsafeSvg = Buffer.from(
      '<svg viewBox="0 0 24 24" onload="alert(1)"><script>evil()</script><circle cx="12" cy="12" r="10"/></svg>',
      'utf8',
    );
    const afterLogo = store.saveBrandLogoUpload(unsafeSvg, 'image/svg+xml', 'studio-mark.svg');
    assert.equal(afterLogo.brandLogo.custom, true);
    assert.ok(afterLogo.brandLogo.src.startsWith('/uploads/logo-'));
    const logoPath = store.resolveUploadPath(path.basename(afterLogo.brandLogo.src))!;
    const savedSvg = fs.readFileSync(logoPath, 'utf8');
    assert.equal(savedSvg.includes('<script'), false);
    assert.equal(savedSvg.includes('onload='), false);
    assert.equal(savedSvg.includes('<circle'), true);

    // Corrupt primary portfolio.json and confirm automatic recovery from shadow backup
    fs.writeFileSync(store.portfolioFile, '{corrupted json', 'utf8');
    const recovered = store.readPortfolio();
    assert.equal(recovered.brandLogo.custom, true);
    assert.equal(recovered.brandLogo.src, afterLogo.brandLogo.src);

    // Manual reset removes custom brand logo file
    const afterReset = store.resetBrandLogo();
    assert.equal(afterReset.brandLogo.custom, false);
    assert.equal(afterReset.brandLogo.src, '');
    assert.equal(fs.existsSync(logoPath), false);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('PortfolioStore persists 8 Showreel slots, thumbnail uploads, YouTube links, and cleanup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vante-reels-'));
  try {
    const store = new PortfolioStore(tmpDir);
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const afterThumb = store.saveReelThumbnailUpload(3, fakePng, 'image/png', 'cinema-reel.png');
    assert.equal(afterThumb.reels.length, 8);
    assert.ok(afterThumb.reels[3].thumbnailSrc.startsWith('/uploads/reel-3-'));
    assert.equal(afterThumb.reels[3].title, 'cinema reel');

    const thumbPath = store.resolveUploadPath(path.basename(afterThumb.reels[3].thumbnailSrc))!;
    assert.equal(fs.existsSync(thumbPath), true);

    const afterMeta = store.updatePortfolio({
      reels: [
        {
          slot: 3,
          title: 'Director Showreel 2026',
          caption: 'Commercial',
          youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        },
        {
          slot: 4,
          title: 'Unsafe Link',
          youtubeUrl: 'javascript:alert(1)',
        },
      ],
    });
    assert.equal(afterMeta.reels[3].title, 'Director Showreel 2026');
    assert.equal(afterMeta.reels[3].caption, 'Commercial');
    assert.equal(afterMeta.reels[3].youtubeUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(afterMeta.reels[4].youtubeUrl, '');

    const cleared = store.clearReelSlot(3);
    assert.equal(cleared.reels[3].thumbnailSrc, '');
    assert.equal(cleared.reels[3].youtubeUrl, '');
    assert.equal(fs.existsSync(thumbPath), false);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('PortfolioStore persists custom background music audio, volume setting, and reset cleanup', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vante-music-'));
  try {
    const store = new PortfolioStore(tmpDir);
    const fakeMp3 = Buffer.from([0x49, 0x44, 0x33, 0x03]);
    const uploaded = store.saveBackgroundMusicUpload(fakeMp3, 'audio/mpeg', 'winter-ambient.mp3');
    assert.equal(uploaded.backgroundMusic?.custom, true);
    assert.equal(uploaded.backgroundMusic?.fileName, 'winter-ambient.mp3');
    assert.equal(uploaded.backgroundMusic?.volume, 0.7);
    assert.ok(uploaded.backgroundMusic?.src.startsWith('/uploads/music-'));

    const audioPath = store.resolveUploadPath(path.basename(uploaded.backgroundMusic!.src))!;
    assert.equal(fs.existsSync(audioPath), true);

    const updatedVol = store.updatePortfolio({backgroundMusic: {volume: 0.35}});
    assert.equal(updatedVol.backgroundMusic?.volume, 0.35);
    assert.equal(updatedVol.backgroundMusic?.custom, true);
    assert.equal(updatedVol.backgroundMusic?.src, uploaded.backgroundMusic?.src);

    const clampedVol = store.updatePortfolio({backgroundMusic: {volume: 5}});
    assert.equal(clampedVol.backgroundMusic?.volume, 1);

    const reset = store.resetBackgroundMusic();
    assert.equal(reset.backgroundMusic?.custom, false);
    assert.equal(reset.backgroundMusic?.src, '');
    assert.equal(reset.backgroundMusic?.volume, 1);
    assert.equal(fs.existsSync(audioPath), false);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('verifyFirebaseIdTokenWithCerts validates RS256 signatures and admin email claims', () => {
  const {privateKey, publicKey} = crypto.generateKeyPairSync('rsa', {modulusLength: 2048});
  const pubPem = publicKey.export({type: 'spki', format: 'pem'}).toString();
  const certsMap = {'kid-1': pubPem};

  const makeJwt = (payloadOverrides: Record<string, unknown>, kid = 'kid-1', alg = 'RS256') => {
    const header = Buffer.from(JSON.stringify({alg, kid})).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        aud: 'united-sentry-jpd8p',
        iss: 'https://securetoken.google.com/united-sentry-jpd8p',
        sub: 'uid-admin-1',
        email: 'shehan200518@gmail.com',
        email_verified: true,
        iat: 1000,
        exp: 4600,
        ...payloadOverrides,
      }),
    ).toString('base64url');
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
    return `${header}.${payload}.${sig}`;
  };

  const validRes = verifyFirebaseIdTokenWithCerts(
    makeJwt({}),
    certsMap,
    'united-sentry-jpd8p',
    'shehan200518@gmail.com',
    2000,
  );
  assert.equal(validRes.valid, true);
  assert.equal(validRes.email, 'shehan200518@gmail.com');

  assert.equal(
    verifyFirebaseIdTokenWithCerts(
      makeJwt({email: 'other@gmail.com'}),
      certsMap,
      'united-sentry-jpd8p',
      'shehan200518@gmail.com',
      2000,
    ).valid,
    false,
  );

  assert.equal(
    verifyFirebaseIdTokenWithCerts(
      makeJwt({email_verified: false}),
      certsMap,
      'united-sentry-jpd8p',
      'shehan200518@gmail.com',
      2000,
    ).valid,
    false,
  );

  assert.equal(
    verifyFirebaseIdTokenWithCerts(
      makeJwt({aud: 'wrong-project'}),
      certsMap,
      'united-sentry-jpd8p',
      'shehan200518@gmail.com',
      2000,
    ).valid,
    false,
  );

  assert.equal(
    verifyFirebaseIdTokenWithCerts(
      makeJwt({exp: 1500}),
      certsMap,
      'united-sentry-jpd8p',
      'shehan200518@gmail.com',
      2000,
    ).valid,
    false,
  );

  assert.equal(
    verifyFirebaseIdTokenWithCerts(
      makeJwt({}, 'unknown-kid'),
      certsMap,
      'united-sentry-jpd8p',
      'shehan200518@gmail.com',
      2000,
    ).valid,
    false,
  );
});

test('PortfolioStore persists custom heroFont selection across reloads and resets cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vante-herofont-'));
  try {
    const store = new PortfolioStore(tmpDir);
    assert.equal(store.readPortfolio().heroFont, DEFAULT_HERO_FONT);

    const updated = store.updatePortfolio({heroFont: 'syne'});
    assert.equal(updated.heroFont, 'syne');

    const freshStore = new PortfolioStore(tmpDir);
    assert.equal(freshStore.readPortfolio().heroFont, 'syne');

    // Updating unrelated text keeps heroFont intact
    const textUpdated = freshStore.updatePortfolio({fields: {l1: 'NEW HERO'}});
    assert.equal(textUpdated.heroFont, 'syne');

    const reset = freshStore.resetAll();
    assert.equal(reset.heroFont, DEFAULT_HERO_FONT);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});



