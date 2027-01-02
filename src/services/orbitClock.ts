/**
 * Shared continuous orbit azimuth. The probe publishes azimuth in 250 ms steps; audio panners and
 * the visual lanes both sample this clock so they move on the same smooth, unwrapped trajectory.
 */
const MAX_EXTRAPOLATE_MS = 600;
const MAX_RATE_DEG_PER_MS = 0.2;

let seen = false;
let unwrappedDeg = 0;
let lastAtMs = 0;
let rateDegPerMs = 0;

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const wrap360 = (d: number) => ((d % 360) + 360) % 360;

export function updateOrbitClock(azimuthDeg: number, nowMs: number): void {
  if (!Number.isFinite(azimuthDeg)) return;
  if (!seen || nowMs - lastAtMs > 2000) {
    seen = true;
    unwrappedDeg = wrap360(azimuthDeg);
    lastAtMs = nowMs;
    rateDegPerMs = 0;
    return;
  }
  const dt = nowMs - lastAtMs;
  // Current extrapolated position vs. authoritative sample: shortest signed arc, so 359 -> 0 never reverses.
  const predicted = unwrappedDeg + rateDegPerMs * Math.min(dt, MAX_EXTRAPOLATE_MS);
  const delta = wrap180(azimuthDeg - predicted);
  const moved = wrap180(azimuthDeg - unwrappedDeg);
  if (Math.abs(moved) < 1e-6) {
    // Same snapshot re-applied, or the orbit has genuinely stopped
    if (dt >= 400) {
      rateDegPerMs = 0;
      lastAtMs = nowMs;
    }
    return;
  }
  if (dt < 20) return;
  const inst = moved / dt;
  rateDegPerMs = Math.max(-MAX_RATE_DEG_PER_MS, Math.min(MAX_RATE_DEG_PER_MS, rateDegPerMs * 0.4 + inst * 0.6));
  unwrappedDeg = predicted + delta;
  lastAtMs = nowMs;
}

export function sampleOrbitAzimuth(nowMs: number, fallbackDeg = 0): number {
  if (!seen) return Number.isFinite(fallbackDeg) ? fallbackDeg : 0;
  const dt = Math.max(0, Math.min(MAX_EXTRAPOLATE_MS, nowMs - lastAtMs));
  return wrap360(unwrappedDeg + rateDegPerMs * dt);
}

export function resetOrbitClock(): void {
  seen = false;
  rateDegPerMs = 0;
}
