import {
  STORAGE_SNOW_KEY,
  SnowFlake,
  SnowTone,
  SnowWindState,
  computeFlakeAlpha,
  createSnowFlakes,
  resolveSnowParticleCount,
  resolveSnowPreference,
  stepSnowFlakes,
} from './christmasSnow.ts';

export interface MountChristmasSnowOptions {
  canvas: HTMLCanvasElement;
  isSoftwareGl?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
}

export interface ChristmasSnowController {
  setEnabled: (nextEnabled: boolean, persist?: boolean) => void;
  toggle: () => boolean;
  isEnabled: () => boolean;
  destroy: () => void;
}

const TONE_RGB: Record<SnowTone, string> = {
  ivory: '244, 241, 234',
  frost: '220, 234, 255',
  champagne: '245, 226, 184',
};

function createSoftDotSprite(rgb: string): HTMLCanvasElement {
  const size = 64;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return off;

  const half = size / 2;
  const grad = octx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${rgb}, 1)`);
  grad.addColorStop(0.28, `rgba(${rgb}, 0.72)`);
  grad.addColorStop(0.62, `rgba(${rgb}, 0.22)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return off;
}

function createCrystalSprite(rgb: string): HTMLCanvasElement {
  const size = 64;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return off;

  const half = size / 2;
  const glow = octx.createRadialGradient(half, half, 0, half, half, half * 0.85);
  glow.addColorStop(0, `rgba(${rgb}, 0.42)`);
  glow.addColorStop(0.5, `rgba(${rgb}, 0.08)`);
  glow.addColorStop(1, `rgba(${rgb}, 0)`);
  octx.fillStyle = glow;
  octx.fillRect(0, 0, size, size);

  octx.save();
  octx.translate(half, half);
  octx.strokeStyle = `rgba(${rgb}, 0.96)`;
  octx.lineCap = 'round';
  octx.lineWidth = 2.0;

  const armLen = 22;
  for (let i = 0; i < 6; i++) {
    octx.save();
    octx.rotate((i * Math.PI) / 3);
    octx.beginPath();
    octx.moveTo(0, 0);
    octx.lineTo(0, -armLen);
    // Upper delicate chevron branch
    octx.moveTo(0, -armLen * 0.58);
    octx.lineTo(-5.2, -armLen * 0.8);
    octx.moveTo(0, -armLen * 0.58);
    octx.lineTo(5.2, -armLen * 0.8);
    // Lower fine barb
    octx.moveTo(0, -armLen * 0.34);
    octx.lineTo(-3.2, -armLen * 0.48);
    octx.moveTo(0, -armLen * 0.34);
    octx.lineTo(3.2, -armLen * 0.48);
    octx.stroke();
    octx.restore();
  }

  // Crisp center gem
  octx.fillStyle = `rgba(${rgb}, 1)`;
  octx.beginPath();
  octx.arc(0, 0, 2.1, 0, Math.PI * 2);
  octx.fill();
  octx.restore();

  return off;
}

export function readStoredSnowEnabled(): boolean {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_SNOW_KEY);
  } catch {}
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return resolveSnowPreference(saved, prefersReduced);
}

export function persistSnowEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_SNOW_KEY, enabled ? '1' : '0');
  } catch {}
}

export function mountChristmasSnow({
  canvas,
  isSoftwareGl = false,
  onEnabledChange,
}: MountChristmasSnowOptions): ChristmasSnowController {
  const ctx = canvas.getContext('2d', {alpha: true});
  let width = Math.max(1, window.innerWidth || 1280);
  let height = Math.max(1, window.innerHeight || 720);
  let dpr = 1;
  let enabled = readStoredSnowEnabled();
  let flakes: SnowFlake[] = [];
  let rafId = 0;
  let lastNow = 0;
  let elapsedTime = 0;
  let destroyed = false;

  const dotSprites: Record<SnowTone, HTMLCanvasElement> = {
    ivory: createSoftDotSprite(TONE_RGB.ivory),
    frost: createSoftDotSprite(TONE_RGB.frost),
    champagne: createSoftDotSprite(TONE_RGB.champagne),
  };
  const crystalSprites: Record<SnowTone, HTMLCanvasElement> = {
    ivory: createCrystalSprite(TONE_RGB.ivory),
    frost: createCrystalSprite(TONE_RGB.frost),
    champagne: createCrystalSprite(TONE_RGB.champagne),
  };

  const windState: SnowWindState = {
    timeSec: 0,
    pointerActive: false,
    pointerX: width * 0.5,
    pointerY: height * 0.5,
    pointerVx: 0,
    pointerVy: 0,
  };
  let lastPointerT = 0;

  function syncCanvasAttrs() {
    canvas.dataset.snowActive = enabled ? 'true' : 'false';
    canvas.dataset.snowFlakes = String(flakes.length);
  }

  function resize() {
    const nextW = Math.max(1, window.innerWidth || 1280);
    const nextH = Math.max(1, window.innerHeight || 720);
    // Skip minor mobile browser address-bar height jitters
    if (
      flakes.length > 0 &&
      nextW === width &&
      nextW <= 760 &&
      Math.abs(nextH - height) < 110
    ) {
      return;
    }
    const prevW = width;
    const prevH = height;
    width = nextW;
    height = nextH;
    dpr = Math.min(
      window.devicePixelRatio || 1,
      isSoftwareGl ? 1 : width <= 760 ? 1.5 : 1.75,
    );
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const desiredCount = resolveSnowParticleCount(width, height, isSoftwareGl);
    if (flakes.length === 0) {
      flakes = createSnowFlakes(width, height, desiredCount);
    } else {
      const sx = width / prevW;
      const sy = height / prevH;
      for (const f of flakes) {
        f.x *= sx;
        f.y *= sy;
      }
      if (flakes.length < desiredCount) {
        flakes.push(
          ...createSnowFlakes(width, height, desiredCount - flakes.length),
        );
      } else if (flakes.length > desiredCount) {
        flakes.length = desiredCount;
      }
    }
    syncCanvasAttrs();
  }

  function drawFrame() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!enabled) return;

    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      const alpha = computeFlakeAlpha(f, elapsedTime);
      ctx.globalAlpha = alpha;

      if (f.kind === 'crystal') {
        const sprite = crystalSprites[f.tone];
        const drawSize = f.radius * 2.55;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rotation);
        ctx.drawImage(
          sprite,
          -drawSize * 0.5,
          -drawSize * 0.5,
          drawSize,
          drawSize,
        );
        ctx.restore();
      } else {
        const sprite = dotSprites[f.tone];
        const drawSize = f.radius * (f.kind === 'bokeh' ? 3.2 : 2.9);
        ctx.drawImage(
          sprite,
          f.x - drawSize * 0.5,
          f.y - drawSize * 0.5,
          drawSize,
          drawSize,
        );
      }
    }
    ctx.globalAlpha = 1;
  }

  let lastPaintNow = 0;
  const minFrameMs = isSoftwareGl ? 32 : 0;

  function tick(now: number) {
    if (destroyed || !enabled) {
      rafId = 0;
      return;
    }
    if (!document.hidden) {
      if (minFrameMs > 0 && lastPaintNow && now - lastPaintNow < minFrameMs) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      lastPaintNow = now;
      const dt = lastNow ? Math.min(0.05, Math.max(0, (now - lastNow) * 0.001)) : 1 / 60;
      lastNow = now;
      elapsedTime += dt;
      windState.timeSec = elapsedTime;

      stepSnowFlakes(flakes, dt, width, height, windState);

      // Decay pointer velocity smoothly between move events
      const pDecay = Math.exp(-dt * 5.0);
      windState.pointerVx *= pDecay;
      windState.pointerVy *= pDecay;

      drawFrame();
    } else {
      lastNow = 0;
    }
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (destroyed || !enabled || rafId) return;
    lastNow = 0;
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    }
  }

  function handlePointerMove(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    const now = performance.now();
    const dt = lastPointerT ? Math.max(0.008, (now - lastPointerT) * 0.001) : 0.016;
    if (windState.pointerActive) {
      windState.pointerVx = Math.max(
        -900,
        Math.min(900, (e.clientX - windState.pointerX) / dt),
      );
      windState.pointerVy = Math.max(
        -900,
        Math.min(900, (e.clientY - windState.pointerY) / dt),
      );
    }
    windState.pointerActive = true;
    windState.pointerX = e.clientX;
    windState.pointerY = e.clientY;
    lastPointerT = now;
  }

  function handlePointerLeave() {
    windState.pointerActive = false;
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      lastNow = 0;
    }
  }

  function setEnabled(nextEnabled: boolean, persist = true) {
    enabled = Boolean(nextEnabled);
    if (persist) persistSnowEnabled(enabled);
    syncCanvasAttrs();
    onEnabledChange?.(enabled);
    if (enabled) {
      startLoop();
    } else {
      stopLoop();
    }
  }

  resize();
  syncCanvasAttrs();
  onEnabledChange?.(enabled);

  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', handlePointerMove, {passive: true});
  document.addEventListener('mouseleave', handlePointerLeave);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  if (enabled) {
    // Paint frame 0 synchronously so first visual paint already includes gentle snowflakes
    drawFrame();
    startLoop();
  }

  return {
    setEnabled,
    toggle: () => {
      setEnabled(!enabled, true);
      return enabled;
    },
    isEnabled: () => enabled,
    destroy: () => {
      destroyed = true;
      stopLoop();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    },
  };
}
