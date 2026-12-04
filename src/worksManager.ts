export const INSTAGRAM_POST_WIDTH = 1080;
export const INSTAGRAM_POST_HEIGHT = 1350;
export const INSTAGRAM_POST_ASPECT = INSTAGRAM_POST_WIDTH / INSTAGRAM_POST_HEIGHT;

export type ImageFitMode = 'cover' | 'contain';

export interface ImageResizeRect {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  targetWidth: number;
  targetHeight: number;
}

export function titleFromFilename(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Untitled Work';
}

export function isSupportedMediaType(mimeType: string): 'video' | 'image' | null {
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('image/')) return 'image';
  return null;
}

export function computeCoverScale(
  mediaWidth: number,
  mediaHeight: number,
  cardWidth: number,
  cardHeight: number,
): [number, number] {
  if (!mediaWidth || !mediaHeight || !cardWidth || !cardHeight) return [1, 1];
  const va = mediaWidth / mediaHeight;
  const ca = cardWidth / cardHeight;
  return [va > ca ? ca / va : 1, va > ca ? 1 : va / ca];
}

export function shouldNormalizeImageDimensions(
  width: number,
  height: number,
  targetWidth = INSTAGRAM_POST_WIDTH,
  targetHeight = INSTAGRAM_POST_HEIGHT,
): boolean {
  return width !== targetWidth || height !== targetHeight;
}

export function computeInstagramDrawRect(
  sourceWidth: number,
  sourceHeight: number,
  mode: ImageFitMode = 'cover',
  targetWidth = INSTAGRAM_POST_WIDTH,
  targetHeight = INSTAGRAM_POST_HEIGHT,
): ImageResizeRect {
  if (sourceWidth <= 0 || sourceHeight <= 0 || targetWidth <= 0 || targetHeight <= 0) {
    return {dx: 0, dy: 0, dw: targetWidth, dh: targetHeight, targetWidth, targetHeight};
  }
  const srcAspect = sourceWidth / sourceHeight;
  const dstAspect = targetWidth / targetHeight;

  let dw = targetWidth;
  let dh = targetHeight;

  if (mode === 'cover') {
    if (srcAspect > dstAspect) {
      dh = targetHeight;
      dw = targetHeight * srcAspect;
    } else {
      dw = targetWidth;
      dh = targetWidth / srcAspect;
    }
  } else {
    if (srcAspect > dstAspect) {
      dw = targetWidth;
      dh = targetWidth / srcAspect;
    } else {
      dh = targetHeight;
      dw = targetHeight * srcAspect;
    }
  }

  return {
    dx: (targetWidth - dw) / 2,
    dy: (targetHeight - dh) / 2,
    dw,
    dh,
    targetWidth,
    targetHeight,
  };
}

export function resolveOutputImageFormat(mimeType: string): {mime: string; ext: string} {
  const normalized = (mimeType || '').toLowerCase();
  if (normalized === 'image/png') return {mime: 'image/png', ext: '.png'};
  if (normalized === 'image/webp') return {mime: 'image/webp', ext: '.webp'};
  return {mime: 'image/jpeg', ext: '.jpg'};
}
