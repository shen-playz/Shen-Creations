export function smoothProgress(
  current: number,
  target: number,
  dtSeconds: number,
  rate = 6.0,
): number {
  const diff = target - current;
  if (Math.abs(diff) < 0.00003) return target;
  const dt = Math.min(Math.max(dtSeconds, 0.001), 0.05);
  const alpha = 1 - Math.exp(-rate * dt);
  const next = current + diff * alpha;
  return Math.abs(target - next) < 0.00003 ? target : next;
}
