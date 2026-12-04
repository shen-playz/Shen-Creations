export type SnowLayer = 0 | 1 | 2;
export type SnowFlakeKind = 'dot' | 'bokeh' | 'crystal';
export type SnowTone = 'ivory' | 'frost' | 'champagne';

export interface SnowFlake {
  x: number;
  y: number;
  radius: number;
  baseAlpha: number;
  twinklePhase: number;
  twinkleSpeed: number;
  speedY: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  layer: SnowLayer;
  kind: SnowFlakeKind;
  tone: SnowTone;
  rotation: number;
  rotSpeed: number;
  wakeVx: number;
  wakeVy: number;
}

export interface SnowWindState {
  timeSec: number;
  pointerActive: boolean;
  pointerX: number;
  pointerY: number;
  pointerVx: number;
  pointerVy: number;
}

export const STORAGE_SNOW_KEY = 'vante_christmas_snow';

const LAYER_WIND_SCALE: Record<SnowLayer, number> = {
  0: 0.45,
  1: 0.85,
  2: 1.2,
};

export function resolveSnowParticleCount(
  width: number,
  height: number,
  isSoftwareGl = false,
): number {
  const safeW = Number.isFinite(width) && width > 0 ? width : 1280;
  const safeH = Number.isFinite(height) && height > 0 ? height : 720;
  const area = safeW * safeH;
  // Scale naturally with viewport area: ~48 on mobile (390x844), ~115 on desktop (1440x900)
  const raw = Math.round(30 + (area / 1_296_000) * 85);
  const clamped = Math.max(36, Math.min(130, raw));
  if (!isSoftwareGl) return clamped;
  return Math.max(32, Math.round(clamped * 0.78));
}

export function resolveSnowPreference(
  storedValue: string | null | undefined,
  prefersReducedMotion = false,
): boolean {
  if (storedValue === '0' || storedValue === 'false') return false;
  if (storedValue === '1' || storedValue === 'true') return true;
  return !prefersReducedMotion;
}

export function createSnowFlakes(
  width: number,
  height: number,
  count: number,
  rng: () => number = Math.random,
): SnowFlake[] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const safeCount = Math.max(0, Math.floor(count));
  const flakes: SnowFlake[] = [];

  for (let i = 0; i < safeCount; i++) {
    const roll = rng();
    const layer: SnowLayer = roll < 0.48 ? 0 : roll < 0.86 ? 1 : 2;

    let kind: SnowFlakeKind = 'dot';
    let tone: SnowTone = rng() < 0.62 ? 'ivory' : 'frost';
    let radius = 1.4;
    let baseAlpha = 0.3;
    let speedY = 26;
    let swayAmp = 10;
    let swayFreq = 0.6;

    if (layer === 0) {
      kind = 'dot';
      radius = 1.1 + rng() * 1.1;
      baseAlpha = 0.22 + rng() * 0.2;
      speedY = 18 + rng() * 16;
      swayAmp = 6 + rng() * 8;
      swayFreq = 0.38 + rng() * 0.35;
    } else if (layer === 1) {
      const isCrystal = rng() < 0.16;
      kind = isCrystal ? 'crystal' : 'dot';
      if (isCrystal) {
        tone = rng() < 0.26 ? 'champagne' : rng() < 0.65 ? 'frost' : 'ivory';
        radius = 4.8 + rng() * 3.4;
        baseAlpha = 0.34 + rng() * 0.26;
      } else {
        tone = rng() < 0.68 ? 'ivory' : 'frost';
        radius = 2.0 + rng() * 1.6;
        baseAlpha = 0.42 + rng() * 0.3;
      }
      speedY = 36 + rng() * 28;
      swayAmp = 12 + rng() * 16;
      swayFreq = 0.52 + rng() * 0.48;
    } else {
      kind = 'bokeh';
      tone = rng() < 0.72 ? 'ivory' : 'frost';
      radius = 5.5 + rng() * 5.0;
      baseAlpha = 0.09 + rng() * 0.11;
      speedY = 66 + rng() * 36;
      swayAmp = 18 + rng() * 20;
      swayFreq = 0.65 + rng() * 0.45;
    }

    flakes.push({
      x: rng() * safeW,
      y: rng() * safeH,
      radius,
      baseAlpha,
      twinklePhase: rng() * Math.PI * 2,
      twinkleSpeed: 0.9 + rng() * 1.5,
      speedY,
      swayAmp,
      swayFreq,
      swayPhase: rng() * Math.PI * 2,
      layer,
      kind,
      tone,
      rotation: rng() * Math.PI * 2,
      rotSpeed: (rng() - 0.5) * (kind === 'crystal' ? 0.65 : 0.25),
      wakeVx: 0,
      wakeVy: 0,
    });
  }

  return flakes;
}

export function computeAmbientWindX(timeSec: number, layer: SnowLayer): number {
  const baseGust =
    11 * Math.sin(timeSec * 0.28) + 6 * Math.sin(timeSec * 0.73 + 1.3);
  return baseGust * LAYER_WIND_SCALE[layer];
}

export function computeFlakeAlpha(flake: SnowFlake, timeSec: number): number {
  const shimmer =
    0.84 + 0.16 * Math.sin(timeSec * flake.twinkleSpeed + flake.twinklePhase);
  return Math.max(0.03, Math.min(0.9, flake.baseAlpha * shimmer));
}

export function stepSnowFlakes(
  flakes: SnowFlake[],
  dtSec: number,
  width: number,
  height: number,
  wind: SnowWindState,
): void {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const dt = Math.max(0, Math.min(0.05, Number.isFinite(dtSec) ? dtSec : 0));
  if (dt === 0) return;

  const t = wind.timeSec;
  const wakeDecay = Math.exp(-dt * 2.6);
  const margin = 18;
  const wakeRadius = 150;
  const wakeRadiusSq = wakeRadius * wakeRadius;

  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i];

    // Gentle cursor air-current wake
    if (wind.pointerActive && f.layer > 0) {
      const dx = f.x - wind.pointerX;
      const dy = f.y - wind.pointerY;
      const distSq = dx * dx + dy * dy;
      if (distSq > 1 && distSq < wakeRadiusSq) {
        const dist = Math.sqrt(distSq);
        const falloff = 1 - dist / wakeRadius;
        const radialForce = falloff * falloff * (f.layer === 2 ? 220 : 140) * dt;
        f.wakeVx += (dx / dist) * radialForce + wind.pointerVx * 0.12 * falloff * dt;
        f.wakeVy += (dy / dist) * radialForce * 0.65 + wind.pointerVy * 0.08 * falloff * dt;
      }
    }

    f.wakeVx *= wakeDecay;
    f.wakeVy *= wakeDecay;

    // Clamp wake speed so fast mouse flicks feel fluid, never teleporting
    const maxWake = 150;
    if (f.wakeVx > maxWake) f.wakeVx = maxWake;
    else if (f.wakeVx < -maxWake) f.wakeVx = -maxWake;
    if (f.wakeVy > maxWake) f.wakeVy = maxWake;
    else if (f.wakeVy < -maxWake) f.wakeVy = -maxWake;

    const gustX = computeAmbientWindX(t, f.layer);
    const swayVx =
      Math.cos(t * f.swayFreq + f.swayPhase) * f.swayAmp * f.swayFreq;

    f.x += (gustX + swayVx + f.wakeVx) * dt;
    f.y += (f.speedY + f.wakeVy) * dt;
    f.rotation += f.rotSpeed * dt;

    // Seamless viewport wrap-around
    if (f.y > safeH + margin) {
      f.y = -margin + ((f.y - safeH - margin) % (safeH + margin * 2));
      if (f.x < 0 || f.x > safeW) {
        f.x = ((f.x % safeW) + safeW) % safeW;
      }
    } else if (f.y < -margin) {
      f.y = safeH + margin - ((-margin - f.y) % (safeH + margin * 2));
    }

    if (f.x > safeW + margin) {
      f.x = -margin + ((f.x - safeW - margin) % (safeW + margin * 2));
    } else if (f.x < -margin) {
      f.x = safeW + margin - ((-margin - f.x) % (safeW + margin * 2));
    }
  }
}
