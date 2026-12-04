import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Lock,
  LogOut,
  Music,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Type,
  Upload,
  Video,
  Volume2,
} from 'lucide-react';
import {onAuthStateChanged, signInWithPopup, signOut, type User} from 'firebase/auth';
import {
  createDefaultPortfolio,
  DEFAULT_BACKGROUND_MUSIC,
  DEFAULT_BRAND_LOGO,
  DEFAULT_CONTACT,
  DEFAULT_REELS,
  DEFAULT_WORKS,
  extractYouTubeId,
  FIELD_DEFS,
  getHeroFontOption,
  HERO_FONT_OPTIONS,
  type HeroFontId,
  isReelFilled,
  normalizeHeroFont,
  normalizeMusicVolume,
  PortfolioBrandLogo,
  PortfolioContact,
  PortfolioData,
  PortfolioFields,
  PortfolioLinks,
  REEL_SLOT_COUNT,
} from './portfolioConfig.ts';
import SocialMetaSection from './SocialMetaSection.tsx';
import {formatVolumePercent} from './ambientAudio.ts';
import {
  buildBackupBundle,
  clearAdminVault,
  dataUrlToStoredMedia,
  loadAdminVault,
  type PortfolioBackupBundle,
  syncServerPortfolioIntoVault,
} from './adminVault.ts';
import {
  isPortfolioAtFactoryDefaults,
  hydratePortfolioFromVault,
  planVaultRestore,
  type StoredMediaEntry,
} from './vaultSync.ts';
import {notifyPortfolioUpdated} from './portfolioSyncBus.ts';
import {
  ADMIN_SECTIONS,
  type AdminSectionId,
  isAdminSectionVisible,
  isEditableTargetElement,
  resolveNextAdminSection,
} from './adminSections.ts';
import {
  auth,
  googleProvider,
  isAuthorizedPortfolioAdmin,
  isFirebaseConfigured,
  PORTFOLIO_ADMIN_EMAIL,
} from './firebase.ts';
import {
  deleteMediaFromCloud,
  fetchAllMediaFromCloud,
  fetchCloudPortfolio,
  hasCloudQuotaBackoff,
  isFirestoreQuotaError,
  readCachedCloudPortfolio,
  resetPortfolioInCloud,
  uploadMediaToCloud,
} from './portfolioCloud.ts';
import {
  type AssetSlotId,
  reelAssetId,
  sanitizeClientDisplayUrl,
  workAssetId,
} from './portfolioCloudHelpers.ts';
import {
  computeInstagramDrawRect,
  ImageFitMode,
  INSTAGRAM_POST_HEIGHT,
  INSTAGRAM_POST_WIDTH,
  resolveOutputImageFormat,
  shouldNormalizeImageDimensions,
  titleFromFilename,
} from './worksManager.ts';

async function loadImageSource(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(bitmap, dx, dy, dw, dh),
        cleanup: () => bitmap.close(),
      };
    } catch {}
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      draw: (ctx, dx, dy, dw, dh) => ctx.drawImage(img, dx, dy, dw, dh),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function prepareInstagramImageUpload(
  file: File,
  fitMode: ImageFitMode,
): Promise<{file: File; dimensions: string}> {
  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/') || mime === 'image/gif') {
    return {file, dimensions: ''};
  }

  const source = await loadImageSource(file);
  try {
    const dimLabel = `${INSTAGRAM_POST_WIDTH}×${INSTAGRAM_POST_HEIGHT}`;
    if (!shouldNormalizeImageDimensions(source.width, source.height)) {
      return {file, dimensions: dimLabel};
    }

    const canvas = document.createElement('canvas');
    canvas.width = INSTAGRAM_POST_WIDTH;
    canvas.height = INSTAGRAM_POST_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {file, dimensions: ''};
    }

    ctx.fillStyle = '#0a0a0b';
    ctx.fillRect(0, 0, INSTAGRAM_POST_WIDTH, INSTAGRAM_POST_HEIGHT);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const rect = computeInstagramDrawRect(source.width, source.height, fitMode);
    source.draw(ctx, rect.dx, rect.dy, rect.dw, rect.dh);

    const format = resolveOutputImageFormat(mime);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        result => (result ? resolve(result) : reject(new Error('Failed to format image to 1080×1350.'))),
        format.mime,
        0.92,
      );
    });

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'instagram-post';
    const formattedFile = new File([blob], `${baseName}${format.ext}`, {
      type: format.mime,
      lastModified: file.lastModified,
    });
    return {file: formattedFile, dimensions: dimLabel};
  } finally {
    source.cleanup();
  }
}

interface AuthStatus {
  needsSetup: boolean;
  envManaged: boolean;
  authenticated: boolean;
}

function BackendBrandMark({
  brandLogo,
  brandName,
}: {
  brandLogo?: PortfolioBrandLogo | null;
  brandName?: string;
}) {
  const customSrc = sanitizeClientDisplayUrl(brandLogo?.src);
  const isCustomLogo = Boolean(brandLogo?.custom);
  const hasCustom = Boolean(isCustomLogo && customSrc);
  const label = (brandName ?? '').trim();

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      {hasCustom ? (
        <img
          src={customSrc}
          alt={label || 'Brand logo'}
          className="h-6 max-w-[130px] w-auto object-contain shrink-0"
        />
      ) : !isCustomLogo ? (
        <svg viewBox="0 0 22 18" className="w-5 h-4 fill-[#f4f1ea] shrink-0" aria-hidden="true">
          <path d="M11 0l11 18h-6.2L11 9.6 6.2 18H0z" />
        </svg>
      ) : null}
      {label.length > 0 && (
        <span className="text-base font-semibold tracking-[0.1em] truncate">{label}</span>
      )}
    </div>
  );
}

export default function AdminApp() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [publicBrand, setPublicBrand] = useState<{
    brandLogo: PortfolioBrandLogo;
    brandName: string;
  }>({
    brandLogo: {...DEFAULT_BRAND_LOGO},
    brandName: '',
  });
  const [token, setToken] = useState<string>('');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [firebaseUser, setFirebaseUser] = useState<User | null>(() => auth?.currentUser ?? null);
  const [firebaseReady, setFirebaseReady] = useState<boolean>(() => !auth);
  const [googleBusy, setGoogleBusy] = useState(false);

  const [portfolio, setPortfolio] = useState<PortfolioData | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<number | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [uploadingReelSlot, setUploadingReelSlot] = useState<number | null>(null);
  const [restoringVault, setRestoringVault] = useState(false);
  const [syncingCloudMedia, setSyncingCloudMedia] = useState(false);
  const [vaultSavedAt, setVaultSavedAt] = useState('');
  const [cloudSyncedAt, setCloudSyncedAt] = useState('');
  const [cloudQuotaExceeded, setCloudQuotaExceeded] = useState<boolean>(() => hasCloudQuotaBackoff());
  const [imageFitMode, setImageFitMode] = useState<ImageFitMode>('cover');
  const [dragOver, setDragOver] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [activeSection, setActiveSection] = useState<AdminSectionId>('all');

  const tabButtonRefs = useRef<Partial<Record<AdminSectionId, HTMLButtonElement | null>>>({});
  const bulkInputRef = useRef<HTMLInputElement | null>(null);
  const slotInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const reelInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSlotRef = useRef<number>(-1);
  const pendingReelSlotRef = useRef<number>(-1);
  const restoredSessionRef = useRef(false);
  const cloudAutoRecoveredRef = useRef(false);
  const tokenRef = useRef<string>('');
  const firebaseUserRef = useRef<User | null>(auth?.currentUser ?? null);
  const tokenExchangePromiseRef = useRef<Promise<string> | null>(null);

  const cloudAvailable = isFirebaseConfigured();
  const isCloudAdmin = isAuthorizedPortfolioAdmin(firebaseUser);
  const isAuthenticated = Boolean(token || isCloudAdmin);

  tokenRef.current = token;
  firebaseUserRef.current = firebaseUser;

  useEffect(() => {
    if (!isAuthenticated || !portfolio) return;
    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const targetEl = e.target as {tagName?: string; isContentEditable?: boolean} | null;
      const next = resolveNextAdminSection(activeSection, e.key, {
        inTabList: false,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        isEditableTarget: isEditableTargetElement(targetEl),
      });
      if (!next) return;
      e.preventDefault();
      setActiveSection(next);
      requestAnimationFrame(() => tabButtonRefs.current[next]?.focus({preventScroll: true}));
    };
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [isAuthenticated, portfolio, activeSection]);

  const ensureServerToken = useCallback(async (forceRefresh = false): Promise<string> => {
    if (!forceRefresh && tokenRef.current) {
      return tokenRef.current;
    }
    const currentUser = firebaseUserRef.current;
    if (!currentUser || !isAuthorizedPortfolioAdmin(currentUser)) {
      return tokenRef.current || '';
    }
    if (!forceRefresh && tokenExchangePromiseRef.current) {
      return tokenExchangePromiseRef.current;
    }

    const run = (async () => {
      try {
        const idToken = await currentUser.getIdToken(forceRefresh);
        if (!idToken) return '';
        const res = await fetch('/api/admin/firebase-login', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({idToken}),
        });
        if (!res.ok) return '';
        const body = (await res.json()) as {token?: string};
        if (typeof body?.token === 'string' && body.token) {
          tokenRef.current = body.token;
          setToken(body.token);
          setAuthStatus(prev => (prev ? {...prev, authenticated: true} : prev));
          return body.token;
        }
        return '';
      } catch {
        return '';
      } finally {
        tokenExchangePromiseRef.current = null;
      }
    })();

    tokenExchangePromiseRef.current = run;
    return run;
  }, []);

  const authorizedServerFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response | null> => {
      const activeToken = await ensureServerToken(false);
      if (!activeToken) return null;

      const buildHeaders = (tok: string): Headers => {
        const headers = new Headers(init.headers);
        headers.set('Authorization', `Bearer ${tok}`);
        return headers;
      };

      let res = await fetch(input, {...init, headers: buildHeaders(activeToken)});
      if (res.status === 401 && isAuthorizedPortfolioAdmin(firebaseUserRef.current)) {
        const refreshed = await ensureServerToken(true);
        if (refreshed) {
          res = await fetch(input, {...init, headers: buildHeaders(refreshed)});
        }
      }
      return res;
    },
    [ensureServerToken],
  );

  useEffect(() => {
    const firebaseAuth = auth;
    if (!firebaseAuth) {
      setFirebaseReady(true);
      return;
    }
    const unsub = onAuthStateChanged(firebaseAuth, user => {
      if (user && !isAuthorizedPortfolioAdmin(user)) {
        setAuthError(
          `Signed in as ${user.email || 'unknown account'}. Only ${PORTFOLIO_ADMIN_EMAIL} can manage cloud sync.`,
        );
        void signOut(firebaseAuth);
        firebaseUserRef.current = null;
        setFirebaseUser(null);
      } else {
        firebaseUserRef.current = user;
        setFirebaseUser(user);
        if (user && !tokenRef.current) {
          void ensureServerToken(false);
        }
      }
      setFirebaseReady(true);
    });
    return unsub;
  }, [ensureServerToken]);

  const syncMediaUploadToCloud = async (
    assetId: AssetSlotId,
    blob: Blob,
    fileName: string,
    mimeType: string,
    kind: 'image' | 'video' | 'audio',
  ): Promise<{url: string; fileName: string; quotaHit: boolean} | null> => {
    if (!isCloudAdmin) return null;
    try {
      const res = await uploadMediaToCloud(assetId, blob, fileName, mimeType, kind);
      setCloudQuotaExceeded(false);
      setCloudSyncedAt(new Date().toISOString());
      return {...res, quotaHit: false};
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        setCloudQuotaExceeded(true);
        return {url: '', fileName, quotaHit: true};
      }
      throw err;
    }
  };

  const syncMediaDeleteFromCloud = async (assetId: AssetSlotId): Promise<{quotaHit: boolean}> => {
    if (!isCloudAdmin) return {quotaHit: false};
    try {
      await deleteMediaFromCloud(assetId);
      setCloudQuotaExceeded(false);
      setCloudSyncedAt(new Date().toISOString());
      return {quotaHit: false};
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        setCloudQuotaExceeded(true);
        return {quotaHit: true};
      }
      throw err;
    }
  };

  const normalizeServerPortfolio = (raw: PortfolioData): PortfolioData => ({
    ...raw,
    heroFont: normalizeHeroFont(raw.heroFont),
    backgroundMusic: {
      src: raw.backgroundMusic?.custom ? raw.backgroundMusic.src || '' : '',
      fileName: raw.backgroundMusic?.custom ? raw.backgroundMusic.fileName || '' : '',
      custom: Boolean(raw.backgroundMusic?.custom),
      volume: normalizeMusicVolume(raw.backgroundMusic?.volume, DEFAULT_BACKGROUND_MUSIC.volume),
    },
    reels:
      Array.isArray(raw.reels) && raw.reels.length === REEL_SLOT_COUNT
        ? raw.reels
        : DEFAULT_REELS.map(r => ({...r})),
  });

  const fetchPortfolio = useCallback(async () => {
    const activeToken = await ensureServerToken(false);
    const [serverRes, vault] = await Promise.all([
      fetch('/api/portfolio', {cache: 'no-store'}).catch(() => null),
      loadAdminVault(),
    ]);

    setCloudQuotaExceeded(hasCloudQuotaBackoff());

    let data: PortfolioData = createDefaultPortfolio();
    if (serverRes && serverRes.ok) {
      const raw = (await serverRes.json()) as PortfolioData;
      data = normalizeServerPortfolio(raw);
    }

    let latest: PortfolioData = data;
    let pushedToServer = false;
    let recoveredLogoEntry: StoredMediaEntry | null = null;
    let recoveredMusicEntry: StoredMediaEntry | null = null;

    // 1. Restore from browser IndexedDB vault onto Express server if server started clean
    const plan = planVaultRestore(data, vault);
    if (
      activeToken &&
      !restoredSessionRef.current &&
      vault &&
      (plan.restoreLogo ||
        plan.restoreMusic ||
        plan.restoreWorkSlots.length > 0 ||
        plan.restoreReelSlots.length > 0 ||
        plan.restoreText)
    ) {
      restoredSessionRef.current = true;
      setRestoringVault(true);
      try {
        if (plan.restoreLogo && vault.logoMedia?.blob) {
          const logoRes = await authorizedServerFetch('/api/portfolio/logo', {
            method: 'POST',
            headers: {
              'Content-Type': vault.logoMedia.mimeType || 'image/png',
              'X-File-Name': encodeURIComponent(vault.logoMedia.fileName || 'brand-logo.png'),
            },
            body: vault.logoMedia.blob,
          });
          if (logoRes?.ok) {
            const logoBody = await logoRes.json();
            latest = normalizeServerPortfolio(logoBody.portfolio);
            pushedToServer = true;
          }
        }

        if (plan.restoreMusic && vault.musicMedia?.blob) {
          const musicRes = await authorizedServerFetch('/api/portfolio/music', {
            method: 'POST',
            headers: {
              'Content-Type': vault.musicMedia.mimeType || 'audio/mpeg',
              'X-File-Name': encodeURIComponent(vault.musicMedia.fileName || 'background-music.mp3'),
            },
            body: vault.musicMedia.blob,
          });
          if (musicRes?.ok) {
            const musicBody = await musicRes.json();
            latest = normalizeServerPortfolio(musicBody.portfolio);
            pushedToServer = true;
          }
        }

        for (const slot of plan.restoreWorkSlots) {
          const media = vault.workMedia?.[slot];
          if (!media?.blob) continue;
          const upRes = await authorizedServerFetch(`/api/portfolio/upload/${slot}`, {
            method: 'POST',
            headers: {
              'Content-Type': media.mimeType || 'application/octet-stream',
              'X-File-Name': encodeURIComponent(media.fileName || `work-${slot + 1}`),
            },
            body: media.blob,
          });
          if (upRes?.ok) {
            const upBody = await upRes.json();
            latest = normalizeServerPortfolio(upBody.portfolio);
            pushedToServer = true;
          }
        }

        for (const slot of plan.restoreReelSlots) {
          const media = vault.reelMedia?.[slot];
          if (!media?.blob) continue;
          const reelRes = await authorizedServerFetch(`/api/portfolio/reel/${slot}/thumbnail`, {
            method: 'POST',
            headers: {
              'Content-Type': media.mimeType || 'image/png',
              'X-File-Name': encodeURIComponent(media.fileName || `reel-${slot + 1}.png`),
            },
            body: media.blob,
          });
          if (reelRes?.ok) {
            const reelBody = await reelRes.json();
            latest = normalizeServerPortfolio(reelBody.portfolio);
            pushedToServer = true;
          }
        }

        if (plan.restoreText) {
          const textRes = await authorizedServerFetch('/api/portfolio', {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              fields: vault.portfolio.fields,
              heroFont: normalizeHeroFont(vault.portfolio.heroFont),
              links: vault.portfolio.links,
              contact: vault.portfolio.contact || DEFAULT_CONTACT,
              backgroundMusic: {
                volume: normalizeMusicVolume(
                  vault.portfolio.backgroundMusic?.volume,
                  DEFAULT_BACKGROUND_MUSIC.volume,
                ),
              },
              works: vault.portfolio.works.map(w => ({slot: w.slot, title: w.title})),
              reels: (vault.portfolio.reels || DEFAULT_REELS).map(r => ({
                slot: r.slot,
                title: r.title,
                caption: r.caption,
                youtubeUrl: r.youtubeUrl,
              })),
            }),
          });
          if (textRes?.ok) {
            const textBody = await textRes.json();
            latest = normalizeServerPortfolio(textBody.portfolio);
            pushedToServer = true;
          }
        }
        if (pushedToServer) {
          setStatusMessage('Synced your saved logo, audio, works, reels, and text to live frontend.');
        }
      } finally {
        setRestoringVault(false);
      }
    } else if (!activeToken && vault?.portfolio) {
      if (isPortfolioAtFactoryDefaults(data)) {
        const hydratedVault = hydratePortfolioFromVault(vault);
        if (hydratedVault) latest = hydratedVault;
      }
    }

    // 2. If server + vault are still at factory defaults and Google Admin is signed in,
    // recover any previously uploaded media/data from cache or Firebase once per session.
    if (
      activeToken &&
      isPortfolioAtFactoryDefaults(latest) &&
      isAuthorizedPortfolioAdmin(firebaseUserRef.current) &&
      !cloudAutoRecoveredRef.current
    ) {
      cloudAutoRecoveredRef.current = true;
      try {
        const cachedCloud = await readCachedCloudPortfolio().catch(() => null);
        let cloudPortfolio = cachedCloud?.portfolio || null;
        let cloudBlobs: Partial<Record<AssetSlotId, {blob: Blob; fileName: string; mimeType: string}>> =
          cachedCloud?.mediaBlobs || {};

        if (!hasCloudQuotaBackoff()) {
          const [cloudDocRes, cloudMediaRes] = await Promise.all([
            fetchCloudPortfolio({forceRefresh: false, skipMedia: true}).catch(() => null),
            fetchAllMediaFromCloud({forceRefresh: false}).catch(() => null),
          ]);
          if (cloudDocRes?.quotaExceeded || cloudMediaRes?.quotaExceeded) {
            setCloudQuotaExceeded(true);
          }
          if (cloudDocRes?.portfolio && !isPortfolioAtFactoryDefaults(cloudDocRes.portfolio)) {
            cloudPortfolio = cloudDocRes.portfolio;
          }
          if (cloudMediaRes?.mediaBlobs) {
            cloudBlobs = {...cloudBlobs, ...cloudMediaRes.mediaBlobs};
          }
        }

        const logoBlob = cloudBlobs['logo'];
        if (logoBlob?.blob) {
          const res = await authorizedServerFetch('/api/portfolio/logo', {
            method: 'POST',
            headers: {
              'Content-Type': logoBlob.mimeType || 'image/png',
              'X-File-Name': encodeURIComponent(logoBlob.fileName || 'brand-logo.png'),
            },
            body: logoBlob.blob,
          });
          if (res?.ok) {
            const body = await res.json();
            latest = normalizeServerPortfolio(body.portfolio);
            recoveredLogoEntry = {
              blob: logoBlob.blob,
              fileName: logoBlob.fileName,
              mimeType: logoBlob.mimeType,
            };
            pushedToServer = true;
          }
        }

        const musicBlob = cloudBlobs['music'];
        if (musicBlob?.blob) {
          const res = await authorizedServerFetch('/api/portfolio/music', {
            method: 'POST',
            headers: {
              'Content-Type': musicBlob.mimeType || 'audio/mpeg',
              'X-File-Name': encodeURIComponent(musicBlob.fileName || 'background-music.mp3'),
            },
            body: musicBlob.blob,
          });
          if (res?.ok) {
            const body = await res.json();
            latest = normalizeServerPortfolio(body.portfolio);
            recoveredMusicEntry = {
              blob: musicBlob.blob,
              fileName: musicBlob.fileName,
              mimeType: musicBlob.mimeType,
            };
            pushedToServer = true;
          }
        }

        for (let slot = 0; slot < 8; slot++) {
          const m = cloudBlobs[workAssetId(slot)];
          if (!m?.blob) continue;
          const res = await authorizedServerFetch(`/api/portfolio/upload/${slot}`, {
            method: 'POST',
            headers: {
              'Content-Type': m.mimeType || 'application/octet-stream',
              'X-File-Name': encodeURIComponent(m.fileName || `work-${slot + 1}`),
            },
            body: m.blob,
          });
          if (res?.ok) {
            const body = await res.json();
            latest = normalizeServerPortfolio(body.portfolio);
            pushedToServer = true;
          }
        }

        for (let slot = 0; slot < REEL_SLOT_COUNT; slot++) {
          const m = cloudBlobs[reelAssetId(slot)];
          if (!m?.blob) continue;
          const res = await authorizedServerFetch(`/api/portfolio/reel/${slot}/thumbnail`, {
            method: 'POST',
            headers: {
              'Content-Type': m.mimeType || 'image/png',
              'X-File-Name': encodeURIComponent(m.fileName || `reel-${slot + 1}.png`),
            },
            body: m.blob,
          });
          if (res?.ok) {
            const body = await res.json();
            latest = normalizeServerPortfolio(body.portfolio);
            pushedToServer = true;
          }
        }

        if (cloudPortfolio && !isPortfolioAtFactoryDefaults(cloudPortfolio)) {
          const textRes = await authorizedServerFetch('/api/portfolio', {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              fields: cloudPortfolio.fields,
              heroFont: normalizeHeroFont(cloudPortfolio.heroFont),
              links: cloudPortfolio.links,
              contact: cloudPortfolio.contact || DEFAULT_CONTACT,
              works: (cloudPortfolio.works || []).map(w => ({slot: w.slot, title: w.title})),
              reels: (cloudPortfolio.reels || DEFAULT_REELS).map(r => ({
                slot: r.slot,
                title: r.title,
                caption: r.caption,
                youtubeUrl: r.youtubeUrl,
              })),
            }),
          });
          if (textRes?.ok) {
            const body = await textRes.json();
            latest = normalizeServerPortfolio(body.portfolio);
            pushedToServer = true;
          }
        }

        if (pushedToServer) {
          setStatusMessage('Recovered and synced your previously uploaded portfolio media to live frontend.');
        }
      } catch (err) {
        if (isFirestoreQuotaError(err)) {
          setCloudQuotaExceeded(true);
        }
      }
    }

    setPortfolio(latest);
    setPublicBrand({
      brandLogo: latest.brandLogo || {...DEFAULT_BRAND_LOGO},
      brandName: latest.fields?.logo ?? 'VANTE',
    });
    setDirty(false);
    const synced = await syncServerPortfolioIntoVault(latest, {
      ...(recoveredLogoEntry ? {logoMedia: recoveredLogoEntry} : {}),
      ...(recoveredMusicEntry ? {musicMedia: recoveredMusicEntry} : {}),
    });
    setVaultSavedAt(synced.savedAt);
    if (pushedToServer) {
      notifyPortfolioUpdated(latest.updatedAt);
    }
  }, [authorizedServerFetch, ensureServerToken]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [authRes, portRes] = await Promise.all([
          fetch('/api/auth/status', {cache: 'no-store'}),
          fetch('/api/portfolio', {cache: 'no-store'}),
        ]);
        const data = (await authRes.json()) as AuthStatus;
        if (active) {
          if (portRes.ok) {
            const pData = (await portRes.json()) as PortfolioData;
            if (pData) {
              setPublicBrand({
                brandLogo: pData.brandLogo || {...DEFAULT_BRAND_LOGO},
                brandName: pData.fields?.logo ?? '',
              });
            }
          }
          setCloudQuotaExceeded(hasCloudQuotaBackoff());
          setAuthStatus(data);
        }
      } catch {
        if (active) setAuthError('Unable to reach backend server.');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const activeBrandName = (portfolio?.fields?.logo ?? publicBrand.brandName).trim();
    document.title = activeBrandName ? `${activeBrandName} — Portfolio Backend` : 'Portfolio Backend';
  }, [portfolio?.fields?.logo, publicBrand.brandName]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchPortfolio().catch(err => {
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load portfolio.');
      });
    }
  }, [isAuthenticated, fetchPortfolio]);

  const handleGoogleSignIn = async () => {
    if (!auth) {
      setAuthError('Firebase Cloud Sync is not configured.');
      return;
    }
    setAuthError('');
    setErrorMessage('');
    setGoogleBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!isAuthorizedPortfolioAdmin(cred.user)) {
        const wrongEmail = cred.user?.email || 'this account';
        await signOut(auth);
        setAuthError(
          `Signed in as ${wrongEmail}. Please sign in with ${PORTFOLIO_ADMIN_EMAIL} to edit your portfolio.`,
        );
        return;
      }
      firebaseUserRef.current = cred.user;
      setFirebaseUser(cred.user);
      await ensureServerToken(false);
      setStatusMessage(
        `Google Media Sync active (${cred.user.email}). All changes and uploads sync directly to the live website.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authStatus) return;
    setAuthError('');
    if (authStatus.needsSetup) {
      if (passcode.length < 6) {
        setAuthError('Passcode must be at least 6 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setAuthError('Passcodes do not match.');
        return;
      }
    } else if (!passcode) {
      setAuthError('Please enter your admin passcode.');
      return;
    }

    setAuthBusy(true);
    try {
      const endpoint = authStatus.needsSetup ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({passcode}),
      });
      const body = await res.json();
      if (!res.ok) {
        setAuthError(body?.error || 'Authentication failed.');
        return;
      }
      setToken(body.token);
      setPasscode('');
      setConfirmPasscode('');
      setAuthStatus({...authStatus, needsSetup: false, authenticated: true});
    } catch {
      setAuthError('Network error while contacting backend.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    restoredSessionRef.current = false;
    cloudAutoRecoveredRef.current = false;
    tokenExchangePromiseRef.current = null;
    tokenRef.current = '';
    firebaseUserRef.current = null;
    setToken('');
    if (auth?.currentUser) {
      try {
        await signOut(auth);
      } catch {}
    }
    setFirebaseUser(null);
    setPortfolio(null);
    setDirty(false);
    setVaultSavedAt('');
    setCloudSyncedAt('');
    setStatusMessage('');
    setErrorMessage('');
  };

  const updateField = (key: keyof PortfolioFields, val: string) => {
    setPortfolio(prev => {
      if (!prev) return prev;
      return {...prev, fields: {...prev.fields, [key]: val}};
    });
    setDirty(true);
    setStatusMessage('');
  };

  const updateLink = (key: keyof PortfolioLinks, val: string) => {
    setPortfolio(prev => {
      if (!prev) return prev;
      return {...prev, links: {...prev.links, [key]: val}};
    });
    setDirty(true);
    setStatusMessage('');
  };

  const updateContact = (key: keyof PortfolioContact, val: string) => {
    setPortfolio(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        contact: {...(prev.contact || DEFAULT_CONTACT), [key]: val},
      };
    });
    setDirty(true);
    setStatusMessage('');
  };

  const updateWorkTitle = (slot: number, title: string) => {
    setPortfolio(prev => {
      if (!prev) return prev;
      const works = prev.works.map(w => (w.slot === slot ? {...w, title} : w));
      return {...prev, works};
    });
    setDirty(true);
    setStatusMessage('');
  };

  const updateReelField = (
    slot: number,
    key: 'title' | 'caption' | 'youtubeUrl',
    value: string,
  ) => {
    setPortfolio(prev => {
      if (!prev) return prev;
      const base =
        Array.isArray(prev.reels) && prev.reels.length === REEL_SLOT_COUNT
          ? prev.reels
          : DEFAULT_REELS;
      const reels = base.map((r, idx) => (idx === slot ? {...r, [key]: value} : r));
      return {...prev, reels};
    });
    setDirty(true);
    setStatusMessage('');
  };

  const updateHeroFont = (heroFont: HeroFontId) => {
    const normalized = normalizeHeroFont(heroFont);
    setPortfolio(prev => {
      if (!prev) return prev;
      return {...prev, heroFont: normalized};
    });
    setDirty(true);
    setStatusMessage('');
  };

  const updateMusicVolume = (volume: number) => {
    const normalized = normalizeMusicVolume(volume, DEFAULT_BACKGROUND_MUSIC.volume);
    setPortfolio(prev => {
      if (!prev) return prev;
      const currentMusic = prev.backgroundMusic || DEFAULT_BACKGROUND_MUSIC;
      return {
        ...prev,
        backgroundMusic: {
          ...currentMusic,
          volume: normalized,
        },
      };
    });
    setDirty(true);
    setStatusMessage('');
  };

  const handleSaveChanges = async () => {
    if (!portfolio || !isAuthenticated) return;
    setSaving(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const musicVolume = normalizeMusicVolume(
        portfolio.backgroundMusic?.volume,
        DEFAULT_BACKGROUND_MUSIC.volume,
      );
      const heroFont = normalizeHeroFont(portfolio.heroFont);
      let nextPortfolio: PortfolioData = {
        ...portfolio,
        heroFont,
        backgroundMusic: {
          ...(portfolio.backgroundMusic || DEFAULT_BACKGROUND_MUSIC),
          volume: musicVolume,
        },
        updatedAt: new Date().toISOString(),
      };
      const res = await authorizedServerFetch('/api/portfolio', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          fields: portfolio.fields,
          heroFont,
          links: portfolio.links,
          contact: portfolio.contact || DEFAULT_CONTACT,
          backgroundMusic: {volume: musicVolume},
          works: portfolio.works.map(w => ({slot: w.slot, title: w.title})),
          reels: (portfolio.reels || DEFAULT_REELS).map(r => ({
            slot: r.slot,
            title: r.title,
            caption: r.caption,
            youtubeUrl: r.youtubeUrl,
          })),
        }),
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || 'Failed to save changes.');
          return;
        }
        nextPortfolio = normalizeServerPortfolio(body.portfolio);
      }

      setPortfolio(nextPortfolio);
      setPublicBrand({
        brandLogo: nextPortfolio.brandLogo || {...DEFAULT_BRAND_LOGO},
        brandName: nextPortfolio.fields?.logo ?? 'VANTE',
      });
      setDirty(false);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio);
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        'All text, links, and volume settings saved to server and synced to live website (no Firebase quota used).',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error while saving changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadMusic = async (file: File) => {
    if (!isAuthenticated || !portfolio) return;
    if (file.size > 15 * 1024 * 1024) {
      setErrorMessage(`Audio file "${file.name}" exceeds the 15MB limit.`);
      return;
    }
    setUploadingMusic(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const currentVolume = normalizeMusicVolume(
        portfolio.backgroundMusic?.volume,
        DEFAULT_BACKGROUND_MUSIC.volume,
      );
      let nextMusic = {
        src: portfolio.backgroundMusic?.src || '',
        fileName: file.name,
        custom: true,
        volume: currentVolume,
      };
      let savedOnServer = false;

      const res = await authorizedServerFetch('/api/portfolio/music', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'audio/mpeg',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || `Failed to upload audio "${file.name}".`);
          return;
        }
        nextMusic = {
          ...body.portfolio.backgroundMusic,
          volume: currentVolume,
        };
        savedOnServer = true;
      }

      const cloudRes = await syncMediaUploadToCloud(
        'music',
        file,
        file.name,
        file.type || 'audio/mpeg',
        'audio',
      );
      if (cloudRes && !cloudRes.quotaHit && !savedOnServer && cloudRes.url) {
        nextMusic = {
          src: cloudRes.url,
          fileName: cloudRes.fileName,
          custom: true,
          volume: currentVolume,
        };
      } else if (!savedOnServer && (!cloudRes || cloudRes.quotaHit)) {
        nextMusic = {
          src: URL.createObjectURL(file),
          fileName: file.name,
          custom: true,
          volume: currentVolume,
        };
      }

      const nextPortfolio: PortfolioData = {
        ...portfolio,
        backgroundMusic: nextMusic,
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {
        musicMedia: {
          blob: file,
          fileName: file.name,
          mimeType: file.type || 'audio/mpeg',
        },
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudRes?.quotaHit
          ? `Audio "${file.name}" saved to server & vault (Firebase media quota reached for today).`
          : `Background audio "${file.name}" published to homepage Music button.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : `Network error uploading audio "${file.name}".`,
      );
    } finally {
      setUploadingMusic(false);
    }
  };

  const handleResetMusic = async () => {
    if (!isAuthenticated || !portfolio) return;
    setUploadingMusic(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const currentVolume = normalizeMusicVolume(
        portfolio.backgroundMusic?.volume,
        DEFAULT_BACKGROUND_MUSIC.volume,
      );
      let nextMusic = {
        ...DEFAULT_BACKGROUND_MUSIC,
        volume: currentVolume,
      };

      const res = await authorizedServerFetch('/api/portfolio/music', {
        method: 'DELETE',
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || 'Could not reset background music.');
          return;
        }
        nextMusic = {
          ...body.portfolio.backgroundMusic,
          volume: currentVolume,
        };
      }

      const cloudDel = await syncMediaDeleteFromCloud('music');
      const nextPortfolio: PortfolioData = {
        ...portfolio,
        backgroundMusic: nextMusic,
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {clearMusic: true});
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudDel.quotaHit
          ? 'Background music restored to built-in calm chords on server & vault (Firebase media quota reached for today).'
          : 'Background music restored to built-in calm chords.',
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Network error while resetting background music.',
      );
    } finally {
      setUploadingMusic(false);
    }
  };

  const uploadFileToSlot = async (slot: number, file: File): Promise<boolean> => {
    if (!isAuthenticated || !portfolio) return false;
    setUploadingSlot(slot);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const prepared = await prepareInstagramImageUpload(file, imageFitMode);
      const uploadFile = prepared.file;
      const isImg = (uploadFile.type || '').startsWith('image/');
      const kind: 'image' | 'video' = isImg ? 'image' : 'video';

      let nextWork = {
        ...portfolio.works[slot],
        kind,
        custom: true,
        fileName: uploadFile.name,
        title:
          dirty && portfolio.works[slot].title.trim()
            ? portfolio.works[slot].title
            : titleFromFilename(file.name),
      };
      let updatedSnapshot: PortfolioData | null = null;
      let savedOnServer = false;

      const res = await authorizedServerFetch(`/api/portfolio/upload/${slot}`, {
        method: 'POST',
        headers: {
          'Content-Type': uploadFile.type || 'application/octet-stream',
          'X-File-Name': encodeURIComponent(uploadFile.name),
        },
        body: uploadFile,
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || `Failed to upload "${file.name}".`);
          return false;
        }
        updatedSnapshot = normalizeServerPortfolio(body.portfolio);
        const serverSlot = updatedSnapshot.works[slot];
        nextWork = {
          ...serverSlot,
          title:
            dirty && portfolio.works[slot].title.trim().length > 0 && portfolio.works[slot].title !== serverSlot.title
              ? portfolio.works[slot].title
              : serverSlot.title,
        };
        savedOnServer = true;
      }

      const cloudMedia = await syncMediaUploadToCloud(
        workAssetId(slot),
        uploadFile,
        uploadFile.name,
        uploadFile.type || 'application/octet-stream',
        kind,
      );
      if (cloudMedia && !cloudMedia.quotaHit && !savedOnServer && cloudMedia.url) {
        nextWork.src = cloudMedia.url;
      } else if (!savedOnServer && (!cloudMedia || cloudMedia.quotaHit)) {
        nextWork.src = URL.createObjectURL(uploadFile);
      }

      const nextPortfolio: PortfolioData = {
        ...(updatedSnapshot || portfolio),
        fields: portfolio.fields,
        links: portfolio.links,
        contact: portfolio.contact,
        brandLogo: updatedSnapshot?.brandLogo || portfolio.brandLogo,
        backgroundMusic: portfolio.backgroundMusic || updatedSnapshot?.backgroundMusic,
        reels: portfolio.reels,
        works: (updatedSnapshot?.works || portfolio.works).map(w =>
          w.slot === slot ? nextWork : w,
        ),
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {
        workMediaSlot: {
          slot,
          entry: {
            blob: uploadFile,
            fileName: uploadFile.name,
            mimeType: uploadFile.type || 'application/octet-stream',
          },
        },
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      const dimSuffix = prepared.dimensions ? ` (${prepared.dimensions})` : '';
      setStatusMessage(
        cloudMedia?.quotaHit
          ? `Uploaded "${file.name}"${dimSuffix} to Slot ${slot + 1} on server & vault (Firebase media quota reached for today).`
          : `Uploaded "${file.name}"${dimSuffix} to Slot ${slot + 1}.`,
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setErrorMessage(msg || `Network error uploading "${file.name}".`);
      return false;
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleBulkFiles = async (fileList: FileList | null) => {
    if (!portfolio || !fileList) return;
    const files = Array.from(fileList).filter(
      f => f.type.startsWith('image/') || f.type.startsWith('video/'),
    );
    if (!files.length) {
      setErrorMessage('Choose image (PNG, JPG, WebP, GIF) or video (MP4, WebM, MOV) files.');
      return;
    }
    let nextSlot = portfolio.works.findIndex(w => !w.custom);
    if (nextSlot < 0) nextSlot = 0;

    let uploaded = 0;
    for (let i = 0; i < Math.min(files.length, portfolio.works.length); i++) {
      const targetSlot = (nextSlot + i) % portfolio.works.length;
      const ok = await uploadFileToSlot(targetSlot, files[i]);
      if (ok) uploaded++;
    }
    if (uploaded > 0) {
      setStatusMessage(
        `Published ${uploaded} ${uploaded === 1 ? 'work' : 'works'} to your live portfolio.`,
      );
    }
  };

  const handleResetSlot = async (slot: number) => {
    if (!isAuthenticated || !portfolio) return;
    setErrorMessage('');
    setStatusMessage('');
    try {
      let nextSlot = {...DEFAULT_WORKS[slot]};
      const res = await authorizedServerFetch(`/api/portfolio/work/${slot}`, {
        method: 'DELETE',
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || 'Could not reset slot.');
          return;
        }
        nextSlot = body.portfolio.works[slot];
      }

      const cloudDel = await syncMediaDeleteFromCloud(workAssetId(slot));

      const nextPortfolio: PortfolioData = {
        ...portfolio,
        works: portfolio.works.map(w => (w.slot === slot ? nextSlot : w)),
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {
        workMediaSlot: {slot, entry: null},
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudDel.quotaHit
          ? `Slot ${slot + 1} restored to default on server & vault (Firebase media quota reached).`
          : `Slot ${slot + 1} restored to default.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error while resetting slot.');
    }
  };

  const handleUploadLogo = async (file: File) => {
    if (!isAuthenticated || !portfolio) return;
    setUploadingLogo(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      let nextLogo: PortfolioBrandLogo = {
        src: portfolio.brandLogo?.src || '',
        fileName: file.name,
        custom: true,
      };
      let savedOnServer = false;

      const res = await authorizedServerFetch('/api/portfolio/logo', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'image/png',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || `Failed to upload logo "${file.name}".`);
          return;
        }
        nextLogo = body.portfolio.brandLogo;
        savedOnServer = true;
      }

      const cloudLogo = await syncMediaUploadToCloud(
        'logo',
        file,
        file.name,
        file.type || 'image/png',
        'image',
      );
      if (cloudLogo && !cloudLogo.quotaHit && !savedOnServer && cloudLogo.url) {
        nextLogo = {src: cloudLogo.url, fileName: cloudLogo.fileName, custom: true};
      } else if (!savedOnServer && (!cloudLogo || cloudLogo.quotaHit)) {
        nextLogo = {src: URL.createObjectURL(file), fileName: file.name, custom: true};
      }

      const nextPortfolio: PortfolioData = {
        ...portfolio,
        brandLogo: nextLogo,
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      setPublicBrand(prev => ({
        ...prev,
        brandLogo: nextLogo || {...DEFAULT_BRAND_LOGO},
      }));
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {
        logoMedia: {
          blob: file,
          fileName: file.name,
          mimeType: file.type || 'image/png',
        },
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudLogo?.quotaHit
          ? `Brand logo "${file.name}" saved to server & vault (Firebase media quota reached for today).`
          : `Brand logo "${file.name}" published and synced to frontend & backend.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : `Network error uploading logo "${file.name}".`);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    if (!isAuthenticated || !portfolio) return;
    setUploadingLogo(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      let nextLogo: PortfolioBrandLogo = {...DEFAULT_BRAND_LOGO};
      const res = await authorizedServerFetch('/api/portfolio/logo', {
        method: 'DELETE',
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || 'Could not reset top-left logo.');
          return;
        }
        nextLogo = body.portfolio.brandLogo;
      }

      const cloudDel = await syncMediaDeleteFromCloud('logo');

      const nextPortfolio: PortfolioData = {
        ...portfolio,
        brandLogo: nextLogo,
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      setPublicBrand(prev => ({
        ...prev,
        brandLogo: nextLogo || {...DEFAULT_BRAND_LOGO},
      }));
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {clearLogo: true});
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudDel.quotaHit
          ? 'Brand logo restored to default mark on server & vault (Firebase media quota reached).'
          : 'Brand logo restored to default mark.',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error while resetting logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleUploadReelThumbnail = async (slot: number, file: File) => {
    if (!isAuthenticated || !portfolio) return;
    setUploadingReelSlot(slot);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const baseReels =
        Array.isArray(portfolio.reels) && portfolio.reels.length === REEL_SLOT_COUNT
          ? portfolio.reels
          : DEFAULT_REELS;
      const currentReel = baseReels[slot];
      let nextReel = {
        ...currentReel,
        thumbnailFileName: file.name,
      };
      let savedOnServer = false;

      const res = await authorizedServerFetch(`/api/portfolio/reel/${slot}/thumbnail`, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'image/png',
          'X-File-Name': encodeURIComponent(file.name),
        },
        body: file,
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || `Failed to upload thumbnail "${file.name}".`);
          return;
        }
        const serverReel = body.portfolio.reels[slot];
        nextReel = {
          ...serverReel,
          title: currentReel.title.trim() ? currentReel.title : serverReel.title,
          caption: currentReel.caption.trim() ? currentReel.caption : serverReel.caption,
          youtubeUrl: currentReel.youtubeUrl.trim() ? currentReel.youtubeUrl : serverReel.youtubeUrl,
        };
        savedOnServer = true;
      }

      const cloudThumb = await syncMediaUploadToCloud(
        reelAssetId(slot),
        file,
        file.name,
        file.type || 'image/png',
        'image',
      );
      if (cloudThumb && !cloudThumb.quotaHit && !savedOnServer && cloudThumb.url) {
        nextReel.thumbnailSrc = cloudThumb.url;
      } else if (!savedOnServer && (!cloudThumb || cloudThumb.quotaHit)) {
        nextReel.thumbnailSrc = URL.createObjectURL(file);
      }

      const nextPortfolio: PortfolioData = {
        ...portfolio,
        reels: baseReels.map((r, idx) => (idx === slot ? nextReel : r)),
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {
        reelMediaSlot: {
          slot,
          entry: {
            blob: file,
            fileName: file.name,
            mimeType: file.type || 'image/png',
          },
        },
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudThumb?.quotaHit
          ? `Uploaded Showreel ${slot + 1} thumbnail "${file.name}" to server & vault (Firebase media quota reached).`
          : `Uploaded Showreel ${slot + 1} thumbnail "${file.name}".`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : `Network error uploading thumbnail "${file.name}".`);
    } finally {
      setUploadingReelSlot(null);
    }
  };

  const handleClearReelSlot = async (slot: number) => {
    if (!isAuthenticated || !portfolio) return;
    setUploadingReelSlot(slot);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const baseReels =
        Array.isArray(portfolio.reels) && portfolio.reels.length === REEL_SLOT_COUNT
          ? portfolio.reels
          : DEFAULT_REELS;
      let cleared = {...DEFAULT_REELS[slot], slot};

      const res = await authorizedServerFetch(`/api/portfolio/reel/${slot}`, {
        method: 'DELETE',
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || `Could not clear Reel ${slot + 1}.`);
          return;
        }
        cleared = body.portfolio.reels[slot];
      }

      const cloudDel = await syncMediaDeleteFromCloud(reelAssetId(slot));

      const nextPortfolio: PortfolioData = {
        ...portfolio,
        reels: baseReels.map((r, idx) => (idx === slot ? cleared : r)),
        updatedAt: new Date().toISOString(),
      };

      setPortfolio(nextPortfolio);
      const synced = await syncServerPortfolioIntoVault(nextPortfolio, {
        reelMediaSlot: {slot, entry: null},
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(nextPortfolio.updatedAt);
      setStatusMessage(
        cloudDel.quotaHit
          ? `Showreel slot ${slot + 1} cleared on server & vault (Firebase media quota reached).`
          : `Showreel slot ${slot + 1} cleared.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : `Network error clearing Showreel ${slot + 1}.`);
    } finally {
      setUploadingReelSlot(null);
    }
  };

  const handleExportBackup = async () => {
    if (!portfolio) return;
    setErrorMessage('');
    setStatusMessage('');
    try {
      const bundle = await buildBackupBundle(portfolio);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `vante-portfolio-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setStatusMessage('Full portfolio backup downloaded with logo, audio, works, reels, and text.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export backup.');
    }
  };

  const handleImportBackup = async (file: File) => {
    if (!isAuthenticated) return;
    setRestoringVault(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Partial<PortfolioBackupBundle>;
      if (!parsed || parsed.version !== 1 || !parsed.portfolio) {
        throw new Error('Invalid backup file format.');
      }
      let latest: PortfolioData = normalizeServerPortfolio(parsed.portfolio);
      let logoEntry: StoredMediaEntry | null = null;
      let savedOnServer = false;
      if (parsed.logoMedia?.dataUrl) {
        logoEntry = await dataUrlToStoredMedia(parsed.logoMedia);
        const logoRes = await authorizedServerFetch('/api/portfolio/logo', {
          method: 'POST',
          headers: {
            'Content-Type': logoEntry.mimeType || 'image/png',
            'X-File-Name': encodeURIComponent(logoEntry.fileName || 'brand-logo.png'),
          },
          body: logoEntry.blob,
        });
        if (logoRes?.ok) {
          const logoBody = await logoRes.json();
          latest = normalizeServerPortfolio(logoBody.portfolio);
          savedOnServer = true;
        }
        const cl = await syncMediaUploadToCloud(
          'logo',
          logoEntry.blob,
          logoEntry.fileName,
          logoEntry.mimeType,
          'image',
        );
        if (cl && !cl.quotaHit && !savedOnServer && cl.url) {
          latest = {...latest, brandLogo: {src: cl.url, fileName: cl.fileName, custom: true}};
        }
      } else if (parsed.portfolio.brandLogo && !parsed.portfolio.brandLogo.custom) {
        const logoRes = await authorizedServerFetch('/api/portfolio/logo', {method: 'DELETE'});
        if (logoRes?.ok) {
          const logoBody = await logoRes.json();
          latest = normalizeServerPortfolio(logoBody.portfolio);
          savedOnServer = true;
        }
        await syncMediaDeleteFromCloud('logo');
      }

      let musicEntry: StoredMediaEntry | null = null;
      const targetMusicVol = normalizeMusicVolume(
        parsed.portfolio.backgroundMusic?.volume,
        DEFAULT_BACKGROUND_MUSIC.volume,
      );
      if (parsed.musicMedia?.dataUrl) {
        musicEntry = await dataUrlToStoredMedia(parsed.musicMedia);
        const musicRes = await authorizedServerFetch('/api/portfolio/music', {
          method: 'POST',
          headers: {
            'Content-Type': musicEntry.mimeType || 'audio/mpeg',
            'X-File-Name': encodeURIComponent(musicEntry.fileName || 'background-music.mp3'),
          },
          body: musicEntry.blob,
        });
        if (musicRes?.ok) {
          const musicBody = await musicRes.json();
          latest = normalizeServerPortfolio(musicBody.portfolio);
          savedOnServer = true;
        }
        const cl = await syncMediaUploadToCloud(
          'music',
          musicEntry.blob,
          musicEntry.fileName,
          musicEntry.mimeType,
          'audio',
        );
        if (cl && !cl.quotaHit && !savedOnServer && cl.url) {
          latest = {
            ...latest,
            backgroundMusic: {
              src: cl.url,
              fileName: cl.fileName,
              custom: true,
              volume: targetMusicVol,
            },
          };
        }
      } else if (parsed.portfolio.backgroundMusic && !parsed.portfolio.backgroundMusic.custom) {
        const musicRes = await authorizedServerFetch('/api/portfolio/music', {method: 'DELETE'});
        if (musicRes?.ok) {
          const musicBody = await musicRes.json();
          latest = normalizeServerPortfolio(musicBody.portfolio);
          savedOnServer = true;
        }
        await syncMediaDeleteFromCloud('music');
      }

      const workMedia = parsed.workMedia || {};
      const nextWorkEntries: Record<number, StoredMediaEntry> = {};
      for (let slot = 0; slot < 8; slot++) {
        const payload = workMedia[String(slot)];
        const targetWork = parsed.portfolio.works?.[slot];
        if (payload?.dataUrl) {
          const entry = await dataUrlToStoredMedia(payload);
          nextWorkEntries[slot] = entry;
          const upRes = await authorizedServerFetch(`/api/portfolio/upload/${slot}`, {
            method: 'POST',
            headers: {
              'Content-Type': entry.mimeType || 'application/octet-stream',
              'X-File-Name': encodeURIComponent(entry.fileName || `work-${slot + 1}`),
            },
            body: entry.blob,
          });
          if (upRes?.ok) {
            const upBody = await upRes.json();
            latest = normalizeServerPortfolio(upBody.portfolio);
            savedOnServer = true;
          }
          const cl = await syncMediaUploadToCloud(
            workAssetId(slot),
            entry.blob,
            entry.fileName,
            entry.mimeType,
            entry.mimeType.startsWith('image/') ? 'image' : 'video',
          );
          if (cl && !cl.quotaHit && !savedOnServer && cl.url) {
            latest = {
              ...latest,
              works: latest.works.map(w => (w.slot === slot ? {...w, src: cl.url, custom: true} : w)),
            };
          }
        } else if (targetWork && !targetWork.custom) {
          await authorizedServerFetch(`/api/portfolio/work/${slot}`, {method: 'DELETE'});
          await syncMediaDeleteFromCloud(workAssetId(slot));
        }
      }

      const reelMedia = parsed.reelMedia || {};
      for (let slot = 0; slot < REEL_SLOT_COUNT; slot++) {
        const payload = reelMedia[String(slot)];
        const targetReel = parsed.portfolio.reels?.[slot];
        if (payload?.dataUrl) {
          const entry = await dataUrlToStoredMedia(payload);
          const upRes = await authorizedServerFetch(`/api/portfolio/reel/${slot}/thumbnail`, {
            method: 'POST',
            headers: {
              'Content-Type': entry.mimeType || 'image/png',
              'X-File-Name': encodeURIComponent(entry.fileName || `reel-${slot + 1}.png`),
            },
            body: entry.blob,
          });
          if (upRes?.ok) {
            const upBody = await upRes.json();
            latest = normalizeServerPortfolio(upBody.portfolio);
            savedOnServer = true;
          }
          const cl = await syncMediaUploadToCloud(
            reelAssetId(slot),
            entry.blob,
            entry.fileName,
            entry.mimeType,
            'image',
          );
          if (cl && !cl.quotaHit && !savedOnServer && cl.url) {
            latest = {
              ...latest,
              reels: (latest.reels || DEFAULT_REELS).map(r =>
                r.slot === slot ? {...r, thumbnailSrc: cl.url} : r,
              ),
            };
          }
        } else if (targetReel && !targetReel.thumbnailSrc) {
          await authorizedServerFetch(`/api/portfolio/reel/${slot}`, {method: 'DELETE'});
          await syncMediaDeleteFromCloud(reelAssetId(slot));
        }
      }

      const putRes = await authorizedServerFetch('/api/portfolio', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          fields: parsed.portfolio.fields,
          heroFont: normalizeHeroFont(parsed.portfolio.heroFont),
          links: parsed.portfolio.links,
          contact: parsed.portfolio.contact || DEFAULT_CONTACT,
          backgroundMusic: {volume: targetMusicVol},
          works: (parsed.portfolio.works || []).map(w => ({slot: w.slot, title: w.title})),
          reels: (parsed.portfolio.reels || DEFAULT_REELS).map(r => ({
            slot: r.slot,
            title: r.title,
            caption: r.caption,
            youtubeUrl: r.youtubeUrl,
          })),
        }),
      });
      if (putRes) {
        if (!putRes.ok) {
          if (putRes.status === 401) await handleSignOut();
          const errBody = await putRes.json().catch(() => ({}));
          throw new Error(errBody?.error || 'Failed to restore portfolio copy.');
        }
        const putBody = await putRes.json();
        latest = normalizeServerPortfolio(putBody.portfolio);
      }

      setPortfolio(latest);
      setPublicBrand({
        brandLogo: latest.brandLogo || {...DEFAULT_BRAND_LOGO},
        brandName: latest.fields?.logo ?? 'VANTE',
      });
      setDirty(false);
      await clearAdminVault();
      const synced = await syncServerPortfolioIntoVault(latest, {
        logoMedia: logoEntry,
        clearLogo: !latest.brandLogo?.custom,
        musicMedia: musicEntry,
        clearMusic: !latest.backgroundMusic?.custom,
      });
      setVaultSavedAt(synced.savedAt);
      notifyPortfolioUpdated(latest.updatedAt);
      setStatusMessage('Backup restored across server, local vault, and media cloud.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to import backup file.');
    } finally {
      setRestoringVault(false);
    }
  };

  const handleRestoreMediaFromCloud = async () => {
    if (!isAuthenticated || !portfolio) return;
    setSyncingCloudMedia(true);
    setErrorMessage('');
    setStatusMessage('');
    try {
      const [{mediaBlobs, quotaExceeded}, cloudDocRes] = await Promise.all([
        fetchAllMediaFromCloud({forceRefresh: true}),
        fetchCloudPortfolio({forceRefresh: true, skipMedia: true}).catch(() => null),
      ]);
      setCloudQuotaExceeded(Boolean(quotaExceeded || cloudDocRes?.quotaExceeded));
      let latest = portfolio;
      let restoredCount = 0;

      const logoMedia = mediaBlobs['logo'];
      let nextLogoEntry: StoredMediaEntry | null = null;
      if (logoMedia) {
        restoredCount++;
        nextLogoEntry = {
          blob: logoMedia.blob,
          fileName: logoMedia.fileName,
          mimeType: logoMedia.mimeType,
        };
        const res = await authorizedServerFetch('/api/portfolio/logo', {
          method: 'POST',
          headers: {
            'Content-Type': logoMedia.mimeType || 'image/png',
            'X-File-Name': encodeURIComponent(logoMedia.fileName || 'brand-logo.png'),
          },
          body: logoMedia.blob,
        });
        if (res?.ok) {
          const body = await res.json();
          latest = normalizeServerPortfolio(body.portfolio);
        } else if (!res) {
          latest = {
            ...latest,
            brandLogo: {src: logoMedia.url, fileName: logoMedia.fileName, custom: true},
          };
        }
      }

      const musicMedia = mediaBlobs['music'];
      let nextMusicEntry: StoredMediaEntry | null = null;
      if (musicMedia) {
        restoredCount++;
        nextMusicEntry = {
          blob: musicMedia.blob,
          fileName: musicMedia.fileName,
          mimeType: musicMedia.mimeType,
        };
        const currentVolume = normalizeMusicVolume(
          latest.backgroundMusic?.volume,
          DEFAULT_BACKGROUND_MUSIC.volume,
        );
        const res = await authorizedServerFetch('/api/portfolio/music', {
          method: 'POST',
          headers: {
            'Content-Type': musicMedia.mimeType || 'audio/mpeg',
            'X-File-Name': encodeURIComponent(musicMedia.fileName || 'background-music.mp3'),
          },
          body: musicMedia.blob,
        });
        if (res?.ok) {
          const body = await res.json();
          latest = normalizeServerPortfolio(body.portfolio);
          latest.backgroundMusic = {
            ...(latest.backgroundMusic || DEFAULT_BACKGROUND_MUSIC),
            volume: currentVolume,
          };
        } else if (!res) {
          latest = {
            ...latest,
            backgroundMusic: {
              src: musicMedia.url,
              fileName: musicMedia.fileName,
              custom: true,
              volume: currentVolume,
            },
          };
        }
      }

      for (let slot = 0; slot < 8; slot++) {
        const m = mediaBlobs[workAssetId(slot)];
        if (!m) continue;
        restoredCount++;
        const res = await authorizedServerFetch(`/api/portfolio/upload/${slot}`, {
          method: 'POST',
          headers: {
            'Content-Type': m.mimeType || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(m.fileName || `work-${slot + 1}`),
          },
          body: m.blob,
        });
        if (res?.ok) {
          const body = await res.json();
          latest = normalizeServerPortfolio(body.portfolio);
        } else if (!res) {
          const kind: 'image' | 'video' = (m.mimeType || '').startsWith('image/') ? 'image' : 'video';
          latest = {
            ...latest,
            works: latest.works.map(w =>
              w.slot === slot ? {...w, src: m.url, kind, custom: true, fileName: m.fileName} : w,
            ),
          };
        }
      }

      for (let slot = 0; slot < REEL_SLOT_COUNT; slot++) {
        const m = mediaBlobs[reelAssetId(slot)];
        if (!m) continue;
        restoredCount++;
        const res = await authorizedServerFetch(`/api/portfolio/reel/${slot}/thumbnail`, {
          method: 'POST',
          headers: {
            'Content-Type': m.mimeType || 'image/png',
            'X-File-Name': encodeURIComponent(m.fileName || `reel-${slot + 1}.png`),
          },
          body: m.blob,
        });
        if (res?.ok) {
          const body = await res.json();
          latest = normalizeServerPortfolio(body.portfolio);
        } else if (!res) {
          latest = {
            ...latest,
            reels: (latest.reels || DEFAULT_REELS).map(r =>
              r.slot === slot ? {...r, thumbnailSrc: m.url, thumbnailFileName: m.fileName} : r,
            ),
          };
        }
      }

      if (cloudDocRes?.portfolio && !isPortfolioAtFactoryDefaults(cloudDocRes.portfolio)) {
        const putRes = await authorizedServerFetch('/api/portfolio', {
          method: 'PUT',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            fields: cloudDocRes.portfolio.fields,
            links: cloudDocRes.portfolio.links,
            contact: cloudDocRes.portfolio.contact || DEFAULT_CONTACT,
            works: (cloudDocRes.portfolio.works || []).map(w => ({slot: w.slot, title: w.title})),
            reels: (cloudDocRes.portfolio.reels || DEFAULT_REELS).map(r => ({
              slot: r.slot,
              title: r.title,
              caption: r.caption,
              youtubeUrl: r.youtubeUrl,
            })),
          }),
        });
        if (putRes?.ok) {
          const body = await putRes.json();
          latest = normalizeServerPortfolio(body.portfolio);
          restoredCount = Math.max(restoredCount, 1);
        }
      }

      if (restoredCount > 0) {
        setPortfolio(latest);
        setPublicBrand({
          brandLogo: latest.brandLogo || {...DEFAULT_BRAND_LOGO},
          brandName: latest.fields?.logo ?? 'VANTE',
        });
        const synced = await syncServerPortfolioIntoVault(latest, {
          logoMedia: nextLogoEntry,
          musicMedia: nextMusicEntry,
        });
        setVaultSavedAt(synced.savedAt);
        setCloudSyncedAt(new Date().toISOString());
        notifyPortfolioUpdated(latest.updatedAt);
        setStatusMessage(
          `Restored ${restoredCount} ${restoredCount === 1 ? 'asset' : 'assets'} from Firebase and synced to live website.`,
        );
      } else if (quotaExceeded) {
        setStatusMessage('Firebase daily read quota reached; using existing server and vault media.');
      } else {
        setStatusMessage('No stored media assets found in Firebase.');
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        setCloudQuotaExceeded(true);
        setStatusMessage('Firebase daily read quota reached; your server and local media are safe.');
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to sync media assets from Firebase.',
        );
      }
    } finally {
      setSyncingCloudMedia(false);
    }
  };

  const handleResetAll = async () => {
    if (!isAuthenticated) return;
    setErrorMessage('');
    setStatusMessage('');
    try {
      let resetData = createDefaultPortfolio();
      const res = await authorizedServerFetch('/api/portfolio/reset', {
        method: 'POST',
      });
      if (res) {
        const body = await res.json();
        if (!res.ok) {
          if (res.status === 401) await handleSignOut();
          setErrorMessage(body?.error || 'Could not reset portfolio.');
          return;
        }
        resetData = normalizeServerPortfolio(body.portfolio);
      }
      let quotaHit = false;
      if (isCloudAdmin) {
        try {
          await resetPortfolioInCloud();
          setCloudSyncedAt('');
        } catch (err) {
          if (isFirestoreQuotaError(err)) {
            setCloudQuotaExceeded(true);
            quotaHit = true;
          } else {
            throw err;
          }
        }
      }
      await clearAdminVault();
      setVaultSavedAt('');
      setPortfolio(resetData);
      setPublicBrand({
        brandLogo: resetData.brandLogo || {...DEFAULT_BRAND_LOGO},
        brandName: resetData.fields?.logo ?? 'VANTE',
      });
      setDirty(false);
      setConfirmResetAll(false);
      notifyPortfolioUpdated(resetData.updatedAt);
      setStatusMessage(
        quotaHit
          ? 'Server & local vault restored to default (Firebase media quota reached for today).'
          : 'All text, logo, music, links, reels, and works restored to default.',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error while resetting portfolio.');
    }
  };

  if (!authStatus || !firebaseReady) {
    return (
      <div className="min-h-screen bg-[#0a0a0b] text-[#f4f1ea] flex items-center justify-center p-6 font-['Inter_Tight',system-ui,sans-serif]">
        <p className="font-['IBM_Plex_Mono',monospace] text-xs tracking-widest uppercase text-[#8d8b86]">
          Connecting to portfolio backend...
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#0a0a0b] text-[#f4f1ea] flex flex-col justify-between p-4 sm:p-6 md:p-10 font-['Inter_Tight',system-ui,sans-serif]">
        <header className="flex items-center justify-between gap-3 max-w-5xl w-full mx-auto">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <BackendBrandMark
              brandLogo={publicBrand.brandLogo}
              brandName={publicBrand.brandName}
            />
            <span className="font-['IBM_Plex_Mono',monospace] text-[10px] sm:text-[11px] uppercase tracking-widest text-[#8d8b86] border-l border-[rgba(244,241,234,0.16)] pl-2.5 sm:pl-3 shrink-0">
              Backend
            </span>
          </div>
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 sm:gap-2 h-8 px-3 sm:px-4 rounded-full border border-[rgba(244,241,234,0.35)] text-[11px] sm:text-xs font-medium tracking-wider whitespace-nowrap shrink-0 hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
          >
            View Site <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        </header>

        <main className="w-full max-w-md mx-auto my-auto py-12">
          <div className="rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#111114] p-7 md:p-8 shadow-2xl space-y-5">
            <div>
              <div className="inline-flex items-center gap-2 font-['IBM_Plex_Mono',monospace] text-[11px] uppercase tracking-widest text-[#8d8b86] mb-3">
                <Lock className="w-3.5 h-3.5" />
                {authStatus.needsSetup ? 'First-Run Setup' : 'Admin Access'}
              </div>
              <h1 className="text-2xl font-medium tracking-tight mb-2">
                {authStatus.needsSetup ? 'Set Portfolio Admin Access' : 'Sign In to Portfolio Studio'}
              </h1>
              <p className="text-sm text-[#8d8b86] leading-relaxed">
                Sign in with Google ({PORTFOLIO_ADMIN_EMAIL}) to back up uploaded logo, images, reels, and music media in Firebase, or use passcode to manage text and media directly on the server.
              </p>
            </div>

            {cloudAvailable && (
              <button
                type="button"
                disabled={googleBusy}
                onClick={handleGoogleSignIn}
                className="w-full h-11 rounded-full bg-[#f4f1ea] text-[#0a0a0b] text-xs font-semibold uppercase tracking-widest hover:bg-white transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Cloud className="w-4 h-4" />
                {googleBusy ? 'Connecting Google...' : 'Sign in with Google'}
              </button>
            )}

            <div className="flex items-center gap-3 text-[10.5px] font-['IBM_Plex_Mono',monospace] uppercase tracking-widest text-[#5c5a56]">
              <span className="h-px flex-1 bg-[rgba(244,241,234,0.12)]" />
              <span>Or Passcode</span>
              <span className="h-px flex-1 bg-[rgba(244,241,234,0.12)]" />
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-passcode"
                  className="block font-['IBM_Plex_Mono',monospace] text-[11px] uppercase tracking-wider text-[#8d8b86] mb-1.5"
                >
                  {authStatus.needsSetup ? 'New Passcode (min 6 chars)' : 'Admin Passcode'}
                </label>
                <div className="relative">
                  <input
                    id="admin-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={e => setPasscode(e.target.value)}
                    autoComplete={authStatus.needsSetup ? 'new-password' : 'current-password'}
                    placeholder="Enter passcode"
                    className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.18)] px-3.5 py-2.5 pr-10 text-sm text-[#f4f1ea] placeholder:text-[#5c5a56] focus:outline-none focus:border-[#f4f1ea]"
                  />
                  <button
                    type="button"
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    onClick={() => setShowPasscode(v => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8d8b86] hover:text-[#f4f1ea] p-1"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {authStatus.needsSetup && (
                <div>
                  <label
                    htmlFor="confirm-passcode"
                    className="block font-['IBM_Plex_Mono',monospace] text-[11px] uppercase tracking-wider text-[#8d8b86] mb-1.5"
                  >
                    Confirm Passcode
                  </label>
                  <input
                    id="confirm-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={confirmPasscode}
                    onChange={e => setConfirmPasscode(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Repeat passcode"
                    className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.18)] px-3.5 py-2.5 text-sm text-[#f4f1ea] placeholder:text-[#5c5a56] focus:outline-none focus:border-[#f4f1ea]"
                  />
                </div>
              )}

              {authError && (
                <p role="alert" className="text-xs text-[#ff7b72] bg-[rgba(255,123,114,0.08)] border border-[rgba(255,123,114,0.28)] rounded-md px-3 py-2">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-10 rounded-full border border-[rgba(244,241,234,0.35)] text-[#f4f1ea] text-xs font-semibold uppercase tracking-widest hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
              >
                {authBusy
                  ? 'Verifying...'
                  : authStatus.needsSetup
                    ? 'Claim Backend & Continue'
                    : 'Unlock Backend'}
              </button>
            </form>
          </div>
        </main>

        <footer className="text-center font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]">
          Public portfolio link stays clean for clients at /
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-[#f4f1ea] font-['Inter_Tight',system-ui,sans-serif]">
      <header className="sticky top-0 z-20 bg-[#0a0a0b]/95 backdrop-blur-md border-b border-[rgba(244,241,234,0.12)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-5 md:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <BackendBrandMark
              brandLogo={portfolio?.brandLogo || publicBrand.brandLogo}
              brandName={portfolio?.fields?.logo ?? publicBrand.brandName}
            />
            <span className="hidden sm:inline font-['IBM_Plex_Mono',monospace] text-[11px] uppercase tracking-widest text-[#8d8b86] border-l border-[rgba(244,241,234,0.16)] pl-3 shrink-0">
              Portfolio Backend
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86] mr-1">
              {isCloudAdmin ? (
                <Cloud className="w-3.5 h-3.5 text-[#7ee787]" aria-hidden="true" />
              ) : (
                <CloudOff className="w-3.5 h-3.5 text-[#8d8b86]" aria-hidden="true" />
              )}
              {dirty ? 'Unsaved text edits' : isCloudAdmin ? 'Media Cloud Sync' : 'Server + Local'}
            </span>
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3.5 rounded-full border border-[rgba(244,241,234,0.3)] text-[11px] sm:text-xs font-medium tracking-wide whitespace-nowrap hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
            >
              <span className="hidden sm:inline">Open Public Portfolio</span>
              <span className="sm:hidden">View</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
            <button
              type="button"
              onClick={handleSaveChanges}
              disabled={saving || !portfolio}
              className="inline-flex items-center gap-1.5 h-8 px-3 sm:px-4 rounded-full bg-[#f4f1ea] text-[#0a0a0b] text-[11px] sm:text-xs font-semibold tracking-wide whitespace-nowrap hover:bg-white transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5 shrink-0" />
              {saving ? 'Saving...' : 'Save'}
              <span className="hidden sm:inline">Changes</span>
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className="inline-flex items-center justify-center h-8 w-8 rounded-full border border-[rgba(244,241,234,0.2)] text-[#8d8b86] hover:text-[#f4f1ea] hover:border-[rgba(244,241,234,0.5)] transition-colors shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 md:px-8 py-8 space-y-6">
        {cloudAvailable && !isCloudAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(244,241,234,0.22)] bg-[#141418] px-4 py-3.5">
            <div className="flex items-start gap-2.5 text-xs">
              <CloudOff className="w-4 h-4 text-[#f2cc60] shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-[#f4f1ea]">
                  Connect Google Media Sync for cloud media backup
                </p>
                <p className="text-[#8d8b86] mt-0.5">
                  Sign in with {PORTFOLIO_ADMIN_EMAIL} to back up uploaded logo, images, videos, reel thumbnails, and audio to Firebase. Text edits always save directly to the server without using Firebase quota.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={googleBusy}
              onClick={handleGoogleSignIn}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[#f4f1ea] text-[#0a0a0b] text-xs font-semibold tracking-wide hover:bg-white transition-colors disabled:opacity-50 shrink-0"
            >
              <Cloud className="w-3.5 h-3.5" />
              {googleBusy ? 'Connecting...' : 'Connect Google Sync'}
            </button>
          </div>
        )}

        {cloudQuotaExceeded && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(242,204,96,0.38)] bg-[rgba(242,204,96,0.08)] px-4 py-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-medium text-[#f2cc60]">
                Firebase free daily quota reached for media sync
              </p>
              <p className="text-[#c9c5bd]">
                Text edits, volume settings, and uploads still save normally to your server and local vault. Firebase media cloud backup resumes once daily quota resets.
              </p>
            </div>
            <a
              href="https://console.firebase.google.com/project/united-sentry-jpd8p/firestore/databases/ai-studio-vantecraftinmoti-9fa9b9d3-78c3-4cf3-b209-900c5ab2c3cb/data?openUpgradeDialog=true"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border border-[rgba(242,204,96,0.5)] text-[#f2cc60] font-['IBM_Plex_Mono',monospace] text-[11px] hover:bg-[#f2cc60] hover:text-[#0a0a0b] transition-colors shrink-0"
            >
              Open Firebase Console
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}

        {(statusMessage || errorMessage) && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-['IBM_Plex_Mono',monospace] ${
              errorMessage
                ? 'border-[rgba(255,123,114,0.35)] bg-[rgba(255,123,114,0.08)] text-[#ff938b]'
                : 'border-[rgba(244,241,234,0.22)] bg-[#141418] text-[#f4f1ea]'
            }`}
          >
            <span className="flex items-center gap-2">
              {!errorMessage && <Check className="w-3.5 h-3.5 shrink-0" />}
              {errorMessage || statusMessage}
            </span>
          </div>
        )}

        {!portfolio ? (
          <div className="py-16 text-center font-['IBM_Plex_Mono',monospace] text-xs uppercase tracking-widest text-[#8d8b86]">
            Loading portfolio settings...
          </div>
        ) : (
          <div className="space-y-6">
            {/* Section Switcher Bar with Arrow-Key Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-2">
              <div
                role="tablist"
                aria-label="Portfolio editing sections"
                className="flex flex-wrap items-center gap-1.5"
                onKeyDown={e => {
                  const next = resolveNextAdminSection(activeSection, e.key, {
                    inTabList: true,
                    ctrlKey: e.ctrlKey,
                    metaKey: e.metaKey,
                    shiftKey: e.shiftKey,
                  });
                  if (!next) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setActiveSection(next);
                  tabButtonRefs.current[next]?.focus();
                }}
              >
                {ADMIN_SECTIONS.map(sec => {
                  const isActive = activeSection === sec.id;
                  const activeReelCount = (portfolio.reels || DEFAULT_REELS).filter(r =>
                    isReelFilled(r),
                  ).length;
                  const countBadge =
                    sec.id === 'works'
                      ? String(portfolio.works.length)
                      : sec.id === 'reels'
                        ? `${activeReelCount}/${REEL_SLOT_COUNT}`
                        : null;
                  return (
                    <button
                      key={sec.id}
                      ref={el => {
                        tabButtonRefs.current[sec.id] = el;
                      }}
                      id={sec.tabId}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-controls={sec.panelId}
                      tabIndex={isActive ? 0 : -1}
                      onClick={() => setActiveSection(sec.id)}
                      className={`inline-flex items-center gap-2 h-8 px-3 sm:px-3.5 rounded-lg text-xs font-medium tracking-wide transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f4f1ea] ${
                        isActive
                          ? 'bg-[#f4f1ea] text-[#0a0a0b] font-semibold'
                          : 'text-[#8d8b86] hover:text-[#f4f1ea] hover:bg-[rgba(244,241,234,0.06)]'
                      }`}
                    >
                      <span className="hidden sm:inline">{sec.label}</span>
                      <span className="sm:hidden">{sec.shortLabel}</span>
                      {countBadge && (
                        <span
                          className={`font-['IBM_Plex_Mono',monospace] text-[10px] tabular-nums ${
                            isActive ? 'text-[#0a0a0b]/70' : 'text-[#8d8b86]'
                          }`}
                        >
                          {countBadge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <span className="hidden lg:inline-flex items-center gap-1.5 pr-2 font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-wider text-[#8d8b86]">
                <span>← → Switch Sections</span>
                <span aria-hidden="true">·</span>
                <span>Alt+← → while typing</span>
              </span>
            </div>

            <div
              id={
                (ADMIN_SECTIONS.find(s => s.id === activeSection) || ADMIN_SECTIONS[0]).panelId
              }
              role="tabpanel"
              aria-labelledby={
                (ADMIN_SECTIONS.find(s => s.id === activeSection) || ADMIN_SECTIONS[0]).tabId
              }
              className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
            >
              {/* Left Column: All Site Texts & Links */}
              {isAdminSectionVisible(activeSection, 'copy') && (
                <section
                  aria-label="Website Copy"
                  className={`${
                    activeSection === 'copy'
                      ? 'lg:col-span-12 max-w-3xl w-full mx-auto'
                      : 'lg:col-span-5'
                  } rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-5 md:p-6 space-y-5`}
                >
              <div className="flex items-center justify-between border-b border-[rgba(244,241,234,0.12)] pb-3.5">
                <div>
                  <h2 className="text-base font-medium tracking-tight">Website Copy & Links</h2>
                  <p className="text-xs text-[#8d8b86] mt-0.5">
                    Edit every headline, label, footer text, and button link.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {/* Brand Logo Image + Brand Name Sync Card */}
                <div className="rounded-xl border border-[rgba(244,241,234,0.16)] bg-[#0a0a0b] p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-widest text-[#f4f1ea]">
                      Brand Logo &amp; Name
                    </span>
                    <span className="font-['IBM_Plex_Mono',monospace] text-[10px] text-[#8d8b86]">
                      {portfolio.brandLogo?.custom ? 'Custom Logo Active' : 'Default Mark'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingLogo}
                    onClick={() => {
                      if (logoInputRef.current) {
                        logoInputRef.current.value = '';
                        logoInputRef.current.click();
                      }
                    }}
                    className="w-full flex items-center justify-between gap-3 rounded-lg border border-[rgba(244,241,234,0.14)] bg-[#111114] px-4 py-3 text-left hover:border-[rgba(244,241,234,0.4)] transition-colors"
                    title="Click to upload logo image"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {portfolio.brandLogo?.custom && portfolio.brandLogo?.src ? (
                        <img
                          src={portfolio.brandLogo.src}
                          alt="Brand logo preview"
                          className="h-7 max-w-[140px] object-contain shrink-0"
                        />
                      ) : (
                        <svg viewBox="0 0 22 18" className="w-[22px] h-[18px] fill-[#f4f1ea] shrink-0" aria-hidden="true">
                          <path d="M11 0l11 18h-6.2L11 9.6 6.2 18H0z" />
                        </svg>
                      )}
                      {portfolio.fields.logo.trim().length > 0 && (
                        <span className="text-base font-semibold tracking-[0.09em] truncate">
                          {portfolio.fields.logo}
                        </span>
                      )}
                    </div>
                    <span className="font-['IBM_Plex_Mono',monospace] text-[10px] uppercase tracking-wider text-[#8d8b86] shrink-0">
                      Change
                    </span>
                  </button>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                    className="hidden"
                    onChange={async e => {
                      const f = e.target.files?.[0];
                      if (f) await handleUploadLogo(f);
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => {
                        if (logoInputRef.current) {
                          logoInputRef.current.value = '';
                          logoInputRef.current.click();
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 flex-1 h-8 rounded-full border border-[rgba(244,241,234,0.35)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingLogo ? 'Uploading...' : 'Upload Logo Image'}
                    </button>
                    {portfolio.brandLogo?.custom && (
                      <button
                        type="button"
                        disabled={uploadingLogo}
                        onClick={handleResetLogo}
                        className="h-8 px-3 rounded-full border border-[rgba(244,241,234,0.18)] text-xs font-['IBM_Plex_Mono',monospace] text-[#8d8b86] hover:text-[#f4f1ea] hover:border-[rgba(244,241,234,0.45)] transition-colors disabled:opacity-50"
                      >
                        Reset Logo
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <label
                      htmlFor="field-logo"
                      className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                    >
                      Brand Name Text (shown beside logo · leave blank for logo-only)
                    </label>
                    <input
                      id="field-logo"
                      type="text"
                      maxLength={40}
                      value={portfolio.fields.logo}
                      onChange={e => updateField('logo', e.target.value)}
                      className="w-full rounded-lg bg-[#111114] border border-[rgba(244,241,234,0.16)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                    />
                  </div>
                  <p className="font-['IBM_Plex_Mono',monospace] text-[10.5px] text-[#8d8b86]">
                    PNG · JPG · WebP · GIF · SVG (max 10MB). Syncs across Homepage, Showreel, Footer &amp; Backend.
                  </p>
                </div>

                {/* Homepage Background Music & Volume Card */}
                <div className="rounded-xl border border-[rgba(244,241,234,0.16)] bg-[#0a0a0b] p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-widest text-[#f4f1ea] inline-flex items-center gap-1.5">
                      <Music className="w-3.5 h-3.5" aria-hidden="true" />
                      Homepage Music &amp; Volume
                    </span>
                    <span className="font-['IBM_Plex_Mono',monospace] text-[10px] text-[#8d8b86]">
                      {portfolio.backgroundMusic?.custom ? 'Custom Audio Active' : 'Calm Chords Default'}
                    </span>
                  </div>

                  <div className="rounded-lg border border-[rgba(244,241,234,0.12)] bg-[#111114] px-3.5 py-2.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-[#f4f1ea]">
                        {portfolio.backgroundMusic?.custom && portfolio.backgroundMusic?.fileName
                          ? portfolio.backgroundMusic.fileName
                          : 'Built-in Calm Ambient Chords'}
                      </span>
                      <span className="font-['IBM_Plex_Mono',monospace] text-[10.5px] text-[#8d8b86] shrink-0">
                        Top-right Music button
                      </span>
                    </div>
                    {portfolio.backgroundMusic?.custom &&
                      sanitizeClientDisplayUrl(portfolio.backgroundMusic.src) && (
                        <audio
                          controls
                          preload="metadata"
                          src={sanitizeClientDisplayUrl(portfolio.backgroundMusic.src)}
                          className="w-full h-9"
                        />
                      )}
                  </div>

                  <input
                    ref={audioInputRef}
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac"
                    className="hidden"
                    onChange={async e => {
                      const f = e.target.files?.[0];
                      if (f) await handleUploadMusic(f);
                    }}
                  />

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingMusic}
                      onClick={() => {
                        if (audioInputRef.current) {
                          audioInputRef.current.value = '';
                          audioInputRef.current.click();
                        }
                      }}
                      className="inline-flex items-center justify-center gap-1.5 flex-1 h-8 rounded-full border border-[rgba(244,241,234,0.35)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingMusic ? 'Uploading...' : 'Upload Audio File'}
                    </button>
                    {portfolio.backgroundMusic?.custom && (
                      <button
                        type="button"
                        disabled={uploadingMusic}
                        onClick={handleResetMusic}
                        className="h-8 px-3 rounded-full border border-[rgba(244,241,234,0.18)] text-xs font-['IBM_Plex_Mono',monospace] text-[#8d8b86] hover:text-[#f4f1ea] hover:border-[rgba(244,241,234,0.45)] transition-colors disabled:opacity-50"
                      >
                        Reset to Chords
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="music-volume-slider"
                        className="inline-flex items-center gap-1.5 font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                      >
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Playback Volume
                      </label>
                      <span className="font-['IBM_Plex_Mono',monospace] text-[11px] text-[#f4f1ea] tabular-nums">
                        {formatVolumePercent(portfolio.backgroundMusic?.volume)}
                      </span>
                    </div>
                    <input
                      id="music-volume-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(
                        normalizeMusicVolume(
                          portfolio.backgroundMusic?.volume,
                          DEFAULT_BACKGROUND_MUSIC.volume,
                        ) * 100,
                      )}
                      onChange={e => updateMusicVolume(Number(e.target.value) / 100)}
                      className="w-full accent-[#f4f1ea] cursor-pointer"
                    />
                  </div>

                  <p className="font-['IBM_Plex_Mono',monospace] text-[10.5px] text-[#8d8b86]">
                    MP3 · WAV · OGG · M4A · AAC · FLAC (max 15MB). Click Save Changes above to publish volume edits.
                  </p>
                </div>

                {FIELD_DEFS.filter(def => def.key !== 'logo').map(def => {
                  const selectedHeroFont = getHeroFontOption(portfolio.heroFont);
                  return (
                    <React.Fragment key={def.key}>
                      <div className="space-y-1.5">
                        {def.sec && (
                          <div className="pt-2 pb-1 font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-widest text-[#8d8b86]">
                            {def.sec}
                          </div>
                        )}
                        <label
                          htmlFor={`field-${def.key}`}
                          className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                        >
                          {def.label}
                        </label>
                        {def.multi ? (
                          <textarea
                            id={`field-${def.key}`}
                            rows={2}
                            maxLength={def.maxLength}
                            value={portfolio.fields[def.key]}
                            onChange={e => updateField(def.key, e.target.value)}
                            className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)] resize-y"
                          />
                        ) : (
                          <input
                            id={`field-${def.key}`}
                            type="text"
                            maxLength={def.maxLength}
                            value={portfolio.fields[def.key]}
                            onChange={e => updateField(def.key, e.target.value)}
                            className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                          />
                        )}
                      </div>

                      {def.key === 'l2' && (
                        <div className="rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#0a0a0b] p-3.5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="hero-font-select"
                              className="inline-flex items-center gap-1.5 font-['IBM_Plex_Mono',monospace] text-[11px] text-[#f4f1ea]"
                            >
                              <Type className="w-3.5 h-3.5 text-[#8d8b86]" aria-hidden="true" />
                              Hero Headline Font Style
                            </label>
                            <span className="font-['IBM_Plex_Mono',monospace] text-[10px] text-[#8d8b86]">
                              {selectedHeroFont.category}
                            </span>
                          </div>

                          <select
                            id="hero-font-select"
                            value={selectedHeroFont.id}
                            onChange={e => updateHeroFont(e.target.value as HeroFontId)}
                            className="w-full rounded-lg bg-[#111114] border border-[rgba(244,241,234,0.18)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)] cursor-pointer"
                          >
                            {HERO_FONT_OPTIONS.map(option => (
                              <option key={option.id} value={option.id}>
                                {option.label} — {option.category}
                              </option>
                            ))}
                          </select>

                          <div
                            aria-label="Hero headline font live preview"
                            className="rounded-lg border border-[rgba(244,241,234,0.1)] bg-[#111114] px-4 py-3.5 text-center overflow-hidden"
                          >
                            <div
                              className="text-[#f4f1ea] truncate"
                              style={{
                                fontFamily: selectedHeroFont.fontFamily,
                                fontWeight: selectedHeroFont.fontWeight,
                                letterSpacing: selectedHeroFont.letterSpacing,
                                lineHeight: selectedHeroFont.lineHeight,
                                fontSize: `${Math.round(28 * selectedHeroFont.sizeScale)}px`,
                              }}
                            >
                              {portfolio.fields.l1 || 'CRAFT IN'}
                            </div>
                            <div
                              className="text-[#f4f1ea] truncate mt-1"
                              style={{
                                fontFamily: selectedHeroFont.fontFamily,
                                fontWeight: selectedHeroFont.fontWeight,
                                letterSpacing: selectedHeroFont.letterSpacing,
                                lineHeight: selectedHeroFont.lineHeight,
                                fontSize: `${Math.round(28 * selectedHeroFont.sizeScale)}px`,
                              }}
                            >
                              {portfolio.fields.l2 || 'MOTION'}
                            </div>
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}

                <div className="pt-3 border-t border-[rgba(244,241,234,0.1)] space-y-3">
                  <div className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-widest text-[#8d8b86]">
                    Button & Action Links
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="link-talkUrl"
                      className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                    >
                      Primary Button URL (e.g. mailto:you@domain.com or https://...)
                    </label>
                    <input
                      id="link-talkUrl"
                      type="text"
                      value={portfolio.links.talkUrl}
                      onChange={e => updateLink('talkUrl', e.target.value)}
                      className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="link-menuUrl"
                      className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                    >
                      Menu Button URL
                    </label>
                    <input
                      id="link-menuUrl"
                      type="text"
                      value={portfolio.links.menuUrl}
                      onChange={e => updateLink('menuUrl', e.target.value)}
                      className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="link-showreelUrl"
                      className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                    >
                      Showreel URL
                    </label>
                    <input
                      id="link-showreelUrl"
                      type="text"
                      value={portfolio.links.showreelUrl}
                      onChange={e => updateLink('showreelUrl', e.target.value)}
                      className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-[rgba(244,241,234,0.1)] space-y-3">
                  <div className="font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-widest text-[#8d8b86]">
                    Bottom Navigation, Contact &amp; Copyrights
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="contact-email"
                      className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                    >
                      Contact Email
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      maxLength={120}
                      value={(portfolio.contact || DEFAULT_CONTACT).email}
                      onChange={e => updateContact('email', e.target.value)}
                      className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="contact-phone"
                        className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                      >
                        Phone Number
                      </label>
                      <input
                        id="contact-phone"
                        type="text"
                        maxLength={60}
                        value={(portfolio.contact || DEFAULT_CONTACT).phone}
                        onChange={e => updateContact('phone', e.target.value)}
                        className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="contact-location"
                        className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                      >
                        Location / Availability
                      </label>
                      <input
                        id="contact-location"
                        type="text"
                        maxLength={120}
                        value={(portfolio.contact || DEFAULT_CONTACT).location}
                        onChange={e => updateContact('location', e.target.value)}
                        className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="contact-copyright"
                      className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86]"
                    >
                      Copyright Notice
                    </label>
                    <input
                      id="contact-copyright"
                      type="text"
                      maxLength={160}
                      value={(portfolio.contact || DEFAULT_CONTACT).copyright}
                      onChange={e => updateContact('copyright', e.target.value)}
                      className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                    />
                  </div>
                  {(
                    [
                      {n: 1, labelKey: 'social1Label', urlKey: 'social1Url'},
                      {n: 2, labelKey: 'social2Label', urlKey: 'social2Url'},
                      {n: 3, labelKey: 'social3Label', urlKey: 'social3Url'},
                    ] as const
                  ).map(s => (
                    <div key={s.n} className="grid grid-cols-5 gap-2.5">
                      <div className="col-span-2 space-y-1">
                        <label
                          htmlFor={`contact-${s.labelKey}`}
                          className="block font-['IBM_Plex_Mono',monospace] text-[10.5px] text-[#8d8b86]"
                        >
                          Social {s.n} Name
                        </label>
                        <input
                          id={`contact-${s.labelKey}`}
                          type="text"
                          maxLength={40}
                          value={(portfolio.contact || DEFAULT_CONTACT)[s.labelKey]}
                          onChange={e => updateContact(s.labelKey, e.target.value)}
                          className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                        />
                      </div>
                      <div className="col-span-3 space-y-1">
                        <label
                          htmlFor={`contact-${s.urlKey}`}
                          className="block font-['IBM_Plex_Mono',monospace] text-[10.5px] text-[#8d8b86]"
                        >
                          Social {s.n} URL
                        </label>
                        <input
                          id={`contact-${s.urlKey}`}
                          type="text"
                          value={(portfolio.contact || DEFAULT_CONTACT)[s.urlKey]}
                          onChange={e => updateContact(s.urlKey, e.target.value)}
                          className="w-full rounded-lg bg-[#0a0a0b] border border-[rgba(244,241,234,0.15)] px-3 py-2 text-sm text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
                </section>
              )}

              {/* Right Column: Works, Reels, Social Meta & Backup */}
              {(isAdminSectionVisible(activeSection, 'works') ||
                isAdminSectionVisible(activeSection, 'reels') ||
                isAdminSectionVisible(activeSection, 'backup')) && (
                <div
                  className={`${
                    activeSection === 'all'
                      ? 'lg:col-span-7'
                      : activeSection === 'backup'
                        ? 'lg:col-span-12 max-w-3xl w-full mx-auto'
                        : 'lg:col-span-12'
                  } space-y-5`}
                >
                  {isAdminSectionVisible(activeSection, 'works') && (
                    <section
                      aria-label="Works"
                      className="rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-5 md:p-6 space-y-5"
                    >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(244,241,234,0.12)] pb-3.5">
                  <div>
                    <h2 className="text-base font-medium tracking-tight">Portfolio Works (8 Cards)</h2>
                    <p className="text-xs text-[#8d8b86] mt-0.5">
                      All 8 slots appear in the 3D ribbon and final 4×2 grid. Images auto-size to {INSTAGRAM_POST_WIDTH} × {INSTAGRAM_POST_HEIGHT} px (4:5).
                    </p>
                  </div>
                  <div
                    className="inline-flex items-center gap-1 rounded-full border border-[rgba(244,241,234,0.16)] bg-[#0a0a0b] p-1"
                    role="group"
                    aria-label="Instagram 1080x1350 image framing mode"
                  >
                    <button
                      type="button"
                      onClick={() => setImageFitMode('cover')}
                      className={`h-7 px-3 rounded-full text-[11px] font-['IBM_Plex_Mono',monospace] transition-colors ${
                        imageFitMode === 'cover'
                          ? 'bg-[#f4f1ea] text-[#0a0a0b] font-medium'
                          : 'text-[#8d8b86] hover:text-[#f4f1ea]'
                      }`}
                    >
                      Fill 1080×1350
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageFitMode('contain')}
                      className={`h-7 px-3 rounded-full text-[11px] font-['IBM_Plex_Mono',monospace] transition-colors ${
                        imageFitMode === 'contain'
                          ? 'bg-[#f4f1ea] text-[#0a0a0b] font-medium'
                          : 'text-[#8d8b86] hover:text-[#f4f1ea]'
                      }`}
                    >
                      Fit 1080×1350
                    </button>
                  </div>
                </div>

                {/* Bulk Upload Drop Zone */}
                <button
                  type="button"
                  onClick={() => {
                    if (bulkInputRef.current) {
                      bulkInputRef.current.value = '';
                      bulkInputRef.current.click();
                    }
                  }}
                  onDragOver={e => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setDragOver(false);
                    handleBulkFiles(e.dataTransfer?.files || null);
                  }}
                  className={`w-full rounded-xl border border-dashed p-5 text-center transition-colors ${
                    dragOver
                      ? 'border-[#f4f1ea] bg-[rgba(244,241,234,0.08)]'
                      : 'border-[rgba(244,241,234,0.28)] bg-[rgba(244,241,234,0.02)] hover:border-[rgba(244,241,234,0.55)]'
                  }`}
                >
                  <Upload className="w-5 h-5 mx-auto mb-2 text-[#f4f1ea]" />
                  <span className="block text-sm font-medium">
                    Drop images or videos here, or click to upload multiple works
                  </span>
                  <span className="block font-['IBM_Plex_Mono',monospace] text-[11px] text-[#8d8b86] mt-1">
                    Instagram Post 1080 × 1350 px (4:5) · PNG · JPG · WebP · GIF · MP4 · WebM · MOV (max 50MB)
                  </span>
                </button>

                <input
                  ref={bulkInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                  multiple
                  className="hidden"
                  onChange={e => handleBulkFiles(e.target.files)}
                />
                <input
                  ref={slotInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={async e => {
                    const f = e.target.files?.[0];
                    const slot = pendingSlotRef.current;
                    pendingSlotRef.current = -1;
                    if (f && slot >= 0) {
                      await uploadFileToSlot(slot, f);
                    }
                  }}
                />

                {/* 8 Work Slots Grid */}
                <div
                  className={`grid grid-cols-1 md:grid-cols-2 ${
                    activeSection === 'works' ? 'xl:grid-cols-4' : ''
                  } gap-4`}
                >
                  {portfolio.works.map(work => {
                    const isUploading = uploadingSlot === work.slot;
                    const zoneLabel = 'Ribbon + Grid';
                    return (
                      <div
                        key={work.slot}
                        className="rounded-xl border border-[rgba(244,241,234,0.12)] bg-[#0a0a0b] p-3.5 space-y-3"
                      >
                        <div className="aspect-[4/5] w-full rounded-lg overflow-hidden bg-[#151519] border border-[rgba(244,241,234,0.08)] relative">
                          {work.kind === 'image' ? (
                            <img
                              src={work.src}
                              alt={work.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <video
                              src={work.src}
                              muted
                              loop
                              playsInline
                              preload="metadata"
                              crossOrigin={work.custom ? undefined : 'anonymous'}
                              className="w-full h-full object-cover"
                            />
                          )}
                          <div className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 font-['IBM_Plex_Mono',monospace] text-[10px] uppercase tracking-wider text-[#f4f1ea]">
                            {work.kind === 'image' ? (
                              <ImageIcon className="w-3 h-3" />
                            ) : (
                              <Video className="w-3 h-3" />
                            )}
                            {work.custom ? `Custom ${work.kind}` : 'Default Video'}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-wider text-[#8d8b86]">
                          <span>
                            Slot {work.slot + 1} · {zoneLabel}
                          </span>
                          <span>1080×1350</span>
                        </div>

                        <div>
                          <label
                            htmlFor={`work-title-${work.slot}`}
                            className="sr-only"
                          >
                            Work {work.slot + 1} Title
                          </label>
                          <input
                            id={`work-title-${work.slot}`}
                            type="text"
                            maxLength={80}
                            value={work.title}
                            onChange={e => updateWorkTitle(work.slot, e.target.value)}
                            placeholder="Project title"
                            className="w-full rounded-lg bg-[#111114] border border-[rgba(244,241,234,0.14)] px-3 py-1.5 text-sm font-medium text-[#f4f1ea] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isUploading}
                            onClick={() => {
                              pendingSlotRef.current = work.slot;
                              if (slotInputRef.current) {
                                slotInputRef.current.value = '';
                                slotInputRef.current.click();
                              }
                            }}
                            aria-label={`Upload image or video for slot ${work.slot + 1}`}
                            className="flex-1 h-8 rounded-full border border-[rgba(244,241,234,0.3)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                          >
                            {isUploading ? 'Uploading...' : 'Upload Image / Video'}
                          </button>
                          {work.custom && (
                            <button
                              type="button"
                              onClick={() => handleResetSlot(work.slot)}
                              aria-label={`Reset slot ${work.slot + 1} to default`}
                              className="h-8 px-3 rounded-full border border-[rgba(244,241,234,0.16)] text-xs font-['IBM_Plex_Mono',monospace] text-[#8d8b86] hover:text-[#f4f1ea] hover:border-[rgba(244,241,234,0.4)] transition-colors"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                    </section>
                  )}

                  {/* Showreel Page Videos (8 Slots) */}
                  {isAdminSectionVisible(activeSection, 'reels') && (
                    <section
                      aria-label="Reels"
                      className="rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-5 md:p-6 space-y-5"
                    >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(244,241,234,0.12)] pb-3.5">
                  <div>
                    <h2 className="text-base font-medium tracking-tight">
                      Showreel Page Reels (8 Slots)
                    </h2>
                    <p className="text-xs text-[#8d8b86] mt-0.5">
                      {(portfolio.reels || DEFAULT_REELS).filter(r => isReelFilled(r)).length} of {REEL_SLOT_COUNT} slots active · Only filled reels show on /showreel, auto-centered and aligned.
                    </p>
                  </div>
                  <a
                    href="/showreel"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border border-[rgba(244,241,234,0.3)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors shrink-0"
                  >
                    Open Showreel <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <input
                  ref={reelInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={async e => {
                    const f = e.target.files?.[0];
                    const slot = pendingReelSlotRef.current;
                    pendingReelSlotRef.current = -1;
                    if (f && slot >= 0) {
                      await handleUploadReelThumbnail(slot, f);
                    }
                  }}
                />

                <div
                  className={`grid grid-cols-1 md:grid-cols-2 ${
                    activeSection === 'reels' ? 'xl:grid-cols-4' : ''
                  } gap-4`}
                >
                  {(portfolio.reels && portfolio.reels.length === REEL_SLOT_COUNT
                    ? portfolio.reels
                    : DEFAULT_REELS
                  ).map(reel => {
                    const active = isReelFilled(reel);
                    const uploadingThumb = uploadingReelSlot === reel.slot;
                    const ytId = extractYouTubeId(reel.youtubeUrl);
                    const previewThumb =
                      reel.thumbnailSrc ||
                      (ytId ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '');

                    return (
                      <div
                        key={reel.slot}
                        className="rounded-xl border border-[rgba(244,241,234,0.12)] bg-[#0a0a0b] p-3.5 space-y-3"
                      >
                        <div className="aspect-video w-full rounded-lg overflow-hidden bg-[#151519] border border-[rgba(244,241,234,0.08)] flex items-center justify-center relative">
                          {previewThumb ? (
                            <img
                              src={previewThumb}
                              alt={reel.title || `Showreel ${reel.slot + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="text-center px-4 space-y-1">
                              <Film className="w-5 h-5 mx-auto text-[#5c5a56]" />
                              <p className="font-['IBM_Plex_Mono',monospace] text-[10.5px] text-[#8d8b86]">
                                Empty slot · Upload 16:9 thumbnail
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 font-['IBM_Plex_Mono',monospace] text-[10.5px] uppercase tracking-wider text-[#8d8b86]">
                          <span>Reel {reel.slot + 1}</span>
                          <span>{active ? 'Visible on /showreel' : 'Hidden'}</span>
                        </div>

                        <div className="space-y-2">
                          <div>
                            <label htmlFor={`reel-title-${reel.slot}`} className="sr-only">
                              Reel {reel.slot + 1} Title
                            </label>
                            <input
                              id={`reel-title-${reel.slot}`}
                              type="text"
                              maxLength={80}
                              value={reel.title}
                              onChange={e => updateReelField(reel.slot, 'title', e.target.value)}
                              placeholder="Reel title (e.g. Brand Commercial)"
                              className="w-full rounded-lg bg-[#111114] border border-[rgba(244,241,234,0.14)] px-3 py-1.5 text-sm text-[#f4f1ea] placeholder:text-[#5c5a56] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                            />
                          </div>
                          <div>
                            <label htmlFor={`reel-caption-${reel.slot}`} className="sr-only">
                              Reel {reel.slot + 1} Category or Year
                            </label>
                            <input
                              id={`reel-caption-${reel.slot}`}
                              type="text"
                              maxLength={120}
                              value={reel.caption}
                              onChange={e => updateReelField(reel.slot, 'caption', e.target.value)}
                              placeholder="Subtitle (e.g. Commercial Film · 2026)"
                              className="w-full rounded-lg bg-[#111114] border border-[rgba(244,241,234,0.14)] px-3 py-1.5 text-xs text-[#f4f1ea] placeholder:text-[#5c5a56] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                            />
                          </div>
                          <div>
                            <label htmlFor={`reel-youtube-${reel.slot}`} className="sr-only">
                              Reel {reel.slot + 1} YouTube Link
                            </label>
                            <input
                              id={`reel-youtube-${reel.slot}`}
                              type="url"
                              value={reel.youtubeUrl}
                              onChange={e =>
                                updateReelField(reel.slot, 'youtubeUrl', e.target.value)
                              }
                              placeholder="YouTube URL (https://www.youtube.com/watch?v=...)"
                              className="w-full rounded-lg bg-[#111114] border border-[rgba(244,241,234,0.14)] px-3 py-1.5 text-xs font-['IBM_Plex_Mono',monospace] text-[#f4f1ea] placeholder:text-[#5c5a56] focus:outline-none focus:border-[rgba(244,241,234,0.55)]"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={uploadingThumb}
                            onClick={() => {
                              pendingReelSlotRef.current = reel.slot;
                              if (reelInputRef.current) {
                                reelInputRef.current.value = '';
                                reelInputRef.current.click();
                              }
                            }}
                            aria-label={`Upload thumbnail for reel ${reel.slot + 1}`}
                            className="flex-1 h-8 rounded-full border border-[rgba(244,241,234,0.3)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                          >
                            {uploadingThumb ? 'Uploading...' : 'Upload Thumbnail'}
                          </button>
                          {active && (
                            <button
                              type="button"
                              disabled={uploadingThumb}
                              onClick={() => handleClearReelSlot(reel.slot)}
                              aria-label={`Clear reel ${reel.slot + 1}`}
                              className="h-8 px-3 rounded-full border border-[rgba(244,241,234,0.16)] text-xs font-['IBM_Plex_Mono',monospace] text-[#8d8b86] hover:text-[#f4f1ea] hover:border-[rgba(244,241,234,0.4)] transition-colors disabled:opacity-50"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                    </section>
                  )}

                  {isAdminSectionVisible(activeSection, 'backup') && (
                    <div className="space-y-5">
                      <SocialMetaSection portfolio={portfolio} />

                      {/* Persistent Save & Backup Protection */}
                      <div className="rounded-xl border border-[rgba(244,241,234,0.14)] bg-[#101013] p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-medium flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#f4f1ea]" />
                      Persistent Save &amp; Media Backup
                    </h3>
                    <p className="text-xs text-[#8d8b86] mt-1 leading-relaxed">
                      {isCloudAdmin
                        ? 'Text copy, links, and volume save directly to your server and local browser vault without touching Firebase quota. Uploaded logo, works, reel thumbnails, and audio back up to Firebase Media Storage.'
                        : 'Text copy, links, and media are saved on your server and local browser vault. Connect Google Sync above to also back up uploaded images, videos, and audio to Firebase Media Storage.'}
                      {cloudSyncedAt
                        ? ` Media cloud synced ${new Date(cloudSyncedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}.`
                        : vaultSavedAt
                          ? ` Vault synced ${new Date(vaultSavedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}.`
                          : ''}
                    </p>
                  </div>
                </div>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async e => {
                    const f = e.target.files?.[0];
                    if (f) await handleImportBackup(f);
                  }}
                />
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={restoringVault}
                    onClick={handleExportBackup}
                    className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full border border-[rgba(244,241,234,0.3)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" /> Export Backup
                  </button>
                  <button
                    type="button"
                    disabled={restoringVault}
                    onClick={() => {
                      if (backupInputRef.current) {
                        backupInputRef.current.value = '';
                        backupInputRef.current.click();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full border border-[rgba(244,241,234,0.2)] text-xs font-['IBM_Plex_Mono',monospace] text-[#d6d3cc] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" /> {restoringVault ? 'Restoring...' : 'Import Backup'}
                  </button>
                  {cloudAvailable && (
                    <button
                      type="button"
                      disabled={syncingCloudMedia || restoringVault}
                      onClick={handleRestoreMediaFromCloud}
                      className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full border border-[rgba(244,241,234,0.2)] text-xs font-['IBM_Plex_Mono',monospace] text-[#d6d3cc] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingCloudMedia ? 'animate-spin' : ''}`} />
                      {syncingCloudMedia ? 'Syncing Media...' : 'Restore Media from Firebase'}
                    </button>
                  )}
                </div>
              </div>

              {/* Factory Reset Section */}
              <div className="rounded-xl border border-[rgba(244,241,234,0.12)] bg-[#101013] p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-medium">Restore Factory Defaults</h3>
                  <p className="text-xs text-[#8d8b86] mt-0.5">
                    Reset all text fields, logo, links, and uploaded works back to the original Vante showcase.
                  </p>
                </div>
                {!confirmResetAll ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(true)}
                    className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full border border-[rgba(244,241,234,0.3)] text-xs font-['IBM_Plex_Mono',monospace] hover:bg-[#f4f1ea] hover:text-[#0a0a0b] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset All
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResetAll}
                      className="h-8 px-4 rounded-full bg-[#ff7b72] text-[#0a0a0b] text-xs font-['IBM_Plex_Mono',monospace] font-medium hover:opacity-90"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetAll(false)}
                      className="h-8 px-3 rounded-full border border-[rgba(244,241,234,0.2)] text-xs font-['IBM_Plex_Mono',monospace] text-[#8d8b86]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
