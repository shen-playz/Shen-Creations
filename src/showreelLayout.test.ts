import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGmailComposeUrl,
  DEFAULT_REELS,
  extractYouTubeId,
  isReelFilled,
} from './portfolioConfig';
import {getReelGridClasses, getVisibleReels} from './showreelLayout';

test('buildGmailComposeUrl opens Gmail web compose directly for valid email', () => {
  assert.equal(
    buildGmailComposeUrl('shehan200518@gmail.com'),
    'https://mail.google.com/mail/?view=cm&fs=1&to=shehan200518%40gmail.com',
  );
  assert.equal(buildGmailComposeUrl('   '), '#');
  assert.equal(buildGmailComposeUrl('not-an-email'), '#');
});

test('extractYouTubeId handles standard, short, embed, and shorts URLs safely', () => {
  assert.equal(extractYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtu.be/dQw4w9WgXcQ?t=10'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeId('https://youtube.com/shorts/abc123XYZ_9'), 'abc123XYZ_9');
  assert.equal(extractYouTubeId('https://example.com/video'), '');
});

test('getVisibleReels filters only filled slots and getReelGridClasses balances alignment', () => {
  const reels = DEFAULT_REELS.map(r => ({...r}));
  assert.equal(getVisibleReels(reels).length, 0);

  reels[1].youtubeUrl = 'https://youtu.be/dQw4w9WgXcQ';
  reels[5].thumbnailSrc = '/uploads/reel-5.png';
  const visible = getVisibleReels(reels);
  assert.equal(visible.length, 2);
  assert.equal(isReelFilled(reels[0]), false);
  assert.equal(isReelFilled(reels[1]), true);

  assert.equal(getReelGridClasses(1).columnsDesktop, 1);
  assert.equal(getReelGridClasses(2).columnsDesktop, 2);
  assert.equal(getReelGridClasses(3).columnsDesktop, 3);
  assert.equal(getReelGridClasses(4).columnsDesktop, 2);
  assert.equal(getReelGridClasses(5).columnsDesktop, 3);
  assert.ok(getReelGridClasses(5).containerClass.includes('justify-center'));
  assert.equal(getReelGridClasses(7).columnsDesktop, 4);
  assert.equal(getReelGridClasses(8).columnsDesktop, 4);
});
