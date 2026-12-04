import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRANSLATION_LANGUAGES,
  buildWsUrlForPath,
  float32ToPcm16Base64,
  getLanguageMeta,
  isValidLanguageCode,
  pcm16LeBase64ToFloat32,
  resampleToTargetRate,
  sanitizeTranslationMapInput,
} from './translatorConfig.ts';

test('TRANSLATION_LANGUAGES validates expected languages and rejects invalid codes', () => {
  assert.equal(isValidLanguageCode('si'), true);
  assert.equal(isValidLanguageCode('EN'), true);
  assert.equal(isValidLanguageCode('es'), true);
  assert.equal(isValidLanguageCode(''), false);
  assert.equal(isValidLanguageCode('invalid-lang'), false);
  assert.equal(isValidLanguageCode(null), false);

  const ar = getLanguageMeta('ar');
  assert.ok(ar);
  assert.equal(ar.rtl, true);
  assert.ok(TRANSLATION_LANGUAGES.length >= 10);
});

test('sanitizeTranslationMapInput validates map keys and value bounds', () => {
  assert.deepEqual(
    sanitizeTranslationMapInput({l1: 'CRAFT IN', l2: 'MOTION'}),
    {l1: 'CRAFT IN', l2: 'MOTION'},
  );
  assert.equal(sanitizeTranslationMapInput({}), null);
  assert.equal(sanitizeTranslationMapInput([]), null);
  assert.equal(sanitizeTranslationMapInput({'bad key with spaces': 'hi'}), null);
  assert.equal(sanitizeTranslationMapInput({l1: 123}), null);
  assert.equal(sanitizeTranslationMapInput({l1: 'a'.repeat(2001)}), null);
});

test('buildWsUrlForPath switches protocol cleanly between http/ws and https/wss', () => {
  assert.equal(
    buildWsUrlForPath({protocol: 'https:', host: 'studio.example.com'}, '/ws/live-translate', {lang: 'si'}),
    'wss://studio.example.com/ws/live-translate?lang=si',
  );
  assert.equal(
    buildWsUrlForPath({protocol: 'http:', host: 'localhost:3000'}, 'ws/live-translate', {lang: 'es'}),
    'ws://localhost:3000/ws/live-translate?lang=es',
  );
});

test('PCM16 base64 round-trip preserves 16-bit little-endian waveform precision', () => {
  const input = new Float32Array([-1, -0.5, 0, 0.25, 1]);
  const b64 = float32ToPcm16Base64(input);
  const decoded = pcm16LeBase64ToFloat32(b64);

  assert.equal(decoded.length, input.length);
  assert.ok(Math.abs(decoded[0] - -1) < 1e-4);
  assert.ok(Math.abs(decoded[1] - -0.5) < 1e-4);
  assert.equal(decoded[2], 0);
  assert.ok(Math.abs(decoded[3] - 0.25) < 1e-4);
  assert.ok(Math.abs(decoded[4] - 1) < 1e-3);
});

test('resampleToTargetRate downsamples 48kHz audio into 16kHz cleanly', () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) input[i] = Math.sin((2 * Math.PI * i) / 48);
  const resampled = resampleToTargetRate(input, 48000, 16000);
  assert.equal(resampled.length, 160);
  const identity = resampleToTargetRate(resampled, 16000, 16000);
  assert.equal(identity, resampled);
});
