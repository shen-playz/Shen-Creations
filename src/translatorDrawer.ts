import {
  startLiveVoiceTranslation,
  type LiveTranslateSessionController,
  type LiveTranslateState,
} from './liveTranslateClient.ts';
import {TRANSLATION_LANGUAGES, getLanguageMeta} from './translatorConfig.ts';

export interface TranslatorDrawerAdapter {
  getCurrentTexts: () => Record<string, string>;
  applyTranslatedTexts: (translations: Record<string, string>, langCode: string) => void;
  restoreOriginalTexts: () => void;
  onLanguageBadgeChange?: (shortCode: string, isTranslated: boolean) => void;
  onBeforeLiveAudio?: () => void;
  onOpenChange?: (isOpen: boolean) => void;
}

export interface MountedTranslatorDrawer {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
  reapplyIfActive: () => Promise<void>;
}

export function mountTranslatorDrawer(adapter: TranslatorDrawerAdapter): MountedTranslatorDrawer {
  const backdrop = document.createElement('div');
  backdrop.id = 'translator-backdrop';
  backdrop.className = 'tr-backdrop';
  backdrop.hidden = true;

  const langOptionsHtml = TRANSLATION_LANGUAGES.map(
    lang => `<option value="${lang.code}">${lang.nativeName} (${lang.name})</option>`,
  ).join('');

  backdrop.innerHTML = `
    <div class="tr-panel" role="dialog" aria-modal="true" aria-labelledby="tr-dialog-title">
      <div class="tr-head">
        <div>
          <p class="tr-eyebrow">Language &amp; Live Voice</p>
          <h2 id="tr-dialog-title" class="tr-title">Website Translator</h2>
        </div>
        <button type="button" id="tr-close-btn" class="tr-icon-btn" aria-label="Close translator">×</button>
      </div>

      <div class="tr-field">
        <label for="tr-lang-select" class="tr-label">Target Language</label>
        <select id="tr-lang-select" class="tr-select">
          ${langOptionsHtml}
        </select>
      </div>

      <div class="tr-section">
        <div class="tr-section-head">
          <span class="tr-section-title">Website Text</span>
          <span id="tr-page-status" class="tr-status-pill">Original</span>
        </div>
        <div class="tr-row">
          <button type="button" id="tr-translate-btn" class="tr-btn tr-btn-primary">Translate Page</button>
          <button type="button" id="tr-reset-btn" class="tr-btn tr-btn-ghost" hidden>Original</button>
        </div>
      </div>

      <div class="tr-section">
        <div class="tr-section-head">
          <span class="tr-section-title">Live Voice Translator</span>
          <span id="tr-live-status" class="tr-status-pill">Ready</span>
        </div>
        <p class="tr-hint">Stream microphone speech for real-time voice &amp; caption translation.</p>
        <div class="tr-row">
          <button type="button" id="tr-live-btn" class="tr-btn tr-btn-secondary">Start Voice Translation</button>
          <button type="button" id="tr-clear-transcripts" class="tr-btn tr-btn-ghost" hidden>Clear</button>
        </div>
        <div id="tr-transcripts" class="tr-transcripts" aria-live="polite" hidden>
          <div class="tr-t-block">
            <span class="tr-t-label">Input</span>
            <p id="tr-input-transcript" class="tr-t-text"></p>
          </div>
          <div class="tr-t-block">
            <span class="tr-t-label">Translated Audio Transcript</span>
            <p id="tr-output-transcript" class="tr-t-text tr-t-text-accent"></p>
          </div>
        </div>
      </div>

      <div id="tr-error" class="tr-error" role="alert" hidden></div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const closeBtn = backdrop.querySelector('#tr-close-btn') as HTMLButtonElement;
  const langSelect = backdrop.querySelector('#tr-lang-select') as HTMLSelectElement;
  const pageStatus = backdrop.querySelector('#tr-page-status') as HTMLSpanElement;
  const translateBtn = backdrop.querySelector('#tr-translate-btn') as HTMLButtonElement;
  const resetBtn = backdrop.querySelector('#tr-reset-btn') as HTMLButtonElement;
  const liveStatus = backdrop.querySelector('#tr-live-status') as HTMLSpanElement;
  const liveBtn = backdrop.querySelector('#tr-live-btn') as HTMLButtonElement;
  const clearBtn = backdrop.querySelector('#tr-clear-transcripts') as HTMLButtonElement;
  const transcriptsBox = backdrop.querySelector('#tr-transcripts') as HTMLDivElement;
  const inputTranscriptEl = backdrop.querySelector('#tr-input-transcript') as HTMLParagraphElement;
  const outputTranscriptEl = backdrop.querySelector('#tr-output-transcript') as HTMLParagraphElement;
  const errorBox = backdrop.querySelector('#tr-error') as HTMLDivElement;

  langSelect.value = 'si';

  let activePageLang = '';
  let isTranslatingPage = false;
  let liveController: LiveTranslateSessionController | null = null;
  let liveState: LiveTranslateState = 'idle';
  let inputText = '';
  let outputText = '';
  let previousFocused: HTMLElement | null = null;

  const setError = (msg: string) => {
    if (!msg) {
      errorBox.hidden = true;
      errorBox.textContent = '';
    } else {
      errorBox.hidden = false;
      errorBox.textContent = msg;
    }
  };

  const syncTranscriptsUi = () => {
    const hasAny = Boolean(inputText.trim() || outputText.trim());
    transcriptsBox.hidden = !hasAny && liveState !== 'listening';
    clearBtn.hidden = !hasAny;
    inputTranscriptEl.textContent = inputText.trim() || 'Listening for speech…';
    outputTranscriptEl.textContent = outputText.trim() || 'Waiting for translated output…';
  };

  const syncLiveUi = (state: LiveTranslateState, detail?: string) => {
    liveState = state;
    if (state === 'connecting') {
      liveStatus.textContent = 'Connecting…';
      liveStatus.dataset.active = 'true';
      liveBtn.textContent = 'Connecting…';
      liveBtn.disabled = true;
    } else if (state === 'listening') {
      liveStatus.textContent = 'Live';
      liveStatus.dataset.active = 'true';
      liveBtn.textContent = 'Stop Voice Translation';
      liveBtn.disabled = false;
    } else if (state === 'error') {
      liveStatus.textContent = 'Error';
      delete liveStatus.dataset.active;
      liveBtn.textContent = 'Start Voice Translation';
      liveBtn.disabled = false;
      if (detail) setError(detail);
    } else {
      liveStatus.textContent = 'Ready';
      delete liveStatus.dataset.active;
      liveBtn.textContent = 'Start Voice Translation';
      liveBtn.disabled = false;
    }
    syncTranscriptsUi();
  };

  const runPageTranslation = async (targetCode: string) => {
    if (isTranslatingPage) return;
    const meta = getLanguageMeta(targetCode);
    if (!meta) return;

    setError('');
    isTranslatingPage = true;
    translateBtn.disabled = true;
    translateBtn.textContent = `Translating to ${meta.shortCode}…`;
    pageStatus.textContent = 'Translating…';

    try {
      const texts = adapter.getCurrentTexts();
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

      activePageLang = meta.code;
      document.documentElement.lang = meta.code;
      document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';
      adapter.applyTranslatedTexts(payload.translations, meta.code);
      pageStatus.textContent = `${meta.shortCode} Active`;
      pageStatus.dataset.active = 'true';
      resetBtn.hidden = false;
      adapter.onLanguageBadgeChange?.(meta.shortCode, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to translate page copy.';
      setError(msg);
      pageStatus.textContent = activePageLang
        ? `${getLanguageMeta(activePageLang)?.shortCode || activePageLang.toUpperCase()} Active`
        : 'Original';
    } finally {
      isTranslatingPage = false;
      translateBtn.disabled = false;
      translateBtn.textContent = 'Translate Page';
    }
  };

  const resetToOriginal = () => {
    setError('');
    activePageLang = '';
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    adapter.restoreOriginalTexts();
    pageStatus.textContent = 'Original';
    delete pageStatus.dataset.active;
    resetBtn.hidden = true;
    adapter.onLanguageBadgeChange?.('EN', false);
  };

  translateBtn.addEventListener('click', () => {
    void runPageTranslation(langSelect.value);
  });

  resetBtn.addEventListener('click', () => {
    resetToOriginal();
  });

  clearBtn.addEventListener('click', () => {
    inputText = '';
    outputText = '';
    syncTranscriptsUi();
  });

  liveBtn.addEventListener('click', async () => {
    if (liveController) {
      const current = liveController;
      liveController = null;
      await current.stop();
      return;
    }

    setError('');
    inputText = '';
    outputText = '';
    adapter.onBeforeLiveAudio?.();
    const targetLang = langSelect.value;

    liveController = await startLiveVoiceTranslation({
      targetLanguageCode: targetLang,
      onStateChange: (nextState, detail) => {
        if (nextState === 'idle' || nextState === 'error') {
          liveController = null;
        }
        syncLiveUi(nextState, detail);
      },
      onInputTranscript: chunk => {
        inputText += (inputText && !inputText.endsWith(' ') && !chunk.startsWith(' ') ? ' ' : '') + chunk;
        syncTranscriptsUi();
      },
      onOutputTranscript: chunk => {
        outputText +=
          (outputText && !outputText.endsWith(' ') && !chunk.startsWith(' ') ? ' ' : '') + chunk;
        syncTranscriptsUi();
      },
      onError: message => {
        setError(message);
      },
    });
  });

  const open = () => {
    if (!backdrop.hidden) return;
    previousFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    backdrop.hidden = false;
    adapter.onOpenChange?.(true);
    closeBtn.focus();
  };

  const close = () => {
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    adapter.onOpenChange?.(false);
    previousFocused?.focus?.();
  };

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !backdrop.hidden) {
      e.preventDefault();
      close();
    }
  });

  return {
    open,
    close,
    toggle: () => {
      if (backdrop.hidden) open();
      else close();
    },
    isOpen: () => !backdrop.hidden,
    reapplyIfActive: async () => {
      if (activePageLang) {
        await runPageTranslation(activePageLang);
      }
    },
  };
}
