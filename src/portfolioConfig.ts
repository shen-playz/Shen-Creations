export interface PortfolioFields {
  l1: string;
  l2: string;
  cap: string;
  logo: string;
  hint: string;
  talk: string;
  menu: string;
  botp: string;
  cat1: string;
  cat2: string;
  cat3: string;
  cat4: string;
  showreel: string;
}

export interface PortfolioLinks {
  talkUrl: string;
  menuUrl: string;
  showreelUrl: string;
}

export interface PortfolioContact {
  email: string;
  phone: string;
  location: string;
  copyright: string;
  social1Label: string;
  social1Url: string;
  social2Label: string;
  social2Url: string;
  social3Label: string;
  social3Url: string;
}

export interface PortfolioBrandLogo {
  src: string;
  fileName: string;
  custom: boolean;
}

export interface PortfolioBackgroundMusic {
  src: string;
  fileName: string;
  custom: boolean;
  volume: number;
}

export interface PortfolioWork {
  slot: number;
  title: string;
  src: string;
  kind: 'video' | 'image';
  custom: boolean;
  fileName: string;
}

export interface PortfolioReel {
  slot: number;
  title: string;
  caption: string;
  thumbnailSrc: string;
  thumbnailFileName: string;
  youtubeUrl: string;
}

export type HeroFontId =
  | 'inter-tight'
  | 'syne'
  | 'plus-jakarta'
  | 'outfit'
  | 'oswald'
  | 'barlow-condensed'
  | 'bebas-neue'
  | 'playfair-display'
  | 'cormorant-garamond'
  | 'bodoni-moda'
  | 'unbounded'
  | 'ibm-plex-mono';

export interface HeroFontOption {
  id: HeroFontId;
  label: string;
  category: string;
  fontFamily: string;
  fontWeight: number;
  letterSpacing: string;
  mobileLetterSpacing: string;
  lineHeight: number;
  sizeScale: number;
}

export interface PortfolioData {
  fields: PortfolioFields;
  heroFont?: HeroFontId;
  links: PortfolioLinks;
  contact: PortfolioContact;
  brandLogo: PortfolioBrandLogo;
  backgroundMusic?: PortfolioBackgroundMusic;
  works: PortfolioWork[];
  reels: PortfolioReel[];
  updatedAt: string;
}

export interface FieldDef {
  key: keyof PortfolioFields;
  label: string;
  sec: string | null;
  multi: boolean;
  maxLength: number;
}

export const FIELD_DEFS: FieldDef[] = [
  {key: 'l1', label: 'Headline Line 1', sec: 'Hero Headline', multi: false, maxLength: 80},
  {key: 'l2', label: 'Headline Line 2', sec: null, multi: false, maxLength: 80},
  {key: 'cap', label: 'Center Caption', sec: null, multi: true, maxLength: 240},
  {key: 'logo', label: 'Brand Name Text (leave blank for logo-only)', sec: 'Navigation & Intro', multi: false, maxLength: 40},
  {key: 'hint', label: 'Top Hint', sec: null, multi: false, maxLength: 80},
  {key: 'talk', label: 'Primary Button Label', sec: null, multi: false, maxLength: 40},
  {key: 'menu', label: 'Menu Button Label', sec: null, multi: false, maxLength: 40},
  {key: 'botp', label: 'Footer Description', sec: 'Footer', multi: true, maxLength: 320},
  {key: 'cat1', label: 'Category 1', sec: null, multi: false, maxLength: 40},
  {key: 'cat2', label: 'Category 2', sec: null, multi: false, maxLength: 40},
  {key: 'cat3', label: 'Category 3', sec: null, multi: false, maxLength: 40},
  {key: 'cat4', label: 'Category 4', sec: null, multi: false, maxLength: 40},
  {key: 'showreel', label: 'Showreel Label', sec: null, multi: false, maxLength: 60},
];

export const DEFAULT_FIELDS: PortfolioFields = {
  l1: 'CRAFT IN',
  l2: 'MOTION',
  cap: 'Exploring ideas through daily design practice.',
  logo: 'VANTE',
  hint: 'START A PROJECT \u00A0\u2192',
  talk: "LET'S TALK",
  menu: 'MENU',
  botp: 'Concepts, explorations and interface experiments shared openly as part of our creative process.',
  cat1: 'VISUALS',
  cat2: 'FILM',
  cat3: 'MUSIC',
  cat4: 'EXPERIMENTS',
  showreel: 'VIEW SHOWREEL',
};

export const DEFAULT_LINKS: PortfolioLinks = {
  talkUrl: '#',
  menuUrl: '#',
  showreelUrl: '/showreel',
};

export const DEFAULT_CONTACT: PortfolioContact = {
  email: 'hello@vantestudio.com',
  phone: '+1 (555) 234-5678',
  location: 'Colombo · Remote Worldwide',
  copyright: '© 2026 Vante Studio. All rights reserved.',
  social1Label: 'Instagram',
  social1Url: '#',
  social2Label: 'LinkedIn',
  social2Url: '#',
  social3Label: 'Behance',
  social3Url: '#',
};

export const DEFAULT_HERO_FONT: HeroFontId = 'inter-tight';

export const HERO_FONT_OPTIONS: HeroFontOption[] = [
  {
    id: 'inter-tight',
    label: 'Inter Tight (Default)',
    category: 'Editorial Neo-Grotesque',
    fontFamily: "'Inter Tight', system-ui, sans-serif",
    fontWeight: 400,
    letterSpacing: '-0.055em',
    mobileLetterSpacing: '-0.045em',
    lineHeight: 1,
    sizeScale: 1,
  },
  {
    id: 'syne',
    label: 'Syne',
    category: 'Avant-Garde Display',
    fontFamily: "'Syne', sans-serif",
    fontWeight: 700,
    letterSpacing: '-0.04em',
    mobileLetterSpacing: '-0.03em',
    lineHeight: 0.96,
    sizeScale: 0.88,
  },
  {
    id: 'plus-jakarta',
    label: 'Plus Jakarta Sans',
    category: 'Architectural Sans',
    fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
    fontWeight: 500,
    letterSpacing: '-0.045em',
    mobileLetterSpacing: '-0.035em',
    lineHeight: 1,
    sizeScale: 0.96,
  },
  {
    id: 'outfit',
    label: 'Outfit',
    category: 'Modern Geometric Sans',
    fontFamily: "'Outfit', system-ui, sans-serif",
    fontWeight: 500,
    letterSpacing: '-0.04em',
    mobileLetterSpacing: '-0.03em',
    lineHeight: 1,
    sizeScale: 0.98,
  },
  {
    id: 'oswald',
    label: 'Oswald',
    category: 'Tall Condensed Headline',
    fontFamily: "'Oswald', sans-serif",
    fontWeight: 500,
    letterSpacing: '-0.015em',
    mobileLetterSpacing: '-0.01em',
    lineHeight: 0.98,
    sizeScale: 1.08,
  },
  {
    id: 'barlow-condensed',
    label: 'Barlow Condensed',
    category: 'Cinema Poster Sans',
    fontFamily: "'Barlow Condensed', sans-serif",
    fontWeight: 600,
    letterSpacing: '-0.015em',
    mobileLetterSpacing: '-0.01em',
    lineHeight: 0.98,
    sizeScale: 1.1,
  },
  {
    id: 'bebas-neue',
    label: 'Bebas Neue',
    category: 'Film Title Display',
    fontFamily: "'Bebas Neue', sans-serif",
    fontWeight: 400,
    letterSpacing: '0.02em',
    mobileLetterSpacing: '0.015em',
    lineHeight: 0.94,
    sizeScale: 1.12,
  },
  {
    id: 'playfair-display',
    label: 'Playfair Display',
    category: 'High-Contrast Editorial Serif',
    fontFamily: "'Playfair Display', Georgia, serif",
    fontWeight: 500,
    letterSpacing: '-0.03em',
    mobileLetterSpacing: '-0.02em',
    lineHeight: 1,
    sizeScale: 0.96,
  },
  {
    id: 'cormorant-garamond',
    label: 'Cormorant Garamond',
    category: 'Luxury Monograph Serif',
    fontFamily: "'Cormorant Garamond', Georgia, serif",
    fontWeight: 600,
    letterSpacing: '-0.025em',
    mobileLetterSpacing: '-0.02em',
    lineHeight: 0.98,
    sizeScale: 1.06,
  },
  {
    id: 'bodoni-moda',
    label: 'Bodoni Moda',
    category: 'Fashion House Didone',
    fontFamily: "'Bodoni Moda', Georgia, serif",
    fontWeight: 500,
    letterSpacing: '-0.03em',
    mobileLetterSpacing: '-0.02em',
    lineHeight: 1,
    sizeScale: 0.94,
  },
  {
    id: 'unbounded',
    label: 'Unbounded',
    category: 'Wide Studio Display',
    fontFamily: "'Unbounded', sans-serif",
    fontWeight: 500,
    letterSpacing: '-0.04em',
    mobileLetterSpacing: '-0.03em',
    lineHeight: 1,
    sizeScale: 0.82,
  },
  {
    id: 'ibm-plex-mono',
    label: 'IBM Plex Mono',
    category: 'Technical Studio Mono',
    fontFamily: "'IBM Plex Mono', monospace",
    fontWeight: 400,
    letterSpacing: '-0.05em',
    mobileLetterSpacing: '-0.04em',
    lineHeight: 1,
    sizeScale: 0.88,
  },
];

const HERO_FONT_MAP: Record<string, HeroFontOption> = Object.fromEntries(
  HERO_FONT_OPTIONS.map(option => [option.id, option]),
);

export function normalizeHeroFont(value: unknown): HeroFontId {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed in HERO_FONT_MAP) {
      return trimmed as HeroFontId;
    }
  }
  return DEFAULT_HERO_FONT;
}

export function getHeroFontOption(value: unknown): HeroFontOption {
  const id = normalizeHeroFont(value);
  return HERO_FONT_MAP[id] || HERO_FONT_OPTIONS[0];
}

export const DEFAULT_BRAND_LOGO: PortfolioBrandLogo = {
  src: '',
  fileName: '',
  custom: false,
};

export const DEFAULT_BACKGROUND_MUSIC: PortfolioBackgroundMusic = {
  src: '',
  fileName: '',
  custom: false,
  volume: 0.7,
};

export function normalizeMusicVolume(value: unknown, fallback = DEFAULT_BACKGROUND_MUSIC.volume): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(0, Math.min(1, num));
  return Math.round(clamped * 100) / 100;
}

export const DEFAULT_WORKS: PortfolioWork[] = [
  {
    slot: 0,
    title: 'Roadster 3D',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/designs/roadster-3d-car-landing.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 1,
    title: 'Living Portrait',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/aaaf/living-portrait-hero.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 2,
    title: 'Particle Self',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/aaaf/oraciteslArea.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 3,
    title: 'Robot Jellyfish',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/aaaf/medusa-jellyfish-hero.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 4,
    title: 'Ink Reveal',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/designs/ink-reveal-hover.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 5,
    title: 'Space Voyage',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/designs/space-voyage-video.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 6,
    title: 'Helion Dispatch',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/designs/helion-dispatch-landing.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
  {
    slot: 7,
    title: 'Honey Bee',
    src: 'https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/designs/honey-bee-melli-landing.mp4',
    kind: 'video',
    custom: false,
    fileName: '',
  },
];

export const REEL_SLOT_COUNT = 8;

export const DEFAULT_REELS: PortfolioReel[] = Array.from({length: REEL_SLOT_COUNT}, (_, slot) => ({
  slot,
  title: '',
  caption: '',
  thumbnailSrc: '',
  thumbnailFileName: '',
  youtubeUrl: '',
}));

export function createDefaultPortfolio(): PortfolioData {
  return {
    fields: {...DEFAULT_FIELDS},
    heroFont: DEFAULT_HERO_FONT,
    links: {...DEFAULT_LINKS},
    contact: {...DEFAULT_CONTACT},
    brandLogo: {...DEFAULT_BRAND_LOGO},
    backgroundMusic: {...DEFAULT_BACKGROUND_MUSIC},
    works: DEFAULT_WORKS.map(w => ({...w})),
    reels: DEFAULT_REELS.map(r => ({...r})),
    updatedAt: new Date().toISOString(),
  };
}

export function sanitizeFieldText(value: unknown, maxLength: number, multiline: boolean): string {
  const str = typeof value === 'string' ? value : '';
  const normalized = multiline ? str.replace(/\r\n/g, '\n') : str.replace(/[\r\n]+/g, ' ');
  return normalized.slice(0, maxLength);
}

export function sanitizeLinkUrl(value: unknown): string {
  if (typeof value !== 'string') return '#';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '#') return '#';
  if (trimmed.startsWith('#') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') {
      return trimmed.slice(0, 500);
    }
  } catch {
    return '#';
  }
  return '#';
}

export function sanitizeMediaUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/assets/')) {
    return trimmed.slice(0, 500);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed.slice(0, 500);
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeReelUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '#') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed.slice(0, 500);
    }
  } catch {
    return '';
  }
  return '';
}

export function extractYouTubeId(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();
    let candidate = '';
    if (host === 'youtu.be') {
      candidate = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (url.pathname === '/watch') {
        candidate = url.searchParams.get('v') || '';
      } else {
        const parts = url.pathname.split('/').filter(Boolean);
        if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') {
          candidate = parts[1] || '';
        }
      }
    }
    return /^[A-Za-z0-9_-]{6,20}$/.test(candidate) ? candidate : '';
  } catch {
    return '';
  }
}

export function buildGmailComposeUrl(email: string): string {
  const trimmed = (email || '').trim();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return '#';
  }
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(trimmed)}`;
}

export function isReelFilled(reel: PortfolioReel | undefined | null): boolean {
  if (!reel) return false;
  return Boolean(reel.thumbnailSrc.trim() || reel.youtubeUrl.trim());
}

export function sanitizePortfolioUpdate(
  current: PortfolioData,
  payload: unknown,
): PortfolioData {
  const input = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const nextFields: PortfolioFields = {...current.fields};
  if (input.fields && typeof input.fields === 'object') {
    const fObj = input.fields as Record<string, unknown>;
    for (const def of FIELD_DEFS) {
      if (typeof fObj[def.key] === 'string') {
        nextFields[def.key] = sanitizeFieldText(fObj[def.key], def.maxLength, def.multi);
      }
    }
  }

  const nextLinks: PortfolioLinks = {...current.links};
  if (input.links && typeof input.links === 'object') {
    const lObj = input.links as Record<string, unknown>;
    if (typeof lObj.talkUrl === 'string') nextLinks.talkUrl = sanitizeLinkUrl(lObj.talkUrl);
    if (typeof lObj.menuUrl === 'string') nextLinks.menuUrl = sanitizeLinkUrl(lObj.menuUrl);
    if (typeof lObj.showreelUrl === 'string') nextLinks.showreelUrl = sanitizeLinkUrl(lObj.showreelUrl);
  }

  const nextContact: PortfolioContact = {...(current.contact || DEFAULT_CONTACT)};
  if (input.contact && typeof input.contact === 'object') {
    const cObj = input.contact as Record<string, unknown>;
    if (typeof cObj.email === 'string') nextContact.email = sanitizeFieldText(cObj.email, 120, false);
    if (typeof cObj.phone === 'string') nextContact.phone = sanitizeFieldText(cObj.phone, 60, false);
    if (typeof cObj.location === 'string') nextContact.location = sanitizeFieldText(cObj.location, 120, false);
    if (typeof cObj.copyright === 'string') nextContact.copyright = sanitizeFieldText(cObj.copyright, 160, false);
    if (typeof cObj.social1Label === 'string') nextContact.social1Label = sanitizeFieldText(cObj.social1Label, 40, false);
    if (typeof cObj.social1Url === 'string') nextContact.social1Url = sanitizeLinkUrl(cObj.social1Url);
    if (typeof cObj.social2Label === 'string') nextContact.social2Label = sanitizeFieldText(cObj.social2Label, 40, false);
    if (typeof cObj.social2Url === 'string') nextContact.social2Url = sanitizeLinkUrl(cObj.social2Url);
    if (typeof cObj.social3Label === 'string') nextContact.social3Label = sanitizeFieldText(cObj.social3Label, 40, false);
    if (typeof cObj.social3Url === 'string') nextContact.social3Url = sanitizeLinkUrl(cObj.social3Url);
  }

  const nextBrandLogo: PortfolioBrandLogo = {...(current.brandLogo || DEFAULT_BRAND_LOGO)};

  const currentMusic = current.backgroundMusic || DEFAULT_BACKGROUND_MUSIC;
  const nextBackgroundMusic: PortfolioBackgroundMusic = {
    src: currentMusic.src || '',
    fileName: currentMusic.fileName || '',
    custom: Boolean(currentMusic.custom),
    volume: normalizeMusicVolume(currentMusic.volume),
  };
  if (input.backgroundMusic && typeof input.backgroundMusic === 'object') {
    const mObj = input.backgroundMusic as Record<string, unknown>;
    if (mObj.volume !== undefined) {
      nextBackgroundMusic.volume = normalizeMusicVolume(mObj.volume, nextBackgroundMusic.volume);
    }
  }

  const nextWorks = current.works.map(w => ({...w}));
  if (Array.isArray(input.works)) {
    for (const item of input.works) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const slot = typeof obj.slot === 'number' ? obj.slot : -1;
      if (slot >= 0 && slot < nextWorks.length && typeof obj.title === 'string') {
        const cleanTitle = sanitizeFieldText(obj.title, 80, false).trim();
        nextWorks[slot].title = cleanTitle || DEFAULT_WORKS[slot].title;
      }
    }
  }

  const baseReels =
    Array.isArray(current.reels) && current.reels.length === REEL_SLOT_COUNT
      ? current.reels
      : DEFAULT_REELS;
  const nextReels = baseReels.map((r, idx) => ({...r, slot: idx}));
  if (Array.isArray(input.reels)) {
    for (const item of input.reels) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const slot = typeof obj.slot === 'number' ? obj.slot : -1;
      if (slot >= 0 && slot < nextReels.length) {
        if (typeof obj.title === 'string') {
          nextReels[slot].title = sanitizeFieldText(obj.title, 80, false).trim();
        }
        if (typeof obj.caption === 'string') {
          nextReels[slot].caption = sanitizeFieldText(obj.caption, 120, false).trim();
        }
        if (typeof obj.youtubeUrl === 'string') {
          nextReels[slot].youtubeUrl = sanitizeReelUrl(obj.youtubeUrl);
        }
      }
    }
  }

  const nextHeroFont: HeroFontId =
    input.heroFont !== undefined
      ? normalizeHeroFont(input.heroFont)
      : normalizeHeroFont(current.heroFont);

  return {
    fields: nextFields,
    heroFont: nextHeroFont,
    links: nextLinks,
    contact: nextContact,
    brandLogo: nextBrandLogo,
    backgroundMusic: nextBackgroundMusic,
    works: nextWorks,
    reels: nextReels,
    updatedAt: new Date().toISOString(),
  };
}
