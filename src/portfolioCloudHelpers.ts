import {
  createDefaultPortfolio,
  DEFAULT_BRAND_LOGO,
  DEFAULT_CONTACT,
  DEFAULT_FIELDS,
  DEFAULT_LINKS,
  DEFAULT_REELS,
  DEFAULT_WORKS,
  type PortfolioBrandLogo,
  type PortfolioContact,
  type PortfolioData,
  type PortfolioFields,
  type PortfolioLinks,
  type PortfolioReel,
  type PortfolioWork,
  REEL_SLOT_COUNT,
  sanitizeFieldText,
  sanitizeLinkUrl,
  sanitizeMediaUrl,
  sanitizeReelUrl,
} from './portfolioConfig.ts';

export type AssetSlotId =
  | 'logo'
  | 'music'
  | 'work_0'
  | 'work_1'
  | 'work_2'
  | 'work_3'
  | 'work_4'
  | 'work_5'
  | 'work_6'
  | 'work_7'
  | 'reel_0'
  | 'reel_1'
  | 'reel_2'
  | 'reel_3'
  | 'reel_4'
  | 'reel_5'
  | 'reel_6'
  | 'reel_7';

export const CLOUD_INLINE_MAX_CHARS = 580_000;
export const CLOUD_CHUNK_SIZE_CHARS = 480_000;
export const CLOUD_MAX_CHUNKS = 32;
export const CLOUD_MAX_BYTE_LENGTH = 14_500_000;

export interface FirestoreBrandLogoDoc {
  assetId: string;
  fileName: string;
  custom: boolean;
  externalSrc: string;
}

export interface FirestoreWorkSlotDoc {
  slot: number;
  title: string;
  kind: 'image' | 'video';
  custom: boolean;
  fileName: string;
  assetId: string;
  externalSrc: string;
}

export interface FirestoreReelSlotDoc {
  slot: number;
  title: string;
  caption: string;
  thumbnailFileName: string;
  youtubeUrl: string;
  assetId: string;
  externalThumbSrc: string;
}

export type SlotKey = 's0' | 's1' | 's2' | 's3' | 's4' | 's5' | 's6' | 's7';

export const CLOUD_JSON_MAX_CHARS = 20_000;

export interface FirestorePortfolioBody {
  fields: PortfolioFields;
  links: PortfolioLinks;
  contact: PortfolioContact;
  brandLogo: FirestoreBrandLogoDoc;
  worksJson: string;
  reelsJson: string;
}

export function workAssetId(slot: number): AssetSlotId {
  const clamped = Math.max(0, Math.min(7, Math.floor(slot)));
  return `work_${clamped}` as AssetSlotId;
}

export function reelAssetId(slot: number): AssetSlotId {
  const clamped = Math.max(0, Math.min(REEL_SLOT_COUNT - 1, Math.floor(slot)));
  return `reel_${clamped}` as AssetSlotId;
}

function slotKey(slot: number): SlotKey {
  return `s${slot}` as SlotKey;
}

function cleanMediaPointer(src: string): string {
  const trimmed = (src || '').trim();
  if (!trimmed) return '';
  // Local uploads, blob URLs, or data URLs live in media_assets, not externalSrc
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return '';
  }
  return sanitizeMediaUrl(trimmed);
}

export function sanitizeClientDisplayUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('blob:')) return trimmed.slice(0, 500);
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^data:audio\/(mpeg|mp3|wav|ogg|webm|mp4|aac|flac);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return sanitizeMediaUrl(trimmed);
}

export function toFirestorePortfolioBody(portfolio: PortfolioData): FirestorePortfolioBody {
  const def = createDefaultPortfolio();

  const fields: PortfolioFields = {
    l1: sanitizeFieldText(portfolio.fields?.l1 ?? def.fields.l1, 80, false),
    l2: sanitizeFieldText(portfolio.fields?.l2 ?? def.fields.l2, 80, false),
    cap: sanitizeFieldText(portfolio.fields?.cap ?? def.fields.cap, 240, true),
    logo: sanitizeFieldText(portfolio.fields?.logo ?? def.fields.logo, 40, false),
    hint: sanitizeFieldText(portfolio.fields?.hint ?? def.fields.hint, 80, false),
    talk: sanitizeFieldText(portfolio.fields?.talk ?? def.fields.talk, 40, false),
    menu: sanitizeFieldText(portfolio.fields?.menu ?? def.fields.menu, 40, false),
    botp: sanitizeFieldText(portfolio.fields?.botp ?? def.fields.botp, 320, true),
    cat1: sanitizeFieldText(portfolio.fields?.cat1 ?? def.fields.cat1, 40, false),
    cat2: sanitizeFieldText(portfolio.fields?.cat2 ?? def.fields.cat2, 40, false),
    cat3: sanitizeFieldText(portfolio.fields?.cat3 ?? def.fields.cat3, 40, false),
    cat4: sanitizeFieldText(portfolio.fields?.cat4 ?? def.fields.cat4, 40, false),
    showreel: sanitizeFieldText(portfolio.fields?.showreel ?? def.fields.showreel, 60, false),
  };

  const links: PortfolioLinks = {
    talkUrl: sanitizeLinkUrl(portfolio.links?.talkUrl ?? DEFAULT_LINKS.talkUrl),
    menuUrl: sanitizeLinkUrl(portfolio.links?.menuUrl ?? DEFAULT_LINKS.menuUrl),
    showreelUrl: sanitizeLinkUrl(portfolio.links?.showreelUrl || DEFAULT_LINKS.showreelUrl),
  };
  if (links.showreelUrl === '#') links.showreelUrl = '/showreel';

  const ct = portfolio.contact || DEFAULT_CONTACT;
  const contact: PortfolioContact = {
    email: sanitizeFieldText(ct.email, 120, false),
    phone: sanitizeFieldText(ct.phone, 60, false),
    location: sanitizeFieldText(ct.location, 120, false),
    copyright: sanitizeFieldText(ct.copyright, 160, false),
    social1Label: sanitizeFieldText(ct.social1Label, 40, false),
    social1Url: sanitizeLinkUrl(ct.social1Url),
    social2Label: sanitizeFieldText(ct.social2Label, 40, false),
    social2Url: sanitizeLinkUrl(ct.social2Url),
    social3Label: sanitizeFieldText(ct.social3Label, 40, false),
    social3Url: sanitizeLinkUrl(ct.social3Url),
  };

  const bl = portfolio.brandLogo || DEFAULT_BRAND_LOGO;
  const logoExternal = cleanMediaPointer(bl.src);
  const logoCustom = Boolean(bl.custom && (bl.src || bl.fileName));
  const brandLogo: FirestoreBrandLogoDoc = {
    assetId: logoCustom && !logoExternal ? 'logo' : '',
    fileName: sanitizeFieldText(bl.fileName || '', 160, false),
    custom: logoCustom,
    externalSrc: logoCustom ? logoExternal : '',
  };

  const workList: FirestoreWorkSlotDoc[] = [];
  for (let i = 0; i < 8; i++) {
    const w = portfolio.works?.[i] || DEFAULT_WORKS[i];
    const ext = w.custom ? cleanMediaPointer(w.src) : sanitizeMediaUrl(w.src || DEFAULT_WORKS[i].src);
    const hasCloudBlob = Boolean(w.custom && !ext);
    workList.push({
      slot: i,
      title: sanitizeFieldText(w.title || DEFAULT_WORKS[i].title, 80, false).trim() || DEFAULT_WORKS[i].title,
      kind: w.kind === 'image' ? 'image' : 'video',
      custom: Boolean(w.custom),
      fileName: sanitizeFieldText(w.fileName || '', 160, false),
      assetId: hasCloudBlob ? workAssetId(i) : '',
      externalSrc: ext || (!w.custom ? DEFAULT_WORKS[i].src : ''),
    });
  }

  const reelList: FirestoreReelSlotDoc[] = [];
  for (let i = 0; i < REEL_SLOT_COUNT; i++) {
    const r = portfolio.reels?.[i] || DEFAULT_REELS[i];
    const ext = cleanMediaPointer(r.thumbnailSrc);
    const hasThumb = Boolean((r.thumbnailSrc || '').trim());
    reelList.push({
      slot: i,
      title: sanitizeFieldText(r.title || '', 80, false).trim(),
      caption: sanitizeFieldText(r.caption || '', 120, false).trim(),
      thumbnailFileName: sanitizeFieldText(r.thumbnailFileName || '', 160, false),
      youtubeUrl: sanitizeReelUrl(r.youtubeUrl || ''),
      assetId: hasThumb && !ext ? reelAssetId(i) : '',
      externalThumbSrc: ext,
    });
  }

  const worksJson = JSON.stringify(workList).slice(0, CLOUD_JSON_MAX_CHARS);
  const reelsJson = JSON.stringify(reelList).slice(0, CLOUD_JSON_MAX_CHARS);

  return {fields, links, contact, brandLogo, worksJson, reelsJson};
}

function parseSlotList(
  jsonVal: unknown,
  legacyMap: unknown,
): Array<Record<string, unknown> | undefined> {
  if (typeof jsonVal === 'string' && jsonVal.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(jsonVal);
      if (Array.isArray(parsed)) {
        return Array.from({length: 8}, (_, i) => {
          const item = parsed.find(
            entry => entry && typeof entry === 'object' && (entry as {slot?: number}).slot === i,
          ) || parsed[i];
          return item && typeof item === 'object' ? (item as Record<string, unknown>) : undefined;
        });
      }
    } catch {}
  }
  const objMap = legacyMap && typeof legacyMap === 'object' ? (legacyMap as Record<string, unknown>) : {};
  return Array.from({length: 8}, (_, i) => {
    const entry = objMap[slotKey(i)];
    return entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : undefined;
  });
}

export function extractAssetIdsFromPortfolioDoc(rawDoc: Record<string, unknown>): string[] {
  const ids: string[] = [];
  const rawLogo = rawDoc.brandLogo as Record<string, unknown> | undefined;
  if (rawLogo?.custom && typeof rawLogo.assetId === 'string' && rawLogo.assetId) {
    ids.push(rawLogo.assetId);
  }
  const workSlots = parseSlotList(rawDoc.worksJson, rawDoc.works);
  for (const slot of workSlots) {
    if (slot?.custom && typeof slot.assetId === 'string' && slot.assetId) {
      ids.push(slot.assetId);
    }
  }
  const reelSlots = parseSlotList(rawDoc.reelsJson, rawDoc.reels);
  for (const slot of reelSlots) {
    if (typeof slot?.assetId === 'string' && slot.assetId) {
      ids.push(slot.assetId);
    }
  }
  return ids;
}

export function fromFirestorePortfolioDoc(
  rawDoc: Record<string, unknown>,
  resolvedUrls: Record<string, string> = {},
): PortfolioData {
  const def = createDefaultPortfolio();

  const rawFields = (rawDoc.fields && typeof rawDoc.fields === 'object'
    ? rawDoc.fields
    : {}) as Record<string, unknown>;
  const fields: PortfolioFields = {...DEFAULT_FIELDS};
  (Object.keys(DEFAULT_FIELDS) as Array<keyof PortfolioFields>).forEach(k => {
    if (typeof rawFields[k] === 'string') {
      fields[k] = rawFields[k] as string;
    }
  });

  const rawLinks = (rawDoc.links && typeof rawDoc.links === 'object'
    ? rawDoc.links
    : {}) as Record<string, unknown>;
  const links: PortfolioLinks = {
    talkUrl: sanitizeLinkUrl(rawLinks.talkUrl ?? DEFAULT_LINKS.talkUrl),
    menuUrl: sanitizeLinkUrl(rawLinks.menuUrl ?? DEFAULT_LINKS.menuUrl),
    showreelUrl: sanitizeLinkUrl(rawLinks.showreelUrl ?? DEFAULT_LINKS.showreelUrl),
  };
  if (!links.showreelUrl || links.showreelUrl === '#') {
    links.showreelUrl = '/showreel';
  }

  const rawContact = (rawDoc.contact && typeof rawDoc.contact === 'object'
    ? rawDoc.contact
    : {}) as Record<string, unknown>;
  const contact: PortfolioContact = {
    email: typeof rawContact.email === 'string' ? rawContact.email : DEFAULT_CONTACT.email,
    phone: typeof rawContact.phone === 'string' ? rawContact.phone : DEFAULT_CONTACT.phone,
    location: typeof rawContact.location === 'string' ? rawContact.location : DEFAULT_CONTACT.location,
    copyright: typeof rawContact.copyright === 'string' ? rawContact.copyright : DEFAULT_CONTACT.copyright,
    social1Label: typeof rawContact.social1Label === 'string' ? rawContact.social1Label : DEFAULT_CONTACT.social1Label,
    social1Url: sanitizeLinkUrl(rawContact.social1Url ?? DEFAULT_CONTACT.social1Url),
    social2Label: typeof rawContact.social2Label === 'string' ? rawContact.social2Label : DEFAULT_CONTACT.social2Label,
    social2Url: sanitizeLinkUrl(rawContact.social2Url ?? DEFAULT_CONTACT.social2Url),
    social3Label: typeof rawContact.social3Label === 'string' ? rawContact.social3Label : DEFAULT_CONTACT.social3Label,
    social3Url: sanitizeLinkUrl(rawContact.social3Url ?? DEFAULT_CONTACT.social3Url),
  };

  const rawLogo = (rawDoc.brandLogo && typeof rawDoc.brandLogo === 'object'
    ? rawDoc.brandLogo
    : {}) as Record<string, unknown>;
  const logoAssetId = typeof rawLogo.assetId === 'string' ? rawLogo.assetId : '';
  const logoExt = typeof rawLogo.externalSrc === 'string' ? sanitizeMediaUrl(rawLogo.externalSrc) : '';
  const logoResolved = (logoAssetId && resolvedUrls[logoAssetId]) || logoExt;
  const brandLogo: PortfolioBrandLogo = {
    src: rawLogo.custom && logoResolved ? logoResolved : '',
    fileName: typeof rawLogo.fileName === 'string' ? rawLogo.fileName : '',
    custom: Boolean(rawLogo.custom),
  };

  const workSlots = parseSlotList(rawDoc.worksJson, rawDoc.works);
  const works: PortfolioWork[] = DEFAULT_WORKS.map((defWork, i) => {
    const slotObj = workSlots[i];
    if (!slotObj) return {...defWork};
    const assetId = typeof slotObj.assetId === 'string' ? slotObj.assetId : '';
    const extSrc = typeof slotObj.externalSrc === 'string' ? sanitizeMediaUrl(slotObj.externalSrc) : '';
    const custom = Boolean(slotObj.custom);
    const resolved = (assetId && resolvedUrls[assetId]) || extSrc;
    return {
      slot: i,
      title: typeof slotObj.title === 'string' && slotObj.title.trim() ? slotObj.title.trim() : defWork.title,
      src: custom ? resolved : (extSrc || defWork.src),
      kind: slotObj.kind === 'image' ? 'image' : 'video',
      custom,
      fileName: typeof slotObj.fileName === 'string' ? slotObj.fileName : '',
    };
  });

  const reelSlots = parseSlotList(rawDoc.reelsJson, rawDoc.reels);
  const reels: PortfolioReel[] = DEFAULT_REELS.map((defReel, i) => {
    const slotObj = reelSlots[i];
    if (!slotObj) return {...defReel};
    const assetId = typeof slotObj.assetId === 'string' ? slotObj.assetId : '';
    const extThumb =
      typeof slotObj.externalThumbSrc === 'string'
        ? sanitizeMediaUrl(slotObj.externalThumbSrc)
        : '';
    const resolved = (assetId && resolvedUrls[assetId]) || extThumb;
    return {
      slot: i,
      title: typeof slotObj.title === 'string' ? slotObj.title : '',
      caption: typeof slotObj.caption === 'string' ? slotObj.caption : '',
      thumbnailSrc: resolved || '',
      thumbnailFileName:
        typeof slotObj.thumbnailFileName === 'string' ? slotObj.thumbnailFileName : '',
      youtubeUrl: sanitizeReelUrl(slotObj.youtubeUrl),
    };
  });

  let updatedAt = def.updatedAt;
  const ts = rawDoc.updatedAt as {toDate?: () => Date; seconds?: number} | string | undefined;
  if (typeof ts === 'string') {
    updatedAt = ts;
  } else if (ts && typeof ts === 'object' && typeof ts.toDate === 'function') {
    updatedAt = ts.toDate().toISOString();
  }

  return {fields, links, contact, brandLogo, works, reels, updatedAt};
}

export function splitBase64IntoChunks(
  base64Payload: string,
  chunkSize = CLOUD_CHUNK_SIZE_CHARS,
): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < base64Payload.length; i += chunkSize) {
    chunks.push(base64Payload.slice(i, i + chunkSize));
  }
  return chunks;
}
