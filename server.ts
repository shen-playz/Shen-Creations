import 'dotenv/config';
import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocket, WebSocketServer} from 'ws';
import type {LiveServerMessage} from '@google/genai';
import {
  LIVE_TRANSLATE_MODEL,
  buildLiveTranslateConfig,
  formatGeminiError,
  getGeminiClient,
  translateTextMapWithGemini,
} from './src/geminiServer.ts';
import {
  isValidLanguageCode,
  sanitizeTranslationMapInput,
} from './src/translatorConfig.ts';
import {
  extractJwtHeaderKid,
  hashPasscode,
  signAdminToken,
  verifyAdminToken,
  verifyFirebaseIdTokenWithCerts,
  verifyPasscodeHash,
  verifyPlainPasscode,
} from './src/authHelpers.ts';
import {REEL_SLOT_COUNT} from './src/portfolioConfig.ts';
import {
  ALLOWED_AUDIO_MIMES,
  ALLOWED_LOGO_MIMES,
  ALLOWED_MEDIA_MIMES,
  ALLOWED_REEL_THUMB_MIMES,
  PortfolioStore,
} from './src/portfolioStore.ts';
import {buildPortfolioSocialMeta, injectMetaIntoHtml} from './src/socialMeta.ts';
import {isServerPortfolioTextDefault} from './src/vaultSync.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_TSX = process.execArgv.some(arg => arg.includes('tsx'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (!IS_TSX && process.env.NODE_ENV !== 'development');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DATA_DIR = process.env.PORTFOLIO_DATA_DIR
  ? path.resolve(process.env.PORTFOLIO_DATA_DIR)
  : path.resolve(__dirname, 'data');
const store = new PortfolioStore(DATA_DIR);

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const PORTFOLIO_ADMIN_EMAIL =
  (process.env.PORTFOLIO_ADMIN_EMAIL || 'shehan200518@gmail.com').trim().toLowerCase();

function loadFirebaseProjectId(): string {
  if (process.env.FIREBASE_PROJECT_ID) {
    return process.env.FIREBASE_PROJECT_ID.trim();
  }
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {projectId?: string};
      if (typeof parsed?.projectId === 'string') return parsed.projectId.trim();
    }
  } catch {}
  return '';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
let cachedFirebaseCerts: Record<string, string> = {};
let cachedCertsFetchedAt = 0;
let cachedCertsExpiresAt = 0;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    now < cachedCertsExpiresAt &&
    Object.keys(cachedFirebaseCerts).length > 0
  ) {
    return cachedFirebaseCerts;
  }
  // Avoid hammering Google's cert endpoint on rapid repeated unknown kids
  if (forceRefresh && now - cachedCertsFetchedAt < 60_000 && Object.keys(cachedFirebaseCerts).length > 0) {
    return cachedFirebaseCerts;
  }
  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Google signing keys (${res.status}).`);
  }
  const json = (await res.json()) as Record<string, string>;
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cc);
  const ttlSec = maxAgeMatch ? Math.max(60, Math.min(86_400, Number(maxAgeMatch[1]))) : 3600;
  cachedFirebaseCerts = json && typeof json === 'object' ? json : {};
  cachedCertsFetchedAt = now;
  cachedCertsExpiresAt = now + ttlSec * 1000;
  return cachedFirebaseCerts;
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return '';
  return auth.slice('Bearer '.length).trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token, SESSION_SECRET)) {
    res.status(401).json({error: 'Unauthorized. Please sign in to the portfolio backend.'});
    return;
  }
  next();
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  const jsonParser = express.json({limit: '1mb'});

  // Fast health check for Cloud Run readiness/startup probes
  app.get('/healthz', (_req: Request, res: Response) => {
    res.status(200).json({ok: true});
  });

  // Public portfolio data
  app.get('/api/portfolio', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(store.readPortfolio());
  });

  // Public website copy translation powered by Gemini
  app.post('/api/translate', jsonParser, async (req: Request, res: Response) => {
    const rawLang =
      typeof req.body?.targetLanguageCode === 'string'
        ? req.body.targetLanguageCode.trim().toLowerCase()
        : '';
    if (!isValidLanguageCode(rawLang)) {
      res.status(400).json({error: 'Unsupported target language code.'});
      return;
    }
    const cleanTexts = sanitizeTranslationMapInput(req.body?.texts);
    if (!cleanTexts) {
      res.status(400).json({error: 'Provide between 1 and 64 valid text entries to translate.'});
      return;
    }
    try {
      const translations = await translateTextMapWithGemini(rawLang, cleanTexts);
      res.json({targetLanguageCode: rawLang, translations});
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({error: formatted.message});
    }
  });

  // Public uploaded media files (strictly confined to data/uploads)
  app.get('/uploads/:filename', (req: Request, res: Response) => {
    const rawName = typeof req.params.filename === 'string' ? req.params.filename : '';
    const resolved = store.resolveUploadPath(rawName);
    if (!resolved || !fs.existsSync(resolved)) {
      res.status(404).json({error: 'Media file not found.'});
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  // Auth status
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const envPasscode = getEnvPasscode();
    const claimed = store.readAdminCredential();
    const needsSetup = !envPasscode && !claimed;
    const authenticated = verifyAdminToken(extractBearerToken(req), SESSION_SECRET);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      needsSetup,
      envManaged: Boolean(envPasscode),
      authenticated,
    });
  });

  // First-run admin passcode setup (one-time bootstrap when ADMIN_PASSCODE is unset)
  app.post('/api/admin/claim', jsonParser, (req: Request, res: Response) => {
    if (getEnvPasscode()) {
      res.status(409).json({error: 'Admin passcode is already managed via server configuration.'});
      return;
    }
    if (store.readAdminCredential()) {
      res.status(409).json({error: 'Admin passcode has already been claimed.'});
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (passcode.length < 6 || passcode.length > 128) {
      res.status(400).json({error: 'Passcode must be between 6 and 128 characters.'});
      return;
    }
    const hash = hashPasscode(passcode);
    if (!store.claimAdminCredential(hash)) {
      res.status(409).json({error: 'Admin passcode has already been claimed.'});
      return;
    }
    const token = signAdminToken(SESSION_SECRET);
    res.status(201).json({token});
  });

  // Admin login
  app.post('/api/admin/login', jsonParser, (req: Request, res: Response) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!passcode) {
      res.status(400).json({error: 'Please enter your admin passcode.'});
      return;
    }
    const envPasscode = getEnvPasscode();
    let valid = false;
    if (envPasscode) {
      valid = verifyPlainPasscode(passcode, envPasscode);
    } else {
      const cred = store.readAdminCredential();
      if (!cred) {
        res.status(409).json({error: 'No admin passcode configured yet. Claim setup first.'});
        return;
      }
      valid = verifyPasscodeHash(passcode, cred.adminHash);
    }
    if (!valid) {
      res.status(401).json({error: 'Incorrect admin passcode.'});
      return;
    }
    const token = signAdminToken(SESSION_SECRET);
    res.json({token});
  });

  // Exchange a verified Google Firebase Auth ID token for an Express admin session token
  app.post('/api/admin/firebase-login', jsonParser, async (req: Request, res: Response) => {
    if (!FIREBASE_PROJECT_ID) {
      res.status(503).json({error: 'Firebase authentication is not configured on the server.'});
      return;
    }
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      res.status(400).json({error: 'Missing Firebase ID token.'});
      return;
    }
    try {
      let certs = await getFirebasePublicCerts(false);
      const kid = extractJwtHeaderKid(idToken);
      if (kid && !certs[kid]) {
        certs = await getFirebasePublicCerts(true);
      }
      const check = verifyFirebaseIdTokenWithCerts(
        idToken,
        certs,
        FIREBASE_PROJECT_ID,
        PORTFOLIO_ADMIN_EMAIL,
      );
      if (!check.valid) {
        res.status(401).json({error: check.reason || 'Unauthorized Google account.'});
        return;
      }
      const token = signAdminToken(SESSION_SECRET);
      res.json({token, email: check.email});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to verify Google login.';
      res.status(502).json({error: message});
    }
  });

  // Protected portfolio text, link & work title updates
  app.put('/api/portfolio', requireAdmin, jsonParser, (req: Request, res: Response) => {
    const updated = store.updatePortfolio(req.body);
    res.json({portfolio: updated});
  });

  // Protected brand logo upload (top-left + footer mark)
  app.post(
    '/api/portfolio/logo',
    requireAdmin,
    express.raw({type: ['image/*'], limit: '10mb'}),
    (req: Request, res: Response) => {
      const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_LOGO_MIMES[rawType]) {
        res.status(400).json({error: 'Unsupported logo format. Use PNG, JPG, WebP, GIF, or SVG.'});
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({error: 'Empty logo upload.'});
        return;
      }
      let originalName = 'brand-logo';
      const rawNameHeader = req.headers['x-file-name'];
      if (typeof rawNameHeader === 'string' && rawNameHeader) {
        try {
          originalName = decodeURIComponent(rawNameHeader);
        } catch {
          originalName = rawNameHeader;
        }
      }
      try {
        const portfolio = store.saveBrandLogoUpload(req.body, rawType, originalName);
        res.json({portfolio});
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Logo upload failed.';
        res.status(400).json({error: message});
      }
    },
  );

  // Protected brand logo reset
  app.delete('/api/portfolio/logo', requireAdmin, (_req: Request, res: Response) => {
    const portfolio = store.resetBrandLogo();
    res.json({portfolio});
  });

  // Protected custom background audio upload (homepage Music button)
  app.post(
    '/api/portfolio/music',
    requireAdmin,
    express.raw({type: ['audio/*', 'application/ogg'], limit: '15mb'}),
    (req: Request, res: Response) => {
      const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_AUDIO_MIMES[rawType]) {
        res.status(400).json({error: 'Unsupported audio format. Use MP3, WAV, OGG, M4A, AAC, WebM, or FLAC.'});
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({error: 'Empty audio upload.'});
        return;
      }
      let originalName = 'background-music';
      const rawNameHeader = req.headers['x-file-name'];
      if (typeof rawNameHeader === 'string' && rawNameHeader) {
        try {
          originalName = decodeURIComponent(rawNameHeader);
        } catch {
          originalName = rawNameHeader;
        }
      }
      try {
        const portfolio = store.saveBackgroundMusicUpload(req.body, rawType, originalName);
        res.json({portfolio});
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Audio upload failed.';
        res.status(400).json({error: message});
      }
    },
  );

  // Protected custom background audio reset
  app.delete('/api/portfolio/music', requireAdmin, (_req: Request, res: Response) => {
    const portfolio = store.resetBackgroundMusic();
    res.json({portfolio});
  });

  // Protected image/video upload for a work slot (0..7)
  app.post(
    '/api/portfolio/upload/:slot',
    requireAdmin,
    express.raw({type: ['image/*', 'video/*'], limit: '50mb'}),
    (req: Request, res: Response) => {
      const slot = Number(req.params.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot > 7) {
        res.status(400).json({error: 'Slot must be an integer between 0 and 7.'});
        return;
      }
      const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_MEDIA_MIMES[rawType]) {
        res.status(400).json({error: 'Unsupported media type. Use PNG, JPG, WebP, GIF, MP4, WebM, or MOV.'});
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({error: 'Empty file upload.'});
        return;
      }
      let originalName = `work-${slot + 1}`;
      const rawNameHeader = req.headers['x-file-name'];
      if (typeof rawNameHeader === 'string' && rawNameHeader) {
        try {
          originalName = decodeURIComponent(rawNameHeader);
        } catch {
          originalName = rawNameHeader;
        }
      }
      try {
        const portfolio = store.saveWorkUpload(slot, req.body, rawType, originalName);
        res.json({portfolio});
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upload failed.';
        res.status(400).json({error: message});
      }
    },
  );

  // Protected single-slot reset
  app.delete('/api/portfolio/work/:slot', requireAdmin, (req: Request, res: Response) => {
    const slot = Number(req.params.slot);
    if (!Number.isInteger(slot) || slot < 0 || slot > 7) {
      res.status(400).json({error: 'Slot must be an integer between 0 and 7.'});
      return;
    }
    const portfolio = store.resetWorkSlot(slot);
    res.json({portfolio});
  });

  // Protected reel thumbnail upload (slots 0..7)
  app.post(
    '/api/portfolio/reel/:slot/thumbnail',
    requireAdmin,
    express.raw({type: ['image/*'], limit: '15mb'}),
    (req: Request, res: Response) => {
      const slot = Number(req.params.slot);
      if (!Number.isInteger(slot) || slot < 0 || slot >= REEL_SLOT_COUNT) {
        res.status(400).json({error: `Reel slot must be an integer between 0 and ${REEL_SLOT_COUNT - 1}.`});
        return;
      }
      const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED_REEL_THUMB_MIMES[rawType]) {
        res.status(400).json({error: 'Unsupported thumbnail type. Use PNG, JPG, WebP, or GIF.'});
        return;
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({error: 'Empty thumbnail upload.'});
        return;
      }
      let originalName = `reel-${slot + 1}`;
      const rawNameHeader = req.headers['x-file-name'];
      if (typeof rawNameHeader === 'string' && rawNameHeader) {
        try {
          originalName = decodeURIComponent(rawNameHeader);
        } catch {
          originalName = rawNameHeader;
        }
      }
      try {
        const portfolio = store.saveReelThumbnailUpload(slot, req.body, rawType, originalName);
        res.json({portfolio});
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Thumbnail upload failed.';
        res.status(400).json({error: message});
      }
    },
  );

  // Protected single reel slot clear
  app.delete('/api/portfolio/reel/:slot', requireAdmin, (req: Request, res: Response) => {
    const slot = Number(req.params.slot);
    if (!Number.isInteger(slot) || slot < 0 || slot >= REEL_SLOT_COUNT) {
      res.status(400).json({error: `Reel slot must be an integer between 0 and ${REEL_SLOT_COUNT - 1}.`});
      return;
    }
    const portfolio = store.clearReelSlot(slot);
    res.json({portfolio});
  });

  // Protected full reset to factory defaults
  app.post('/api/portfolio/reset', requireAdmin, (_req: Request, res: Response) => {
    const portfolio = store.resetAll();
    res.json({portfolio});
  });

  // Clean JSON error handler for API routes
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status = typeof (err as {status?: number})?.status === 'number' ? (err as {status: number}).status : 500;
    const message = err instanceof Error ? err.message : 'Request failed.';
    res.status(status).json({error: message});
  });

  const resolveBaseUrl = (req: Request): string => {
    if (process.env.APP_URL) return process.env.APP_URL;
    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = req.get('host');
    return host ? `${proto}://${host}` : '';
  };

  if (!IS_PROD) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'mpa',
    });
    app.get(['/', '/index.html'], async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const currentPortfolio = store.readPortfolio();
        const isFactoryDefaults =
          !currentPortfolio.brandLogo?.custom &&
          currentPortfolio.works.every(w => !w.custom) &&
          isServerPortfolioTextDefault(currentPortfolio);
        const htmlOut = isFactoryDefaults
          ? transformed
          : injectMetaIntoHtml(transformed, buildPortfolioSocialMeta(currentPortfolio, resolveBaseUrl(req)));
        res.status(200).setHeader('Content-Type', 'text/html').end(htmlOut);
      } catch (err) {
        next(err);
      }
    });
    app.use((req: Request, _res: Response, next: NextFunction) => {
      if (req.url === '/admin' || req.url === '/admin/') {
        req.url = '/admin.html';
      } else if (req.url === '/showreel' || req.url === '/showreel/') {
        req.url = '/showreel.html';
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndexPath = path.resolve(distDir, 'index.html');
    const cachedDistIndexHtml = fs.existsSync(distIndexPath) ? fs.readFileSync(distIndexPath, 'utf8') : '';
    app.use(express.static(distDir, {index: false}));
    app.get(['/admin', '/admin/'], (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'admin.html'));
    });
    app.get(['/showreel', '/showreel/'], (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'showreel.html'));
    });
    app.get('*', (req: Request, res: Response) => {
      const rawHtml =
        cachedDistIndexHtml ||
        (fs.existsSync(distIndexPath) ? fs.readFileSync(distIndexPath, 'utf8') : '');
      if (!rawHtml) {
        res.status(503).send('Build output not found.');
        return;
      }
      const currentPortfolio = store.readPortfolio();
      const isFactoryDefaults =
        !currentPortfolio.brandLogo?.custom &&
        currentPortfolio.works.every(w => !w.custom) &&
        isServerPortfolioTextDefault(currentPortfolio);
      const htmlOut = isFactoryDefaults
        ? rawHtml
        : injectMetaIntoHtml(rawHtml, buildPortfolioSocialMeta(currentPortfolio, resolveBaseUrl(req)));
      res.status(200).setHeader('Content-Type', 'text/html').end(htmlOut);
    });
  }

  const httpServer = http.createServer(app);
  const liveTranslateWss = new WebSocketServer({noServer: true});

  httpServer.on('upgrade', (request, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname === '/ws/live-translate') {
      liveTranslateWss.handleUpgrade(request, socket, head, ws => {
        liveTranslateWss.emit('connection', ws, request);
      });
    }
  });

  liveTranslateWss.on('connection', (clientWs: WebSocket, request: http.IncomingMessage) => {
    let targetLang = 'es';
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      const rawLang = (url.searchParams.get('lang') || '').trim().toLowerCase();
      if (!isValidLanguageCode(rawLang)) {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({error: 'Invalid or unsupported target language code.'}));
        }
        clientWs.close(1008, 'Unsupported language');
        return;
      }
      targetLang = rawLang;
    } catch {
      clientWs.close(1008, 'Invalid request');
      return;
    }

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    let ai;
    try {
      ai = getGeminiClient();
    } catch (err) {
      const formatted = formatGeminiError(err);
      sendJson({error: formatted.message});
      clientWs.close(1011, formatted.message.slice(0, 120));
      return;
    }

    let closed = false;
    type LiveSessionType = Awaited<ReturnType<typeof ai.live.connect>>;
    let activeSession: LiveSessionType | null = null;

    const closeAll = () => {
      if (closed) return;
      closed = true;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {}
        activeSession = null;
      }
    };

    const sessionPromise = ai.live.connect({
      model: LIVE_TRANSLATE_MODEL,
      config: buildLiveTranslateConfig(targetLang),
      callbacks: {
        onopen: () => {
          sendJson({status: 'connected', targetLanguageCode: targetLang});
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.inputTranscription?.text) {
            sendJson({inputTranscript: content.inputTranscription.text});
          }
          if (content?.outputTranscription?.text) {
            sendJson({outputTranscript: content.outputTranscription.text});
          }
          if (content?.interrupted) {
            sendJson({interrupted: true});
          }
          for (const part of content?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              sendJson({audio: part.inlineData.data});
            }
          }
          if (content?.turnComplete) {
            sendJson({turnComplete: true});
          }
        },
        onerror: (errEvent: unknown) => {
          const formatted = formatGeminiError(
            (errEvent as {error?: unknown; message?: string})?.error ??
              (errEvent as {message?: string})?.message ??
              errEvent,
          );
          sendJson({error: formatted.message});
        },
        onclose: (closeEvent: {reason?: string}) => {
          if (!closed) {
            closed = true;
            sendJson({
              status: 'closed',
              reason: typeof closeEvent?.reason === 'string' ? closeEvent.reason : '',
            });
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close(1000, 'Gemini Live session ended');
            }
          }
        },
      },
    });

    sessionPromise
      .then(session => {
        if (closed) {
          try {
            session.close();
          } catch {}
          return;
        }
        activeSession = session;
      })
      .catch(err => {
        const formatted = formatGeminiError(err);
        sendJson({error: formatted.message});
        closeAll();
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, formatted.message.slice(0, 120));
        }
      });

    clientWs.on('message', data => {
      if (closed) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString());
      } catch {
        return;
      }
      const audioB64 = (parsed as {audio?: unknown})?.audio;
      if (typeof audioB64 !== 'string' || !audioB64 || audioB64.length > 256_000) {
        return;
      }
      sessionPromise
        .then(session => {
          if (closed) return;
          session.sendRealtimeInput({
            audio: {data: audioB64, mimeType: 'audio/pcm;rate=16000'},
          });
        })
        .catch(() => {});
    });

    clientWs.on('close', () => {
      closeAll();
      sessionPromise
        .then(session => {
          try {
            session.close();
          } catch {}
        })
        .catch(() => {});
    });

    clientWs.on('error', () => {
      closeAll();
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Vante portfolio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start Vante portfolio server:', err);
  process.exit(1);
});
