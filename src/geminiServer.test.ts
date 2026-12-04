import test from 'node:test';
import assert from 'node:assert/strict';
import {Modality} from '@google/genai';
import {
  LIVE_TRANSLATE_MODEL,
  TEXT_TRANSLATE_MODEL,
  buildLiveTranslateConfig,
  formatGeminiError,
  translateTextMapWithGemini,
} from './geminiServer.ts';

test('Live Translate config follows Gemini 3.5 Live Translate Preview requirements', () => {
  assert.equal(LIVE_TRANSLATE_MODEL, 'gemini-3.5-live-translate-preview');
  assert.equal(TEXT_TRANSLATE_MODEL, 'gemini-4-hydrogen');

  const config = buildLiveTranslateConfig('si');
  assert.deepEqual(config.responseModalities, [Modality.AUDIO]);
  assert.deepEqual(config.inputAudioTranscription, {});
  assert.deepEqual(config.outputAudioTranscription, {});
  assert.deepEqual(config.translationConfig, {
    targetLanguageCode: 'si',
    echoTargetLanguage: false,
  });
  assert.equal('systemInstruction' in config, false);
  assert.equal('tools' in config, false);
});

test('formatGeminiError maps API key, quota, and 404 conditions clearly', () => {
  assert.equal(formatGeminiError(new Error('GEMINI_API_KEY is not configured.')).status, 503);
  assert.equal(formatGeminiError(new Error('API_KEY_INVALID')).status, 400);
  assert.equal(formatGeminiError(new Error('PERMISSION_DENIED')).status, 403);
  assert.equal(formatGeminiError(new Error('RESOURCE_EXHAUSTED')).status, 429);
  assert.equal(formatGeminiError(new Error('NOT_FOUND')).status, 404);
  const parsedJsonErr = formatGeminiError(
    new Error('{"error":{"code":503,"message":"Model temporarily busy","status":"UNAVAILABLE"}}'),
  );
  assert.equal(parsedJsonErr.status, 503);
  assert.equal(parsedJsonErr.message, 'Model temporarily busy');
});

test('translateTextMapWithGemini retries transient 503 spikes and caches result', async () => {
  let calls = 0;
  const mockAi = {
    models: {
      generateContent: async () => {
        calls++;
        if (calls === 1) {
          throw new Error('{"error":{"code":503,"message":"UNAVAILABLE","status":"UNAVAILABLE"}}');
        }
        return {
          text: JSON.stringify({
            translations: [
              {key: 'l1', text: 'නිර්මාණශීලී'},
              {key: 'talk', text: 'කතා කරමු'},
            ],
          }),
        };
      },
    },
  } as unknown as Parameters<typeof translateTextMapWithGemini>[2];

  const input = {l1: 'CRAFT IN', talk: "LET'S TALK", empty: '   '};
  const first = await translateTextMapWithGemini('si', input, mockAi);
  const second = await translateTextMapWithGemini('si', input, mockAi);

  assert.equal(calls, 2);
  assert.deepEqual(first, {l1: 'නිර්මාණශීලී', talk: 'කතා කරමු', empty: '   '});
  assert.deepEqual(second, first);
});
