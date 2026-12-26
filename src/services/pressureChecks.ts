import { EegBandState } from '../types/axiom';

export interface PressureBandCorrection {
  band: string;
  requested: number;
  corrected: number;
}

export interface PressureCheckResult<T> {
  value: T;
  corrections: PressureBandCorrection[];
}

const MIN_BAND = 0.05;
const MAX_BAND = 1.0;
const MAX_MAG_PRESSURE = 3.0;

function checkRange(
  name: string,
  value: number,
  minimum: number,
  maximum: number
): [number, PressureBandCorrection | null] {
  const corrected = Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : minimum;
  const rounded = Number(corrected.toFixed(3));
  const correction = rounded !== value ? { band: name, requested: value, corrected: rounded } : null;
  return [rounded, correction];
}

export function checkEegBands(bands: EegBandState): PressureCheckResult<EegBandState> {
  const entries: [keyof EegBandState, number][] = [
    ['delta', bands.delta],
    ['theta', bands.theta],
    ['alpha', bands.alpha],
    ['beta', bands.beta],
    ['gamma', bands.gamma],
  ];
  const corrections: PressureBandCorrection[] = [];
  const out: EegBandState = { ...bands };
  for (const [name, val] of entries) {
    const [fixed, corr] = checkRange(name, val, MIN_BAND, MAX_BAND);
    out[name] = fixed;
    if (corr) corrections.push(corr);
  }
  return { value: out, corrections };
}

export function checkMagPressure(value: number, enforceRange: boolean): PressureCheckResult<number> {
  if (!enforceRange) return { value, corrections: [] };
  const [fixed, corr] = checkRange('magPressure', value, 0.0, MAX_MAG_PRESSURE);
  return { value: fixed, corrections: corr ? [corr] : [] };
}

export type PressureHintLookupResult =
  | { found: true; symbol: string; hint: string }
  | { found: false; symbol: string };

export const DEFAULT_HINT_SYMBOL = '1++';
export const DEFAULT_HINT_TEXT =
  'Symbolic pressure label only; no numeric threshold or automatic pressure change.';
export const RETRO_HUNT_SYMBOL = 'Retro 7 Hunt';
export const RETRO_HUNT_TEXT = 'A7:;retro axiom';

const PRESSURE_HINTS: Record<string, string> = {
  [DEFAULT_HINT_SYMBOL]: DEFAULT_HINT_TEXT,
  [RETRO_HUNT_SYMBOL]: RETRO_HUNT_TEXT,
};

export function lookupPressureHint(input: string): PressureHintLookupResult {
  const symbol = input.trim();
  const hint = PRESSURE_HINTS[symbol];
  if (!hint) return { found: false, symbol };
  return { found: true, symbol, hint };
}
