/**
 * Audio-Visual Lane Synchronization Bridge (zero dependencies, zero per-frame allocations).
 *
 * Converts live Web Audio telemetry frames + backend Wave-Round Probe spatial state into
 * smoothed, perceptually balanced modulation signals shared across:
 *   - WebGL raymarch shaders (axiomShaders.ts)
 *   - 2D orbital lane overlay & Screen Filter Ant (GlslViewport.tsx)
 *   - Sub-Threshold Lattice II mesh (SubThresholdLatticeCanvas.tsx)
 *   - Persistent AudioControlBar / AudioTelemetryPanel DOM meters
 */

import {
  computeSpatialOrbitPositions,
  type WaveProbeListeningParams,
  type WaveProbeSnapshot,
} from '../../shared/waveProbeContract';
import type { AudioTelemetryFrame } from './audioTelemetryService';

export interface AudioVisualSyncPrefs {
  enabled: boolean;
  /** Overall visual reaction strength 0..100%. */
  intensityPct: number;
  /** Gently sway shader camera yaw/pitch & twist along the 360° HRTF orbit. */
  orbitCameraLock: boolean;
  /** Trigger harmonic radial shockwaves on transient bass/energy onsets. */
  onsetPulseEnabled: boolean;
  /** Render the minimalist 360° orbital lane & 7-band micro-arc on the viewport overlay. */
  laneOverlayEnabled: boolean;
}

export const DEFAULT_AV_SYNC_PREFS: AudioVisualSyncPrefs = {
  enabled: true,
  intensityPct: 82,
  orbitCameraLock: true,
  onsetPulseEnabled: true,
  laneOverlayEnabled: true,
};

export function hasSpatialOrbitState(listening: WaveProbeListeningParams | null | undefined): boolean {
  return Boolean(listening && Number.isFinite(listening.azimuthDeg) &&
    Number.isFinite(listening.elevationDeg) && Number.isFinite(listening.spread360Pct) &&
    Number.isFinite(listening.orbitRadiusM) && Number.isFinite(listening.transitionMorphPct));
}

export function sanitizeAvSyncPrefs(
  patch: Partial<AudioVisualSyncPrefs> | null | undefined,
  base: AudioVisualSyncPrefs = DEFAULT_AV_SYNC_PREFS
): AudioVisualSyncPrefs {
  const safePatch = patch && typeof patch === 'object' ? patch : {};
  const clampPct = (val: unknown, fallback: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.round(Math.max(0, Math.min(100, n)));
  };
  const pickBool = (val: unknown, fallback: boolean): boolean =>
    typeof val === 'boolean' ? val : fallback;

  return {
    enabled: pickBool(safePatch.enabled, base.enabled),
    intensityPct: clampPct(safePatch.intensityPct, base.intensityPct),
    orbitCameraLock: pickBool(safePatch.orbitCameraLock, base.orbitCameraLock),
    onsetPulseEnabled: pickBool(safePatch.onsetPulseEnabled, base.onsetPulseEnabled),
    laneOverlayEnabled: pickBool(safePatch.laneOverlayEnabled, base.laneOverlayEnabled),
  };
}

export interface AudioVisualDrive {
  /** True when live audio or an active backend probe wave-round is driving the lane. */
  active: boolean;
  /** True when a real Web Audio source (SYNTH/MIC/FILE) is feeding FFT frames. */
  hasAudioSource: boolean;
  /** True when probeMode === 'SLEEP' (gentler optical modulation ceilings). */
  sleepSafe: boolean;
  clipping: boolean;
  /** Overall smoothed RMS energy 0..1. */
  energy: number;
  /** Smoothed SUB + BASS (20-250 Hz) energy 0..1. */
  bass: number;
  /** Smoothed L-MID + MID (250-2000 Hz) energy 0..1. */
  mid: number;
  /** Smoothed U-MID + PRES + BRIL (2-16 kHz) energy 0..1. */
  high: number;
  /** Decaying transient impulse detector 0..1 for shockwaves and ring blooms. */
  onset: number;
  /** Monotonic visual beat phase in radians driven by probe beatHz. */
  beatPhaseRad: number;
  /** Normalized cosine beat pulse 0..1. */
  beatPulse: number;
  /** Effective HRTF orbit azimuth in radians (0..2*PI). */
  orbitAzimuthRad: number;
  /** Effective HRTF orbit elevation in radians. */
  orbitElevationRad: number;
  /** Normalized 360° spread 0..1 (0 in SPEAKER_ISOCRON mono-safe mode). */
  orbitSpreadNorm: number;
  /** Normalized round transition envelope 0..1. */
  transitionMorph: number;
  /** Antipodal left binaural pole projected onto XZ (-1..1). */
  leftX: number;
  leftZ: number;
  /** Antipodal right binaural pole projected onto XZ (-1..1). */
  rightX: number;
  rightZ: number;
  /** Elevated shimmer halo projected onto XZ (-1..1). */
  shimmerX: number;
  shimmerZ: number;
  /** Smoothed 7-band energy vector (SUB..BRIL) mutated in-place (zero alloc). */
  bands: number[];
  /** Effective multiplier 0..1 combining prefs.enabled, intensityPct, and sleep ceiling. */
  gain: number;
  /** Monotonic timestamp (ms) of last step. */
  timestampMs: number;
  /** Active 2-phase modality calibration stage: 0 = idle/synced, 1 = Phase 1 quiesce, 2 = Phase 2 lock */
  syncCalPhase?: 0 | 1 | 2;
  /** Normalized 2-phase calibration progress 0..1 */
  syncCalProgress?: number;
  /** Effective harmonic tension density 0..1 */
  tensionDensity?: number;
  /** Progressive focus buildup curve 0..1 */
  focusBuildup?: number;
}

export interface AudioVisualInternalState {
  avgBass: number;
  lastOnsetMs: number;
}

export function createEmptyAudioVisualDrive(): AudioVisualDrive {
  return {
    active: false,
    hasAudioSource: false,
    sleepSafe: false,
    clipping: false,
    energy: 0,
    bass: 0,
    mid: 0,
    high: 0,
    onset: 0,
    beatPhaseRad: 0,
    beatPulse: 0,
    orbitAzimuthRad: 0,
    orbitElevationRad: 0,
    orbitSpreadNorm: 0.68,
    transitionMorph: 1,
    leftX: -0.68,
    leftZ: 0,
    rightX: 0.68,
    rightZ: 0,
    shimmerX: 0,
    shimmerZ: -0.5,
    bands: [0, 0, 0, 0, 0, 0, 0],
    gain: 0,
    timestampMs: 0,
    syncCalPhase: 0,
    syncCalProgress: 1,
    tensionDensity: 0.18,
    focusBuildup: 0.45,
  };
}

export function createAudioVisualInternalState(): AudioVisualInternalState {
  return {
    avgBass: 0,
    lastOnsetMs: 0,
  };
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothFollow(current: number, target: number, dtSec: number, attackTau: number, releaseTau: number): number {
  const tau = target > current ? attackTau : releaseTau;
  const alpha = 1 - Math.exp(-Math.max(0.001, dtSec) / Math.max(0.008, tau));
  const next = current + (target - current) * alpha;
  return next < 0.0005 ? 0 : next > 1 ? 1 : next;
}

/**
 * Mutates `drive` and `internal` in-place to stay strictly zero-allocation inside 60 FPS RAF loops.
 */
export function stepAudioVisualDrive(
  drive: AudioVisualDrive,
  internal: AudioVisualInternalState,
  frame: AudioTelemetryFrame | null,
  probe: WaveProbeSnapshot | null,
  dtSec: number,
  nowMs: number,
  prefs: AudioVisualSyncPrefs
): AudioVisualDrive {
  const safeDt = Math.max(0.004, Math.min(0.12, Number.isFinite(dtSec) ? dtSec : 0.016));
  const sleepSafe = probe?.probeMode === 'SLEEP';
  const hasAudio = Boolean(frame && frame.active && frame.source !== 'OFF');
  const probeRunning = Boolean(probe && probe.running);
  const enabled = prefs.enabled;

  // Sleep mode softly caps optical gain to preserve low-glare overnight viewing
  const sleepCap = sleepSafe ? 0.58 : 1.0;
  const targetGain = enabled ? (clamp01(prefs.intensityPct / 100) * sleepCap) : 0;
  const isActive = enabled && (hasAudio || probeRunning);

  drive.active = isActive;
  drive.hasAudioSource = hasAudio;
  drive.sleepSafe = sleepSafe;
  drive.clipping = Boolean(hasAudio && frame?.clipping);
  drive.gain = smoothFollow(drive.gain, isActive ? targetGain : 0, safeDt, 0.14, 0.28);
  drive.timestampMs = nowMs;

  // Spatial orbit lock (works identically whether audio monitor is live or probe-only)
  const listening = probe?.target.listening;
  const azDeg = listening?.azimuthDeg ?? 0;
  const elDeg = listening?.elevationDeg ?? 0;
  const spreadPct = listening?.spread360Pct ?? 0;
  const radiusM = listening?.orbitRadiusM ?? 1.8;
  const morphNorm = clamp01((listening?.transitionMorphPct ?? 100) / 100);

  const orbit = computeSpatialOrbitPositions(azDeg, elDeg, spreadPct, radiusM);
  const invR = 1 / Math.max(0.8, radiusM);

  const cal = probe?.syncCalibration;
  const calPhase: 0 | 1 | 2 =
    cal && cal.enabled && cal.stage === 'PHASE1_QUIESCE'
      ? 1
      : cal && cal.enabled && cal.stage === 'PHASE2_LOCK'
        ? 2
        : 0;
  const calEnv = calPhase !== 0 && cal ? clamp01(cal.envelopeGain) : 1;
  const calDamp = calPhase !== 0 && cal ? clamp01(cal.cutoffDamp) : 1;
  drive.syncCalPhase = calPhase;
  drive.syncCalProgress = cal ? clamp01(cal.overallPct / 100) : 1;
  drive.tensionDensity = smoothFollow(
    drive.tensionDensity ?? 0.18,
    enabled ? clamp01(listening?.tensionDensityNorm ?? 0.18) : 0,
    safeDt,
    0.35,
    0.55
  );
  drive.focusBuildup = smoothFollow(
    drive.focusBuildup ?? 0.45,
    enabled ? clamp01(listening?.focusBuildupNorm ?? 0.45) : 0,
    safeDt,
    0.45,
    0.65
  );

  drive.orbitAzimuthRad = (azDeg * Math.PI) / 180;
  drive.orbitElevationRad = (elDeg * Math.PI) / 180;
  drive.orbitSpreadNorm = smoothFollow(drive.orbitSpreadNorm, clamp01(spreadPct / 100), safeDt, 0.36, 0.44);
  drive.transitionMorph = smoothFollow(drive.transitionMorph, enabled ? Math.min(morphNorm, calEnv) : 1, safeDt, 0.38, 0.46);

  // Smoothly track antipodal L/R poles so shaders & overlay glide without whipping
  const poleAlpha = Math.min(1, safeDt * 3.6);
  const shimmerAlpha = Math.min(1, safeDt * 2.8);
  drive.leftX = drive.leftX + (Math.max(-1, Math.min(1, orbit.left.x * invR)) - drive.leftX) * poleAlpha;
  drive.leftZ = drive.leftZ + (Math.max(-1, Math.min(1, orbit.left.z * invR)) - drive.leftZ) * poleAlpha;
  drive.rightX = drive.rightX + (Math.max(-1, Math.min(1, orbit.right.x * invR)) - drive.rightX) * poleAlpha;
  drive.rightZ = drive.rightZ + (Math.max(-1, Math.min(1, orbit.right.z * invR)) - drive.rightZ) * poleAlpha;
  drive.shimmerX = drive.shimmerX + (Math.max(-1, Math.min(1, orbit.shimmer.x * invR)) - drive.shimmerX) * shimmerAlpha;
  drive.shimmerZ = drive.shimmerZ + (Math.max(-1, Math.min(1, orbit.shimmer.z * invR)) - drive.shimmerZ) * shimmerAlpha;

  // Visual beat pulse phase derived from authoritative backend beatHz (visually comfortable band)
  const rawBeatHz = probe?.target.beatHz ?? 0;
  const visualBeatHz = sleepSafe
    ? Math.max(0.22, Math.min(1.3, rawBeatHz * 0.24))
    : Math.max(0.38, Math.min(3.0, rawBeatHz * 0.22));
  if (isActive) {
    drive.beatPhaseRad = (drive.beatPhaseRad + visualBeatHz * Math.PI * 2 * safeDt) % (Math.PI * 200);
  }
  const beatRaw = isActive ? (0.5 + 0.5 * Math.sin(drive.beatPhaseRad)) : 0;
  drive.beatPulse = smoothFollow(drive.beatPulse, beatRaw * drive.gain, safeDt, 0.18, 0.32);

  // Compute raw band energies
  let rawEnergy = 0;
  let rawBass = 0;
  let rawMid = 0;
  let rawHigh = 0;

  if (hasAudio && frame) {
    rawEnergy = clamp01((frame.rmsDb + 58) / 50);
    const b = frame.bands;
    for (let i = 0; i < 7; i += 1) {
      const val = clamp01(b[i]?.value ?? 0);
      const bandRatio = i / 6;
      // Progressive feathering: grounded lows, silky highs
      drive.bands[i] = smoothFollow(
        drive.bands[i] ?? 0,
        enabled ? val : 0,
        safeDt,
        0.12 + bandRatio * 0.11,
        0.34 + bandRatio * 0.18
      );
    }
    rawBass = clamp01((drive.bands[0] * 0.56 + drive.bands[1] * 0.62) * 1.15);
    rawMid = clamp01((drive.bands[2] * 0.54 + drive.bands[3] * 0.64) * 1.2);
    rawHigh = clamp01((drive.bands[4] * 0.5 + drive.bands[5] * 0.55 + drive.bands[6] * 0.55) * 1.25);
  } else if (isActive) {
    // Gentle probe-coupled breathing while monitor is off so visual lanes remain synchronized to round orbit
    const breath = 0.5 + 0.5 * Math.sin(drive.beatPhaseRad * 0.5);
    const w = probe?.weights;
    rawBass = clamp01(0.14 + (w?.delta ?? 0.2) * 0.22 + breath * 0.16);
    rawMid = clamp01(0.12 + ((w?.theta ?? 0.2) + (w?.alpha ?? 0.2)) * 0.18);
    rawHigh = clamp01(0.08 + ((w?.beta ?? 0.15) + (w?.gamma ?? 0.1)) * 0.26);
    rawEnergy = clamp01(rawBass * 0.45 + rawMid * 0.35 + rawHigh * 0.2);

    const synthBands = [
      (w?.delta ?? 0.2) * 0.55 + breath * 0.18,
      (w?.delta ?? 0.2) * 0.42 + (w?.theta ?? 0.2) * 0.35,
      (w?.theta ?? 0.2) * 0.55 + (w?.alpha ?? 0.2) * 0.25,
      (w?.alpha ?? 0.2) * 0.62 + (w?.beta ?? 0.15) * 0.18,
      (w?.beta ?? 0.15) * 0.58,
      (w?.gamma ?? 0.1) * 0.55,
      (w?.gamma ?? 0.1) * 0.42 + breath * 0.08,
    ];
    for (let i = 0; i < 7; i += 1) {
      drive.bands[i] = smoothFollow(drive.bands[i] ?? 0, clamp01(synthBands[i] * drive.gain), safeDt, 0.28, 0.46);
    }
  } else {
    for (let i = 0; i < 7; i += 1) {
      drive.bands[i] = smoothFollow(drive.bands[i] ?? 0, 0, safeDt, 0.24, 0.42);
    }
  }

  drive.energy = smoothFollow(drive.energy, isActive ? rawEnergy * drive.gain * calEnv : 0, safeDt, 0.16, 0.42);
  drive.bass = smoothFollow(drive.bass, isActive ? rawBass * drive.gain * (0.85 + 0.15 * calEnv) : 0, safeDt, 0.14, 0.36);
  drive.mid = smoothFollow(drive.mid, isActive ? rawMid * drive.gain * calEnv : 0, safeDt, 0.18, 0.44);
  drive.high = smoothFollow(drive.high, isActive ? rawHigh * drive.gain * calDamp : 0, safeDt, 0.21, 0.48);

  // Adaptive transient onset detector with softer swell & wider refractory cooldown
  internal.avgBass = smoothFollow(internal.avgBass, rawBass, safeDt, 0.48, 0.72);
  const deltaBass = rawBass - internal.avgBass;
  const cooldownMs = sleepSafe ? 900 : 340;
  const triggerOnset =
    isActive &&
    calPhase !== 1 && // Suppress jarring onset flashes during Phase 1 modality quiesce
    prefs.onsetPulseEnabled &&
    ((hasAudio && deltaBass > 0.16 && rawBass > 0.24) ||
      (!hasAudio && Math.sin(drive.beatPhaseRad) > 0.992)) &&
    nowMs - internal.lastOnsetMs > cooldownMs;

  if (triggerOnset) {
    internal.lastOnsetMs = nowMs;
    const strength = hasAudio ? clamp01(deltaBass * 2.6) * drive.gain : 0.34 * drive.gain;
    drive.onset = Math.max(drive.onset, strength);
  } else {
    drive.onset = smoothFollow(drive.onset, 0, safeDt, 0.11, sleepSafe ? 0.68 : 0.46);
  }

  return drive;
}
