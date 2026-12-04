import {
  DEFAULT_BACKGROUND_MUSIC,
  DEFAULT_BRAND_LOGO,
  DEFAULT_CONTACT,
  DEFAULT_FIELDS,
  DEFAULT_HERO_FONT,
  DEFAULT_LINKS,
  DEFAULT_REELS,
  DEFAULT_WORKS,
  isReelFilled,
  normalizeHeroFont,
  normalizeMusicVolume,
  type PortfolioData,
  REEL_SLOT_COUNT,
} from './portfolioConfig.ts';

export interface StoredMediaEntry {
  blob: Blob;
  fileName: string;
  mimeType: string;
}

export interface AdminVaultRecord {
  portfolio: PortfolioData;
  logoMedia: StoredMediaEntry | null;
  musicMedia?: StoredMediaEntry | null;
  workMedia: Record<number, StoredMediaEntry>;
  reelMedia?: Record<number, StoredMediaEntry>;
  savedAt: string;
}

export interface VaultRestorePlan {
  restoreLogo: boolean;
  restoreMusic: boolean;
  restoreWorkSlots: number[];
  restoreReelSlots: number[];
  restoreText: boolean;
}

function shallowEqualRecord(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown>,
): boolean {
  if (!a) return false;
  for (const key of Object.keys(b)) {
    if ((a[key] ?? '') !== (b[key] ?? '')) return false;
  }
  return true;
}

export function isServerPortfolioTextDefault(portfolio: PortfolioData): boolean {
  if (!shallowEqualRecord(portfolio.fields as unknown as Record<string, unknown>, DEFAULT_FIELDS as unknown as Record<string, unknown>)) {
    return false;
  }
  if (!shallowEqualRecord(portfolio.links as unknown as Record<string, unknown>, DEFAULT_LINKS as unknown as Record<string, unknown>)) {
    return false;
  }
  if (!shallowEqualRecord(portfolio.contact as unknown as Record<string, unknown>, DEFAULT_CONTACT as unknown as Record<string, unknown>)) {
    return false;
  }
  for (let i = 0; i < DEFAULT_WORKS.length; i++) {
    if ((portfolio.works[i]?.title ?? '') !== DEFAULT_WORKS[i].title) {
      return false;
    }
  }
  if (Array.isArray(portfolio.reels)) {
    for (const r of portfolio.reels) {
      if ((r.title || '').trim() || (r.caption || '').trim() || (r.youtubeUrl || '').trim()) {
        return false;
      }
    }
  }
  const srvVolume = normalizeMusicVolume(portfolio.backgroundMusic?.volume, DEFAULT_BACKGROUND_MUSIC.volume);
  if (srvVolume !== DEFAULT_BACKGROUND_MUSIC.volume) {
    return false;
  }
  if (normalizeHeroFont(portfolio.heroFont) !== DEFAULT_HERO_FONT) {
    return false;
  }
  return true;
}

export function isPortfolioAtFactoryDefaults(portfolio: PortfolioData | null | undefined): boolean {
  if (!portfolio) return true;
  if (portfolio.brandLogo?.custom) return false;
  if (portfolio.backgroundMusic?.custom) return false;
  if (Array.isArray(portfolio.works) && portfolio.works.some(w => Boolean(w?.custom))) {
    return false;
  }
  if (Array.isArray(portfolio.reels) && portfolio.reels.some(r => isReelFilled(r))) {
    return false;
  }
  return isServerPortfolioTextDefault(portfolio);
}

const blobObjectUrlMemo = new WeakMap<Blob, string>();

function defaultBlobObjectUrl(blob: Blob): string {
  const existing = blobObjectUrlMemo.get(blob);
  if (existing) return existing;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    blobObjectUrlMemo.set(blob, url);
    return url;
  }
  return '';
}

function nonBlobSrc(src: unknown): string {
  if (typeof src !== 'string') return '';
  const trimmed = src.trim();
  return trimmed.startsWith('blob:') ? '' : trimmed;
}

export function hydratePortfolioFromVault(
  vault: AdminVaultRecord | null | undefined,
  createObjectUrl: (blob: Blob) => string = defaultBlobObjectUrl,
): PortfolioData | null {
  if (!vault || !vault.portfolio) return null;
  const base = vault.portfolio;

  const logoSrc =
    base.brandLogo?.custom && vault.logoMedia?.blob
      ? createObjectUrl(vault.logoMedia.blob)
      : nonBlobSrc(base.brandLogo?.src);
  const hasCustomLogo = Boolean(base.brandLogo?.custom && logoSrc);

  const musicVol = normalizeMusicVolume(
    base.backgroundMusic?.volume,
    DEFAULT_BACKGROUND_MUSIC.volume,
  );
  const musicSrc =
    base.backgroundMusic?.custom && vault.musicMedia?.blob
      ? createObjectUrl(vault.musicMedia.blob)
      : nonBlobSrc(base.backgroundMusic?.src);
  const hasCustomMusic = Boolean(base.backgroundMusic?.custom && musicSrc);

  const hydratedWorks = DEFAULT_WORKS.map((defWork, idx) => {
    const w = base.works?.[idx] || defWork;
    const stored = vault.workMedia?.[idx];
    if (w.custom && stored?.blob) {
      const mime = (stored.mimeType || stored.blob.type || '').toLowerCase();
      return {
        ...w,
        slot: idx,
        kind: mime.startsWith('image/') ? ('image' as const) : w.kind,
        src: createObjectUrl(stored.blob),
        fileName: w.fileName || stored.fileName,
        custom: true,
      };
    }
    const cleanSrc = nonBlobSrc(w.src);
    if (w.custom && cleanSrc) {
      return {...w, slot: idx, src: cleanSrc, custom: true};
    }
    return {
      ...defWork,
      slot: idx,
      title: (w.title || '').trim() || defWork.title,
    };
  });

  const hydratedReels = DEFAULT_REELS.map((defReel, idx) => {
    const r = base.reels?.[idx] || defReel;
    const stored = vault.reelMedia?.[idx];
    const thumbSrc = stored?.blob
      ? createObjectUrl(stored.blob)
      : nonBlobSrc(r.thumbnailSrc);
    return {
      ...defReel,
      ...r,
      slot: idx,
      thumbnailSrc: thumbSrc,
      thumbnailFileName: r.thumbnailFileName || stored?.fileName || '',
    };
  });

  const hydrated: PortfolioData = {
    ...base,
    heroFont: normalizeHeroFont(base.heroFont),
    brandLogo: hasCustomLogo
      ? {
          src: logoSrc,
          fileName: base.brandLogo?.fileName || vault.logoMedia?.fileName || 'brand-logo',
          custom: true,
        }
      : {...DEFAULT_BRAND_LOGO},
    backgroundMusic: hasCustomMusic
      ? {
          src: musicSrc,
          fileName: base.backgroundMusic?.fileName || vault.musicMedia?.fileName || 'background-music',
          custom: true,
          volume: musicVol,
        }
      : {
          ...DEFAULT_BACKGROUND_MUSIC,
          volume: musicVol,
        },
    works: hydratedWorks,
    reels: hydratedReels,
  };

  return isPortfolioAtFactoryDefaults(hydrated) ? null : hydrated;
}

export function planVaultRestore(
  server: PortfolioData,
  vault: AdminVaultRecord | null,
): VaultRestorePlan {
  if (!vault || !vault.portfolio) {
    return {restoreLogo: false, restoreMusic: false, restoreWorkSlots: [], restoreReelSlots: [], restoreText: false};
  }

  const restoreLogo = Boolean(
    !server.brandLogo?.custom &&
      vault.portfolio.brandLogo?.custom &&
      vault.logoMedia?.blob,
  );

  const restoreMusic = Boolean(
    !server.backgroundMusic?.custom &&
      vault.portfolio.backgroundMusic?.custom &&
      vault.musicMedia?.blob,
  );

  const restoreWorkSlots: number[] = [];
  for (let slot = 0; slot < DEFAULT_WORKS.length; slot++) {
    const srvWork = server.works[slot];
    const vaultWork = vault.portfolio.works?.[slot];
    if (srvWork && !srvWork.custom && vaultWork?.custom && vault.workMedia?.[slot]?.blob) {
      restoreWorkSlots.push(slot);
    }
  }

  const restoreReelSlots: number[] = [];
  for (let slot = 0; slot < REEL_SLOT_COUNT; slot++) {
    const srvReel = server.reels?.[slot];
    const vaultReel = vault.portfolio.reels?.[slot];
    if (
      (!srvReel || !srvReel.thumbnailSrc) &&
      vaultReel?.thumbnailSrc &&
      vault.reelMedia?.[slot]?.blob
    ) {
      restoreReelSlots.push(slot);
    }
  }

  const restoreText =
    isServerPortfolioTextDefault(server) &&
    !isServerPortfolioTextDefault(vault.portfolio);

  return {
    restoreLogo,
    restoreMusic,
    restoreWorkSlots,
    restoreReelSlots,
    restoreText,
  };
}

