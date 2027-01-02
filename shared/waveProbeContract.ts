/**
 * Shared contract between the Express backend async Wave-Round Probe (server.ts)
 * and the browser Web Audio stereo listening engine (src/).
 *
 * Uses erased TypeScript types only so Node 22+ native type-stripping, tsx, and Vite
 * can all import this module directly without compilation mismatch.
 */

import type {
  CalibrationSnapshot,
  DeviceLease,
  ProbeResetMarker,
  TelemetryFrameMeta,
  WindowCursor,
} from './probeLeaseDsp.ts';

export type WaveBandKey = 'delta' | 'theta' | 'alpha' | 'beta' | 'gamma';

export type ProbeSynthWaveform = 'sine' | 'triangle' | 'sawtooth';

export type ProbeModeId = 'DELIBERATE' | 'SLEEP';

export type ListeningProfileId =
  | 'CRYSTAL_AUTONOMOUS'
  | 'HEADPHONE_BINAURAL'
  | 'SPEAKER_ISOCRON'
  | 'SOFT_AMBIENT';

export type WaveRoundId =
  | 'DELTA_THETA_GROUND'
  | 'THETA_ALPHA_BRIDGE'
  | 'ALPHA_COHERENCE'
  | 'ALPHA_BETA_FOCUS'
  | 'BETA_GAMMA_SYNC'
  | 'FULL_SPECTRUM_ROUND';

export interface WaveBandWeights {
  delta: number; // 0.5-4 Hz
  theta: number; // 4-8 Hz
  alpha: number; // 8-13 Hz
  beta: number; // 13-30 Hz
  gamma: number; // 30-45 Hz
}

export interface ProbeModeSpec {
  id: ProbeModeId;
  label: string;
  shortLabel: string;
  description: string;
  allowedRoundIds: ReadonlyArray<WaveRoundId>;
  durationMultiplier: number; // multiplies preset durationMs
  phaseStepRad: number; // drift speed per daemon tick
  forceSineWaveform: boolean;
  maxCarrierHz: number;
  binauralScale: number;
  cutoffScale: number;
  maxCutoffHz: number;
  filterQScale: number;
  subScale: number;
  shimmerScale: number;
  pulseScale: number;
  widthScale: number;
  panRateScale: number;
  modeTrimDb: number; // extra overnight attenuation for Sleep
  synthGlideSec: number; // setTargetAtTime transition smoothing
}

export interface ListeningProfileSpec {
  id: ListeningProfileId;
  label: string;
  description: string;
  binauralFactor: number; // 0 = mono isochronic (speakers), 1 = full stereo binaural (headphones)
  stereoWidthBase: number; // 0..1
  filterScale: number; // scales low-pass warmth cutoff
  pulseScale: number; // scales isochronic modulation depth
  subScale: number; // scales sub-octave grounding bed
  shimmerScale: number; // scales harmonic fifth shimmer
}

export interface WaveRoundPreset {
  id: WaveRoundId;
  label: string;
  description: string;
  dominantBand: WaveBandKey;
  weights: WaveBandWeights;
  baseCarrierHz: number;
  baseBeatHz: number;
  waveform: ProbeSynthWaveform;
  baseHarmonicMix: number;
  modulationDepth: number;
  baseCutoffHz: number;
  baseFilterQ: number;
  durationMs: number;
}

export interface WaveProbeListeningParams {
  leftHz: number;
  rightHz: number;
  binauralSplitHz: number;
  filterCutoffHz: number;
  filterQ: number;
  subAnchorGain: number;
  shimmerMix: number;
  stereoWidth: number;
  panRateHz: number;
  perceptualTrimDb: number; // equal-loudness compensation (-9..0 dB)
  isochronicPulseDepth: number;
  crystallizationPct: number; // 0..100 autonomous phase-lock convergence
  crystalState: 'CONVERGING' | 'LOCKED' | 'HOLDING';
  // Optional additive 360° spatial binaural orbit telemetry
  azimuthDeg?: number; // 0..360° continuous orbital pan angle
  elevationDeg?: number; // -45..+45° vertical halo tilt
  spread360Pct?: number; // 0..100% all-round 360° spread (0 = mono-safe speaker mode)
  orbitRadiusM?: number; // 0.8..3.6 m virtual HRTF orbit radius
  transitionMorphPct?: number; // 0..100% round entry/exit transition envelope
  // Optional additive tension-density & progressive focus buildup telemetry
  tensionDensityNorm?: number; // 0..1 effective harmonic tension density
  focusBuildupNorm?: number; // 0..1 progressive focus buildup curve within active round
}

export interface WaveProbeSynthTarget {
  carrierHz: number;
  beatHz: number;
  harmonicMix: number;
  waveform: ProbeSynthWaveform;
  modulationDepth: number;
  synthGlideSec: number;
  bandFrequenciesHz: WaveBandWeights;
  listening: WaveProbeListeningParams;
}

export interface WaveProbeLockBounds {
  frequencyLocked: true;
  waveformLocked: true;
  harmonicLocked: true;
  beatLocked: true;
  filterLocked: true;
  binauralLocked: true;
  maxTrimOffsetHz: number; // user can only trim within [-8, +8] Hz
  minMonitorGain: number;
  maxMonitorGain: number;
  allowCombinationSwitch: true;
  allowListeningProfileSwitch: true;
  allowModeSwitch: true;
}

export interface WaveProbeHistoryEntry {
  cycleIndex: number;
  roundIndex: number;
  roundId: WaveRoundId;
  roundLabel: string;
  dominantBand: WaveBandKey;
  carrierHz: number;
  beatHz: number;
  waveform: ProbeSynthWaveform;
  crystallizationPct: number;
  probeMode: ProbeModeId;
  listeningProfile: ListeningProfileId;
  timestampIso: string;
  digestSha256: string;
}

export interface WaveProbeSnapshot {
  running: boolean;
  autonomousSync: boolean;
  probeMode: ProbeModeId;
  listeningProfile: ListeningProfileId;
  cycleIndex: number;
  roundIndex: number;
  roundId: WaveRoundId;
  roundLabel: string;
  roundDescription: string;
  dominantBand: WaveBandKey;
  phaseRad: number;
  roundProgressPct: number;
  roundDurationMs: number;
  updatedAtIso: string;
  uptimeMs: number;
  digestSha256: string;
  weights: WaveBandWeights;
  target: WaveProbeSynthTarget;
  bounds: WaveProbeLockBounds;
  history: WaveProbeHistoryEntry[];
  // Additive fail-closed lease DSP telemetry (optional for backward compatibility)
  bootId?: string;
  continuityState?: ProbeContinuityState;
  boundReport?: FrequencyBoundReport;
  lease?: DeviceLease;
  cursor?: WindowCursor;
  calibration?: CalibrationSnapshot;
  telemetryFrame?: TelemetryFrameMeta;
  lastResetMarker?: ProbeResetMarker | null;
  personalization?: ProbePersonalization;
  // Additive 2-phase audio sync calibration state for modality/settings transitions
  syncCalibration?: TwoPhaseSyncCalibration;
}

export interface ProbePersonalization {
  /** 0..100 — Harmonic richness, modulation depth, filter Q & stereo complexity */
  complexityPct: number;
  /** 0..100 — Controlled divergence away from the active round's nominal target */
  goalDiversionPct: number;
  /** -100..+100 — Diversion direction (-100 calmer/lower Hz, 0 balanced drift, +100 brighter/higher Hz) */
  diversionBiasPct: number;
  /** 0..100 — Convergence speed for server DSP & Web Audio glide smoothing */
  adaptationRatePct: number;
  /** 0..100 — 360° HRTF surround spread & antipodal binaural separation */
  spatialSpreadPct?: number;
  /** 0..100 — Orbital 360° pan rotation speed across combined binaural field */
  orbitSpeedPct?: number;
  /** 0..100 — Harmonic tension density (detuned unison poise, filter resonance & focus warmth) */
  tensionDensityPct?: number;
  /** 0..100 — Progressive focus buildup slope across each wave round */
  focusBuildupPct?: number;
}

export const DEFAULT_PROBE_PERSONALIZATION: ProbePersonalization = {
  complexityPct: 35,
  goalDiversionPct: 0,
  diversionBiasPct: 0,
  adaptationRatePct: 50,
  spatialSpreadPct: 68,
  orbitSpeedPct: 36,
  tensionDensityPct: 28,
  focusBuildupPct: 40,
};

export interface SpatialPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface SpatialOrbitFrame {
  left: SpatialPoint3D;
  right: SpatialPoint3D;
  shimmer: SpatialPoint3D;
  sub: SpatialPoint3D;
}

export type ProbeContinuityState =
  | 'LOCKED'
  | 'CONVERGING'
  | 'HOLDING'
  | 'DEGRADED'
  | 'REVOKED';

export interface FrequencyBoundReport {
  modeId: ProbeModeId;
  carrierHz: number;
  leftHz: number;
  rightHz: number;
  beatHz: number;
  binauralSplitHz: number;
  filterCutoffHz: number;
  filterQ: number;
  waveform: ProbeSynthWaveform;
  perceptualTrimDb: number;
  trimAppliedHz: number;
  wasClamped: boolean;
  clampedFields: string[];
  convergenceErrorHz: number;
}

export const WAVE_BAND_META: ReadonlyArray<{
  key: WaveBandKey;
  label: string;
  rangeHz: string;
  centerHz: number;
  color: string;
}> = [
  { key: 'delta', label: 'Delta (δ)', rangeHz: '0.5-4 Hz', centerHz: 2.5, color: '#60A5FA' },
  { key: 'theta', label: 'Theta (θ)', rangeHz: '4-8 Hz', centerHz: 6.0, color: '#A78BFA' },
  { key: 'alpha', label: 'Alpha (α)', rangeHz: '8-13 Hz', centerHz: 10.5, color: '#00FF9D' },
  { key: 'beta', label: 'Beta (β)', rangeHz: '13-30 Hz', centerHz: 18.0, color: '#67E8F9' },
  { key: 'gamma', label: 'Gamma (γ)', rangeHz: '30-45 Hz', centerHz: 38.0, color: '#FF0055' },
];

export const WAVE_LISTENING_PROFILES: ReadonlyArray<ListeningProfileSpec> = [
  {
    id: 'CRYSTAL_AUTONOMOUS',
    label: 'Crystal Auto',
    description: 'Balanced stereo binaural + warm low-pass filter that auto-tunes every wave round.',
    binauralFactor: 0.85,
    stereoWidthBase: 0.72,
    filterScale: 1.0,
    pulseScale: 0.72,
    subScale: 1.0,
    shimmerScale: 1.0,
  },
  {
    id: 'HEADPHONE_BINAURAL',
    label: 'Headphones',
    description: 'Full left/right binaural frequency split with wide stereo drift and subtle pulse.',
    binauralFactor: 1.0,
    stereoWidthBase: 0.92,
    filterScale: 1.08,
    pulseScale: 0.45,
    subScale: 0.9,
    shimmerScale: 1.15,
  },
  {
    id: 'SPEAKER_ISOCRON',
    label: 'Speakers',
    description: 'Mono-safe isochronic amplitude modulation with deeper sub anchor (zero phase cancel).',
    binauralFactor: 0.0,
    stereoWidthBase: 0.12,
    filterScale: 0.95,
    pulseScale: 1.15,
    subScale: 1.2,
    shimmerScale: 0.85,
  },
  {
    id: 'SOFT_AMBIENT',
    label: 'Soft Ambient',
    description: 'Deeply filtered warm bed with gentle harmonic shimmer for extended listening.',
    binauralFactor: 0.6,
    stereoWidthBase: 0.65,
    filterScale: 0.68,
    pulseScale: 0.35,
    subScale: 1.15,
    shimmerScale: 0.75,
  },
];

export const WAVE_PROBE_MODES: ReadonlyArray<ProbeModeSpec> = [
  {
    id: 'DELIBERATE',
    label: 'Deliberate Focus',
    shortLabel: 'Deliberate',
    description: 'Conscious binaural listening with full L/R clarity across all 6 wave rounds.',
    allowedRoundIds: [
      'DELTA_THETA_GROUND',
      'THETA_ALPHA_BRIDGE',
      'ALPHA_COHERENCE',
      'ALPHA_BETA_FOCUS',
      'BETA_GAMMA_SYNC',
      'FULL_SPECTRUM_ROUND',
    ],
    durationMultiplier: 1.0,
    phaseStepRad: 0.14,
    forceSineWaveform: false,
    maxCarrierHz: 520,
    binauralScale: 1.0,
    cutoffScale: 1.0,
    maxCutoffHz: 3200,
    filterQScale: 1.0,
    subScale: 1.0,
    shimmerScale: 1.0,
    pulseScale: 1.0,
    widthScale: 1.0,
    panRateScale: 1.0,
    modeTrimDb: 0,
    synthGlideSec: 0.14,
  },
  {
    id: 'SLEEP',
    label: 'Overnight Sleep',
    shortLabel: 'Sleep',
    description: 'Ultra-gentle delta/theta sine bed with deep low-pass warmth, slower drift, and -5.5 dB attenuation for all-night play.',
    allowedRoundIds: ['DELTA_THETA_GROUND', 'THETA_ALPHA_BRIDGE'],
    durationMultiplier: 3.5,
    phaseStepRad: 0.04,
    forceSineWaveform: true,
    maxCarrierHz: 186,
    binauralScale: 0.72,
    cutoffScale: 0.48,
    maxCutoffHz: 440,
    filterQScale: 0.55,
    subScale: 1.18,
    shimmerScale: 0.35,
    pulseScale: 0.25,
    widthScale: 0.62,
    panRateScale: 0.35,
    modeTrimDb: -5.5,
    synthGlideSec: 0.45,
  },
];

export const WAVE_PROBE_LOCK_BOUNDS: WaveProbeLockBounds = {
  frequencyLocked: true,
  waveformLocked: true,
  harmonicLocked: true,
  beatLocked: true,
  filterLocked: true,
  binauralLocked: true,
  maxTrimOffsetHz: 8,
  minMonitorGain: 0,
  maxMonitorGain: 0.45,
  allowCombinationSwitch: true,
  allowListeningProfileSwitch: true,
  allowModeSwitch: true,
};

export const WAVE_ROUND_PRESETS: ReadonlyArray<WaveRoundPreset> = [
  {
    id: 'DELTA_THETA_GROUND',
    label: 'Delta-Theta Ground',
    description: 'Slow restorative baseline coupling delta anchoring with theta imagery.',
    dominantBand: 'delta',
    weights: { delta: 0.48, theta: 0.32, alpha: 0.12, beta: 0.05, gamma: 0.03 },
    baseCarrierHz: 136.1,
    baseBeatHz: 3.2,
    waveform: 'sine',
    baseHarmonicMix: 0.18,
    modulationDepth: 0.24,
    baseCutoffHz: 540,
    baseFilterQ: 1.1,
    durationMs: 12000,
  },
  {
    id: 'THETA_ALPHA_BRIDGE',
    label: 'Theta-Alpha Bridge',
    description: 'Twilight bridge balancing theta drift against alpha stabilization.',
    dominantBand: 'theta',
    weights: { delta: 0.12, theta: 0.42, alpha: 0.34, beta: 0.08, gamma: 0.04 },
    baseCarrierHz: 174.0,
    baseBeatHz: 7.4,
    waveform: 'sine',
    baseHarmonicMix: 0.28,
    modulationDepth: 0.26,
    baseCutoffHz: 760,
    baseFilterQ: 1.4,
    durationMs: 12000,
  },
  {
    id: 'ALPHA_COHERENCE',
    label: 'Alpha Coherence',
    description: 'Crystalline alpha equilibrium with gentle beta/theta flank support.',
    dominantBand: 'alpha',
    weights: { delta: 0.06, theta: 0.16, alpha: 0.56, beta: 0.16, gamma: 0.06 },
    baseCarrierHz: 256.0,
    baseBeatHz: 10.5,
    waveform: 'triangle',
    baseHarmonicMix: 0.36,
    modulationDepth: 0.22,
    baseCutoffHz: 1080,
    baseFilterQ: 1.8,
    durationMs: 12000,
  },
  {
    id: 'ALPHA_BETA_FOCUS',
    label: 'Alpha-Beta Focus',
    description: 'Sustained analytic lock pairing beta drive with calm alpha ceiling.',
    dominantBand: 'beta',
    weights: { delta: 0.04, theta: 0.08, alpha: 0.32, beta: 0.44, gamma: 0.12 },
    baseCarrierHz: 320.0,
    baseBeatHz: 16.2,
    waveform: 'triangle',
    baseHarmonicMix: 0.44,
    modulationDepth: 0.19,
    baseCutoffHz: 1420,
    baseFilterQ: 2.1,
    durationMs: 12000,
  },
  {
    id: 'BETA_GAMMA_SYNC',
    label: 'Beta-Gamma Sync',
    description: 'High-order cross-frequency burst coupling gamma harmonics over beta.',
    dominantBand: 'gamma',
    weights: { delta: 0.02, theta: 0.06, alpha: 0.16, beta: 0.34, gamma: 0.42 },
    baseCarrierHz: 432.0,
    baseBeatHz: 38.0,
    waveform: 'sawtooth',
    baseHarmonicMix: 0.54,
    modulationDepth: 0.15,
    baseCutoffHz: 1680,
    baseFilterQ: 2.5,
    durationMs: 12000,
  },
  {
    id: 'FULL_SPECTRUM_ROUND',
    label: 'Pentad Wave Round',
    description: 'Balanced 5-band sweep cycling equal delta, theta, alpha, beta, and gamma weights.',
    dominantBand: 'alpha',
    weights: { delta: 0.2, theta: 0.2, alpha: 0.2, beta: 0.2, gamma: 0.2 },
    baseCarrierHz: 288.0,
    baseBeatHz: 12.8,
    waveform: 'triangle',
    baseHarmonicMix: 0.4,
    modulationDepth: 0.21,
    baseCutoffHz: 1180,
    baseFilterQ: 1.7,
    durationMs: 12000,
  },
];

export function clampTrimOffsetHz(offsetHz: number): number {
  if (!Number.isFinite(offsetHz)) return 0;
  return Math.max(
    -WAVE_PROBE_LOCK_BOUNDS.maxTrimOffsetHz,
    Math.min(WAVE_PROBE_LOCK_BOUNDS.maxTrimOffsetHz, offsetHz)
  );
}

function clampFinite(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeProbePersonalization(
  input: Partial<Record<keyof ProbePersonalization, unknown>> | null | undefined,
  base: ProbePersonalization = DEFAULT_PROBE_PERSONALIZATION
): ProbePersonalization {
  const safeBase: ProbePersonalization = {
    complexityPct: clampFinite(base.complexityPct, DEFAULT_PROBE_PERSONALIZATION.complexityPct, 0, 100),
    goalDiversionPct: clampFinite(base.goalDiversionPct, DEFAULT_PROBE_PERSONALIZATION.goalDiversionPct, 0, 100),
    diversionBiasPct: clampFinite(base.diversionBiasPct, DEFAULT_PROBE_PERSONALIZATION.diversionBiasPct, -100, 100),
    adaptationRatePct: clampFinite(base.adaptationRatePct, DEFAULT_PROBE_PERSONALIZATION.adaptationRatePct, 0, 100),
    spatialSpreadPct: clampFinite(base.spatialSpreadPct, DEFAULT_PROBE_PERSONALIZATION.spatialSpreadPct ?? 68, 0, 100),
    orbitSpeedPct: clampFinite(base.orbitSpeedPct, DEFAULT_PROBE_PERSONALIZATION.orbitSpeedPct ?? 36, 0, 100),
    tensionDensityPct: clampFinite(base.tensionDensityPct, DEFAULT_PROBE_PERSONALIZATION.tensionDensityPct ?? 28, 0, 100),
    focusBuildupPct: clampFinite(base.focusBuildupPct, DEFAULT_PROBE_PERSONALIZATION.focusBuildupPct ?? 40, 0, 100),
  };
  if (!input || typeof input !== 'object') return safeBase;
  return {
    complexityPct: clampFinite(input.complexityPct, safeBase.complexityPct, 0, 100),
    goalDiversionPct: clampFinite(input.goalDiversionPct, safeBase.goalDiversionPct, 0, 100),
    diversionBiasPct: clampFinite(input.diversionBiasPct, safeBase.diversionBiasPct, -100, 100),
    adaptationRatePct: clampFinite(input.adaptationRatePct, safeBase.adaptationRatePct, 0, 100),
    spatialSpreadPct: clampFinite(input.spatialSpreadPct, safeBase.spatialSpreadPct ?? 68, 0, 100),
    orbitSpeedPct: clampFinite(input.orbitSpeedPct, safeBase.orbitSpeedPct ?? 36, 0, 100),
    tensionDensityPct: clampFinite(input.tensionDensityPct, safeBase.tensionDensityPct ?? 28, 0, 100),
    focusBuildupPct: clampFinite(input.focusBuildupPct, safeBase.focusBuildupPct ?? 40, 0, 100),
  };
}

/**
 * Pure monotonic quintic curve calculating progressive focus buildup and effective
 * harmonic tension density within a wave round. Strictly damped inside SLEEP mode.
 */
export function computeFocusBuildupCurve(
  progress: number,
  buildupPct: number,
  tensionPct: number,
  modeId: ProbeModeId
): { tensionDensityNorm: number; focusBuildupNorm: number } {
  const safeProg = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const safeBuild = Math.max(0, Math.min(1, (Number.isFinite(buildupPct) ? buildupPct : 40) / 100));
  const safeTension = Math.max(0, Math.min(1, (Number.isFinite(tensionPct) ? tensionPct : 28) / 100));
  const sleepCeiling = modeId === 'SLEEP' ? 0.34 : 1.0;

  // Quintic ease-in-out with smooth exit taper over final 12% so rounds link seamlessly
  const rampWindow = 0.72;
  const rawRamp = safeProg <= rampWindow ? quinticSmootherStep(safeProg / rampWindow) : 1;
  const exitTaper = safeProg > 0.88 ? 1 - 0.16 * quinticSmootherStep((safeProg - 0.88) / 0.12) : 1;

  // Base floor ensures gentle stability at 0% buildup while high buildup swells noticeably across the round
  const buildupFloor = 0.25 + (1 - safeBuild) * 0.45;
  const focusRaw = (buildupFloor + (1 - buildupFloor) * rawRamp) * exitTaper;
  const focusBuildupNorm = Number(Math.max(0, Math.min(1, focusRaw * (modeId === 'SLEEP' ? 0.55 : 1))).toFixed(3));
  const tensionDensityNorm = Number(
    Math.max(0, Math.min(sleepCeiling, safeTension * (0.42 + 0.58 * focusBuildupNorm) * sleepCeiling)).toFixed(3)
  );
  return { tensionDensityNorm, focusBuildupNorm };
}

/**
 * Single source of truth for 360° HRTF orbit coordinates shared between the
 * Express daemon, browser Web Audio PannerNodes, and the live orbital radar UI.
 * Keeps Left/Right binaural voices antipodal (180° apart) around the listener
 * and collapses safely to dead-front mono when spread360Pct === 0 (speakers).
 */
export function computeSpatialOrbitPositions(
  azimuthDeg: number,
  elevationDeg: number,
  spread360Pct: number,
  orbitRadiusM = 1.8
): SpatialOrbitFrame {
  const spread = Number.isFinite(spread360Pct)
    ? Math.max(0, Math.min(1, spread360Pct / 100))
    : 0;
  if (spread <= 0.001) {
    return {
      left: { x: 0, y: 0, z: -1 },
      right: { x: 0, y: 0, z: -1 },
      shimmer: { x: 0, y: 0.05, z: -1.1 },
      sub: { x: 0, y: -0.05, z: -0.95 },
    };
  }
  const az = ((Number.isFinite(azimuthDeg) ? azimuthDeg : 0) * Math.PI) / 180;
  const el = ((Number.isFinite(elevationDeg) ? elevationDeg : 0) * Math.PI) / 180;
  const r = Number.isFinite(orbitRadiusM) ? Math.max(0.8, Math.min(3.6, orbitRadiusM)) : 1.8;
  const cosEl = Math.cos(el);
  const sinEl = Math.sin(el);
  const round3 = (v: number) => Number(v.toFixed(3));

  // Left & Right sweep smoothly as exact antipodal opposites (180° apart)
  // blending from classic lateral L/R stereo into full 360° surround wrap
  const orbitWeight = 0.28 + spread * 0.72;
  const lAngle = az - Math.PI / 2;
  const rAngle = az + Math.PI / 2;

  const lx = r * spread * (-1 * (1 - orbitWeight) + Math.sin(lAngle) * cosEl * orbitWeight);
  const lz = r * spread * (-Math.cos(lAngle) * cosEl * orbitWeight);
  const ly = r * spread * 0.52 * sinEl;

  const rx = r * spread * (1 * (1 - orbitWeight) + Math.sin(rAngle) * cosEl * orbitWeight);
  const rz = r * spread * (-Math.cos(rAngle) * cosEl * orbitWeight);
  const ry = -ly;

  // Shimmer paints an elevated 2× harmonic 360° halo above the carrier plane
  const shAngle = az * 2 + Math.PI / 4;
  const shR = r * (0.65 + spread * 0.55);
  const shimmer: SpatialPoint3D = {
    x: round3(Math.sin(shAngle) * shR * spread),
    y: round3(0.25 + (0.35 + 0.35 * Math.sin(shAngle * 0.7 + el)) * spread),
    z: round3(-Math.cos(shAngle) * shR * spread),
  };

  // Sub anchor counter-orbits gently near center for grounded low-end balance
  const subAngle = -az * 0.5;
  const subR = r * 0.24 * spread;
  const sub: SpatialPoint3D = {
    x: round3(Math.sin(subAngle) * subR),
    y: round3(-0.14 * spread),
    z: round3(-0.45 - Math.cos(subAngle) * subR * 0.6),
  };

  return {
    left: { x: round3(lx), y: round3(ly), z: round3(lz) },
    right: { x: round3(rx), y: round3(ry), z: round3(rz) },
    shimmer,
    sub,
  };
}

export function isWaveRoundId(value: string): value is WaveRoundId {
  return WAVE_ROUND_PRESETS.some((p) => p.id === value);
}

export function isListeningProfileId(value: string): value is ListeningProfileId {
  return WAVE_LISTENING_PROFILES.some((p) => p.id === value);
}

export function isProbeModeId(value: string): value is ProbeModeId {
  return WAVE_PROBE_MODES.some((m) => m.id === value);
}

export function getProbeModeSpec(id: ProbeModeId): ProbeModeSpec {
  return WAVE_PROBE_MODES.find((m) => m.id === id) ?? WAVE_PROBE_MODES[0];
}

export function getListeningProfileSpec(id: ListeningProfileId): ListeningProfileSpec {
  return WAVE_LISTENING_PROFILES.find((p) => p.id === id) ?? WAVE_LISTENING_PROFILES[0];
}

/**
 * Single source of truth for frequency, binaural-split, filter, and waveform bounds
 * shared between the Express backend daemon and the browser Web Audio engine.
 * Preserves the L/R binaural difference symmetrically whenever carrier clamps near a ceiling/floor.
 */
export function clampTargetToModeBounds(
  target: WaveProbeSynthTarget,
  modeId: ProbeModeId,
  trimOffsetHz = 0
): FrequencyBoundReport {
  const mode = getProbeModeSpec(modeId);
  const clampedFields: string[] = [];

  const minCarrier = 60;
  const maxCarrier = mode.maxCarrierHz;
  const minBeat = 1.0;
  const maxBeat = modeId === 'SLEEP' ? 8.0 : 44.0;
  const minCutoff = 180;
  const maxCutoff = mode.maxCutoffHz;
  const minQ = 0.5;
  const maxQ = 2.6;

  const safeTrim = clampTrimOffsetHz(trimOffsetHz);
  const rawCarrier = Number.isFinite(target.carrierHz) ? target.carrierHz + safeTrim : 136.1;
  let carrierHz = rawCarrier;
  if (carrierHz < minCarrier) {
    carrierHz = minCarrier;
    clampedFields.push('carrierHz');
  } else if (carrierHz > maxCarrier) {
    carrierHz = maxCarrier;
    clampedFields.push('carrierHz');
  }
  const trimAppliedHz = Number((carrierHz - (Number.isFinite(target.carrierHz) ? target.carrierHz : carrierHz)).toFixed(2));

  const rawBeat = Number.isFinite(target.beatHz) ? target.beatHz : 8.0;
  let beatHz = rawBeat;
  if (beatHz < minBeat) {
    beatHz = minBeat;
    clampedFields.push('beatHz');
  } else if (beatHz > maxBeat) {
    beatHz = maxBeat;
    clampedFields.push('beatHz');
  }

  // Keep binaural L/R split symmetric around bounded carrier & never exceed mode ceiling
  const rawSplit = Number.isFinite(target.listening.binauralSplitHz)
    ? Math.max(0, Math.min(beatHz, target.listening.binauralSplitHz))
    : 0;
  const halfSplit = rawSplit / 2;
  const minLeft = 40;
  const maxRight = Math.min(1200, maxCarrier);
  let leftHz = carrierHz - halfSplit;
  let rightHz = carrierHz + halfSplit;
  if (leftHz < minLeft) {
    const shift = minLeft - leftHz;
    leftHz += shift;
    rightHz = Math.min(maxRight, rightHz + shift);
    clampedFields.push('leftHz');
  }
  if (rightHz > maxRight) {
    const shift = rightHz - maxRight;
    rightHz -= shift;
    leftHz = Math.max(minLeft, leftHz - shift);
    clampedFields.push('rightHz');
  }
  const binauralSplitHz = Number(Math.max(0, rightHz - leftHz).toFixed(2));

  const rawCutoff = Number.isFinite(target.listening.filterCutoffHz)
    ? target.listening.filterCutoffHz
    : 540;
  let filterCutoffHz = Math.round(rawCutoff);
  if (filterCutoffHz < minCutoff) {
    filterCutoffHz = minCutoff;
    clampedFields.push('filterCutoffHz');
  } else if (filterCutoffHz > maxCutoff) {
    filterCutoffHz = maxCutoff;
    clampedFields.push('filterCutoffHz');
  }

  const rawQ = Number.isFinite(target.listening.filterQ) ? target.listening.filterQ : 1.0;
  let filterQ = rawQ;
  if (filterQ < minQ) {
    filterQ = minQ;
    clampedFields.push('filterQ');
  } else if (filterQ > maxQ) {
    filterQ = maxQ;
    clampedFields.push('filterQ');
  }

  let waveform = target.waveform;
  if (mode.forceSineWaveform && waveform !== 'sine') {
    waveform = 'sine';
    clampedFields.push('waveform');
  }

  const rawTrimDb = Number.isFinite(target.listening.perceptualTrimDb)
    ? target.listening.perceptualTrimDb
    : 0;
  let perceptualTrimDb = rawTrimDb;
  if (perceptualTrimDb < -18) {
    perceptualTrimDb = -18;
    clampedFields.push('perceptualTrimDb');
  } else if (perceptualTrimDb > 0) {
    perceptualTrimDb = 0;
    clampedFields.push('perceptualTrimDb');
  }

  const convergenceErrorHz = Number(Math.abs(rawCarrier - carrierHz).toFixed(3));

  return {
    modeId,
    carrierHz: Number(carrierHz.toFixed(2)),
    leftHz: Number(leftHz.toFixed(2)),
    rightHz: Number(rightHz.toFixed(2)),
    beatHz: Number(beatHz.toFixed(2)),
    binauralSplitHz,
    filterCutoffHz,
    filterQ: Number(filterQ.toFixed(2)),
    waveform,
    perceptualTrimDb: Number(perceptualTrimDb.toFixed(2)),
    trimAppliedHz,
    wasClamped: clampedFields.length > 0,
    clampedFields,
    convergenceErrorHz,
  };
}

export type AudioSyncModalityReason =
  | 'mode_switch'
  | 'profile_switch'
  | 'round_switch'
  | 'source_switch'
  | 'personalization_shift'
  | 'manual_recal';

export type TwoPhaseSyncStage =
  | 'IDLE'
  | 'PHASE1_QUIESCE'
  | 'PHASE2_LOCK'
  | 'SYNCED';

export interface TwoPhaseSyncCalibration {
  enabled: boolean;
  stage: TwoPhaseSyncStage;
  reason: AudioSyncModalityReason | null;
  fromLabel: string;
  toLabel: string;
  /** 0..100 overall progress across Phase 1 + Phase 2 */
  overallPct: number;
  /** 0..100 Phase 1 (quiesce / spectral damp / envelope commit) progress */
  phase1Pct: number;
  /** 0..100 Phase 2 (frequency glide / SNR lock / spatial bloom) progress */
  phase2Pct: number;
  /** Smooth gain envelope factor (0.55..1.0) preventing clicks or abrupt jumps */
  envelopeGain: number;
  /** Low-pass spectral damping factor (0.6..1.0) during Phase 1 handoff */
  cutoffDamp: number;
  /** Spatial spread bridge factor (0.35..1.0) preventing sudden stereo/360° whips */
  spatialBlend: number;
  elapsedMs: number;
  phase1DurationMs: number;
  phase2DurationMs: number;
  /** Residual carrier/beat sync delta in Hz */
  freqErrorHz: number;
  /** Loudness delta in dB across modality transition */
  loudnessDeltaDb: number;
  completedCount: number;
  startedAtMs: number;
  /** True once Phase 1 has committed clean reference & SNR recalibration */
  phase1Committed: boolean;
  /** True once Phase 2 has verified lock convergence */
  phase2Verified: boolean;
}

export const DEFAULT_TWO_PHASE_SYNC: TwoPhaseSyncCalibration = {
  enabled: true,
  stage: 'IDLE',
  reason: null,
  fromLabel: '',
  toLabel: '',
  overallPct: 100,
  phase1Pct: 100,
  phase2Pct: 100,
  envelopeGain: 1,
  cutoffDamp: 1,
  spatialBlend: 1,
  elapsedMs: 0,
  phase1DurationMs: 360,
  phase2DurationMs: 700,
  freqErrorHz: 0,
  loudnessDeltaDb: 0,
  completedCount: 0,
  startedAtMs: 0,
  phase1Committed: true,
  phase2Verified: true,
};

function quinticSmootherStep(x: number): number {
  const t = Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Computes Phase 1 (quiesce & reference alignment) and Phase 2 (glide & lock bloom)
 * durations tailored to the modality transition type, active mode, and adaptation rate.
 */
export function computeTwoPhaseDurations(
  reason: AudioSyncModalityReason,
  modeId: ProbeModeId,
  adaptationRatePct = 50
): { phase1Ms: number; phase2Ms: number } {
  const adapt = Math.max(0, Math.min(1, Number.isFinite(adaptationRatePct) ? adaptationRatePct / 100 : 0.5));
  const rateScale = 1.28 - adapt * 0.48; // slower at 0%, faster at 100%
  const sleepScale = modeId === 'SLEEP' ? 1.48 : 1.0;

  let baseP1 = 300;
  let baseP2 = 620;
  if (reason === 'mode_switch') {
    baseP1 = 420;
    baseP2 = 820;
  } else if (reason === 'profile_switch') {
    baseP1 = 340;
    baseP2 = 680;
  } else if (reason === 'round_switch') {
    baseP1 = 260;
    baseP2 = 560;
  } else if (reason === 'source_switch') {
    baseP1 = 220;
    baseP2 = 460;
  } else if (reason === 'personalization_shift') {
    baseP1 = 200;
    baseP2 = 440;
  } else if (reason === 'manual_recal') {
    baseP1 = 360;
    baseP2 = 720;
  }

  return {
    phase1Ms: Math.round(Math.max(140, Math.min(1200, baseP1 * rateScale * sleepScale))),
    phase2Ms: Math.round(Math.max(280, Math.min(2200, baseP2 * rateScale * sleepScale))),
  };
}

function getPhaseFloors(reason: AudioSyncModalityReason | null): {
  gainFloor: number;
  cutoffFloor: number;
  spatialFloor: number;
} {
  if (reason === 'mode_switch') {
    return { gainFloor: 0.68, cutoffFloor: 0.66, spatialFloor: 0.5 };
  }
  if (reason === 'profile_switch') {
    return { gainFloor: 0.72, cutoffFloor: 0.72, spatialFloor: 0.42 };
  }
  if (reason === 'source_switch') {
    return { gainFloor: 0.58, cutoffFloor: 0.7, spatialFloor: 0.55 };
  }
  if (reason === 'manual_recal') {
    return { gainFloor: 0.7, cutoffFloor: 0.68, spatialFloor: 0.48 };
  }
  if (reason === 'personalization_shift') {
    return { gainFloor: 0.84, cutoffFloor: 0.84, spatialFloor: 0.72 };
  }
  return { gainFloor: 0.78, cutoffFloor: 0.78, spatialFloor: 0.68 };
}

export function startTwoPhaseCalibration(
  prev: TwoPhaseSyncCalibration | undefined,
  opts: {
    reason: AudioSyncModalityReason;
    fromLabel: string;
    toLabel: string;
    modeId: ProbeModeId;
    adaptationRatePct?: number;
    freqErrorHz?: number;
    loudnessDeltaDb?: number;
    nowMs: number;
  }
): TwoPhaseSyncCalibration {
  const base = prev ?? DEFAULT_TWO_PHASE_SYNC;
  if (!base.enabled) {
    return {
      ...base,
      stage: 'IDLE',
      reason: null,
      fromLabel: opts.fromLabel,
      toLabel: opts.toLabel,
      overallPct: 100,
      phase1Pct: 100,
      phase2Pct: 100,
      envelopeGain: 1,
      cutoffDamp: 1,
      spatialBlend: 1,
      elapsedMs: 0,
      freqErrorHz: 0,
      loudnessDeltaDb: 0,
      startedAtMs: opts.nowMs,
      phase1Committed: true,
      phase2Verified: true,
    };
  }

  const { phase1Ms, phase2Ms } = computeTwoPhaseDurations(
    opts.reason,
    opts.modeId,
    opts.adaptationRatePct ?? 50
  );
  const safeFreqErr = Number.isFinite(opts.freqErrorHz) ? Math.max(0, Number(opts.freqErrorHz!.toFixed(2))) : 0;
  const safeLoudDelta = Number.isFinite(opts.loudnessDeltaDb) ? Number(opts.loudnessDeltaDb!.toFixed(2)) : 0;

  return {
    enabled: true,
    stage: 'PHASE1_QUIESCE',
    reason: opts.reason,
    fromLabel: opts.fromLabel,
    toLabel: opts.toLabel,
    overallPct: 0,
    phase1Pct: 0,
    phase2Pct: 0,
    envelopeGain: 1,
    cutoffDamp: 1,
    spatialBlend: 1,
    elapsedMs: 0,
    phase1DurationMs: phase1Ms,
    phase2DurationMs: phase2Ms,
    freqErrorHz: safeFreqErr,
    loudnessDeltaDb: safeLoudDelta,
    completedCount: base.completedCount,
    startedAtMs: opts.nowMs,
    phase1Committed: false,
    phase2Verified: false,
  };
}

/**
 * Pure time-indexed evaluation of the 2-phase audio sync calibration envelope.
 * Guarantees smooth quintic S-curve continuity across Phase 1 -> Phase 2 -> SYNCED
 * with zero slope kinks, zero overshoot, and deterministic client/server parity.
 */
export function evaluateTwoPhaseCalibration(
  state: TwoPhaseSyncCalibration,
  nowMs: number,
  residualFreqErrorHz?: number
): TwoPhaseSyncCalibration {
  if (!state.enabled || state.stage === 'IDLE' || state.stage === 'SYNCED' || state.startedAtMs <= 0) {
    return state;
  }

  const p1Dur = Math.max(100, state.phase1DurationMs);
  const p2Dur = Math.max(160, state.phase2DurationMs);
  const totalDur = p1Dur + p2Dur;
  const elapsed = Math.max(0, nowMs - state.startedAtMs);
  const { gainFloor, cutoffFloor, spatialFloor } = getPhaseFloors(state.reason);
  const round3 = (v: number) => Number(v.toFixed(3));
  const round1 = (v: number) => Number(v.toFixed(1));

  if (elapsed < p1Dur) {
    const t1 = elapsed / p1Dur;
    const s1 = quinticSmootherStep(t1);
    const remainingErr = Number.isFinite(residualFreqErrorHz)
      ? Math.max(0, residualFreqErrorHz!)
      : state.freqErrorHz;
    return {
      ...state,
      stage: 'PHASE1_QUIESCE',
      elapsedMs: Math.round(elapsed),
      phase1Pct: round1(t1 * 100),
      phase2Pct: 0,
      overallPct: round1((elapsed / totalDur) * 100),
      envelopeGain: round3(1 - (1 - gainFloor) * s1),
      cutoffDamp: round3(1 - (1 - cutoffFloor) * s1),
      spatialBlend: round3(1 - (1 - spatialFloor) * s1),
      freqErrorHz: Number(remainingErr.toFixed(2)),
      phase1Committed: false,
      phase2Verified: false,
    };
  }

  const p2Elapsed = elapsed - p1Dur;
  if (p2Elapsed < p2Dur) {
    const t2 = p2Elapsed / p2Dur;
    const s2 = quinticSmootherStep(t2);
    const remainingErr = Number.isFinite(residualFreqErrorHz)
      ? Math.max(0, residualFreqErrorHz!)
      : state.freqErrorHz * (1 - s2);
    return {
      ...state,
      stage: 'PHASE2_LOCK',
      elapsedMs: Math.round(elapsed),
      phase1Pct: 100,
      phase2Pct: round1(t2 * 100),
      overallPct: round1((elapsed / totalDur) * 100),
      envelopeGain: round3(gainFloor + (1 - gainFloor) * s2),
      cutoffDamp: round3(cutoffFloor + (1 - cutoffFloor) * s2),
      spatialBlend: round3(spatialFloor + (1 - spatialFloor) * s2),
      freqErrorHz: Number(remainingErr.toFixed(2)),
      loudnessDeltaDb: Number((state.loudnessDeltaDb * (1 - s2)).toFixed(2)),
      phase1Committed: true,
      phase2Verified: false,
    };
  }

  return {
    ...state,
    stage: 'SYNCED',
    elapsedMs: Math.round(totalDur),
    phase1Pct: 100,
    phase2Pct: 100,
    overallPct: 100,
    envelopeGain: 1,
    cutoffDamp: 1,
    spatialBlend: 1,
    freqErrorHz: Number((Number.isFinite(residualFreqErrorHz) ? Math.max(0, residualFreqErrorHz!) : 0).toFixed(2)),
    loudnessDeltaDb: 0,
    completedCount: state.completedCount + (state.phase2Verified ? 0 : 1),
    phase1Committed: true,
    phase2Verified: true,
  };
}
