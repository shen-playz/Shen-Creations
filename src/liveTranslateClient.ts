import {
  buildWsUrlForPath,
  float32ToPcm16Base64,
  pcm16LeBase64ToFloat32,
  resampleToTargetRate,
} from './translatorConfig.ts';

export type LiveTranslateState = 'idle' | 'connecting' | 'listening' | 'error';

export interface LiveTranslateHandlers {
  targetLanguageCode: string;
  onStateChange?: (state: LiveTranslateState, detail?: string) => void;
  onInputTranscript?: (chunk: string) => void;
  onOutputTranscript?: (chunk: string) => void;
  onError?: (message: string) => void;
}

export interface LiveTranslateSessionController {
  stop: () => Promise<void>;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

export async function startLiveVoiceTranslation(
  handlers: LiveTranslateHandlers,
): Promise<LiveTranslateSessionController> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;

  if (!AudioCtx) {
    const msg = 'Web Audio API is not supported in this browser.';
    handlers.onStateChange?.('error', msg);
    handlers.onError?.(msg);
    return {stop: async () => {}};
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    const msg = 'Microphone access is unavailable in this browser context.';
    handlers.onStateChange?.('error', msg);
    handlers.onError?.(msg);
    return {stop: async () => {}};
  }

  handlers.onStateChange?.('connecting', 'Requesting microphone...');

  let stopped = false;
  let stream: MediaStream | null = null;
  let inputCtx: AudioContext | null = null;
  let outputCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let muteGainNode: GainNode | null = null;
  let ws: WebSocket | null = null;
  const activeSources = new Set<AudioBufferSourceNode>();
  let nextStartTime = 0;

  const stopScheduledAudio = () => {
    for (const src of activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {}
    }
    activeSources.clear();
    if (outputCtx) {
      nextStartTime = outputCtx.currentTime;
    } else {
      nextStartTime = 0;
    }
  };

  const cleanup = async () => {
    if (stopped) return;
    stopped = true;
    stopScheduledAudio();

    if (processorNode) {
      processorNode.onaudioprocess = null;
      try {
        processorNode.disconnect();
      } catch {}
      processorNode = null;
    }
    if (muteGainNode) {
      try {
        muteGainNode.disconnect();
      } catch {}
      muteGainNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {}
      sourceNode = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      stream = null;
    }
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, 'Stopped by user');
        }
      } catch {}
      ws = null;
    }
    if (inputCtx) {
      try {
        await inputCtx.close();
      } catch {}
      inputCtx = null;
    }
    if (outputCtx) {
      try {
        await outputCtx.close();
      } catch {}
      outputCtx = null;
    }
  };

  const fail = async (message: string) => {
    const cleanMsg = message || 'Live voice translation failed.';
    handlers.onError?.(cleanMsg);
    handlers.onStateChange?.('error', cleanMsg);
    await cleanup();
  };

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access and retry.'
        : 'Unable to access microphone.';
    await fail(msg);
    return {stop: async () => cleanup()};
  }

  if (stopped) {
    await cleanup();
    return {stop: async () => cleanup()};
  }

  try {
    inputCtx = new AudioCtx({sampleRate: INPUT_SAMPLE_RATE});
    outputCtx = new AudioCtx({sampleRate: OUTPUT_SAMPLE_RATE});
    if (inputCtx.state === 'suspended') await inputCtx.resume();
    if (outputCtx.state === 'suspended') await outputCtx.resume();
    nextStartTime = outputCtx.currentTime;
  } catch {
    await fail('Unable to initialize browser audio contexts.');
    return {stop: async () => cleanup()};
  }

  const wsUrl = buildWsUrlForPath(window.location, '/ws/live-translate', {
    lang: handlers.targetLanguageCode,
  });

  try {
    ws = new WebSocket(wsUrl);
  } catch {
    await fail('Could not open live translation WebSocket connection.');
    return {stop: async () => cleanup()};
  }

  const playPcm24kChunk = (base64Audio: string) => {
    if (!outputCtx || stopped) return;
    const floatSamples = pcm16LeBase64ToFloat32(base64Audio);
    if (floatSamples.length === 0) return;

    const buffer = outputCtx.createBuffer(1, floatSamples.length, OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(floatSamples);

    const source = outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outputCtx.destination);

    nextStartTime = Math.max(outputCtx.currentTime, nextStartTime);
    source.start(nextStartTime);
    nextStartTime += buffer.duration;

    activeSources.add(source);
    source.onended = () => {
      activeSources.delete(source);
    };
  };

  ws.onopen = () => {
    if (stopped || !inputCtx || !stream) return;
    try {
      sourceNode = inputCtx.createMediaStreamSource(stream);
      processorNode = inputCtx.createScriptProcessor(4096, 1, 1);
      muteGainNode = inputCtx.createGain();
      muteGainNode.gain.setValueAtTime(0, inputCtx.currentTime);

      sourceNode.connect(processorNode);
      processorNode.connect(muteGainNode);
      muteGainNode.connect(inputCtx.destination);

      const capturedRate = inputCtx.sampleRate || INPUT_SAMPLE_RATE;
      processorNode.onaudioprocess = ev => {
        if (stopped || !ws || ws.readyState !== WebSocket.OPEN) return;
        const raw = ev.inputBuffer.getChannelData(0);
        const pcm16k = resampleToTargetRate(raw, capturedRate, INPUT_SAMPLE_RATE);
        if (pcm16k.length === 0) return;
        const base64 = float32ToPcm16Base64(pcm16k);
        ws.send(JSON.stringify({audio: base64}));
      };
      handlers.onStateChange?.('listening', 'Connected to Gemini Live');
    } catch {
      void fail('Failed to start microphone audio stream.');
    }
  };

  ws.onmessage = event => {
    if (stopped) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(event.data || '{}')) as Record<string, unknown>;
    } catch {
      return;
    }

    if (typeof msg.error === 'string' && msg.error) {
      void fail(msg.error);
      return;
    }
    if (msg.interrupted) {
      stopScheduledAudio();
    }
    if (typeof msg.audio === 'string' && msg.audio) {
      playPcm24kChunk(msg.audio);
    }
    if (typeof msg.inputTranscript === 'string' && msg.inputTranscript) {
      handlers.onInputTranscript?.(msg.inputTranscript);
    }
    if (typeof msg.outputTranscript === 'string' && msg.outputTranscript) {
      handlers.onOutputTranscript?.(msg.outputTranscript);
    }
  };

  ws.onerror = () => {
    if (!stopped) {
      void fail('Live translation WebSocket connection error.');
    }
  };

  ws.onclose = event => {
    if (stopped) return;
    if (event.code !== 1000 && event.code !== 1001) {
      const reason = event.reason || 'Live translation session closed unexpectedly.';
      void fail(reason);
    } else {
      void cleanup().then(() => {
        handlers.onStateChange?.('idle');
      });
    }
  };

  return {
    stop: async () => {
      await cleanup();
      handlers.onStateChange?.('idle');
    },
  };
}
