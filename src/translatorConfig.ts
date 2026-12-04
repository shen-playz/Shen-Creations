export interface TranslationLanguage {
  code: string;
  shortCode: string;
  name: string;
  nativeName: string;
  rtl?: boolean;
}

export const TRANSLATION_LANGUAGES: readonly TranslationLanguage[] = [
  {code: 'en', shortCode: 'EN', name: 'English', nativeName: 'English'},
  {code: 'si', shortCode: 'SI', name: 'Sinhala', nativeName: 'සිංහල'},
  {code: 'ta', shortCode: 'TA', name: 'Tamil', nativeName: 'தமிழ்'},
  {code: 'es', shortCode: 'ES', name: 'Spanish', nativeName: 'Español'},
  {code: 'fr', shortCode: 'FR', name: 'French', nativeName: 'Français'},
  {code: 'de', shortCode: 'DE', name: 'German', nativeName: 'Deutsch'},
  {code: 'it', shortCode: 'IT', name: 'Italian', nativeName: 'Italiano'},
  {code: 'pt', shortCode: 'PT', name: 'Portuguese', nativeName: 'Português'},
  {code: 'ja', shortCode: 'JA', name: 'Japanese', nativeName: '日本語'},
  {code: 'ko', shortCode: 'KO', name: 'Korean', nativeName: '한국어'},
  {code: 'zh', shortCode: 'ZH', name: 'Chinese', nativeName: '中文'},
  {code: 'hi', shortCode: 'HI', name: 'Hindi', nativeName: 'हिन्दी'},
  {code: 'ar', shortCode: 'AR', name: 'Arabic', nativeName: 'العربية', rtl: true},
  {code: 'ru', shortCode: 'RU', name: 'Russian', nativeName: 'Русский'},
] as const;

const LANGUAGE_MAP = new Map<string, TranslationLanguage>(
  TRANSLATION_LANGUAGES.map(lang => [lang.code, lang]),
);

export function getLanguageMeta(code: unknown): TranslationLanguage | null {
  if (typeof code !== 'string') return null;
  const normalized = code.trim().toLowerCase();
  return LANGUAGE_MAP.get(normalized) ?? null;
}

export function isValidLanguageCode(code: unknown): code is string {
  return getLanguageMeta(code) !== null;
}

export interface TranslationEntry {
  key: string;
  text: string;
}

const VALID_KEY_RE = /^[a-zA-Z0-9_.:-]{1,80}$/;

export function sanitizeTranslationMapInput(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 64) return null;

  const clean: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (!VALID_KEY_RE.test(key)) return null;
    if (typeof value !== 'string') return null;
    if (value.length > 2000) return null;
    clean[key] = value;
  }
  return clean;
}

export function buildWsUrlForPath(
  locationLike: {protocol: string; host: string},
  wsPath: string,
  params?: Record<string, string>,
): string {
  const wsProto = locationLike.protocol === 'https:' ? 'wss:' : 'ws:';
  const normalizedPath = wsPath.startsWith('/') ? wsPath : `/${wsPath}`;
  const query = params ? new URLSearchParams(params).toString() : '';
  return `${wsProto}//${locationLike.host}${normalizedPath}${query ? `?${query}` : ''}`;
}

export function resampleToTargetRate(
  samples: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (samples.length === 0 || !Number.isFinite(inputRate) || inputRate <= 0 || targetRate <= 0) {
    return new Float32Array(0);
  }
  if (Math.abs(inputRate - targetRate) < 1) {
    return samples;
  }
  const ratio = inputRate / targetRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    if (end <= start) {
      const idx = Math.min(samples.length - 1, start);
      out[i] = samples[idx];
    } else {
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += samples[j];
      }
      out[i] = sum / (end - start);
    }
  }
  return out;
}

export function float32ToInt16PcmBytes(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const val = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    view.setInt16(i * 2, val, true);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function float32ToPcm16Base64(samples: Float32Array): string {
  return bytesToBase64(float32ToInt16PcmBytes(samples));
}

export function pcm16LeBase64ToFloat32(base64: string): Float32Array {
  if (!base64) return new Float32Array(0);
  const bytes = base64ToBytes(base64);
  const sampleCount = Math.floor(bytes.length / 2);
  const floats = new Float32Array(sampleCount);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768;
  }
  return floats;
}
