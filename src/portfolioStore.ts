import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  createDefaultPortfolio,
  DEFAULT_BACKGROUND_MUSIC,
  DEFAULT_BRAND_LOGO,
  DEFAULT_REELS,
  DEFAULT_WORKS,
  normalizeMusicVolume,
  type PortfolioData,
  REEL_SLOT_COUNT,
  sanitizeMediaUrl,
  sanitizePortfolioUpdate,
} from './portfolioConfig.ts';
import {titleFromFilename} from './worksManager.ts';

export const ALLOWED_MEDIA_MIMES: Record<string, {kind: 'image' | 'video'; ext: string}> = {
  'image/png': {kind: 'image', ext: '.png'},
  'image/jpeg': {kind: 'image', ext: '.jpg'},
  'image/jpg': {kind: 'image', ext: '.jpg'},
  'image/webp': {kind: 'image', ext: '.webp'},
  'image/gif': {kind: 'image', ext: '.gif'},
  'video/mp4': {kind: 'video', ext: '.mp4'},
  'video/webm': {kind: 'video', ext: '.webm'},
  'video/quicktime': {kind: 'video', ext: '.mov'},
};

export const ALLOWED_LOGO_MIMES: Record<string, {ext: string}> = {
  'image/png': {ext: '.png'},
  'image/jpeg': {ext: '.jpg'},
  'image/jpg': {ext: '.jpg'},
  'image/webp': {ext: '.webp'},
  'image/gif': {ext: '.gif'},
  'image/svg+xml': {ext: '.svg'},
};

export const ALLOWED_REEL_THUMB_MIMES: Record<string, {ext: string}> = {
  'image/png': {ext: '.png'},
  'image/jpeg': {ext: '.jpg'},
  'image/jpg': {ext: '.jpg'},
  'image/webp': {ext: '.webp'},
  'image/gif': {ext: '.gif'},
};

export const ALLOWED_AUDIO_MIMES: Record<string, {ext: string}> = {
  'audio/mpeg': {ext: '.mp3'},
  'audio/mp3': {ext: '.mp3'},
  'audio/wav': {ext: '.wav'},
  'audio/x-wav': {ext: '.wav'},
  'audio/wave': {ext: '.wav'},
  'audio/ogg': {ext: '.ogg'},
  'application/ogg': {ext: '.ogg'},
  'audio/webm': {ext: '.webm'},
  'audio/mp4': {ext: '.m4a'},
  'audio/x-m4a': {ext: '.m4a'},
  'audio/aac': {ext: '.aac'},
  'audio/flac': {ext: '.flac'},
};

export function sanitizeSvgBuffer(buffer: Buffer): Buffer {
  let svg = buffer.toString('utf8');
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '');
  if (!/<svg[\s>]/i.test(svg)) {
    throw new Error('Invalid SVG logo file.');
  }
  return Buffer.from(svg, 'utf8');
}

export interface AdminCredentialStore {
  adminHash: string;
  claimedAt: string;
}

export class PortfolioStore {
  readonly dataDir: string;
  readonly uploadsDir: string;
  readonly backupDir: string;
  readonly portfolioFile: string;
  readonly backupFile: string;
  readonly adminFile: string;

  constructor(baseDir: string) {
    this.dataDir = path.resolve(baseDir);
    this.uploadsDir = path.resolve(this.dataDir, 'uploads');
    this.backupDir = path.resolve(this.dataDir, 'backup');
    this.portfolioFile = path.resolve(this.dataDir, 'portfolio.json');
    this.backupFile = path.resolve(this.backupDir, 'portfolio-backup.json');
    this.adminFile = path.resolve(this.dataDir, 'admin.json');
    this.ensureDirs();
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.uploadsDir, {recursive: true});
    fs.mkdirSync(this.backupDir, {recursive: true});
  }

  private atomicWriteJson(targetPath: string, data: unknown): void {
    this.ensureDirs();
    const serialized = JSON.stringify(data, null, 2);
    const tmpPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, targetPath);

    if (targetPath === this.portfolioFile) {
      const backupTmp = `${this.backupFile}.${crypto.randomUUID()}.tmp`;
      fs.writeFileSync(backupTmp, serialized, 'utf8');
      fs.renameSync(backupTmp, this.backupFile);
    }
  }

  private parsePortfolioJson(raw: string): PortfolioData | null {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const def = createDefaultPortfolio();
      const merged = sanitizePortfolioUpdate(def, parsed);

      // Restore custom brand logo if present & valid
      if (parsed.brandLogo && typeof parsed.brandLogo === 'object') {
        const bl = parsed.brandLogo as Record<string, unknown>;
        const cleanSrc = sanitizeMediaUrl(bl.src);
        if (bl.custom && cleanSrc) {
          if (cleanSrc.startsWith('/uploads/')) {
            const fileName = path.basename(cleanSrc);
            const resolved = this.resolveUploadPath(fileName);
            if (resolved && fs.existsSync(resolved)) {
              merged.brandLogo = {
                src: `/uploads/${fileName}`,
                fileName: typeof bl.fileName === 'string' ? bl.fileName.slice(0, 120) : fileName,
                custom: true,
              };
            }
          } else {
            merged.brandLogo = {
              src: cleanSrc,
              fileName: typeof bl.fileName === 'string' ? bl.fileName.slice(0, 120) : 'logo',
              custom: true,
            };
          }
        }
      }

      // Restore custom background music + volume if present & valid
      if (parsed.backgroundMusic && typeof parsed.backgroundMusic === 'object') {
        const bm = parsed.backgroundMusic as Record<string, unknown>;
        const cleanAudioSrc = sanitizeMediaUrl(bm.src);
        const volume = normalizeMusicVolume(bm.volume, DEFAULT_BACKGROUND_MUSIC.volume);
        merged.backgroundMusic = {
          src: '',
          fileName: '',
          custom: false,
          volume,
        };
        if (bm.custom && cleanAudioSrc) {
          if (cleanAudioSrc.startsWith('/uploads/')) {
            const fileName = path.basename(cleanAudioSrc);
            const resolved = this.resolveUploadPath(fileName);
            if (resolved && fs.existsSync(resolved)) {
              merged.backgroundMusic = {
                src: `/uploads/${fileName}`,
                fileName: typeof bm.fileName === 'string' ? bm.fileName.slice(0, 160) : fileName,
                custom: true,
                volume,
              };
            }
          } else {
            merged.backgroundMusic = {
              src: cleanAudioSrc,
              fileName: typeof bm.fileName === 'string' ? bm.fileName.slice(0, 160) : 'custom-audio',
              custom: true,
              volume,
            };
          }
        }
      }

      // Restore custom works (local uploads AND valid external URLs)
      if (Array.isArray(parsed.works)) {
        for (const w of parsed.works) {
          if (!w || typeof w !== 'object') continue;
          const slot = typeof w.slot === 'number' ? w.slot : -1;
          if (slot >= 0 && slot < merged.works.length) {
            const cleanSrc = sanitizeMediaUrl(w.src);
            const kind = w.kind === 'image' ? 'image' : 'video';
            if (w.custom && cleanSrc) {
              if (cleanSrc.startsWith('/uploads/')) {
                const fileName = path.basename(cleanSrc);
                const resolved = this.resolveUploadPath(fileName);
                if (resolved && fs.existsSync(resolved)) {
                  merged.works[slot].src = `/uploads/${fileName}`;
                  merged.works[slot].kind = kind;
                  merged.works[slot].custom = true;
                  merged.works[slot].fileName = typeof w.fileName === 'string' ? w.fileName.slice(0, 120) : fileName;
                }
              } else {
                merged.works[slot].src = cleanSrc;
                merged.works[slot].kind = kind;
                merged.works[slot].custom = true;
                merged.works[slot].fileName = typeof w.fileName === 'string' ? w.fileName.slice(0, 120) : cleanSrc;
              }
            }
          }
        }
      }
      // Restore custom reels thumbnails & metadata
      if (Array.isArray(parsed.reels)) {
        for (const r of parsed.reels) {
          if (!r || typeof r !== 'object') continue;
          const slot = typeof r.slot === 'number' ? r.slot : -1;
          if (slot >= 0 && slot < merged.reels.length) {
            const cleanThumb = sanitizeMediaUrl(r.thumbnailSrc);
            if (cleanThumb) {
              if (cleanThumb.startsWith('/uploads/')) {
                const fileName = path.basename(cleanThumb);
                const resolved = this.resolveUploadPath(fileName);
                if (resolved && fs.existsSync(resolved)) {
                  merged.reels[slot].thumbnailSrc = `/uploads/${fileName}`;
                  merged.reels[slot].thumbnailFileName =
                    typeof r.thumbnailFileName === 'string'
                      ? r.thumbnailFileName.slice(0, 120)
                      : fileName;
                }
              } else {
                merged.reels[slot].thumbnailSrc = cleanThumb;
                merged.reels[slot].thumbnailFileName =
                  typeof r.thumbnailFileName === 'string'
                    ? r.thumbnailFileName.slice(0, 120)
                    : cleanThumb;
              }
            }
          }
        }
      }

      if (!merged.links.showreelUrl || merged.links.showreelUrl === '#') {
        merged.links.showreelUrl = '/showreel';
      }

      if (typeof parsed.updatedAt === 'string') merged.updatedAt = parsed.updatedAt;
      return merged;
    } catch {
      return null;
    }
  }

  readPortfolio(): PortfolioData {
    if (fs.existsSync(this.portfolioFile)) {
      const parsed = this.parsePortfolioJson(fs.readFileSync(this.portfolioFile, 'utf8'));
      if (parsed) return parsed;
    }
    if (fs.existsSync(this.backupFile)) {
      const recovered = this.parsePortfolioJson(fs.readFileSync(this.backupFile, 'utf8'));
      if (recovered) {
        this.atomicWriteJson(this.portfolioFile, recovered);
        return recovered;
      }
    }
    const def = createDefaultPortfolio();
    this.atomicWriteJson(this.portfolioFile, def);
    return def;
  }

  updatePortfolio(payload: unknown): PortfolioData {
    const current = this.readPortfolio();
    const updated = sanitizePortfolioUpdate(current, payload);
    this.atomicWriteJson(this.portfolioFile, updated);
    return updated;
  }

  resolveUploadPath(fileName: string): string | null {
    if (!fileName || fileName.includes('\0') || fileName !== path.basename(fileName)) {
      return null;
    }
    const resolved = path.resolve(this.uploadsDir, fileName);
    if (!resolved.startsWith(this.uploadsDir + path.sep)) {
      return null;
    }
    return resolved;
  }

  private removeUploadIfOwned(src: string): void {
    if (!src.startsWith('/uploads/')) return;
    const fileName = src.slice('/uploads/'.length);
    const resolved = this.resolveUploadPath(fileName);
    if (resolved && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {}
    }
  }

  saveBrandLogoUpload(
    buffer: Buffer,
    mimeType: string,
    originalName: string,
  ): PortfolioData {
    const spec = ALLOWED_LOGO_MIMES[mimeType.toLowerCase()];
    if (!spec) {
      throw new Error('Unsupported logo format. Upload PNG, JPG, WebP, GIF, or SVG.');
    }
    const cleanBuffer = mimeType.toLowerCase() === 'image/svg+xml' ? sanitizeSvgBuffer(buffer) : buffer;
    const current = this.readPortfolio();
    const previousSrc = current.brandLogo?.src || '';

    this.ensureDirs();
    const storedFileName = `logo-${crypto.randomUUID()}${spec.ext}`;
    const destPath = this.resolveUploadPath(storedFileName);
    if (!destPath) throw new Error('Invalid upload path.');
    fs.writeFileSync(destPath, cleanBuffer);

    const safeOriginalName = path.basename(originalName || `brand-logo${spec.ext}`).slice(0, 120);
    current.brandLogo = {
      src: `/uploads/${storedFileName}`,
      fileName: safeOriginalName,
      custom: true,
    };
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);

    if (previousSrc && previousSrc !== current.brandLogo.src) {
      this.removeUploadIfOwned(previousSrc);
    }
    return current;
  }

  resetBrandLogo(): PortfolioData {
    const current = this.readPortfolio();
    const previousSrc = current.brandLogo?.src || '';
    current.brandLogo = {...DEFAULT_BRAND_LOGO};
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);
    if (previousSrc) this.removeUploadIfOwned(previousSrc);
    return current;
  }

  saveBackgroundMusicUpload(
    buffer: Buffer,
    mimeType: string,
    originalName: string,
  ): PortfolioData {
    const spec = ALLOWED_AUDIO_MIMES[mimeType.toLowerCase()];
    if (!spec) {
      throw new Error('Unsupported audio format. Upload MP3, WAV, OGG, M4A, AAC, WebM, or FLAC.');
    }
    const current = this.readPortfolio();
    const previousSrc = current.backgroundMusic?.src || '';
    const volume = normalizeMusicVolume(current.backgroundMusic?.volume, DEFAULT_BACKGROUND_MUSIC.volume);

    this.ensureDirs();
    const storedFileName = `music-${crypto.randomUUID()}${spec.ext}`;
    const destPath = this.resolveUploadPath(storedFileName);
    if (!destPath) throw new Error('Invalid upload path.');
    fs.writeFileSync(destPath, buffer);

    const safeOriginalName = path.basename(originalName || `background-music${spec.ext}`).slice(0, 160);
    current.backgroundMusic = {
      src: `/uploads/${storedFileName}`,
      fileName: safeOriginalName,
      custom: true,
      volume,
    };
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);

    if (previousSrc && previousSrc !== current.backgroundMusic.src) {
      this.removeUploadIfOwned(previousSrc);
    }
    return current;
  }

  resetBackgroundMusic(): PortfolioData {
    const current = this.readPortfolio();
    const previousSrc = current.backgroundMusic?.src || '';
    const volume = normalizeMusicVolume(current.backgroundMusic?.volume, DEFAULT_BACKGROUND_MUSIC.volume);
    current.backgroundMusic = {
      ...DEFAULT_BACKGROUND_MUSIC,
      volume,
    };
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);
    if (previousSrc) this.removeUploadIfOwned(previousSrc);
    return current;
  }

  saveWorkUpload(
    slot: number,
    buffer: Buffer,
    mimeType: string,
    originalName: string,
  ): PortfolioData {
    const mediaSpec = ALLOWED_MEDIA_MIMES[mimeType.toLowerCase()];
    if (!mediaSpec) {
      throw new Error('Unsupported media format. Upload PNG, JPG, WebP, GIF, MP4, WebM, or MOV.');
    }
    if (slot < 0 || slot >= DEFAULT_WORKS.length || !Number.isInteger(slot)) {
      throw new Error('Invalid work slot.');
    }
    const current = this.readPortfolio();
    const previousSrc = current.works[slot].src;

    this.ensureDirs();
    const storedFileName = `${crypto.randomUUID()}${mediaSpec.ext}`;
    const destPath = this.resolveUploadPath(storedFileName);
    if (!destPath) throw new Error('Invalid upload path.');
    fs.writeFileSync(destPath, buffer);

    const safeOriginalName = path.basename(originalName || `work-${slot + 1}${mediaSpec.ext}`).slice(0, 120);
    const isStillDefaultTitle = current.works[slot].title === DEFAULT_WORKS[slot].title;
    current.works[slot] = {
      slot,
      title: isStillDefaultTitle ? titleFromFilename(safeOriginalName).slice(0, 80) : current.works[slot].title,
      src: `/uploads/${storedFileName}`,
      kind: mediaSpec.kind,
      custom: true,
      fileName: safeOriginalName,
    };
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);

    if (previousSrc !== current.works[slot].src) {
      this.removeUploadIfOwned(previousSrc);
    }
    return current;
  }

  resetWorkSlot(slot: number): PortfolioData {
    if (slot < 0 || slot >= DEFAULT_WORKS.length || !Number.isInteger(slot)) {
      throw new Error('Invalid work slot.');
    }
    const current = this.readPortfolio();
    const previousSrc = current.works[slot].src;
    current.works[slot] = {...DEFAULT_WORKS[slot]};
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);
    this.removeUploadIfOwned(previousSrc);
    return current;
  }

  saveReelThumbnailUpload(
    slot: number,
    buffer: Buffer,
    mimeType: string,
    originalName: string,
  ): PortfolioData {
    const spec = ALLOWED_REEL_THUMB_MIMES[mimeType.toLowerCase()];
    if (!spec) {
      throw new Error('Unsupported reel thumbnail format. Upload PNG, JPG, WebP, or GIF.');
    }
    if (slot < 0 || slot >= REEL_SLOT_COUNT || !Number.isInteger(slot)) {
      throw new Error('Invalid reel slot.');
    }
    const current = this.readPortfolio();
    const previousSrc = current.reels[slot]?.thumbnailSrc || '';

    this.ensureDirs();
    const storedFileName = `reel-${slot}-${crypto.randomUUID()}${spec.ext}`;
    const destPath = this.resolveUploadPath(storedFileName);
    if (!destPath) throw new Error('Invalid upload path.');
    fs.writeFileSync(destPath, buffer);

    const safeOriginalName = path.basename(originalName || `reel-${slot + 1}${spec.ext}`).slice(0, 120);
    const existing = current.reels[slot] || {...DEFAULT_REELS[slot]};
    current.reels[slot] = {
      ...existing,
      slot,
      title: existing.title || titleFromFilename(safeOriginalName).slice(0, 80),
      thumbnailSrc: `/uploads/${storedFileName}`,
      thumbnailFileName: safeOriginalName,
    };
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);

    if (previousSrc && previousSrc !== current.reels[slot].thumbnailSrc) {
      this.removeUploadIfOwned(previousSrc);
    }
    return current;
  }

  clearReelSlot(slot: number): PortfolioData {
    if (slot < 0 || slot >= REEL_SLOT_COUNT || !Number.isInteger(slot)) {
      throw new Error('Invalid reel slot.');
    }
    const current = this.readPortfolio();
    const previousSrc = current.reels[slot]?.thumbnailSrc || '';
    current.reels[slot] = {...DEFAULT_REELS[slot]};
    current.updatedAt = new Date().toISOString();
    this.atomicWriteJson(this.portfolioFile, current);
    if (previousSrc) this.removeUploadIfOwned(previousSrc);
    return current;
  }

  resetAll(): PortfolioData {
    const current = this.readPortfolio();
    if (current.brandLogo?.src) {
      this.removeUploadIfOwned(current.brandLogo.src);
    }
    if (current.backgroundMusic?.src) {
      this.removeUploadIfOwned(current.backgroundMusic.src);
    }
    for (const w of current.works) {
      this.removeUploadIfOwned(w.src);
    }
    for (const r of current.reels || []) {
      if (r.thumbnailSrc) this.removeUploadIfOwned(r.thumbnailSrc);
    }
    const def = createDefaultPortfolio();
    this.atomicWriteJson(this.portfolioFile, def);
    return def;
  }

  readAdminCredential(): AdminCredentialStore | null {
    if (!fs.existsSync(this.adminFile)) return null;
    try {
      const raw = fs.readFileSync(this.adminFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.adminHash === 'string' && parsed.adminHash.includes(':')) {
        return parsed as AdminCredentialStore;
      }
      return null;
    } catch {
      return null;
    }
  }

  claimAdminCredential(adminHash: string): boolean {
    this.ensureDirs();
    if (fs.existsSync(this.adminFile)) {
      return false;
    }
    try {
      const fd = fs.openSync(this.adminFile, 'wx');
      try {
        const record: AdminCredentialStore = {
          adminHash,
          claimedAt: new Date().toISOString(),
        };
        fs.writeFileSync(fd, JSON.stringify(record, null, 2), 'utf8');
      } finally {
        fs.closeSync(fd);
      }
      return true;
    } catch {
      return false;
    }
  }
}
