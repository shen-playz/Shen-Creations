import React, {useEffect, useRef, useState} from 'react';
import {Globe, Mic, RotateCcw, Square, X} from 'lucide-react';
import {
  startLiveVoiceTranslation,
  type LiveTranslateSessionController,
  type LiveTranslateState,
} from './liveTranslateClient.ts';
import {TRANSLATION_LANGUAGES, getLanguageMeta} from './translatorConfig.ts';

interface ShowreelTranslatorModalProps {
  open: boolean;
  activeLanguageCode: string;
  onClose: () => void;
  getSourceTexts: () => Record<string, string>;
  onApplyTranslations: (translations: Record<string, string>, langCode: string) => void;
  onResetOriginal: () => void;
}

export default function ShowreelTranslatorModal({
  open,
  activeLanguageCode,
  onClose,
  getSourceTexts,
  onApplyTranslations,
  onResetOriginal,
}: ShowreelTranslatorModalProps) {
  const [selectedLang, setSelectedLang] = useState<string>(activeLanguageCode || 'si');
  const [translatingPage, setTranslatingPage] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [liveState, setLiveState] = useState<LiveTranslateState>('idle');
  const [inputTranscript, setInputTranscript] = useState('');
  const [outputTranscript, setOutputTranscript] = useState('');
  const liveSessionRef = useRef<LiveTranslateSessionController | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      const controller = liveSessionRef.current;
      liveSessionRef.current = null;
      if (controller) void controller.stop();
    };
  }, []);

  if (!open) return null;

  const activeMeta = activeLanguageCode ? getLanguageMeta(activeLanguageCode) : null;

  const handleTranslatePage = async () => {
    if (translatingPage) return;
    const meta = getLanguageMeta(selectedLang);
    if (!meta) return;
    setErrorMessage('');
    setTranslatingPage(true);
    try {
      const texts = getSourceTexts();
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({targetLanguageCode: meta.code, texts}),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        translations?: Record<string, string>;
      };
      if (!res.ok || !payload.translations) {
        throw new Error(payload.error || `Translation failed (HTTP ${res.status}).`);
      }
      document.documentElement.lang = meta.code;
      document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';
      onApplyTranslations(payload.translations, meta.code);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to translate page.');
    } finally {
      setTranslatingPage(false);
    }
  };

  const handleReset = () => {
    setErrorMessage('');
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    onResetOriginal();
  };

  const handleToggleVoice = async () => {
    if (liveSessionRef.current) {
      const active = liveSessionRef.current;
      liveSessionRef.current = null;
      await active.stop();
      return;
    }

    setErrorMessage('');
    setInputTranscript('');
    setOutputTranscript('');

    liveSessionRef.current = await startLiveVoiceTranslation({
      targetLanguageCode: selectedLang,
      onStateChange: (next, detail) => {
        if (next === 'idle' || next === 'error') {
          liveSessionRef.current = null;
        }
        setLiveState(next);
        if (next === 'error' && detail) {
          setErrorMessage(detail);
        }
      },
      onInputTranscript: chunk => {
        setInputTranscript(prev =>
          prev ? `${prev}${prev.endsWith(' ') || chunk.startsWith(' ') ? '' : ' '}${chunk}` : chunk,
        );
      },
      onOutputTranscript: chunk => {
        setOutputTranscript(prev =>
          prev ? `${prev}${prev.endsWith(' ') || chunk.startsWith(' ') ? '' : ' '}${chunk}` : chunk,
        );
      },
      onError: message => {
        setErrorMessage(message);
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={ev => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="showreel-translator-title"
        className="w-full max-w-md rounded-2xl border border-[rgba(244,241,234,0.16)] bg-[#0e0e11] p-5 sm:p-6 text-[#f4f1ea] shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.12em] text-[#8d8b86]">
              Language &amp; Live Voice
            </p>
            <h2
              id="showreel-translator-title"
              className="mt-1 text-xl font-medium tracking-tight text-[#f4f1ea]"
            >
              Website Translator
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close translator"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[rgba(244,241,234,0.2)] text-[#f4f1ea] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="showreel-translator-lang"
            className="block font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.08em] text-[#8d8b86]"
          >
            Target Language
          </label>
          <select
            id="showreel-translator-lang"
            value={selectedLang}
            onChange={ev => setSelectedLang(ev.target.value)}
            className="w-full h-10 rounded-lg border border-[rgba(244,241,234,0.2)] bg-[#141418] px-3 text-sm text-[#f4f1ea] focus:outline-none focus:border-[#f4f1ea]"
          >
            {TRANSLATION_LANGUAGES.map(lang => (
              <option key={lang.code} value={lang.code}>
                {lang.nativeName} ({lang.name})
              </option>
            ))}
          </select>
        </div>

        <div className="rounded-xl border border-[rgba(244,241,234,0.12)] bg-[#121216] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.08em] text-[#8d8b86]">
              Website Text
            </span>
            <span className="font-['IBM_Plex_Mono',monospace] text-[10px] uppercase tracking-[0.08em] text-[#f4f1ea]">
              {activeMeta ? `${activeMeta.shortCode} Active` : 'Original'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={translatingPage}
              onClick={handleTranslatePage}
              className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 h-9 px-4 rounded-full bg-[#f4f1ea] text-[#0a0a0b] text-xs font-medium tracking-[0.04em] hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              {translatingPage ? 'Translating…' : 'Translate Page'}
            </button>
            {activeMeta && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full border border-[rgba(244,241,234,0.28)] text-xs font-medium text-[#f4f1ea] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Original
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[rgba(244,241,234,0.12)] bg-[#121216] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-[0.08em] text-[#8d8b86]">
              Live Voice Translator
            </span>
            <span className="font-['IBM_Plex_Mono',monospace] text-[10px] uppercase tracking-[0.08em] text-[#f4f1ea]">
              {liveState === 'listening'
                ? 'Live'
                : liveState === 'connecting'
                  ? 'Connecting…'
                  : liveState === 'error'
                    ? 'Error'
                    : 'Ready'}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#8d8b86]">
            Stream microphone speech for real-time voice &amp; caption translation.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={liveState === 'connecting'}
              onClick={handleToggleVoice}
              className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 h-9 px-4 rounded-full border text-xs font-medium tracking-[0.04em] transition-colors ${
                liveState === 'listening'
                  ? 'border-red-400/70 bg-red-500/20 text-red-100 hover:bg-red-500/30'
                  : 'border-[rgba(244,241,234,0.45)] text-[#f4f1ea] hover:bg-[#f4f1ea] hover:text-[#0a0a0b]'
              } disabled:opacity-50`}
            >
              {liveState === 'listening' ? (
                <>
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  Stop Voice Translation
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  {liveState === 'connecting' ? 'Connecting…' : 'Start Voice Translation'}
                </>
              )}
            </button>
          </div>

          {(liveState === 'listening' || inputTranscript || outputTranscript) && (
            <div
              aria-live="polite"
              className="rounded-lg border border-[rgba(244,241,234,0.1)] bg-[#0b0b0d] p-3 space-y-2.5 text-xs"
            >
              <div>
                <span className="block font-['IBM_Plex_Mono',monospace] text-[9.5px] uppercase tracking-[0.08em] text-[#8d8b86]">
                  Input
                </span>
                <p className="mt-0.5 text-[#f4f1ea]/90">
                  {inputTranscript || 'Listening for speech…'}
                </p>
              </div>
              <div>
                <span className="block font-['IBM_Plex_Mono',monospace] text-[9.5px] uppercase tracking-[0.08em] text-[#8d8b86]">
                  Translated Audio Transcript
                </span>
                <p className="mt-0.5 text-[#f4f1ea] font-medium">
                  {outputTranscript || 'Waiting for translated output…'}
                </p>
              </div>
            </div>
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-lg border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed"
          >
            {errorMessage}
          </div>
        )}
      </div>
    </div>
  );
}
