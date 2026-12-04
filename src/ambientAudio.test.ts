import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALM_CHORD_PROGRESSION,
  clampMusicVolume,
  computeChordMasterGain,
  DEFAULT_MASTER_GAIN,
  DEFAULT_MUSIC_VOLUME,
  formatVolumePercent,
  getSoundButtonMeta,
  nextChordIndex,
  resolvePlaybackState,
} from './ambientAudio';

test('ambient music stays at calm low volume and harmonic chord progression', () => {
  assert.ok(DEFAULT_MASTER_GAIN > 0 && DEFAULT_MASTER_GAIN <= 0.08, 'master gain should remain soft');
  assert.equal(CALM_CHORD_PROGRESSION.length, 4);
  for (const chord of CALM_CHORD_PROGRESSION) {
    assert.equal(chord.length, 4);
    assert.ok(chord.every(freq => freq >= 100 && freq <= 400), 'warm mid-low ambient register');
  }
});

test('clampMusicVolume and computeChordMasterGain scale cleanly from 0% to 100%', () => {
  assert.equal(clampMusicVolume(undefined), DEFAULT_MUSIC_VOLUME);
  assert.equal(clampMusicVolume(-0.5), 0);
  assert.equal(clampMusicVolume(1.8), 1);
  assert.equal(clampMusicVolume(0.456), 0.46);
  assert.equal(computeChordMasterGain(0), 0);
  assert.ok(Math.abs(computeChordMasterGain(DEFAULT_MUSIC_VOLUME) - DEFAULT_MASTER_GAIN) < 1e-6);
  assert.ok(computeChordMasterGain(1) > DEFAULT_MASTER_GAIN);
  assert.equal(formatVolumePercent(0.85), '85%');
});

test('resolvePlaybackState distinguishes playing, standby, and muted states', () => {
  assert.equal(resolvePlaybackState({enabled: true, contextRunning: true}), 'playing');
  assert.equal(resolvePlaybackState({enabled: true, contextRunning: false}), 'standby');
  assert.equal(resolvePlaybackState({enabled: false, contextRunning: true}), 'muted');
  assert.equal(resolvePlaybackState({enabled: false, contextRunning: false}), 'muted');
});

test('nextChordIndex cycles smoothly across progression', () => {
  assert.equal(nextChordIndex(0), 1);
  assert.equal(nextChordIndex(3), 0);
});

test('getSoundButtonMeta updates accessible attributes when toggling on/off', () => {
  const onMeta = getSoundButtonMeta(true);
  assert.equal(onMeta.label, 'MUSIC ON');
  assert.equal(onMeta.ariaPressed, 'true');
  assert.match(onMeta.ariaLabel, /Turn off/i);

  const offMeta = getSoundButtonMeta(false);
  assert.equal(offMeta.label, 'MUSIC OFF');
  assert.equal(offMeta.ariaPressed, 'false');
  assert.match(offMeta.ariaLabel, /Turn on/i);
});
