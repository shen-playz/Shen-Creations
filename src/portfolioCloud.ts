import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  isAuthorizedPortfolioAdmin,
  OperationType,
} from './firebase.ts';
import {type PortfolioData} from './portfolioConfig.ts';
import {
  type AssetSlotId,
  CLOUD_CHUNK_SIZE_CHARS,
  CLOUD_INLINE_MAX_CHARS,
  CLOUD_MAX_BYTE_LENGTH,
  CLOUD_MAX_CHUNKS,
  extractAssetIdsFromPortfolioDoc,
  fromFirestorePortfolioDoc,
  reelAssetId,
  splitBase64IntoChunks,
  toFirestorePortfolioBody,
  workAssetId,
} from './portfolioCloudHelpers.ts';

const MEDIA_CACHE_DB = 'vante_cloud_media_cache_v1';
const MEDIA_CACHE_STORE = 'assets';
const CLOUD_DOC_CACHE_KEY = 'vante_cloud_portfolio_doc_v1';
const CLOUD_QUOTA_BACKOFF_KEY = 'vante_cloud_quota_backoff_until_v1';
const CLOUD_CACHE_TTL_MS = 5 * 60 * 1000;
const CLOUD_QUOTA_BACKOFF_MS = 10 * 60 * 1000;

export function isFirestoreQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as {code?: unknown}).code || '').toLowerCase()
      : '';
  if (code === 'resource-exhausted' || code.endsWith('/resource-exhausted')) return true;
  const msg = error instanceof Error ? error.message : String(error);
  return /quota\s*(limit\s*)?exceeded|free daily read units/i.test(msg);
}

function readQuotaBackoffUntil(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    return Number(localStorage.getItem(CLOUD_QUOTA_BACKOFF_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

function markQuotaBackoff(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CLOUD_QUOTA_BACKOFF_KEY, String(Date.now() + CLOUD_QUOTA_BACKOFF_MS));
    }
  } catch {}
}

function clearQuotaBackoff(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CLOUD_QUOTA_BACKOFF_KEY);
    }
  } catch {}
}

interface CachedMediaRecord {
  version: string;
  mimeType: string;
  fileName: string;
  blob: Blob;
}

const memoryBlobUrlCache = new Map<string, {version: string; url: string; blob: Blob}>();

function normalizeCacheUpdatedAt(raw: unknown): string {
  if (typeof raw === 'string' && raw) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as {toDate?: () => Date; seconds?: number};
    if (typeof obj.toDate === 'function') {
      try {
        return obj.toDate().toISOString();
      } catch {}
    }
    if (typeof obj.seconds === 'number') {
      return new Date(obj.seconds * 1000).toISOString();
    }
  }
  return new Date().toISOString();
}

function saveCloudDocCache(rawDoc: Record<string, unknown>, docVersion?: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const serializable: Record<string, unknown> = {
      fields: rawDoc.fields,
      links: rawDoc.links,
      contact: rawDoc.contact,
      brandLogo: rawDoc.brandLogo,
      worksJson: rawDoc.worksJson,
      reelsJson: rawDoc.reelsJson,
      works: rawDoc.works,
      reels: rawDoc.reels,
      updatedAt: normalizeCacheUpdatedAt(rawDoc.updatedAt),
      _docVersion: docVersion || getTimestampVersion(rawDoc.updatedAt),
      _fetchedAtMs: Date.now(),
    };
    localStorage.setItem(CLOUD_DOC_CACHE_KEY, JSON.stringify(serializable));
  } catch {}
}

function readCloudDocCacheRaw(): Record<string, unknown> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const rawJson = localStorage.getItem(CLOUD_DOC_CACHE_KEY);
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function clearCloudDocCache(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CLOUD_DOC_CACHE_KEY);
    }
  } catch {}
}

function openMediaCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(MEDIA_CACHE_DB, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(MEDIA_CACHE_STORE)) {
        idb.createObjectStore(MEDIA_CACHE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open cloud media cache'));
  });
}

async function readCachedMedia(assetId: string): Promise<CachedMediaRecord | null> {
  try {
    const idb = await openMediaCacheDb();
    try {
      return await new Promise<CachedMediaRecord | null>((resolve, reject) => {
        const tx = idb.transaction(MEDIA_CACHE_STORE, 'readonly');
        const store = tx.objectStore(MEDIA_CACHE_STORE);
        const req = store.get(assetId);
        req.onsuccess = () => resolve((req.result as CachedMediaRecord) || null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      idb.close();
    }
  } catch {
    return null;
  }
}

async function writeCachedMedia(assetId: string, record: CachedMediaRecord): Promise<void> {
  try {
    const idb = await openMediaCacheDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(MEDIA_CACHE_STORE, 'readwrite');
        const store = tx.objectStore(MEDIA_CACHE_STORE);
        store.put(record, assetId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      idb.close();
    }
  } catch {}
}

async function removeCachedMedia(assetId: string): Promise<void> {
  const prev = memoryBlobUrlCache.get(assetId);
  if (prev) {
    URL.revokeObjectURL(prev.url);
    memoryBlobUrlCache.delete(assetId);
  }
  try {
    const idb = await openMediaCacheDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = idb.transaction(MEDIA_CACHE_STORE, 'readwrite');
        const store = tx.objectStore(MEDIA_CACHE_STORE);
        store.delete(assetId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      idb.close();
    }
  } catch {}
}

function cacheBlobUrl(assetId: string, version: string, blob: Blob): string {
  const existing = memoryBlobUrlCache.get(assetId);
  if (existing && existing.version === version) {
    return existing.url;
  }
  if (existing) {
    URL.revokeObjectURL(existing.url);
  }
  const url = URL.createObjectURL(blob);
  memoryBlobUrlCache.set(assetId, {version, url, blob});
  return url;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function sanitizeBlobForCloud(blob: Blob, mimeType: string): Promise<{blob: Blob; mimeType: string}> {
  const cleanMime = (mimeType || blob.type || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (cleanMime === 'image/svg+xml') {
    let text = await blob.text();
    text = text
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
      .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|xlink:href)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '');
    return {
      blob: new Blob([text], {type: 'image/svg+xml'}),
      mimeType: 'image/svg+xml',
    };
  }
  return {blob, mimeType: cleanMime};
}

function getTimestampVersion(raw: unknown): string {
  if (!raw) return 'v0';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as {toMillis?: () => number; seconds?: number; nanoseconds?: number};
    if (typeof obj.toMillis === 'function') return String(obj.toMillis());
    if (typeof obj.seconds === 'number') return `${obj.seconds}_${obj.nanoseconds || 0}`;
  }
  return 'v0';
}

function requireAdminUid(): string {
  const user = auth?.currentUser ?? null;
  if (!user || !isAuthorizedPortfolioAdmin(user)) {
    throw new Error('Sign in with your verified Google admin account to update Cloud Sync.');
  }
  return user.uid;
}

export const ALL_CLOUD_ASSET_IDS: AssetSlotId[] = [
  'logo',
  'music',
  ...Array.from({length: 8}, (_, i) => workAssetId(i)),
  ...Array.from({length: 8}, (_, i) => reelAssetId(i)),
];

export interface LoadedCloudMedia {
  url: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  kind?: 'image' | 'video' | 'audio';
}

export function hasCloudQuotaBackoff(): boolean {
  return readQuotaBackoffUntil() > Date.now();
}

export async function readCachedMediaAsset(assetId: AssetSlotId | string): Promise<LoadedCloudMedia | null> {
  const mem = memoryBlobUrlCache.get(assetId);
  if (mem) {
    return {
      url: mem.url,
      blob: mem.blob,
      fileName: assetId,
      mimeType: mem.blob.type || 'application/octet-stream',
    };
  }
  const rec = await readCachedMedia(assetId);
  if (rec && rec.blob) {
    const url = cacheBlobUrl(assetId, rec.version || 'v0', rec.blob);
    return {
      url,
      blob: rec.blob,
      fileName: rec.fileName || assetId,
      mimeType: rec.mimeType || 'application/octet-stream',
    };
  }
  return null;
}

export async function fetchMediaAssetFromCloud(
  assetId: AssetSlotId | string,
  options?: {forceRefresh?: boolean},
): Promise<LoadedCloudMedia | null> {
  if (!db) return null;
  if (!options?.forceRefresh && readQuotaBackoffUntil() > Date.now()) {
    return readCachedMediaAsset(assetId);
  }
  const assetPath = `media_assets/${assetId}`;
  let assetSnap;
  try {
    assetSnap = await getDoc(doc(db, 'media_assets', assetId));
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markQuotaBackoff();
      const fallback = await readCachedMedia(assetId);
      if (fallback && fallback.blob) {
        const url = cacheBlobUrl(assetId, fallback.version || 'v0', fallback.blob);
        return {
          url,
          blob: fallback.blob,
          fileName: fallback.fileName || assetId,
          mimeType: fallback.mimeType || 'application/octet-stream',
        };
      }
      return null;
    }
    handleFirestoreError(err, OperationType.GET, assetPath);
  }
  if (!assetSnap.exists()) return null;

  const data = assetSnap.data() as Record<string, unknown>;
  const version = getTimestampVersion(data.updatedAt);
  const fileName = typeof data.fileName === 'string' ? data.fileName : assetId;
  const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'application/octet-stream';
  const kind = data.kind === 'video' ? 'video' : data.kind === 'audio' ? 'audio' : 'image';

  const mem = memoryBlobUrlCache.get(assetId);
  if (mem && mem.version === version) {
    return {url: mem.url, blob: mem.blob, fileName, mimeType, kind};
  }

  const cached = await readCachedMedia(assetId);
  if (cached && cached.version === version && cached.blob) {
    const url = cacheBlobUrl(assetId, version, cached.blob);
    return {url, blob: cached.blob, fileName, mimeType, kind};
  }

  let blob: Blob | null = null;
  const inlineDataUrl = typeof data.inlineDataUrl === 'string' ? data.inlineDataUrl : '';
  const chunkCount = typeof data.chunkCount === 'number' ? data.chunkCount : 0;

  if (inlineDataUrl) {
    const comma = inlineDataUrl.indexOf(',');
    const base64 = comma >= 0 ? inlineDataUrl.slice(comma + 1) : inlineDataUrl;
    const bytes = base64ToUint8(base64);
    blob = new Blob([bytes.buffer as ArrayBuffer], {type: mimeType});
  } else if (chunkCount > 0) {
    let chunkSnaps;
    try {
      chunkSnaps = await Promise.all(
        Array.from({length: chunkCount}, async (_, i) => {
          const chunkPath = `${assetPath}/chunks/${i}`;
          try {
            return await getDoc(doc(db!, 'media_assets', assetId, 'chunks', String(i)));
          } catch (err) {
            if (isFirestoreQuotaError(err)) {
              markQuotaBackoff();
              throw err;
            }
            handleFirestoreError(err, OperationType.GET, chunkPath);
          }
        }),
      );
    } catch (err) {
      if (isFirestoreQuotaError(err)) return null;
      throw err;
    }
    const parts: string[] = [];
    for (const chunkSnap of chunkSnaps) {
      if (!chunkSnap.exists()) {
        return null;
      }
      const chunkData = chunkSnap.data() as Record<string, unknown>;
      if (typeof chunkData.data !== 'string') return null;
      parts.push(chunkData.data);
    }
    const bytes = base64ToUint8(parts.join(''));
    blob = new Blob([bytes.buffer as ArrayBuffer], {type: mimeType});
  }

  if (!blob) return null;
  await writeCachedMedia(assetId, {version, mimeType, fileName, blob});
  const url = cacheBlobUrl(assetId, version, blob);
  return {url, blob, fileName, mimeType, kind};
}

export async function fetchAllMediaFromCloud(options?: {
  assetIds?: AssetSlotId[];
  forceRefresh?: boolean;
}): Promise<{mediaBlobs: Partial<Record<AssetSlotId, LoadedCloudMedia>>; quotaExceeded: boolean}> {
  if (!db) return {mediaBlobs: {}, quotaExceeded: false};
  if (!options?.forceRefresh && readQuotaBackoffUntil() > Date.now()) {
    return {mediaBlobs: {}, quotaExceeded: true};
  }

  const targetIds = options?.assetIds || ALL_CLOUD_ASSET_IDS;
  const mediaBlobs: Partial<Record<AssetSlotId, LoadedCloudMedia>> = {};
  let quotaHit = false;

  const loaded = await Promise.all(
    targetIds.map(async id => {
      try {
        const media = await fetchMediaAssetFromCloud(id, {forceRefresh: options?.forceRefresh});
        return {id, media};
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
        }
        return {id, media: null};
      }
    }),
  );

  for (const item of loaded) {
    if (item.media) {
      mediaBlobs[item.id] = item.media;
    }
  }
  return {mediaBlobs, quotaExceeded: quotaHit || readQuotaBackoffUntil() > Date.now()};
}

export interface CloudPortfolioLoadResult {
  hasCloudDoc: boolean;
  portfolio: PortfolioData | null;
  mediaBlobs: Record<string, LoadedCloudMedia>;
  quotaExceeded?: boolean;
}

export async function readCachedCloudPortfolio(): Promise<CloudPortfolioLoadResult | null> {
  try {
    const rawDoc = readCloudDocCacheRaw();
    if (!rawDoc) return null;
    const assetIds = extractAssetIdsFromPortfolioDoc(rawDoc);
    const mediaBlobs: Record<string, LoadedCloudMedia> = {};
    const resolvedUrls: Record<string, string> = {};

    if (assetIds.length > 0) {
      const cachedEntries = await Promise.all(
        assetIds.map(async id => ({id, rec: await readCachedMedia(id)})),
      );
      for (const {id, rec} of cachedEntries) {
        if (rec && rec.blob) {
          const url = cacheBlobUrl(id, rec.version || 'v0', rec.blob);
          mediaBlobs[id] = {
            url,
            blob: rec.blob,
            fileName: rec.fileName || id,
            mimeType: rec.mimeType || 'application/octet-stream',
          };
          resolvedUrls[id] = url;
        }
      }
    }

    const portfolio = fromFirestorePortfolioDoc(rawDoc, resolvedUrls);
    return {hasCloudDoc: true, portfolio, mediaBlobs};
  } catch {
    return null;
  }
}

export async function fetchCloudPortfolio(options?: {
  skipMedia?: boolean;
  forceRefresh?: boolean;
}): Promise<CloudPortfolioLoadResult> {
  if (!db) return {hasCloudDoc: false, portfolio: null, mediaBlobs: {}};

  const backoffUntil = readQuotaBackoffUntil();
  if (!options?.forceRefresh && backoffUntil > Date.now()) {
    const cached = await readCachedCloudPortfolio();
    if (cached?.hasCloudDoc && cached.portfolio) {
      return {...cached, quotaExceeded: true};
    }
    return {hasCloudDoc: false, portfolio: null, mediaBlobs: {}, quotaExceeded: true};
  }

  const prevCache = readCloudDocCacheRaw();
  const prevFetchedAt = typeof prevCache?._fetchedAtMs === 'number' ? prevCache._fetchedAtMs : 0;
  if (!options?.forceRefresh && prevCache && Date.now() - prevFetchedAt < CLOUD_CACHE_TTL_MS) {
    const cached = await readCachedCloudPortfolio();
    if (cached?.hasCloudDoc && cached.portfolio) {
      const expectedAssets = extractAssetIdsFromPortfolioDoc(prevCache);
      const hasAllMedia =
        options?.skipMedia || expectedAssets.every(id => Boolean(cached.mediaBlobs[id]));
      if (hasAllMedia) {
        return cached;
      }
    }
  }

  const docPath = 'portfolio/main';
  let snap;
  try {
    snap = await getDoc(doc(db, 'portfolio', 'main'));
  } catch (err) {
    if (isFirestoreQuotaError(err)) {
      markQuotaBackoff();
      const cached = await readCachedCloudPortfolio();
      if (cached?.hasCloudDoc && cached.portfolio) {
        return {...cached, quotaExceeded: true};
      }
      return {hasCloudDoc: false, portfolio: null, mediaBlobs: {}, quotaExceeded: true};
    }
    handleFirestoreError(err, OperationType.GET, docPath);
  }
  clearQuotaBackoff();
  if (!snap.exists()) {
    clearCloudDocCache();
    return {hasCloudDoc: false, portfolio: null, mediaBlobs: {}};
  }

  const rawDoc = snap.data() as Record<string, unknown>;
  const nextDocVersion = getTimestampVersion(rawDoc.updatedAt);
  const prevDocVersion = typeof prevCache?._docVersion === 'string' ? prevCache._docVersion : '';
  const docVersionUnchanged = Boolean(
    !options?.forceRefresh && prevDocVersion && prevDocVersion === nextDocVersion,
  );
  saveCloudDocCache(rawDoc, nextDocVersion);
  const assetIdsToLoad = extractAssetIdsFromPortfolioDoc(rawDoc);

  const mediaBlobs: Record<string, LoadedCloudMedia> = {};
  const resolvedUrls: Record<string, string> = {};

  if (!options?.skipMedia && assetIdsToLoad.length > 0) {
    const loaded = await Promise.all(
      assetIdsToLoad.map(async id => {
        if (docVersionUnchanged) {
          const cachedRec = await readCachedMedia(id);
          if (cachedRec && cachedRec.blob) {
            const url = cacheBlobUrl(id, cachedRec.version || 'v0', cachedRec.blob);
            return {
              id,
              media: {
                url,
                blob: cachedRec.blob,
                fileName: cachedRec.fileName || id,
                mimeType: cachedRec.mimeType || 'application/octet-stream',
              } satisfies LoadedCloudMedia,
            };
          }
        }
        return {id, media: await fetchMediaAssetFromCloud(id)};
      }),
    );
    for (const item of loaded) {
      if (item.media) {
        mediaBlobs[item.id] = item.media;
        resolvedUrls[item.id] = item.media.url;
      }
    }
  }

  const portfolio = fromFirestorePortfolioDoc(rawDoc, resolvedUrls);
  return {hasCloudDoc: true, portfolio, mediaBlobs};
}

export async function savePortfolioToCloud(portfolio: PortfolioData): Promise<void> {
  if (!db) return;
  const uid = requireAdminUid();
  const body = toFirestorePortfolioBody(portfolio);
  const ref = doc(db, 'portfolio', 'main');
  const path = 'portfolio/main';

  let existing;
  try {
    existing = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!existing.exists()) {
    try {
      await setDoc(ref, {
        ...body,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        fields: body.fields,
        links: body.links,
        contact: body.contact,
        brandLogo: body.brandLogo,
        worksJson: body.worksJson,
        reelsJson: body.reelsJson,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }

  saveCloudDocCache({
    ...body,
    updatedAt: portfolio.updatedAt || new Date().toISOString(),
  });
}

export async function uploadMediaToCloud(
  assetId: AssetSlotId,
  rawBlob: Blob,
  fileName: string,
  mimeType: string,
  kind: 'image' | 'video' | 'audio',
): Promise<{url: string; fileName: string}> {
  if (!db) {
    throw new Error('Cloud database is not configured.');
  }
  const uid = requireAdminUid();
  const sanitized = await sanitizeBlobForCloud(rawBlob, mimeType);
  const blob = sanitized.blob;
  const cleanMime = sanitized.mimeType.slice(0, 100);
  const cleanName = (fileName || assetId).trim().slice(0, 160) || assetId;

  if (blob.size <= 0 || blob.size > CLOUD_MAX_BYTE_LENGTH) {
    throw new Error(`File "${cleanName}" exceeds the 14MB cloud storage limit.`);
  }

  const buffer = await blob.arrayBuffer();
  const base64 = uint8ToBase64(new Uint8Array(buffer));
  const dataUrl = `data:${cleanMime};base64,${base64}`;
  const isInline = dataUrl.length <= CLOUD_INLINE_MAX_CHARS;
  const chunks = isInline ? [] : splitBase64IntoChunks(base64, CLOUD_CHUNK_SIZE_CHARS);

  if (chunks.length > CLOUD_MAX_CHUNKS) {
    throw new Error(`File "${cleanName}" exceeds maximum cloud chunk count.`);
  }

  const assetRef = doc(db, 'media_assets', assetId);
  const assetPath = `media_assets/${assetId}`;

  let prevSnap;
  try {
    prevSnap = await getDoc(assetRef);
  } catch (err) {
    if (isFirestoreQuotaError(err)) markQuotaBackoff();
    handleFirestoreError(err, OperationType.GET, assetPath);
  }

  const prevChunkCount = prevSnap.exists()
    ? Number((prevSnap.data() as Record<string, unknown>).chunkCount || 0)
    : 0;

  if (!prevSnap.exists()) {
    try {
      await setDoc(assetRef, {
        assetId,
        kind,
        mimeType: cleanMime,
        fileName: cleanName,
        byteLength: blob.size,
        chunkCount: chunks.length,
        inlineDataUrl: isInline ? dataUrl : '',
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) markQuotaBackoff();
      handleFirestoreError(err, OperationType.CREATE, assetPath);
    }
  } else {
    try {
      await updateDoc(assetRef, {
        kind,
        mimeType: cleanMime,
        fileName: cleanName,
        byteLength: blob.size,
        chunkCount: chunks.length,
        inlineDataUrl: isInline ? dataUrl : '',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (isFirestoreQuotaError(err)) markQuotaBackoff();
      handleFirestoreError(err, OperationType.UPDATE, assetPath);
    }
  }

  for (let i = 0; i < chunks.length; i++) {
    const chunkRef = doc(db, 'media_assets', assetId, 'chunks', String(i));
    const chunkPath = `${assetPath}/chunks/${i}`;
    let chunkSnap;
    try {
      chunkSnap = await getDoc(chunkRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, chunkPath);
    }
    if (!chunkSnap.exists()) {
      try {
        await setDoc(chunkRef, {
          index: i,
          data: chunks[i],
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, chunkPath);
      }
    } else {
      try {
        await updateDoc(chunkRef, {
          data: chunks[i],
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, chunkPath);
      }
    }
  }

  // Delete stale extra chunks if previous asset had more chunks
  for (let i = chunks.length; i < prevChunkCount; i++) {
    const chunkPath = `${assetPath}/chunks/${i}`;
    try {
      await deleteDoc(doc(db, 'media_assets', assetId, 'chunks', String(i)));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, chunkPath);
    }
  }

  // Re-read timestamp version and cache blob locally
  const updatedSnap = await getDoc(assetRef);
  const version = getTimestampVersion(updatedSnap.data()?.updatedAt);
  await writeCachedMedia(assetId, {version, mimeType: cleanMime, fileName: cleanName, blob});
  const url = cacheBlobUrl(assetId, version, blob);
  return {url, fileName: cleanName};
}

export async function deleteMediaFromCloud(assetId: AssetSlotId): Promise<void> {
  if (!db) return;
  requireAdminUid();
  const assetRef = doc(db, 'media_assets', assetId);
  const assetPath = `media_assets/${assetId}`;

  let snap;
  try {
    snap = await getDoc(assetRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, assetPath);
  }

  if (snap.exists()) {
    const chunkCount = Number((snap.data() as Record<string, unknown>).chunkCount || 0);
    for (let i = 0; i < chunkCount; i++) {
      try {
        await deleteDoc(doc(db, 'media_assets', assetId, 'chunks', String(i)));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `${assetPath}/chunks/${i}`);
      }
    }
    try {
      await deleteDoc(assetRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, assetPath);
    }
  }
  await removeCachedMedia(assetId);
}

export async function resetPortfolioInCloud(): Promise<void> {
  if (!db) return;
  requireAdminUid();
  for (const id of ALL_CLOUD_ASSET_IDS) {
    await deleteMediaFromCloud(id);
  }
  clearCloudDocCache();
}
