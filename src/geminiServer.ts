import crypto from 'crypto';
import {
  GoogleGenAI,
  type LiveConnectConfig,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';
import {getLanguageMeta, type TranslationEntry} from './translatorConfig.ts';

export const TEXT_TRANSLATE_MODEL = 'gemini-4-hydrogen';
export const LIVE_TRANSLATE_MODEL = 'gemini-3.5-live-translate-preview';

let cachedAi: GoogleGenAI | null = null;
let cachedApiKey = '';

export function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Select or add a Gemini API key in Settings > Secrets.',
    );
  }
  if (!cachedAi || cachedApiKey !== apiKey) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedAi;
}

export function buildLiveTranslateConfig(targetLanguageCode: string): LiveConnectConfig {
  // gemini-3.5-live-translate-preview is a dedicated interpreter pipeline:
  // never pass systemInstruction, tools, or text/video inputs.
  return {
    responseModalities: [Modality.AUDIO],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    translationConfig: {
      targetLanguageCode,
      echoTargetLanguage: false,
    },
  };
}

const TRANSLATION_CACHE_LIMIT = 80;
const translationCache = new Map<string, Record<string, string>>();

function buildCacheKey(targetLanguageCode: string, entries: TranslationEntry[]): string {
  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify(entries))
    .digest('hex');
  return `${targetLanguageCode}:${hash}`;
}

function extractReadableErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {error?: {message?: unknown}; message?: unknown};
      if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
        return parsed.error.message.trim();
      }
      if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {}
  }
  return trimmed;
}

export function formatGeminiError(err: unknown): {status: number; message: string} {
  const rawMessage = err instanceof Error ? err.message : String(err || 'Gemini request failed.');
  const cleanMessage = extractReadableErrorMessage(rawMessage);
  const statusFromErr =
    typeof (err as {status?: unknown})?.status === 'number'
      ? (err as {status: number}).status
      : undefined;

  if (/GEMINI_API_KEY is not configured/i.test(cleanMessage)) {
    return {status: 503, message: cleanMessage};
  }
  if (/API_KEY_INVALID|API key not valid/i.test(cleanMessage) || statusFromErr === 400) {
    return {
      status: 400,
      message: 'Gemini rejected the request or API key. Check your key in Settings > Secrets.',
    };
  }
  if (/PERMISSION_DENIED/i.test(cleanMessage) || statusFromErr === 403) {
    return {
      status: 403,
      message: 'Gemini API permission denied. Check your API key in Settings > Secrets.',
    };
  }
  if (/RESOURCE_EXHAUSTED/i.test(cleanMessage) || statusFromErr === 429) {
    return {
      status: 429,
      message: 'Gemini API quota exceeded. Please retry shortly or check Settings > Secrets.',
    };
  }
  if (/NOT_FOUND/i.test(cleanMessage) || statusFromErr === 404) {
    return {
      status: 404,
      message: `Requested Gemini model was not found or is unavailable (${cleanMessage}).`,
    };
  }
  if (/UNAVAILABLE|high demand|503/i.test(rawMessage) || statusFromErr === 503) {
    return {
      status: 503,
      message: cleanMessage || 'Translation model is temporarily busy. Please try again shortly.',
    };
  }
  return {
    status: statusFromErr && statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 502,
    message: cleanMessage || 'Translation service error.',
  };
}

function isTransientGeminiError(err: unknown): boolean {
  const status = (err as {status?: unknown})?.status;
  if (status === 503 || status === 429 || status === 500) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /503|UNAVAILABLE|high demand|429|RESOURCE_EXHAUSTED|temporarily/i.test(msg);
}

const sleepMs = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function translateTextMapWithGemini(
  targetLanguageCode: string,
  textMap: Record<string, string>,
  aiClient?: GoogleGenAI,
): Promise<Record<string, string>> {
  const lang = getLanguageMeta(targetLanguageCode);
  if (!lang) {
    throw new Error(`Unsupported target language code: ${targetLanguageCode}`);
  }

  const nonEmptyEntries: TranslationEntry[] = [];
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(textMap)) {
    if (!value.trim()) {
      result[key] = value;
    } else {
      nonEmptyEntries.push({key, text: value});
    }
  }

  if (nonEmptyEntries.length === 0) {
    return result;
  }

  const cacheKey = buildCacheKey(lang.code, nonEmptyEntries);
  const cached = translationCache.get(cacheKey);
  if (cached) {
    return {...result, ...cached};
  }

  const ai = aiClient ?? getGeminiClient();
  let response;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await ai.models.generateContent({
        model: TEXT_TRANSLATE_MODEL,
        contents: [
          `Translate every entry's "text" field accurately and naturally into ${lang.name} (${lang.nativeName}, BCP-47 code "${lang.code}").`,
          'Preserve uppercase/title casing tone cleanly for creative portfolio headings, button labels, and UI actions without adding explanations or extra keys.',
          'Return exact matching keys.',
          JSON.stringify({entries: nonEmptyEntries}),
        ].join('\n\n'),
        config: {
          systemInstruction:
            'You are a concise creative-studio UI translator. Translate only the provided JSON string entries into the requested target language while returning matching keys.',
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              translations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    key: {type: Type.STRING},
                    text: {type: Type.STRING},
                  },
                  required: ['key', 'text'],
                },
              },
            },
            required: ['translations'],
          },
        },
      });
      break;
    } catch (err) {
      if (attempt < maxAttempts && isTransientGeminiError(err)) {
        await sleepMs(400 * 2 ** (attempt - 1));
        continue;
      }
      throw err;
    }
  }

  const rawJson = (response?.text ?? '').trim();
  if (!rawJson) {
    throw new Error('Gemini returned an empty translation payload.');
  }

  const parsed = JSON.parse(rawJson) as {translations?: Array<{key?: unknown; text?: unknown}>};
  const translatedEntries: Record<string, string> = {};
  for (const item of parsed.translations ?? []) {
    if (typeof item?.key === 'string' && typeof item?.text === 'string' && item.key in textMap) {
      translatedEntries[item.key] = item.text;
    }
  }

  for (const entry of nonEmptyEntries) {
    if (!(entry.key in translatedEntries)) {
      translatedEntries[entry.key] = entry.text;
    }
  }

  if (translationCache.size >= TRANSLATION_CACHE_LIMIT) {
    const oldestKey = translationCache.keys().next().value;
    if (oldestKey) translationCache.delete(oldestKey);
  }
  translationCache.set(cacheKey, translatedEntries);

  return {...result, ...translatedEntries};
}
