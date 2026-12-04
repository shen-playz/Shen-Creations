import {type PortfolioData} from './portfolioConfig.ts';
import {type AdminVaultRecord, type StoredMediaEntry} from './vaultSync.ts';

const DB_NAME = 'vante_admin_vault_v1';
const STORE_NAME = 'snapshots';
const SNAPSHOT_KEY = 'primary';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open vault database'));
  });
}

export async function loadAdminVault(): Promise<AdminVaultRecord | null> {
  try {
    const db = await openVaultDb();
    try {
      return await new Promise<AdminVaultRecord | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(SNAPSHOT_KEY);
        req.onsuccess = () => resolve((req.result as AdminVaultRecord) || null);
        req.onerror = () => reject(req.error || new Error('Failed to read vault'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function saveAdminVault(record: AdminVaultRecord): Promise<void> {
  try {
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(record, SNAPSHOT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to write vault'));
      });
    } finally {
      db.close();
    }
  } catch {}
}

export async function clearAdminVault(): Promise<void> {
  try {
    const db = await openVaultDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(SNAPSHOT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to clear vault'));
      });
    } finally {
      db.close();
    }
  } catch {}
}

async function fetchMediaEntry(src: string, fallbackName: string): Promise<StoredMediaEntry | null> {
  if (!src || (!src.startsWith('/uploads/') && !src.startsWith('blob:'))) return null;
  try {
    const res = await fetch(src, {cache: 'no-store'});
    if (!res.ok) return null;
    const blob = await res.blob();
    return {
      blob,
      fileName: fallbackName,
      mimeType: blob.type || 'application/octet-stream',
    };
  } catch {
    return null;
  }
}

export async function syncServerPortfolioIntoVault(
  portfolio: PortfolioData,
  overrides?: {
    logoMedia?: StoredMediaEntry | null;
    clearLogo?: boolean;
    musicMedia?: StoredMediaEntry | null;
    clearMusic?: boolean;
    workMediaSlot?: {slot: number; entry: StoredMediaEntry | null};
    reelMediaSlot?: {slot: number; entry: StoredMediaEntry | null};
  },
): Promise<AdminVaultRecord> {
  const existing = await loadAdminVault();
  const nextWorkMedia: Record<number, StoredMediaEntry> = {...(existing?.workMedia || {})};
  const nextReelMedia: Record<number, StoredMediaEntry> = {...(existing?.reelMedia || {})};

  if (overrides?.workMediaSlot) {
    const {slot, entry} = overrides.workMediaSlot;
    if (entry) nextWorkMedia[slot] = entry;
    else delete nextWorkMedia[slot];
  }

  for (const w of portfolio.works) {
    if (!w.custom) {
      delete nextWorkMedia[w.slot];
    } else if (!nextWorkMedia[w.slot] && (w.src.startsWith('/uploads/') || w.src.startsWith('blob:'))) {
      const fetched = await fetchMediaEntry(w.src, w.fileName || `work-${w.slot + 1}`);
      if (fetched) nextWorkMedia[w.slot] = fetched;
    }
  }

  if (overrides?.reelMediaSlot) {
    const {slot, entry} = overrides.reelMediaSlot;
    if (entry) nextReelMedia[slot] = entry;
    else delete nextReelMedia[slot];
  }

  for (const r of portfolio.reels || []) {
    if (!r.thumbnailSrc) {
      delete nextReelMedia[r.slot];
    } else if (!nextReelMedia[r.slot] && (r.thumbnailSrc.startsWith('/uploads/') || r.thumbnailSrc.startsWith('blob:'))) {
      const fetched = await fetchMediaEntry(
        r.thumbnailSrc,
        r.thumbnailFileName || `reel-${r.slot + 1}.png`,
      );
      if (fetched) nextReelMedia[r.slot] = fetched;
    }
  }

  let nextLogoMedia: StoredMediaEntry | null = existing?.logoMedia || null;
  if (overrides?.clearLogo || !portfolio.brandLogo?.custom) {
    nextLogoMedia = null;
  } else if (overrides?.logoMedia) {
    nextLogoMedia = overrides.logoMedia;
  } else if (
    !nextLogoMedia &&
    portfolio.brandLogo?.src &&
    (portfolio.brandLogo.src.startsWith('/uploads/') || portfolio.brandLogo.src.startsWith('blob:'))
  ) {
    nextLogoMedia = await fetchMediaEntry(
      portfolio.brandLogo.src,
      portfolio.brandLogo.fileName || 'brand-logo.png',
    );
  }

  let nextMusicMedia: StoredMediaEntry | null = existing?.musicMedia || null;
  if (overrides?.clearMusic || !portfolio.backgroundMusic?.custom) {
    nextMusicMedia = null;
  } else if (overrides?.musicMedia) {
    nextMusicMedia = overrides.musicMedia;
  } else if (
    !nextMusicMedia &&
    portfolio.backgroundMusic?.src &&
    (portfolio.backgroundMusic.src.startsWith('/uploads/') || portfolio.backgroundMusic.src.startsWith('blob:'))
  ) {
    nextMusicMedia = await fetchMediaEntry(
      portfolio.backgroundMusic.src,
      portfolio.backgroundMusic.fileName || 'background-music',
    );
  }

  const record: AdminVaultRecord = {
    portfolio,
    logoMedia: nextLogoMedia,
    musicMedia: nextMusicMedia,
    workMedia: nextWorkMedia,
    reelMedia: nextReelMedia,
    savedAt: new Date().toISOString(),
  };
  await saveAdminVault(record);
  return record;
}

interface ExportedMediaPayload {
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

export interface PortfolioBackupBundle {
  version: 1;
  exportedAt: string;
  portfolio: PortfolioData;
  logoMedia: ExportedMediaPayload | null;
  musicMedia?: ExportedMediaPayload | null;
  workMedia: Record<string, ExportedMediaPayload>;
  reelMedia?: Record<string, ExportedMediaPayload>;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode backup media.'));
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToStoredMedia(payload: ExportedMediaPayload): Promise<StoredMediaEntry> {
  const res = await fetch(payload.dataUrl);
  const blob = await res.blob();
  return {
    blob,
    fileName: payload.fileName || 'media',
    mimeType: payload.mimeType || blob.type || 'application/octet-stream',
  };
}

export async function buildBackupBundle(portfolio: PortfolioData): Promise<PortfolioBackupBundle> {
  const vault = await syncServerPortfolioIntoVault(portfolio);
  let logoMedia: ExportedMediaPayload | null = null;
  if (vault.logoMedia?.blob) {
    logoMedia = {
      fileName: vault.logoMedia.fileName,
      mimeType: vault.logoMedia.mimeType,
      dataUrl: await blobToDataUrl(vault.logoMedia.blob),
    };
  }
  let musicMedia: ExportedMediaPayload | null = null;
  if (vault.musicMedia?.blob) {
    musicMedia = {
      fileName: vault.musicMedia.fileName,
      mimeType: vault.musicMedia.mimeType,
      dataUrl: await blobToDataUrl(vault.musicMedia.blob),
    };
  }
  const workMedia: Record<string, ExportedMediaPayload> = {};
  for (const [slotStr, entry] of Object.entries(vault.workMedia)) {
    if (entry?.blob) {
      workMedia[slotStr] = {
        fileName: entry.fileName,
        mimeType: entry.mimeType,
        dataUrl: await blobToDataUrl(entry.blob),
      };
    }
  }
  const reelMedia: Record<string, ExportedMediaPayload> = {};
  for (const [slotStr, entry] of Object.entries(vault.reelMedia || {})) {
    if (entry?.blob) {
      reelMedia[slotStr] = {
        fileName: entry.fileName,
        mimeType: entry.mimeType,
        dataUrl: await blobToDataUrl(entry.blob),
      };
    }
  }
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    portfolio,
    logoMedia,
    musicMedia,
    workMedia,
    reelMedia,
  };
}
