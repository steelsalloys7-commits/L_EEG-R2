/**
 * Fail-closed DeviceLease DSP core for L_EEG-R2 Wave-Round Probe.
 *
 * Pure erased TypeScript (zero external deps) so Node 22, tsx, Vite, and automated
 * adversarial tests share the exact same invariants, calibration math, and teardown rules.
 */

export type LeaseTransport = 'sse-loopback' | 'web-audio-local' | 'ble' | 'odm-loopback';

export type LeaseState = 'idle' | 'acquiring' | 'bound' | 'stale' | 'revoked';

export type ProbeLifecycleState =
  | 'stopped'
  | 'calibrating'
  | 'armed'
  | 'silence_gate'
  | 'pink_mix'
  | 'fault';

export type ProbeMixCondition = 'raw_silence' | 'pink_mix' | 'unmixed';

export type ProbeResetReason =
  | 'stop'
  | 'device_switch'
  | 'mode_switch'
  | 'round_switch'
  | 'lease_revoked'
  | 'error'
  | 'dispose';

export interface DeviceLease {
  deviceId: string;
  leaseId: string;
  sessionEpoch: number;
  transport: LeaseTransport;
  assignedAtSeq: number;
  active: boolean;
}

export interface WindowCursor {
  sampleIdx: number;
  blockSamples: number;
  windowLenSamples: number;
  rampSamples: number;
  trialIndex: number;
  condition: ProbeMixCondition;
}

export interface CalibrationSnapshot {
  deviceId: string;
  sessionEpoch: number;
  blockIndex: number;
  bandLowHz: number;
  bandHighHz: number;
  targetSnrDb: number;
  achievedSnrDb: number;
  pinkGain: number;
  signalRms: number;
  pinkRms: number;
  clipLimited: boolean;
  valid: boolean;
}

export interface ProbeScratch {
  out: Float32Array;
  pinkWork: Float32Array;
  bandWork: Float32Array;
}

export interface ProbeMixResult {
  samples: Float32Array;
  clipped: boolean;
  reason?: string;
}

export interface ProbeResetMarker {
  marker: 'envelope_closed';
  reason: ProbeResetReason;
  seq: number;
  leaseId: string;
  deviceId: string;
  sessionEpoch: number;
  timestampIso: string;
}

export interface TelemetryFrameMeta {
  seq: number;
  leaseId: string;
  deviceId: string;
  sessionEpoch: number;
  trialIndex: number;
  condition: ProbeMixCondition;
  seed: number;
  targetSnrDb: number;
  achievedSnrDb: number;
  clipLimited: boolean;
  clipped: boolean;
  reason?: string;
  marker?: 'envelope_closed';
}

export interface PinkNoiseGenerator {
  nextSample(): number;
  reset(): void;
  getTaps(): ReadonlyArray<number>;
  getSeed(): number;
}

export interface BandLimitFilter {
  process(sample: number): number;
  reset(): void;
  getTaps(): ReadonlyArray<number>;
  readonly lowHz: number;
  readonly highHz: number;
  readonly sampleRate: number;
}

const CONDITION_CYCLE: ReadonlyArray<ProbeMixCondition> = ['raw_silence', 'unmixed', 'pink_mix'];

export function getCalibrationBandForMode(mode: 'DELIBERATE' | 'SLEEP'): {
  lowHz: number;
  highHz: number;
} {
  if (mode === 'SLEEP') {
    return { lowHz: 0.5, highHz: 8.0 };
  }
  return { lowHz: 1.0, highHz: 40.0 };
}

export function createProbeScratch(blockSamples: number): ProbeScratch {
  const n = Math.max(1, Math.floor(blockSamples));
  return {
    out: new Float32Array(n),
    pinkWork: new Float32Array(n),
    bandWork: new Float32Array(n),
  };
}

export function createDeviceLease(
  deviceId: string,
  transport: LeaseTransport,
  assignedAtSeq: number,
  prevEpoch = 0
): DeviceLease {
  const cleanId = deviceId.trim();
  const nextEpoch = Math.max(1, Math.floor(prevEpoch) + 1);
  return {
    deviceId: cleanId,
    leaseId: `${cleanId || 'unbound'}-e${nextEpoch}-s${Math.max(0, Math.floor(assignedAtSeq))}`,
    sessionEpoch: nextEpoch,
    transport,
    assignedAtSeq: Math.max(0, Math.floor(assignedAtSeq)),
    active: cleanId.length > 0,
  };
}

export function revokeDeviceLease(lease: DeviceLease): DeviceLease {
  return {
    ...lease,
    active: false,
    sessionEpoch: lease.sessionEpoch + 1,
  };
}

export function createWindowCursor(
  blockSamples: number,
  windowLenSamples: number,
  rampSamples: number,
  initialCondition: ProbeMixCondition = 'raw_silence'
): WindowCursor {
  const safeBlock = Math.max(1, Math.floor(blockSamples));
  const safeWindow = Math.max(safeBlock, Math.floor(windowLenSamples));
  const safeRamp = Math.max(1, Math.min(Math.floor(safeWindow / 2), Math.floor(rampSamples)));
  return {
    sampleIdx: 0,
    blockSamples: safeBlock,
    windowLenSamples: safeWindow,
    rampSamples: safeRamp,
    trialIndex: 0,
    condition: initialCondition,
  };
}

/**
 * Advances trialIndex and condition strictly on committed sample window boundaries.
 */
export function advanceWindowCursor(cursor: WindowCursor, committedSamples: number): WindowCursor {
  const delta = Math.max(0, Math.floor(committedSamples));
  if (delta === 0) return cursor;

  let sampleIdx = cursor.sampleIdx + delta;
  let trialIndex = cursor.trialIndex;
  let condIdx = CONDITION_CYCLE.indexOf(cursor.condition);
  if (condIdx < 0) condIdx = 0;

  while (sampleIdx >= cursor.windowLenSamples) {
    sampleIdx -= cursor.windowLenSamples;
    trialIndex += 1;
    condIdx = (condIdx + 1) % CONDITION_CYCLE.length;
  }

  return {
    ...cursor,
    sampleIdx,
    trialIndex,
    condition: CONDITION_CYCLE[condIdx],
  };
}

/**
 * Deterministic xorshift32 PRNG driving Paul Kellet's 7-tap pink noise filter (b[0..6]).
 * Zero Math.random() calls in the DSP path.
 */
export function createSeededPinkGenerator(seed: number): PinkNoiseGenerator {
  const normalizedSeed = (Math.floor(seed) >>> 0) || 0x9e3779b9;
  let rngState = normalizedSeed;
  const b = new Float64Array(7);

  const nextWhite = (): number => {
    // xorshift32 in [-1, 1]
    let x = rngState;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    rngState = x >>> 0;
    return (rngState / 0xffffffff) * 2 - 1;
  };

  return {
    nextSample(): number {
      const white = nextWhite();
      b[0] = 0.99886 * b[0] + white * 0.0555179;
      b[1] = 0.99332 * b[1] + white * 0.0750759;
      b[2] = 0.96900 * b[2] + white * 0.1538520;
      b[3] = 0.86650 * b[3] + white * 0.3104856;
      b[4] = 0.55000 * b[4] + white * 0.5329522;
      b[5] = -0.7616 * b[5] - white * 0.0168980;
      const pink = b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + white * 0.5362;
      b[6] = white * 0.115926;
      // Normalize approximate peak into [-1, 1]
      return pink * 0.11;
    },
    reset(): void {
      b.fill(0);
      rngState = normalizedSeed;
    },
    getTaps(): ReadonlyArray<number> {
      return [b[0], b[1], b[2], b[3], b[4], b[5], b[6]];
    },
    getSeed(): number {
      return normalizedSeed;
    },
  };
}

/**
 * Unconditionally stable cascaded 1-pole high-pass + low-pass filter for EEG/DSP band limiting.
 * Zero heap allocation inside process().
 */
export function createBandLimitFilter(
  sampleRate: number,
  lowHz: number,
  highHz: number
): BandLimitFilter {
  const sr = Math.max(16, Number.isFinite(sampleRate) ? sampleRate : 256);
  const safeLow = Math.max(0.05, Math.min(sr * 0.25, lowHz));
  const safeHigh = Math.max(safeLow + 0.5, Math.min(sr * 0.48, highHz));

  const rcHp = 1 / (2 * Math.PI * safeLow);
  const dt = 1 / sr;
  const alphaHp = rcHp / (rcHp + dt);

  const rcLp = 1 / (2 * Math.PI * safeHigh);
  const alphaLp = dt / (rcLp + dt);

  // taps = [prevInput, prevHp, prevLp]
  const taps = new Float64Array(3);

  return {
    lowHz: safeLow,
    highHz: safeHigh,
    sampleRate: sr,
    process(sample: number): number {
      const x = Number.isFinite(sample) ? sample : 0;
      const hp = alphaHp * (taps[1] + x - taps[0]);
      const lp = taps[2] + alphaLp * (hp - taps[2]);
      taps[0] = x;
      taps[1] = hp;
      taps[2] = lp;
      return lp;
    },
    reset(): void {
      taps.fill(0);
    },
    getTaps(): ReadonlyArray<number> {
      return [taps[0], taps[1], taps[2]];
    },
  };
}

function computeRms(buf: Float32Array, length: number): number {
  if (length <= 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < length; i += 1) {
    const v = buf[i];
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / length);
}

/**
 * Calibrates pinkGain on band-limited signal & noise RMS with a strict peak headroom ceiling.
 * Pre-attenuates gain and emits clipLimited: true if target SNR would exceed peakCeiling.
 */
export function calibratePinkGain(
  raw: Float32Array,
  scratch: ProbeScratch,
  lease: { deviceId: string; sessionEpoch: number; active: boolean },
  sampleRate: number,
  bandLowHz: number,
  bandHighHz: number,
  targetSnrDb: number,
  blockIndex: number,
  pinkGen: PinkNoiseGenerator,
  peakCeiling = 0.95
): CalibrationSnapshot {
  const n = Math.min(raw.length, scratch.pinkWork.length, scratch.bandWork.length);
  if (!lease.active || !lease.deviceId || n <= 0 || !Number.isFinite(targetSnrDb)) {
    return {
      deviceId: lease.deviceId,
      sessionEpoch: lease.sessionEpoch,
      blockIndex,
      bandLowHz,
      bandHighHz,
      targetSnrDb,
      achievedSnrDb: 0,
      pinkGain: 0,
      signalRms: 0,
      pinkRms: 0,
      clipLimited: false,
      valid: false,
    };
  }

  const sigFilter = createBandLimitFilter(sampleRate, bandLowHz, bandHighHz);
  const noiseFilter = createBandLimitFilter(sampleRate, bandLowHz, bandHighHz);
  let rawPeak = 0;

  for (let i = 0; i < n; i += 1) {
    const s = Number.isFinite(raw[i]) ? raw[i] : 0;
    const absS = Math.abs(s);
    if (absS > rawPeak) rawPeak = absS;
    scratch.bandWork[i] = sigFilter.process(s);

    const p = pinkGen.nextSample();
    scratch.pinkWork[i] = noiseFilter.process(p);
  }

  const signalRms = computeRms(scratch.bandWork, n);
  const pinkRms = computeRms(scratch.pinkWork, n);

  if (!Number.isFinite(signalRms) || !Number.isFinite(pinkRms) || signalRms <= 1e-7 || pinkRms <= 1e-7) {
    sigFilter.reset();
    noiseFilter.reset();
    return {
      deviceId: lease.deviceId,
      sessionEpoch: lease.sessionEpoch,
      blockIndex,
      bandLowHz,
      bandHighHz,
      targetSnrDb,
      achievedSnrDb: 0,
      pinkGain: 0,
      signalRms: 0,
      pinkRms: 0,
      clipLimited: false,
      valid: false,
    };
  }

  // Desired noise RMS from target SNR: SNR(dB) = 20 * log10(signalRms / (pinkRms * pinkGain))
  const desiredNoiseRms = signalRms / Math.pow(10, targetSnrDb / 20);
  let pinkGain = desiredNoiseRms / pinkRms;
  let clipLimited = false;

  // Enforce peak headroom ceiling (default 0.95) across the calibration block
  const safeCeiling = Math.max(0.1, Math.min(0.99, peakCeiling));
  let maxPinkPeak = 0;
  for (let i = 0; i < n; i += 1) {
    const pAbs = Math.abs(scratch.pinkWork[i]);
    if (pAbs > maxPinkPeak) maxPinkPeak = pAbs;
  }
  const headroom = Math.max(0, safeCeiling - rawPeak);
  if (maxPinkPeak > 1e-7 && maxPinkPeak * pinkGain > headroom) {
    pinkGain = Math.max(0, headroom / maxPinkPeak);
    clipLimited = true;
  }

  const achievedNoiseRms = pinkRms * pinkGain;
  const achievedSnrDb =
    achievedNoiseRms > 1e-9 ? Number((20 * Math.log10(signalRms / achievedNoiseRms)).toFixed(2)) : 96;

  // Clear calibration scratch & filter taps so calibration state cannot bleed into hot path
  scratch.pinkWork.fill(0, 0, n);
  scratch.bandWork.fill(0, 0, n);
  sigFilter.reset();
  noiseFilter.reset();

  return {
    deviceId: lease.deviceId,
    sessionEpoch: lease.sessionEpoch,
    blockIndex,
    bandLowHz,
    bandHighHz,
    targetSnrDb: Number(targetSnrDb.toFixed(2)),
    achievedSnrDb,
    pinkGain: Number(pinkGain.toFixed(6)),
    signalRms: Number(signalRms.toFixed(6)),
    pinkRms: Number(pinkRms.toFixed(6)),
    clipLimited,
    valid: true,
  };
}

/**
 * Zero-allocation, fail-closed block mixer bound strictly to DeviceLease and CalibrationSnapshot.
 * Reuses scratch.out and returns a subarray view; rejects & zeroes on any binding/epoch mismatch.
 */
export function mixBlockWithLease(
  raw: Float32Array,
  scratch: ProbeScratch,
  lease: { deviceId: string; sessionEpoch: number; active: boolean },
  cal: CalibrationSnapshot,
  condition: ProbeMixCondition,
  windowPos: number,
  windowLen: number,
  rampSamples: number,
  pinkGen: { nextSample(): number }
): ProbeMixResult {
  const n = Math.min(raw.length, scratch.out.length);
  scratch.out.fill(0, 0, n);

  if (!lease.active || !lease.deviceId || !cal.valid) {
    return {
      samples: scratch.out.subarray(0, n),
      clipped: false,
      reason: 'UNBOUND_OR_UNCALIBRATED',
    };
  }
  if (cal.deviceId !== lease.deviceId || cal.sessionEpoch !== lease.sessionEpoch) {
    return {
      samples: scratch.out.subarray(0, n),
      clipped: false,
      reason: 'LEASE_EPOCH_MISMATCH',
    };
  }

  let clipped = false;
  const safeRamp = Math.max(1, rampSamples);
  const safeWindowLen = Math.max(1, windowLen);

  for (let i = 0; i < n; i += 1) {
    const pos = windowPos + i;
    const edgeDist = Math.min(pos, Math.max(0, safeWindowLen - 1 - pos));
    const ramp =
      edgeDist < safeRamp ? 0.5 * (1 - Math.cos((Math.PI * Math.max(0, edgeDist)) / safeRamp)) : 1;

    const s = Number.isFinite(raw[i]) ? raw[i] : 0;
    let y = s;

    if (condition === 'raw_silence') {
      // Gate probe energy smoothly to baseline floor
      y = s * (1 - ramp);
    } else if (condition === 'pink_mix') {
      const p = pinkGen.nextSample() * cal.pinkGain;
      y = s + p * ramp;
    }

    if (y > 1 || y < -1) {
      clipped = true;
      y = Math.max(-1, Math.min(1, y));
    }
    scratch.out[i] = y;
  }

  return {
    samples: scratch.out.subarray(0, n),
    clipped,
    reason: clipped ? 'SAFETY_CLAMP_ACTIVE' : undefined,
  };
}

/**
 * Zeros scratch buffers, pink noise taps (b[0..6]), band-limit filter taps, and ramp position,
 * emitting an explicit envelope_closed marker before releasing or switching a lease.
 */
export function resetProbeState(
  scratch: ProbeScratch,
  pinkGen: PinkNoiseGenerator,
  filter: BandLimitFilter | null,
  cursor: WindowCursor,
  lease: DeviceLease,
  reason: ProbeResetReason,
  seq: number
): { cursor: WindowCursor; marker: ProbeResetMarker } {
  scratch.out.fill(0);
  scratch.pinkWork.fill(0);
  scratch.bandWork.fill(0);
  pinkGen.reset();
  filter?.reset();

  return {
    cursor: {
      ...cursor,
      sampleIdx: 0,
    },
    marker: {
      marker: 'envelope_closed',
      reason,
      seq,
      leaseId: lease.leaseId,
      deviceId: lease.deviceId,
      sessionEpoch: lease.sessionEpoch,
      timestampIso: new Date().toISOString(),
    },
  };
}

/**
 * Quarantines incoming telemetry frames with missing leaseId, non-monotonic seq,
 * or deviceId/sessionEpoch mismatch against the currently bound lease.
 */
export function shouldQuarantineTelemetryFrame(
  lastSeq: number,
  activeLease: DeviceLease | null,
  frame: TelemetryFrameMeta | undefined
): { quarantined: boolean; reason?: string } {
  if (!frame) {
    return { quarantined: true, reason: 'MISSING_TELEMETRY_META' };
  }
  if (!frame.leaseId) {
    return { quarantined: true, reason: 'MISSING_LEASE_ID' };
  }
  if (!Number.isFinite(frame.seq) || frame.seq <= lastSeq) {
    return { quarantined: true, reason: 'NON_MONOTONIC_SEQ' };
  }
  if (
    activeLease &&
    activeLease.active &&
    frame.sessionEpoch < activeLease.sessionEpoch
  ) {
    return { quarantined: true, reason: 'LEASE_EPOCH_MISMATCH' };
  }
  if (
    activeLease &&
    activeLease.active &&
    frame.sessionEpoch === activeLease.sessionEpoch &&
    frame.deviceId !== activeLease.deviceId
  ) {
    return { quarantined: true, reason: 'LEASE_DEVICE_MISMATCH' };
  }
  return { quarantined: false };
}

/**
 * Monotonic, overshoot-free exponential convergence step clamped strictly inside [min, max].
 */
export function convergeValue(
  current: number,
  target: number,
  alpha: number,
  min: number,
  max: number
): number {
  const safeMin = Math.min(min, max);
  const safeMax = Math.max(min, max);
  const clampedCurrent = Number.isFinite(current)
    ? Math.max(safeMin, Math.min(safeMax, current))
    : null;
  if (!Number.isFinite(target)) {
    return clampedCurrent ?? safeMin;
  }
  const safeTarget = Math.max(safeMin, Math.min(safeMax, target));
  if (clampedCurrent === null) return safeTarget;
  const safeAlpha = Math.max(0.01, Math.min(1, Number.isFinite(alpha) ? alpha : 0.25));
  const next = clampedCurrent + (safeTarget - clampedCurrent) * safeAlpha;
  return Math.max(safeMin, Math.min(safeMax, next));
}

/**
 * Allows clean sequence/lease re-synchronization ONLY when a server restart provides a
 * genuinely new non-empty bootId distinct from the previous bootId.
 */
export function shouldResetSeqForNewBoot(
  prevBootId: string | null,
  nextBootId: string | undefined
): boolean {
  if (!nextBootId || !prevBootId) return false;
  return prevBootId !== nextBootId;
}
