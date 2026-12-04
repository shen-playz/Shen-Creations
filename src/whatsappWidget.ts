export function buildWhatsAppUrl(rawPhone: unknown): string {
  if (typeof rawPhone !== 'string') return '';
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';

  if (trimmed.startsWith('00')) {
    digits = digits.replace(/^00+/, '');
  } else if (!trimmed.startsWith('+') && /^0\d{9}$/.test(digits)) {
    // Normalize 10-digit local Sri Lankan numbers (e.g. 0771234567 -> 94771234567)
    digits = `94${digits.slice(1)}`;
  }

  if (digits.length < 7 || digits.length > 15) return '';
  return `https://wa.me/${digits}`;
}

export interface WhatsAppDockParams {
  viewportHeight: number;
  footerTop: number | null;
  baseBottomPx: number;
  footerClearancePx?: number;
}

export function computeFloatingWhatsAppBottom({
  viewportHeight,
  footerTop,
  baseBottomPx,
  footerClearancePx = 16,
}: WhatsAppDockParams): number {
  const safeBase = Number.isFinite(baseBottomPx) ? Math.max(0, baseBottomPx) : 24;
  if (
    footerTop === null ||
    !Number.isFinite(footerTop) ||
    !Number.isFinite(viewportHeight) ||
    viewportHeight <= 0
  ) {
    return safeBase;
  }
  const footerVisibleHeight = viewportHeight - footerTop;
  return Math.max(safeBase, Math.round(footerVisibleHeight + footerClearancePx));
}
