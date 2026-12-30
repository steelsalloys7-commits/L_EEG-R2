/**
 * Shared contract between the Express backend async Wave-Round Probe (server.ts)
 * and the browser Web Audio stereo listening engine (src/).
 *
 * Uses erased TypeScript types only so Node 22+ native type-stripping, tsx, and Vite
 * can all import this module directly without compilation mismatch.
 */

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
