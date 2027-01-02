import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  DEFAULT_PROBE_PERSONALIZATION,
  DEFAULT_TWO_PHASE_SYNC,
  WAVE_PROBE_LOCK_BOUNDS,
  WAVE_ROUND_PRESETS,
  clampTargetToModeBounds,
  computeFocusBuildupCurve,
  evaluateTwoPhaseCalibration,
  getListeningProfileSpec,
  getProbeModeSpec,
  isListeningProfileId,
  isProbeModeId,
  isWaveRoundId,
  sanitizeProbePersonalization,
  startTwoPhaseCalibration,
  type AudioSyncModalityReason,
  type ListeningProfileId,
  type ProbeContinuityState,
  type ProbeModeId,
  type ProbePersonalization,
  type TwoPhaseSyncCalibration,
  type WaveBandKey,
  type WaveBandWeights,
  type WaveProbeHistoryEntry,
  type WaveProbeListeningParams,
  type WaveProbeSnapshot,
  type WaveRoundId,
} from './shared/waveProbeContract.ts';
import {
  advanceWindowCursor,
  calibratePinkGain,
  convergeValue,
  createBandLimitFilter,
  createDeviceLease,
  createProbeScratch,
  createSeededPinkGenerator,
  createWindowCursor,
  getCalibrationBandForMode,
  mixBlockWithLease,
  resetProbeState,
  revokeDeviceLease,
  type BandLimitFilter,
  type CalibrationSnapshot,
  type DeviceLease,
  type LeaseTransport,
  type PinkNoiseGenerator,
  type ProbeResetMarker,
  type ProbeResetReason,
  type ProbeScratch,
  type TelemetryFrameMeta,
  type WindowCursor,
} from './shared/probeLeaseDsp.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Opt-in cross-origin allowlist for /api/wave-probe (comma-separated origins). Empty = same-origin only.
const PROBE_CORS_ORIGINS = new Set(
  (process.env.PROBE_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

// ---------------------------------------------------------------------------
// Async Backend Wave-Round Probe Daemon (Autonomous Crystallized Sync)
// ---------------------------------------------------------------------------

const TICK_MS = 250;
const MAX_HISTORY = 16;
const DSP_SAMPLE_RATE = 256;
const DSP_BLOCK_SAMPLES = 64;
const DSP_WINDOW_SAMPLES = 512;
const DSP_RAMP_SAMPLES = 64;
const DSP_DEFAULT_SEED = 0x51a7beef;
const DSP_TARGET_SNR_DB = 12;
const SERVER_BOOT_ID = crypto.randomUUID().slice(0, 12);

interface ProbeState {
  running: boolean;
  autonomousSync: boolean;
  probeMode: ProbeModeId;
  listeningProfile: ListeningProfileId;
  startedAtMs: number;
  roundStartedAtMs: number;
  cycleIndex: number;
  roundIndex: number;
  phaseRad: number;
  history: WaveProbeHistoryEntry[];
  clients: Set<Response>;
  timer: NodeJS.Timeout | null;
  // Fail-closed lease DSP state
  seq: number;
  lease: DeviceLease;
  cursor: WindowCursor;
  scratch: ProbeScratch;
  rawRef: Float32Array;
  pinkGen: PinkNoiseGenerator;
  bandFilter: BandLimitFilter;
  calibration: CalibrationSnapshot;
  lastTelemetry: TelemetryFrameMeta;
  lastResetMarker: ProbeResetMarker | null;
  // Converging frequency state (prevents step jumps across mode/round switches)
  currentCarrierHz: number;
  currentBeatHz: number;
  currentCutoffHz: number;
  currentRefFreqHz: number;
  personalization: ProbePersonalization;
  // 2-phase audio sync calibration across modality/settings transitions
  syncCalibration: TwoPhaseSyncCalibration;
  prevListeningProfile: ListeningProfileId;
  prevModeId: ProbeModeId;
}

const initBand = getCalibrationBandForMode('DELIBERATE');
const initLease = createDeviceLease('probe-local-0', 'sse-loopback', 1, 0);
const initCursor = createWindowCursor(DSP_BLOCK_SAMPLES, DSP_WINDOW_SAMPLES, DSP_RAMP_SAMPLES, 'raw_silence');
const initScratch = createProbeScratch(DSP_BLOCK_SAMPLES);
const initRawRef = new Float32Array(DSP_BLOCK_SAMPLES);
const initPinkGen = createSeededPinkGenerator(DSP_DEFAULT_SEED);
const initBandFilter = createBandLimitFilter(DSP_SAMPLE_RATE, initBand.lowHz, initBand.highHz);

function fillDeterministicReference(
  buf: Float32Array,
  phaseRad: number,
  modeId: ProbeModeId,
  freqHz?: number
): void {
  const band = getCalibrationBandForMode(modeId);
  const fallbackFreq = modeId === 'SLEEP' ? 3.2 : 10.5;
  const freq = Math.max(band.lowHz, Math.min(band.highHz, Number.isFinite(freqHz) ? freqHz! : fallbackFreq));
  const amp = modeId === 'SLEEP' ? 0.34 : 0.42;
  for (let i = 0; i < buf.length; i += 1) {
    const t = i / DSP_SAMPLE_RATE;
    buf[i] = Math.sin(2 * Math.PI * freq * t + phaseRad) * amp;
  }
}

fillDeterministicReference(initRawRef, 0, 'DELIBERATE');
const initCal = calibratePinkGain(
  initRawRef,
  initScratch,
  initLease,
  DSP_SAMPLE_RATE,
  initBand.lowHz,
  initBand.highHz,
  DSP_TARGET_SNR_DB,
  0,
  initPinkGen,
  0.95
);

const probe: ProbeState = {
  running: true,
  autonomousSync: true,
  probeMode: 'DELIBERATE',
  listeningProfile: 'CRYSTAL_AUTONOMOUS',
  startedAtMs: Date.now(),
  roundStartedAtMs: Date.now(),
  cycleIndex: 1,
  roundIndex: 0,
  phaseRad: 0,
  history: [],
  clients: new Set<Response>(),
  timer: null,
  seq: 1,
  lease: initLease,
  cursor: initCursor,
  scratch: initScratch,
  rawRef: initRawRef,
  pinkGen: initPinkGen,
  bandFilter: initBandFilter,
  calibration: initCal,
  lastTelemetry: {
    seq: 1,
    leaseId: initLease.leaseId,
    deviceId: initLease.deviceId,
    sessionEpoch: initLease.sessionEpoch,
    trialIndex: initCursor.trialIndex,
    condition: initCursor.condition,
    seed: initPinkGen.getSeed(),
    targetSnrDb: initCal.targetSnrDb,
    achievedSnrDb: initCal.achievedSnrDb,
    clipLimited: initCal.clipLimited,
    clipped: false,
  },
  lastResetMarker: null,
  currentCarrierHz: WAVE_ROUND_PRESETS[0].baseCarrierHz,
  currentBeatHz: WAVE_ROUND_PRESETS[0].baseBeatHz,
  currentCutoffHz: WAVE_ROUND_PRESETS[0].baseCutoffHz,
  currentRefFreqHz: 10.5,
  personalization: { ...DEFAULT_PROBE_PERSONALIZATION },
  syncCalibration: { ...DEFAULT_TWO_PHASE_SYNC },
  prevListeningProfile: 'CRYSTAL_AUTONOMOUS',
  prevModeId: 'DELIBERATE',
};

function computeBreathedWeights(
  preset: (typeof WAVE_ROUND_PRESETS)[number],
  phase: number
): WaveBandWeights {
  const c = probe.personalization.complexityPct / 100;
  const d = probe.personalization.goalDiversionPct / 100;
  const bias = probe.personalization.diversionBiasPct / 100;
  const rippleScale = 0.7 + c * 0.9;
  const divAmp = d * 0.16;
  const calmShift = bias < 0 ? -bias * divAmp : 0;
  const alertShift = bias > 0 ? bias * divAmp : 0;
  const oscShift = (1 - Math.abs(bias)) * divAmp * Math.sin(phase * 0.45);

  return normalizeWeights({
    delta: Math.max(0.01, preset.weights.delta + Math.sin(phase * 0.5) * 0.03 * rippleScale + calmShift - alertShift * 0.5 + oscShift * 0.6),
    theta: Math.max(0.01, preset.weights.theta + Math.sin(phase * 0.8 + 0.9) * 0.035 * rippleScale + calmShift * 0.6 - oscShift * 0.4),
    alpha: Math.max(0.01, preset.weights.alpha + Math.sin(phase * 1.1 + 1.8) * 0.04 * rippleScale + d * 0.04 * Math.cos(phase * 0.6)),
    beta: Math.max(0.01, preset.weights.beta + Math.sin(phase * 1.4 + 2.7) * 0.035 * rippleScale + alertShift * 0.7 - calmShift * 0.4 + oscShift * 0.5),
    gamma: Math.max(0.01, preset.weights.gamma + Math.sin(phase * 1.9 + 3.6) * 0.03 * rippleScale + alertShift - calmShift * 0.6 - oscShift * 0.3),
  });
}

function computeDesiredTargets(
  preset: (typeof WAVE_ROUND_PRESETS)[number],
  breathed: WaveBandWeights,
  phase: number,
  modeId: ProbeModeId
): { carrierHz: number; beatHz: number; cutoffHz: number; refFreqHz: number; maxBeatHz: number } {
  const mode = getProbeModeSpec(modeId);
  const c = probe.personalization.complexityPct / 100;
  const d = probe.personalization.goalDiversionPct / 100;
  const bias = probe.personalization.diversionBiasPct / 100;
  const complexityMult = 0.75 + c * 0.75;
  const divDir = Math.abs(bias) > 0.05 ? bias : Math.sin(phase * 0.38);

  const carrierDriftHz =
    (Math.sin(phase) * (preset.baseCarrierHz * (modeId === 'SLEEP' ? 0.008 : 0.018)) +
      (breathed.gamma - breathed.delta) * (modeId === 'SLEEP' ? 5.0 : 14.0)) *
    complexityMult;
  const carrierDiversionHz = preset.baseCarrierHz * d * (modeId === 'SLEEP' ? 0.08 : 0.18) * divDir;
  const carrierHz = Math.max(
    96,
    Math.min(mode.maxCarrierHz, preset.baseCarrierHz + carrierDriftHz + carrierDiversionHz)
  );

  const beatDriftHz =
    (Math.cos(phase * 0.7) * (modeId === 'SLEEP' ? 0.2 : 0.45) +
      (breathed.beta + breathed.gamma) * (modeId === 'SLEEP' ? 0.4 : 1.2)) *
    complexityMult;
  const maxBeatHz = modeId === 'SLEEP' ? 8.0 : 44.0;
  const beatDiversionHz = preset.baseBeatHz * d * (modeId === 'SLEEP' ? 0.2 : 0.35) * divDir;
  const beatHz = Math.max(
    1.5,
    Math.min(maxBeatHz, preset.baseBeatHz + beatDriftHz + beatDiversionHz)
  );

  const cutoffDiversionHz = preset.baseCutoffHz * d * (modeId === 'SLEEP' ? 0.16 : 0.28) * divDir;
  const cutoffHz = Math.max(220, Math.min(mode.maxCutoffHz, preset.baseCutoffHz + cutoffDiversionHz));
  const refBase = modeId === 'SLEEP' ? 3.2 : 10.5;
  const band = getCalibrationBandForMode(modeId);
  const refFreqHz = Math.max(band.lowHz, Math.min(band.highHz, refBase + d * (modeId === 'SLEEP' ? 1.6 : 5.5) * divDir));
  return { carrierHz, beatHz, cutoffHz, refFreqHz, maxBeatHz };
}

function advanceFrequencyConvergence(): void {
  const mode = getProbeModeSpec(probe.probeMode);
  const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
  const breathed = computeBreathedWeights(preset, probe.phaseRad);
  const desired = computeDesiredTargets(preset, breathed, probe.phaseRad, probe.probeMode);
  const band = getCalibrationBandForMode(probe.probeMode);
  const adaptNorm = probe.personalization.adaptationRatePct / 100;
  const alpha = probe.probeMode === 'SLEEP'
    ? 0.05 + adaptNorm * 0.19
    : 0.07 + adaptNorm * 0.25;

  probe.currentCarrierHz = convergeValue(probe.currentCarrierHz, desired.carrierHz, alpha, 96, mode.maxCarrierHz);
  probe.currentBeatHz = convergeValue(probe.currentBeatHz, desired.beatHz, alpha, 1.5, desired.maxBeatHz);
  probe.currentCutoffHz = convergeValue(probe.currentCutoffHz, desired.cutoffHz, alpha, 220, mode.maxCutoffHz);
  probe.currentRefFreqHz = convergeValue(probe.currentRefFreqHz, desired.refFreqHz, alpha, band.lowHz, band.highHz);
}

function recalibrateForActiveMode(blockIndex: number): void {
  const band = getCalibrationBandForMode(probe.probeMode);
  advanceFrequencyConvergence();
  probe.bandFilter = createBandLimitFilter(DSP_SAMPLE_RATE, band.lowHz, band.highHz);
  fillDeterministicReference(probe.rawRef, probe.phaseRad, probe.probeMode, probe.currentRefFreqHz);
  probe.calibration = calibratePinkGain(
    probe.rawRef,
    probe.scratch,
    probe.lease,
    DSP_SAMPLE_RATE,
    band.lowHz,
    band.highHz,
    probe.probeMode === 'SLEEP' ? 16 : DSP_TARGET_SNR_DB,
    blockIndex,
    probe.pinkGen,
    0.95
  );
}

function beginTwoPhaseSync(
  reason: AudioSyncModalityReason,
  fromLabel: string,
  toLabel: string,
  targetCarrierHz: number,
  targetTrimDb: number,
  nowMs = Date.now()
): void {
  const prevMode = getProbeModeSpec(probe.prevModeId);
  const freqErrorHz = Math.abs(targetCarrierHz - probe.currentCarrierHz);
  const loudnessDeltaDb = Math.abs(targetTrimDb - prevMode.modeTrimDb);
  probe.syncCalibration = startTwoPhaseCalibration(probe.syncCalibration, {
    reason,
    fromLabel,
    toLabel,
    modeId: probe.probeMode,
    adaptationRatePct: probe.personalization.adaptationRatePct,
    freqErrorHz,
    loudnessDeltaDb,
    nowMs,
  });
}

function tickTwoPhaseSync(nowMs: number): void {
  const prev = probe.syncCalibration;
  if (!prev.enabled || prev.stage === 'IDLE' || prev.stage === 'SYNCED') return;
  const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
  const breathed = computeBreathedWeights(preset, probe.phaseRad);
  const desired = computeDesiredTargets(preset, breathed, probe.phaseRad, probe.probeMode);
  const freqErr = Math.abs(probe.currentCarrierHz - desired.carrierHz);
  const next = evaluateTwoPhaseCalibration(prev, nowMs, freqErr);
  probe.syncCalibration = next;

  // Commit fresh band-limited SNR calibration precisely at the Phase 1 -> Phase 2 handoff
  if (!prev.phase1Committed && next.phase1Committed && probe.lease.active) {
    recalibrateForActiveMode(probe.cursor.trialIndex);
  }
}

function getProfileBlendFactor(nowMs: number): number {
  const cal = probe.syncCalibration;
  if (!cal.enabled || cal.reason !== 'profile_switch' || cal.stage === 'IDLE' || cal.stage === 'SYNCED') {
    return 1;
  }
  const evaluated = evaluateTwoPhaseCalibration(cal, nowMs);
  if (evaluated.stage === 'PHASE1_QUIESCE') {
    return 0.42 * (evaluated.phase1Pct / 100);
  }
  if (evaluated.stage === 'PHASE2_LOCK') {
    return 0.42 + 0.58 * (evaluated.phase2Pct / 100);
  }
  return 1;
}

function resetAndCloseEnvelope(reason: ProbeResetReason): ProbeResetMarker {
  probe.seq += 1;
  const { cursor, marker } = resetProbeState(
    probe.scratch,
    probe.pinkGen,
    probe.bandFilter,
    probe.cursor,
    probe.lease,
    reason,
    probe.seq
  );
  probe.cursor = cursor;
  probe.lastResetMarker = marker;
  probe.lastTelemetry = {
    seq: probe.seq,
    leaseId: probe.lease.leaseId,
    deviceId: probe.lease.deviceId,
    sessionEpoch: probe.lease.sessionEpoch,
    trialIndex: probe.cursor.trialIndex,
    condition: probe.cursor.condition,
    seed: probe.pinkGen.getSeed(),
    targetSnrDb: probe.calibration.targetSnrDb,
    achievedSnrDb: probe.calibration.achievedSnrDb,
    clipLimited: probe.calibration.clipLimited,
    clipped: false,
    reason: `RESET_${reason.toUpperCase()}`,
    marker: 'envelope_closed',
  };
  return marker;
}

function stepDspBlock(): void {
  probe.seq += 1;
  advanceFrequencyConvergence();
  fillDeterministicReference(probe.rawRef, probe.phaseRad, probe.probeMode, probe.currentRefFreqHz);
  const mix = mixBlockWithLease(
    probe.rawRef,
    probe.scratch,
    probe.lease,
    probe.calibration,
    probe.cursor.condition,
    probe.cursor.sampleIdx,
    probe.cursor.windowLenSamples,
    probe.cursor.rampSamples,
    probe.pinkGen
  );
  probe.lastTelemetry = {
    seq: probe.seq,
    leaseId: probe.lease.leaseId,
    deviceId: probe.lease.deviceId,
    sessionEpoch: probe.lease.sessionEpoch,
    trialIndex: probe.cursor.trialIndex,
    condition: probe.cursor.condition,
    seed: probe.pinkGen.getSeed(),
    targetSnrDb: probe.calibration.targetSnrDb,
    achievedSnrDb: probe.calibration.achievedSnrDb,
    clipLimited: probe.calibration.clipLimited,
    clipped: mix.clipped,
    reason: mix.reason,
  };
  if (probe.lease.active && probe.calibration.valid && !mix.reason) {
    probe.cursor = advanceWindowCursor(probe.cursor, DSP_BLOCK_SAMPLES);
  }
}

function computeDigest(payload: string): string {
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function normalizeWeights(w: WaveBandWeights): WaveBandWeights {
  const sum = w.delta + w.theta + w.alpha + w.beta + w.gamma || 1;
  return {
    delta: Number((w.delta / sum).toFixed(4)),
    theta: Number((w.theta / sum).toFixed(4)),
    alpha: Number((w.alpha / sum).toFixed(4)),
    beta: Number((w.beta / sum).toFixed(4)),
    gamma: Number((w.gamma / sum).toFixed(4)),
  };
}

function findDominantBand(w: WaveBandWeights): WaveBandKey {
  const entries: Array<[WaveBandKey, number]> = [
    ['delta', w.delta],
    ['theta', w.theta],
    ['alpha', w.alpha],
    ['beta', w.beta],
    ['gamma', w.gamma],
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}

function computeListeningParams(
  carrierHz: number,
  beatHz: number,
  breathed: WaveBandWeights,
  phase: number,
  progress: number,
  baseCutoffHz: number,
  baseFilterQ: number,
  modulationDepth: number,
  waveform: 'sine' | 'triangle' | 'sawtooth',
  profileId: ListeningProfileId,
  modeId: ProbeModeId,
  nowMs = Date.now()
): WaveProbeListeningParams {
  const rawSpec = getListeningProfileSpec(profileId);
  const prevSpec = getListeningProfileSpec(probe.prevListeningProfile);
  const pBlend = getProfileBlendFactor(nowMs);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const spec = pBlend < 0.999
    ? {
        ...rawSpec,
        binauralFactor: lerp(prevSpec.binauralFactor, rawSpec.binauralFactor, pBlend),
        stereoWidthBase: lerp(prevSpec.stereoWidthBase, rawSpec.stereoWidthBase, pBlend),
        filterScale: lerp(prevSpec.filterScale, rawSpec.filterScale, pBlend),
        pulseScale: lerp(prevSpec.pulseScale, rawSpec.pulseScale, pBlend),
        subScale: lerp(prevSpec.subScale, rawSpec.subScale, pBlend),
        shimmerScale: lerp(prevSpec.shimmerScale, rawSpec.shimmerScale, pBlend),
      }
    : rawSpec;
  const mode = getProbeModeSpec(modeId);
  const activeCal = evaluateTwoPhaseCalibration(probe.syncCalibration, nowMs);

  const complexityNorm = probe.personalization.complexityPct / 100;
  const diversionNorm = probe.personalization.goalDiversionPct / 100;
  const focusCurve = computeFocusBuildupCurve(
    progress,
    probe.personalization.focusBuildupPct ?? 40,
    probe.personalization.tensionDensityPct ?? 28,
    modeId
  );
  const tensionNorm = focusCurve.tensionDensityNorm;
  const buildupNorm = focusCurve.focusBuildupNorm;
  const qComplexityScale = 0.78 + complexityNorm * 0.56 + tensionNorm * 0.24;
  const shimmerComplexityScale = 0.55 + complexityNorm * 0.92 + tensionNorm * 0.32 * buildupNorm;
  const widthComplexityScale = 0.68 + complexityNorm * 0.48 + buildupNorm * 0.1;
  const panComplexityScale = 0.6 + complexityNorm * 0.9;
  const pulseComplexityScale = 0.6 + complexityNorm * 0.72 + tensionNorm * 0.24;

  // Autonomous crystallization curve: eases rapidly into harmonic lock during each round
  // Goal diversion intentionally softens reported lock % while exploring off-baseline goals
  const eased = 1 - Math.pow(1 - Math.min(1, progress * 1.45), 2.4);
  const microRipple = Math.sin(phase * 1.2) * (1 - eased) * (modeId === 'SLEEP' ? 1.8 : 4.5);
  const diversionPenalty = diversionNorm * (modeId === 'SLEEP' ? 14 : 26);
  const rawCrystal = probe.autonomousSync
    ? 44 + eased * 55.4 - Math.abs(microRipple) - diversionPenalty
    : 88 + Math.sin(phase * 0.4) * 3.5 - diversionPenalty * 0.6;
  const crystallizationPct = Number(Math.max(12, Math.min(99.8, rawCrystal)).toFixed(1));
  const crystalState: WaveProbeListeningParams['crystalState'] = !probe.autonomousSync
    ? 'HOLDING'
    : crystallizationPct >= 88
      ? 'LOCKED'
      : 'CONVERGING';

  // Stereo binaural split scaled by active listening profile & probe mode
  const binauralSplitHz = Number((beatHz * spec.binauralFactor * mode.binauralScale).toFixed(2));
  const leftHz = Number(Math.max(55, carrierHz - binauralSplitHz / 2).toFixed(2));
  const rightHz = Number(Math.min(1200, carrierHz + binauralSplitHz / 2).toFixed(2));

  // Warmth low-pass filter breathes smoothly with alpha/gamma energy without harsh buzz
  const energyLift = breathed.gamma * 420 + breathed.beta * 180 - breathed.delta * 140;
  const cutoffBreath = Math.sin(phase * 0.55) * (modeId === 'SLEEP' ? 32 : 95) * (0.7 + complexityNorm * 0.6);
  const filterCutoffHz = Math.round(
    Math.max(
      220,
      Math.min(
        mode.maxCutoffHz,
        (baseCutoffHz + energyLift + cutoffBreath) * spec.filterScale * mode.cutoffScale * activeCal.cutoffDamp
      )
    )
  );
  const filterQ = Number(
    Math.max(
      0.55,
      Math.min(2.6, (baseFilterQ + (crystallizationPct / 100) * 0.65 + Math.cos(phase * 0.5) * 0.18) * mode.filterQScale * qComplexityScale)
    ).toFixed(2)
  );

  // Warm grounding sub-octave + airy crystalline fifth shimmer
  const subAnchorGain = Number(
    Math.max(0.05, Math.min(0.4, (0.14 + breathed.delta * 0.14 + breathed.theta * 0.08) * spec.subScale * mode.subScale)).toFixed(3)
  );
  const shimmerMix = Number(
    Math.max(0.02, Math.min(0.38, (0.10 + breathed.alpha * 0.12 + breathed.gamma * 0.09) * spec.shimmerScale * mode.shimmerScale * shimmerComplexityScale)).toFixed(3)
  );

  // Stereo width & slow pan drift for comfortable spatial movement
  const stereoWidth = Number(
    Math.max(0, Math.min(1, (spec.stereoWidthBase + Math.sin(phase * 0.35) * 0.06) * mode.widthScale * widthComplexityScale)).toFixed(2)
  );
  const panRateHz = Number(
    Math.max(0.025, Math.min(0.36, (0.06 + (breathed.beta + breathed.gamma) * 0.14) * mode.panRateScale * panComplexityScale)).toFixed(3)
  );

  // Equal-loudness attenuation + extra overnight attenuation in Sleep mode
  const waveTrimDb = waveform === 'sawtooth' ? -3.8 : waveform === 'triangle' ? -1.4 : 0;
  const pitchTrimDb = -Math.max(0, (carrierHz - 140) / 140) * 1.4;
  const perceptualTrimDb = Number(Math.max(-14.0, Math.min(0, waveTrimDb + pitchTrimDb + mode.modeTrimDb)).toFixed(2));

  // Smooth isochronic pulse depth scaled for speakers vs headphones, complexity & Sleep gentleness
  const isochronicPulseDepth = Number(
    Math.max(0.02, Math.min(0.44, modulationDepth * spec.pulseScale * mode.pulseScale * pulseComplexityScale)).toFixed(3)
  );

  // Authoritative 360° all-round spatial orbit & smooth round transition envelope
  const spatialSpreadNorm = (probe.personalization.spatialSpreadPct ?? 68) / 100;
  const orbitSpeedNorm = (probe.personalization.orbitSpeedPct ?? 36) / 100;
  const maxModeSpread = modeId === 'SLEEP' ? 72 : 100;
  const spread360Pct = spec.binauralFactor <= 0.005
    ? 0 // Mono-safe speakers: collapse cleanly to front center to avoid phase cancel
    : Number(
        Math.max(
          0,
          Math.min(
            maxModeSpread,
            (0.28 + spatialSpreadNorm * 0.72) * spec.stereoWidthBase * mode.widthScale * 115 * activeCal.spatialBlend
          )
        ).toFixed(1)
      );
  const orbitRateFactor = (modeId === 'SLEEP' ? 0.28 : 0.75) + orbitSpeedNorm * (modeId === 'SLEEP' ? 0.65 : 1.85);
  const azimuthDeg = Number((((phase * orbitRateFactor * 180) / Math.PI) % 360 + 360) % 360);
  const maxElevDeg = modeId === 'SLEEP' ? 14 : 34;
  const elevationDeg = Number((Math.sin(phase * 0.43) * maxElevDeg * (spread360Pct / 100)).toFixed(1));
  const orbitRadiusM = Number(
    Math.max(1.05, Math.min(3.1, 1.15 + (spread360Pct / 100) * 1.45 + (breathed.alpha - breathed.delta) * 0.35)).toFixed(2)
  );

  // Quintic S-curve round transition envelope (velvet dip-and-bloom on entry/exit, zero slope kink)
  const edgeWindow = 0.26;
  const smootherStep = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * t * (t * (t * 6 - 15) + 10);
  };
  let morphNorm = 1;
  if (progress < edgeWindow) {
    morphNorm = 0.78 + 0.22 * smootherStep(progress / edgeWindow);
  } else if (progress > 1 - edgeWindow) {
    morphNorm = 0.8 + 0.2 * smootherStep((1 - progress) / edgeWindow);
  }
  const transitionMorphPct = Number((Math.min(morphNorm, activeCal.envelopeGain) * 100).toFixed(1));

  return {
    leftHz,
    rightHz,
    binauralSplitHz,
    filterCutoffHz,
    filterQ,
    subAnchorGain,
    shimmerMix,
    stereoWidth,
    panRateHz,
    perceptualTrimDb,
    isochronicPulseDepth,
    crystallizationPct,
    crystalState,
    azimuthDeg: Number(azimuthDeg.toFixed(1)),
    elevationDeg,
    spread360Pct,
    orbitRadiusM,
    transitionMorphPct,
    tensionDensityNorm: tensionNorm,
    focusBuildupNorm: buildupNorm,
  };
}

function getEffectiveRoundDurationMs(presetDurationMs: number, modeId: ProbeModeId): number {
  return Math.round(presetDurationMs * getProbeModeSpec(modeId).durationMultiplier);
}

function buildSnapshot(nowMs = Date.now()): WaveProbeSnapshot {
  const mode = getProbeModeSpec(probe.probeMode);
  const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
  const roundDurationMs = getEffectiveRoundDurationMs(preset.durationMs, probe.probeMode);
  const elapsedInRound = Math.max(0, nowMs - probe.roundStartedAtMs);
  const progress = Math.min(1, elapsedInRound / roundDurationMs);
  const phase = probe.phaseRad;

  const breathed = computeBreathedWeights(preset, phase);

  const dominantBand = findDominantBand(breathed);
  const waveform = mode.forceSineWaveform ? 'sine' : preset.waveform;

  // Authoritative desired target computed solely by the backend daemon (pure read)
  const desired = computeDesiredTargets(preset, breathed, phase, probe.probeMode);
  const desiredCarrierHz = desired.carrierHz;

  const carrierHz = Number(probe.currentCarrierHz.toFixed(2));
  const beatHz = Number(probe.currentBeatHz.toFixed(2));
  const complexityNorm = probe.personalization.complexityPct / 100;
  const adaptNorm = probe.personalization.adaptationRatePct / 100;
  const harmonicScale = 0.58 + complexityNorm * 0.88;
  const modScale = 0.55 + complexityNorm * 0.85;
  const harmonicMix = Number(
    Math.max(0.06, Math.min(0.72, (preset.baseHarmonicMix + Math.sin(phase * 0.6) * 0.06) * harmonicScale * (probe.probeMode === 'SLEEP' ? 0.45 : 1.0))).toFixed(3)
  );
  const modulationDepth = Number(
    Math.max(0.04, Math.min(0.42, (preset.modulationDepth + Math.cos(phase * 0.9) * 0.03) * modScale)).toFixed(3)
  );
  const synthGlideSec = Number(
    Math.max(0.28, Math.min(1.45, mode.synthGlideSec * (2.2 - adaptNorm * 1.15))).toFixed(3)
  );

  const rawListening = computeListeningParams(
    carrierHz,
    beatHz,
    breathed,
    phase,
    progress,
    probe.currentCutoffHz,
    preset.baseFilterQ,
    modulationDepth,
    waveform,
    probe.listeningProfile,
    probe.probeMode,
    nowMs
  );

  const rawTarget = {
    carrierHz,
    beatHz,
    harmonicMix,
    waveform,
    modulationDepth,
    synthGlideSec,
    bandFrequenciesHz: {
      delta: Number((1.5 + breathed.delta * 2.5).toFixed(2)),
      theta: Number((4.0 + breathed.theta * 4.0).toFixed(2)),
      alpha: Number((8.0 + breathed.alpha * 5.0).toFixed(2)),
      beta: Number((13.0 + breathed.beta * 17.0).toFixed(2)),
      gamma: Number((30.0 + breathed.gamma * 15.0).toFixed(2)),
    },
    listening: rawListening,
  };

  // Single-source-of-truth bound clamp ensuring server & browser never diverge
  const boundReport = clampTargetToModeBounds(rawTarget, probe.probeMode, 0);
  const listening: WaveProbeListeningParams = {
    ...rawListening,
    leftHz: boundReport.leftHz,
    rightHz: boundReport.rightHz,
    binauralSplitHz: boundReport.binauralSplitHz,
    filterCutoffHz: boundReport.filterCutoffHz,
    filterQ: boundReport.filterQ,
    perceptualTrimDb: boundReport.perceptualTrimDb,
  };
  const freqDelta = Math.abs(boundReport.carrierHz - desiredCarrierHz);
  const continuityState: ProbeContinuityState = !probe.lease.active
    ? 'REVOKED'
    : !probe.running || !probe.autonomousSync
      ? 'HOLDING'
      : freqDelta <= 1.5 && !boundReport.wasClamped
        ? 'LOCKED'
        : 'CONVERGING';

  const updatedAtIso = new Date(nowMs).toISOString();
  const digestSha256 = computeDigest(
    `${probe.cycleIndex}|${probe.roundIndex}|${preset.id}|${probe.probeMode}|${probe.listeningProfile}|${boundReport.carrierHz}|${boundReport.beatHz}|${listening.filterCutoffHz}|${listening.crystallizationPct}|${listening.spread360Pct ?? 0}`
  );

  return {
    running: probe.running,
    autonomousSync: probe.autonomousSync,
    probeMode: probe.probeMode,
    listeningProfile: probe.listeningProfile,
    cycleIndex: probe.cycleIndex,
    roundIndex: probe.roundIndex,
    roundId: preset.id,
    roundLabel: preset.label,
    roundDescription: preset.description,
    dominantBand,
    phaseRad: Number(phase.toFixed(4)),
    roundProgressPct: Number((progress * 100).toFixed(1)),
    roundDurationMs,
    updatedAtIso,
    uptimeMs: nowMs - probe.startedAtMs,
    digestSha256,
    weights: breathed,
    target: {
      ...rawTarget,
      carrierHz: boundReport.carrierHz,
      beatHz: boundReport.beatHz,
      waveform: boundReport.waveform,
      listening,
    },
    bounds: WAVE_PROBE_LOCK_BOUNDS,
    history: probe.history,
    bootId: SERVER_BOOT_ID,
    continuityState,
    boundReport,
    lease: probe.lease,
    cursor: probe.cursor,
    calibration: probe.calibration,
    telemetryFrame: probe.lastTelemetry,
    lastResetMarker: probe.lastResetMarker,
    personalization: probe.personalization,
    syncCalibration: evaluateTwoPhaseCalibration(
      probe.syncCalibration,
      nowMs,
      freqDelta
    ),
  };
}

function recordRoundHistory(snapshot: WaveProbeSnapshot) {
  const latest = probe.history[0];
  if (
    latest &&
    latest.cycleIndex === snapshot.cycleIndex &&
    latest.roundIndex === snapshot.roundIndex &&
    latest.digestSha256 === snapshot.digestSha256
  ) {
    return;
  }
  probe.history.unshift({
    cycleIndex: snapshot.cycleIndex,
    roundIndex: snapshot.roundIndex,
    roundId: snapshot.roundId,
    roundLabel: snapshot.roundLabel,
    dominantBand: snapshot.dominantBand,
    carrierHz: snapshot.target.carrierHz,
    beatHz: snapshot.target.beatHz,
    waveform: snapshot.target.waveform,
    crystallizationPct: snapshot.target.listening.crystallizationPct,
    probeMode: snapshot.probeMode,
    listeningProfile: snapshot.listeningProfile,
    timestampIso: snapshot.updatedAtIso,
    digestSha256: snapshot.digestSha256,
  });
  if (probe.history.length > MAX_HISTORY) {
    probe.history.length = MAX_HISTORY;
  }
}

const MAX_CLIENT_BACKLOG_BYTES = 64 * 1024;

function broadcastSnapshot(snapshot: WaveProbeSnapshot) {
  if (probe.clients.size === 0) return;
  const frame = `event: wave_round\ndata: ${JSON.stringify(snapshot)}\n\n`;
  for (const res of probe.clients) {
    if (res.writableEnded || res.destroyed) {
      probe.clients.delete(res);
      continue;
    }
    if (res.writableLength > MAX_CLIENT_BACKLOG_BYTES) {
      probe.clients.delete(res);
      res.destroy();
      continue;
    }
    if (res.writableNeedDrain) continue;
    try {
      res.write(frame);
    } catch {
      probe.clients.delete(res);
    }
  }
}

function advanceRound(targetRoundId?: WaveRoundId, nowMs = Date.now()) {
  const mode = getProbeModeSpec(probe.probeMode);
  const closingSnap = buildSnapshot(nowMs);
  recordRoundHistory(closingSnap);

  const prevRoundLabel = WAVE_ROUND_PRESETS[probe.roundIndex]?.label ?? 'Round';
  if (targetRoundId) {
    const idx = WAVE_ROUND_PRESETS.findIndex((p) => p.id === targetRoundId);
    if (idx >= 0) {
      probe.roundIndex = idx;
    }
  } else {
    // Advance only through rounds permitted by the active probe mode (Sleep keeps delta/theta)
    const allowedIndices = mode.allowedRoundIds
      .map((id) => WAVE_ROUND_PRESETS.findIndex((p) => p.id === id))
      .filter((i) => i >= 0);
    const pos = allowedIndices.indexOf(probe.roundIndex);
    const nextPos = pos >= 0 ? (pos + 1) % allowedIndices.length : 0;
    probe.roundIndex = allowedIndices[nextPos] ?? 0;
    if (nextPos === 0) {
      probe.cycleIndex += 1;
    }
  }
  const nextPreset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
  probe.roundStartedAtMs = nowMs;
  resetAndCloseEnvelope('round_switch');
  probe.prevModeId = probe.probeMode;
  beginTwoPhaseSync('round_switch', prevRoundLabel, nextPreset.label, nextPreset.baseCarrierHz, mode.modeTrimDb, nowMs);
  if (probe.lease.active) {
    recalibrateForActiveMode(probe.cursor.trialIndex);
  }
  const nextSnap = buildSnapshot(nowMs);
  broadcastSnapshot(nextSnap);
  return nextSnap;
}

function startProbeLoop() {
  if (probe.timer) return;
  recordRoundHistory(buildSnapshot());

  probe.timer = setInterval(() => {
    const nowMs = Date.now();
    if (!probe.running) {
      // Finish any in-flight manual/mode 2-phase calibration even when cycle auto-advance is paused
      if (probe.syncCalibration.stage === 'PHASE1_QUIESCE' || probe.syncCalibration.stage === 'PHASE2_LOCK') {
        tickTwoPhaseSync(nowMs);
        broadcastSnapshot(buildSnapshot(nowMs));
      }
      return;
    }
    const mode = getProbeModeSpec(probe.probeMode);
    const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
    const effectiveDurationMs = getEffectiveRoundDurationMs(preset.durationMs, probe.probeMode);
    probe.phaseRad = (probe.phaseRad + mode.phaseStepRad) % (Math.PI * 2000);
    tickTwoPhaseSync(nowMs);
    stepDspBlock();

    // Advance automatically across mode-permitted wave rounds when autonomousSync is enabled
    if (probe.autonomousSync && nowMs - probe.roundStartedAtMs >= effectiveDurationMs) {
      advanceRound(undefined, nowMs);
      return;
    }

    broadcastSnapshot(buildSnapshot(nowMs));
  }, TICK_MS);
  probe.timer.unref?.();
}

// ---------------------------------------------------------------------------
// Express App & Vite Integration
// ---------------------------------------------------------------------------

async function createServer() {
  startProbeLoop();
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.use('/api/wave-probe', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && PROBE_CORS_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.headers['access-control-request-private-network'] === 'true') {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });

  app.get('/api/wave-probe/health', (_req: Request, res: Response) => {
    const snap = buildSnapshot();
    res.json({
      ok: true,
      running: snap.running,
      autonomousSync: snap.autonomousSync,
      probeMode: snap.probeMode,
      listeningProfile: snap.listeningProfile,
      cycleIndex: snap.cycleIndex,
      roundId: snap.roundId,
      carrierHz: snap.target.carrierHz,
      beatHz: snap.target.beatHz,
      filterCutoffHz: snap.target.listening.filterCutoffHz,
      perceptualTrimDb: snap.target.listening.perceptualTrimDb,
      crystallizationPct: snap.target.listening.crystallizationPct,
      digestSha256: snap.digestSha256,
      connectedClients: probe.clients.size,
      bootId: SERVER_BOOT_ID,
      continuityState: snap.continuityState,
      boundClamped: snap.boundReport?.wasClamped ?? false,
      seq: probe.lastTelemetry.seq,
      leaseId: probe.lease.leaseId,
      deviceId: probe.lease.deviceId,
      sessionEpoch: probe.lease.sessionEpoch,
      leaseActive: probe.lease.active,
      trialIndex: probe.cursor.trialIndex,
      condition: probe.cursor.condition,
      clipLimited: probe.calibration.clipLimited,
      clipped: probe.lastTelemetry.clipped,
      personalization: probe.personalization,
      syncStage: probe.syncCalibration.stage,
      syncReason: probe.syncCalibration.reason,
      syncPct: probe.syncCalibration.overallPct,
    });
  });

  app.get('/api/wave-probe/state', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildSnapshot());
  });

  app.get('/api/wave-probe/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write('retry: 2500\n\n');
    probe.clients.add(res);
    res.write(`event: wave_round\ndata: ${JSON.stringify(buildSnapshot())}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 15000);
    keepAlive.unref?.();

    req.on('close', () => {
      clearInterval(keepAlive);
      probe.clients.delete(res);
    });
  });

  app.post('/api/wave-probe/cycle', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      action?: unknown;
      roundId?: unknown;
      listeningProfile?: unknown;
      probeMode?: unknown;
      deviceId?: unknown;
      transport?: unknown;
      personalization?: unknown;
    };
    const action = typeof body.action === 'string' ? body.action : 'advance';

    if (action === 'set_personalization') {
      const incoming =
        body.personalization && typeof body.personalization === 'object'
          ? (body.personalization as Partial<Record<keyof ProbePersonalization, unknown>>)
          : null;
      if (!incoming) {
        res.status(400).json({ error: 'Invalid personalization payload.' });
        return;
      }
      const prevP = probe.personalization;
      const nextP = sanitizeProbePersonalization(incoming, prevP);
      probe.personalization = nextP;
      const majorShift =
        Math.abs((nextP.spatialSpreadPct ?? 68) - (prevP.spatialSpreadPct ?? 68)) >= 18 ||
        Math.abs(nextP.goalDiversionPct - prevP.goalDiversionPct) >= 20 ||
        Math.abs(nextP.diversionBiasPct - prevP.diversionBiasPct) >= 30 ||
        Math.abs((nextP.tensionDensityPct ?? 28) - (prevP.tensionDensityPct ?? 28)) >= 22 ||
        Math.abs((nextP.focusBuildupPct ?? 40) - (prevP.focusBuildupPct ?? 40)) >= 24;
      if (majorShift) {
        const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
        const mode = getProbeModeSpec(probe.probeMode);
        beginTwoPhaseSync('personalization_shift', 'Baseline', 'Personalized', preset.baseCarrierHz, mode.modeTrimDb);
      }
      advanceFrequencyConvergence();
      probe.seq += 1;
      probe.lastTelemetry = { ...probe.lastTelemetry, seq: probe.seq };
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'recalibrate_sync') {
      const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
      const mode = getProbeModeSpec(probe.probeMode);
      const profile = getListeningProfileSpec(probe.listeningProfile);
      beginTwoPhaseSync('manual_recal', `${mode.shortLabel} · ${profile.label}`, 'Locked Sync', preset.baseCarrierHz, mode.modeTrimDb);
      if (probe.lease.active) {
        recalibrateForActiveMode(probe.cursor.trialIndex);
      }
      probe.seq += 1;
      probe.lastTelemetry = { ...probe.lastTelemetry, seq: probe.seq };
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'set_two_phase_sync') {
      const enabled = typeof (body as { enabled?: unknown }).enabled === 'boolean'
        ? Boolean((body as { enabled?: unknown }).enabled)
        : !probe.syncCalibration.enabled;
      probe.syncCalibration = enabled
        ? { ...probe.syncCalibration, enabled: true }
        : {
            ...probe.syncCalibration,
            enabled: false,
            stage: 'IDLE',
            reason: null,
            overallPct: 100,
            phase1Pct: 100,
            phase2Pct: 100,
            envelopeGain: 1,
            cutoffDamp: 1,
            spatialBlend: 1,
            phase1Committed: true,
            phase2Verified: true,
          };
      probe.seq += 1;
      probe.lastTelemetry = { ...probe.lastTelemetry, seq: probe.seq };
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'bind_lease') {
      const requestedId =
        typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
      if (!requestedId || requestedId.length > 64) {
        res.status(400).json({ error: 'Invalid deviceId for bind_lease.' });
        return;
      }
      const allowedTransports: ReadonlyArray<LeaseTransport> = [
        'sse-loopback',
        'web-audio-local',
        'ble',
        'odm-loopback',
      ];
      const transport =
        typeof body.transport === 'string' &&
        allowedTransports.includes(body.transport as LeaseTransport)
          ? (body.transport as LeaseTransport)
          : 'sse-loopback';
      resetAndCloseEnvelope('device_switch');
      probe.lease = createDeviceLease(requestedId, transport, probe.seq + 1, probe.lease.sessionEpoch);
      recalibrateForActiveMode(probe.cursor.trialIndex);
      probe.seq += 1;
      probe.lastTelemetry = {
        ...probe.lastTelemetry,
        seq: probe.seq,
        leaseId: probe.lease.leaseId,
        deviceId: probe.lease.deviceId,
        sessionEpoch: probe.lease.sessionEpoch,
        targetSnrDb: probe.calibration.targetSnrDb,
        achievedSnrDb: probe.calibration.achievedSnrDb,
        clipLimited: probe.calibration.clipLimited,
        clipped: false,
        reason: undefined,
      };
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'revoke_lease') {
      resetAndCloseEnvelope('lease_revoked');
      probe.lease = revokeDeviceLease(probe.lease);
      probe.calibration = { ...probe.calibration, valid: false, pinkGain: 0 };
      probe.lastTelemetry = {
        ...probe.lastTelemetry,
        leaseId: probe.lease.leaseId,
        deviceId: probe.lease.deviceId,
        sessionEpoch: probe.lease.sessionEpoch,
        reason: 'UNBOUND_OR_UNCALIBRATED',
      };
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'select') {
      if (typeof body.roundId !== 'string' || !isWaveRoundId(body.roundId)) {
        res.status(400).json({
          error: 'Invalid roundId. Only server-defined wave-round combinations are permitted.',
        });
        return;
      }
      const mode = getProbeModeSpec(probe.probeMode);
      if (!mode.allowedRoundIds.includes(body.roundId)) {
        res.status(400).json({
          error: `Round ${body.roundId} is unavailable in ${mode.label} mode. Switch to Deliberate Focus to use higher-frequency bands.`,
        });
        return;
      }
      const next = advanceRound(body.roundId);
      res.json(next);
      return;
    }

    if (action === 'set_mode') {
      if (typeof body.probeMode !== 'string' || !isProbeModeId(body.probeMode)) {
        res.status(400).json({
          error: 'Invalid probeMode. Allowed: DELIBERATE, SLEEP.',
        });
        return;
      }
      const nowMs = Date.now();
      const prevModeSpec = getProbeModeSpec(probe.probeMode);
      const closingSnap = buildSnapshot(nowMs);
      recordRoundHistory(closingSnap);
      resetAndCloseEnvelope('mode_switch');
      probe.prevModeId = probe.probeMode;
      probe.probeMode = body.probeMode;
      const mode = getProbeModeSpec(probe.probeMode);
      const currentRound = WAVE_ROUND_PRESETS[probe.roundIndex];
      if (!currentRound || !mode.allowedRoundIds.includes(currentRound.id)) {
        const fallbackIdx = WAVE_ROUND_PRESETS.findIndex((p) => p.id === mode.allowedRoundIds[0]);
        probe.roundIndex = fallbackIdx >= 0 ? fallbackIdx : 0;
      }
      const targetPreset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
      probe.roundStartedAtMs = nowMs;
      beginTwoPhaseSync('mode_switch', prevModeSpec.shortLabel, mode.shortLabel, targetPreset.baseCarrierHz, mode.modeTrimDb, nowMs);
      if (probe.lease.active) {
        recalibrateForActiveMode(probe.cursor.trialIndex);
      }
      const next = buildSnapshot(nowMs);
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'set_listening_profile') {
      if (typeof body.listeningProfile !== 'string' || !isListeningProfileId(body.listeningProfile)) {
        res.status(400).json({
          error: 'Invalid listeningProfile. Allowed: CRYSTAL_AUTONOMOUS, HEADPHONE_BINAURAL, SPEAKER_ISOCRON, SOFT_AMBIENT.',
        });
        return;
      }
      const nowMs = Date.now();
      const prevProfile = getListeningProfileSpec(probe.listeningProfile);
      const nextProfile = getListeningProfileSpec(body.listeningProfile);
      if (probe.listeningProfile !== body.listeningProfile) {
        probe.prevListeningProfile = probe.listeningProfile;
        probe.listeningProfile = body.listeningProfile;
        const mode = getProbeModeSpec(probe.probeMode);
        const targetPreset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
        beginTwoPhaseSync('profile_switch', prevProfile.label, nextProfile.label, targetPreset.baseCarrierHz, mode.modeTrimDb, nowMs);
      }
      probe.seq += 1;
      probe.lastTelemetry = { ...probe.lastTelemetry, seq: probe.seq };
      const next = buildSnapshot(nowMs);
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'toggle_autonomous') {
      probe.autonomousSync = !probe.autonomousSync;
      if (probe.autonomousSync) {
        probe.roundStartedAtMs = Date.now();
      }
      probe.seq += 1;
      probe.lastTelemetry = { ...probe.lastTelemetry, seq: probe.seq };
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'advance') {
      const next = advanceRound();
      res.json(next);
      return;
    }

    if (action === 'toggle_running') {
      probe.running = !probe.running;
      if (probe.running) {
        probe.roundStartedAtMs = Date.now();
        if (probe.lease.active) {
          recalibrateForActiveMode(probe.cursor.trialIndex);
        }
        probe.seq += 1;
        probe.lastTelemetry = { ...probe.lastTelemetry, seq: probe.seq, reason: undefined };
      } else {
        resetAndCloseEnvelope('stop');
      }
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    res.status(400).json({
      error: 'Unsupported action. Allowed: advance, select, set_mode, toggle_running, toggle_autonomous, set_listening_profile, set_personalization, recalibrate_sync, set_two_phase_sync, bind_lease, revoke_lease.',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[wave-probe] Server listening on http://0.0.0.0:${PORT} (mode=${IS_PROD ? 'prod' : 'dev'})`);
  });
}

createServer().catch((err) => {
  console.error('[wave-probe] Failed to start server:', err);
  process.exit(1);
});
