export const CARD_W = 1.44;
export const CARD_H = 1.80;
export const GAP = 0.06;
export const STEP = CARD_W + GAP;
export const FOV = 35;
export const GZ = 8;
export const PH0 = -1.5;
export const PH1 = Math.PI * 2 + 1.35;

export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (t: number): number => t * t * (3 - 2 * t);
export const out = (t: number): number => 1 - (1 - t) ** 3;
export const span = (p: number, a: number, b: number): number => clamp((p - a) / (b - a));

export function computeFov(asp: number): number {
  return asp < 16 / 9 ? (Math.atan(0.561 / asp) * 360) / Math.PI : FOV;
}

export function computeRibbonCardScale(asp: number): number {
  if (asp >= 0.9) return 1;
  return clamp(0.96 / Math.max(0.32, asp), 1.25, 2.15);
}

export interface GridSlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  gh: number;
  gw: number;
  vw: number;
  vh: number;
  cols: number;
  rows: number;
  c: number;
  r: number;
}

export function computeGridSlot(i: number, asp: number): GridSlotRect {
  const fov = computeFov(asp);
  const tanH = Math.tan((fov * Math.PI) / 360);
  const isMobile = asp < 0.9;
  const cols = isMobile ? 2 : 4;
  const rows = isMobile ? 4 : 2;
  const vh = 2 * GZ * tanH;
  const vw = vh * asp;
  const maxGw = vw * (cols === 4 ? 0.74 : 0.92);
  const maxGh = vh * (cols === 4 ? 0.68 : 0.805);
  const gap = vw * (cols === 4 ? 0.015 : 0.032);
  const vGap = gap * (cols === 4 ? 1.35 : 0.78);

  let cw = (maxGw - gap * (cols - 1)) / cols;
  let ch = cw / (CARD_W / CARD_H);
  let gh = ch * rows + vGap * (rows - 1);
  if (gh > maxGh) {
    ch = Math.max(0.1, maxGh - vGap * (rows - 1)) / rows;
    cw = ch * (CARD_W / CARD_H);
    gh = ch * rows + vGap * (rows - 1);
  }
  const gw = cw * cols + gap * (cols - 1);
  const c = i % cols;
  const r = Math.floor(i / cols);
  const yCenter = isMobile ? vh * 0.008 : 0;
  return {
    x: -gw / 2 + cw / 2 + c * (cw + gap),
    y: yCenter + gh / 2 - ch / 2 - r * (ch + vGap),
    w: cw,
    h: ch,
    gh,
    gw,
    vw,
    vh,
    cols,
    rows,
    c,
    r,
  };
}

export interface HeadlinePose {
  rise: number;
  run: number;
  yShiftVh: number;
  hlOpacity: number;
  capOpacity: number;
}

export function computeHeadlinePose(pp: number, isMobile: boolean): HeadlinePose {
  if (isMobile) {
    const rise = 1 - out(span(pp, 0, 0.14));
    const run = mix(0, 115, span(pp, 0.04, 0.52));
    const hlOpacity = 1 - span(pp, 0.34, 0.48);
    const capOpacity = 1 - span(pp, 0.10, 0.20);
    return {
      rise,
      run,
      yShiftVh: rise * 8,
      hlOpacity,
      capOpacity,
    };
  }
  const rise = 1 - out(span(pp, 0, 0.12));
  const run = mix(-50, 105, span(pp, 0, 0.58));
  const hlOpacity = 1 - span(pp, 0.48, 0.58);
  const capOpacity = 1 - span(pp, 0.52, 0.57);
  return {
    rise,
    run,
    yShiftVh: rise * 34,
    hlOpacity,
    capOpacity,
  };
}

export function ribbonDepth(t: number): number {
  const ph = mix(PH0, PH1, t);
  const cs = Math.cos(ph);
  return cs > 0 ? 7.6 + 16.4 * cs ** 0.9 : 7.6 + 2.2 * cs;
}
