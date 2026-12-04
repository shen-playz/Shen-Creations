export type AudioPlaybackState = 'playing' | 'standby' | 'muted';

export interface AmbientAudioConfig {
  enabled: boolean;
  contextRunning: boolean;
}

export const DEFAULT_MASTER_GAIN = 0.055;
export const DEFAULT_MUSIC_VOLUME = 0.7;
export const STORAGE_MUTE_KEY = 'vante_music_muted';

export function clampMusicVolume(volume: unknown, fallback = DEFAULT_MUSIC_VOLUME): number {
  const num = typeof volume === 'number' ? volume : Number(volume);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.max(0, Math.min(1, num)) * 100) / 100;
}

export function computeChordMasterGain(volume: unknown): number {
  const v = clampMusicVolume(volume, DEFAULT_MUSIC_VOLUME);
  return (v / DEFAULT_MUSIC_VOLUME) * DEFAULT_MASTER_GAIN;
}

export function formatVolumePercent(volume: unknown): string {
  return `${Math.round(clampMusicVolume(volume, DEFAULT_MUSIC_VOLUME) * 100)}%`;
}

export const CALM_CHORD_PROGRESSION: ReadonlyArray<ReadonlyArray<number>> = [
  // Cmaj9 (C3, G3, B3, D4)
  [130.81, 196.0, 246.94, 293.66],
  // Am9 (A2, E3, B3, C4)
  [110.0, 164.81, 246.94, 261.63],
  // Fmaj9 (F3, A3, C4, E4)
  [174.61, 220.0, 261.63, 329.63],
  // G6 (G3, B3, D4, E4)
  [196.0, 246.94, 293.66, 329.63],
];

export function resolvePlaybackState(config: AmbientAudioConfig): AudioPlaybackState {
  if (!config.enabled) return 'muted';
  return config.contextRunning ? 'playing' : 'standby';
}

export function nextChordIndex(currentIndex: number, total = CALM_CHORD_PROGRESSION.length): number {
  if (total <= 0) return 0;
  return ((Math.floor(currentIndex) + 1) % total + total) % total;
}

export function getSoundButtonMeta(enabled: boolean): {
  label: string;
  ariaLabel: string;
  ariaPressed: 'true' | 'false';
} {
  if (enabled) {
    return {
      label: 'MUSIC ON',
      ariaLabel: 'Turn off ambient music',
      ariaPressed: 'true',
    };
  }
  return {
    label: 'MUSIC OFF',
    ariaLabel: 'Turn on ambient music',
    ariaPressed: 'false',
  };
}
