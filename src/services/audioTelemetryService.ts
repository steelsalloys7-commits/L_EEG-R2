/**
 * Live Web Audio API telemetry engine (100% offline-capable audio graph, zero external APIs).
 *
 * Supports three real signal sources:
 * - SYNTH: backend-governed stereo binaural & isochronic EEG Wave-Round listening engine
 *          (L/R binaural pair + warm sub-octave bed + drifting harmonic fifth shimmer + beat LFO
 *          + warmth low-pass filter + equal-loudness compensation + peak limiter).
 *          Frequency, waveform, harmonic mix, beat modulation, filter cutoff, and binaural split
 *          are locked strictly to the Express backend async Wave-Round Probe target; user may
 *          only apply bounded micro-trim ([-8, +8] Hz) and monitor mute/gain.
 * - MIC:   navigator.mediaDevices.getUserMedia audio input stream (always auto-muted).
 * - FILE:  local audio file playback via HTMLAudioElement + MediaElementAudioSourceNode.
 */

import { sampleOrbitAzimuth, updateOrbitClock } from './orbitClock';
import {
  clampTargetToModeBounds,
  computeSpatialOrbitPositions,
  type ProbeContinuityState,
  type ProbeModeId,
  type SpatialPoint3D,
  type TwoPhaseSyncCalibration,
  type TwoPhaseSyncStage,
  type WaveProbeSynthTarget,
} from '../../shared/waveProbeContract';
import {
  createDeviceLease,
  createProbeScratch,
  createSeededPinkGenerator,
  createWindowCursor,
  resetProbeState,
  revokeDeviceLease,
  type DeviceLease,
  type ProbeResetMarker,
  type ProbeResetReason,
} from '../../shared/probeLeaseDsp';

export type AudioSourceMode = 'OFF' | 'SYNTH' | 'MIC' | 'FILE';

export interface AudioBandMetric {
  label: string;
  hzRange: string;
  minHz: number;
  maxHz: number;
  value: number; // normalized 0..1
  peakHold: number; // normalized 0..1
  db: number; // approximate band dBFS
}

export interface AudioTelemetryFrame {
  source: AudioSourceMode;
  active: boolean;
  sampleRate: number;
  fftSize: number;
  rmsDb: number;
  peakDb: number;
  dominantHz: number;
  centroidHz: number;
  zcrPct: number;
  clipping: boolean;
  timestampMs: number;
  bands: AudioBandMetric[];
  waveform: number[]; // downsampled time-domain samples -1..1
  spectrum: number[]; // downsampled normalized 0..1 bins for visual
}

export interface AudioTelemetrySnapshot {
  timestampIso: string;
  source: AudioSourceMode;
  sampleRate: number;
  fftSize: number;
  rmsDb: number;
  peakDb: number;
  dominantHz: number;
  centroidHz: number;
  zcrPct: number;
  bands: { label: string; hzRange: string; value: number; db: number }[];
}

export interface AudioSynthLockOptions {
  target: WaveProbeSynthTarget;
  trimOffsetHz: number; // strictly clamped to [-8, +8] Hz
  monitorEnabled: boolean;
  monitorGain: number; // 0..0.45
  probeMode?: ProbeModeId; // optional additive mode bound enforcement
  syncCalibration?: TwoPhaseSyncCalibration; // optional 2-phase modality transition envelope
}

export const DEFAULT_AUDIO_BANDS: ReadonlyArray<{
  label: string;
  hzRange: string;
  minHz: number;
  maxHz: number;
}> = [
  { label: 'SUB', hzRange: '20-60 Hz', minHz: 20, maxHz: 60 },
  { label: 'BASS', hzRange: '60-250 Hz', minHz: 60, maxHz: 250 },
  { label: 'L-MID', hzRange: '250-500 Hz', minHz: 250, maxHz: 500 },
  { label: 'MID', hzRange: '500-2 kHz', minHz: 500, maxHz: 2000 },
  { label: 'U-MID', hzRange: '2-4 kHz', minHz: 2000, maxHz: 4000 },
  { label: 'PRES', hzRange: '4-6 kHz', minHz: 4000, maxHz: 6000 },
  { label: 'BRIL', hzRange: '6-16 kHz', minHz: 6000, maxHz: 16000 },
];

export const EMPTY_TELEMETRY_FRAME: AudioTelemetryFrame = {
  source: 'OFF',
  active: false,
  sampleRate: 48000,
  fftSize: 2048,
  rmsDb: -96,
  peakDb: -96,
  dominantHz: 0,
  centroidHz: 0,
  zcrPct: 0,
  clipping: false,
  timestampMs: 0,
  bands: DEFAULT_AUDIO_BANDS.map((b) => ({
    ...b,
    value: 0,
    peakHold: 0,
    db: -96,
  })),
  waveform: new Array(128).fill(0),
  spectrum: new Array(64).fill(0),
};

function toDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-5) return -96;
  return Math.max(-96, Math.min(0, 20 * Math.log10(linear)));
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export function isWebAudioSupported(): boolean {
  return getAudioContextConstructor() !== null;
}

export function isMicCaptureSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

export interface AudioEngineDiagnostics {
  contextState: AudioContextState | 'uninitialized';
  sampleRate: number;
  fftSize: number;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  mode: AudioSourceMode;
  boundClamped?: boolean;
  convergenceErrorHz?: number;
  continuityState?: ProbeContinuityState;
  syncStage?: TwoPhaseSyncStage;
  syncPct?: number;
  dcBlockerActive?: boolean;
  focusBuildupNorm?: number;
}

export interface AudioTelemetryEngine {
  startSynth: (opts: AudioSynthLockOptions) => Promise<void>;
  applyProbeTarget: (opts: AudioSynthLockOptions) => void;
  startMic: () => Promise<void>;
  startFile: (
    file: File,
    monitorEnabled: boolean,
    monitorGain: number
  ) => Promise<{ name: string; durationSec: number }>;
  toggleFilePlayback: () => Promise<boolean>;
  setMonitor: (enabled: boolean, gain: number) => void;
  ensureRunning: () => Promise<void>;
  stop: () => void;
  dispose: () => void;
  sample: () => AudioTelemetryFrame;
  getSource: () => AudioSourceMode;
  getDiagnostics: () => AudioEngineDiagnostics;
  getFileState: () => { name: string | null; playing: boolean; currentTime: number; duration: number };
  // Optional additive lease/teardown hooks (preserve backward compatibility)
  bindLease?: (lease: DeviceLease) => void;
  revokeLease?: (reason?: ProbeResetReason) => ProbeResetMarker;
  getLastResetMarker?: () => ProbeResetMarker | null;
}

export function createAudioTelemetryEngine(fftSize = 2048): AudioTelemetryEngine {
  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let monitorGainNode: GainNode | null = null;
  let sourceNode: AudioNode | null = null;

  // Backend-governed stereo binaural & isochronic wave-round listening graph
  let oscLeft: OscillatorNode | null = null;
  let oscRight: OscillatorNode | null = null;
  let oscSub: OscillatorNode | null = null;
  let oscHarmonic: OscillatorNode | null = null;
  let oscFocus: OscillatorNode | null = null;
  let oscBeat: OscillatorNode | null = null;
  let oscPan: OscillatorNode | null = null;

  let leftGain: GainNode | null = null;
  let rightGain: GainNode | null = null;
  let leftPanner: PannerNode | StereoPannerNode | null = null;
  let rightPanner: PannerNode | StereoPannerNode | null = null;
  let subGain: GainNode | null = null;
  let subPanner: PannerNode | null = null;
  let harmonicGain: GainNode | null = null;
  let focusGain: GainNode | null = null;
  let shimmerPanner: PannerNode | StereoPannerNode | null = null;
  let panDepthGain: GainNode | null = null;
  let pulseGain: GainNode | null = null;
  let beatDepthGain: GainNode | null = null;
  let warmthFilter: BiquadFilterNode | null = null;
  let perceptualGain: GainNode | null = null;
  let transitionGain: GainNode | null = null;
  let syncCalGain: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;

  // Shared master output anti-clip + DC-blocker chain (protects SYNTH and FILE from pops & crackles)
  let dcBlocker: BiquadFilterNode | null = null;
  let safetyPadGain: GainNode | null = null;
  let masterLimiter: DynamicsCompressorNode | null = null;
  let softClipper: WaveShaperNode | null = null;
  let preFilterPad: GainNode | null = null;
  let synthFadeGain: GainNode | null = null;

  // Mic resources
  let micStream: MediaStream | null = null;

  // File resources
  let audioEl: HTMLAudioElement | null = null;
  let fileObjectUrl: string | null = null;
  let fileName: string | null = null;
  let mediaElSource: MediaElementAudioSourceNode | null = null;

  let mode: AudioSourceMode = 'OFF';
  let timeBuf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(fftSize * 4));
  let freqByteBuf: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer((fftSize / 2) * 1));
  // Pre-allocated hot-path arrays to avoid per-frame allocations in sample()
  const waveformBuf: number[] = new Array(128).fill(0);
  const spectrumBuf: number[] = new Array(64).fill(0);
  const peakHolds = DEFAULT_AUDIO_BANDS.map(() => 0);

  // Lease-scoped DSP scratch, pink noise taps, and explicit reset marker
  let activeLease: DeviceLease = createDeviceLease('web-audio-local-0', 'web-audio-local', 0, 0);
  const dspScratch = createProbeScratch(fftSize);
  const dspPinkGen = createSeededPinkGenerator(0x51a7beef);
  let dspCursor = createWindowCursor(fftSize, fftSize * 4, Math.max(16, Math.floor(fftSize / 4)), 'unmixed');
  let resetSeq = 0;
  let lastResetMarker: ProbeResetMarker | null = null;
  let waveformSwapTimer: number | null = null;
  let lastBoundClamped = false;
  let lastConvergenceErrorHz = 0;
  let lastContinuityState: ProbeContinuityState = 'HOLDING';
  let lastSyncStage: TwoPhaseSyncStage = 'IDLE';
  let lastSyncPct = 100;
  let lastFocusBuildupNorm = 0;
  // Epsilon-gated parameter cache prevents zipper noise from redundant 60 FPS setTargetAtTime calls
  let scheduledParams = new WeakMap<AudioParam, number>();

  const clearWaveformSwapTimer = () => {
    if (waveformSwapTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(waveformSwapTimer);
      waveformSwapTimer = null;
    }
  };

  const emitReset = (reason: ProbeResetReason): ProbeResetMarker => {
    clearWaveformSwapTimer();
    resetSeq += 1;
    const { cursor, marker } = resetProbeState(
      dspScratch,
      dspPinkGen,
      null,
      dspCursor,
      activeLease,
      reason,
      resetSeq
    );
    dspCursor = cursor;
    lastResetMarker = marker;
    lastBoundClamped = false;
    lastConvergenceErrorHz = 0;
    lastContinuityState = reason === 'lease_revoked' ? 'REVOKED' : 'HOLDING';
    waveformBuf.fill(0);
    spectrumBuf.fill(0);
    return marker;
  };

  const createSoftClipCurve = (samples = 2048): Float32Array<ArrayBuffer> => {
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const knee = 0.65;
    const ceiling = 0.94;
    const span = ceiling - knee;
    for (let i = 0; i < samples; i += 1) {
      const x = (i * 2) / (samples - 1) - 1;
      const abs = Math.abs(x);
      if (abs <= knee) {
        curve[i] = x;
      } else {
        const excess = (abs - knee) / Math.max(1e-5, span);
        curve[i] = Math.sign(x) * (knee + span * Math.tanh(excess));
      }
    }
    return curve;
  };

  const ensureContext = async (): Promise<{ ctx: AudioContext; analyser: AnalyserNode; monitor: GainNode }> => {
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }
    if (!ctx || ctx.state === 'closed') {
      // Request a larger hardware playback frame buffer to prevent crackles & underruns
      try {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx();
      }
      analyser = ctx.createAnalyser();
      analyser.fftSize = fftSize;
      analyser.smoothingTimeConstant = 0.78;
      analyser.minDecibels = -96;
      analyser.maxDecibels = -6;

      // 18 Hz high-pass DC blocker removes sub-audible offsets & filter-sweep thumps
      dcBlocker = ctx.createBiquadFilter();
      dcBlocker.type = 'highpass';
      dcBlocker.frequency.value = 18;
      dcBlocker.Q.value = 0.707;

      // Shared headroom pad + soft limiter + soft-clip WaveShaper ahead of destination
      safetyPadGain = ctx.createGain();
      safetyPadGain.gain.value = 0.82; // ~-1.7 dB headroom buffer

      masterLimiter = ctx.createDynamicsCompressor();
      masterLimiter.threshold.value = -14;
      masterLimiter.knee.value = 24;
      masterLimiter.ratio.value = 10;
      masterLimiter.attack.value = 0.003;
      masterLimiter.release.value = 0.22;

      softClipper = ctx.createWaveShaper();
      softClipper.curve = createSoftClipCurve(2048);
      softClipper.oversample = '2x';

      monitorGainNode = ctx.createGain();
      monitorGainNode.gain.value = 0;

      // Route analyser through DC blocker, safety limiter & soft-clip guard before speaker output
      analyser.connect(dcBlocker);
      dcBlocker.connect(safetyPadGain);
      safetyPadGain.connect(masterLimiter);
      masterLimiter.connect(softClipper);
      softClipper.connect(monitorGainNode);
      monitorGainNode.connect(ctx.destination);

      timeBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      freqByteBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

      // Auto-recover if mobile OS or browser energy saver suspends/interrupts the audio thread
      ctx.onstatechange = () => {
        if (ctx && mode !== 'OFF' && ctx.state !== 'running' && ctx.state !== 'closed') {
          ctx.resume().catch(() => {
            // Browser requires user gesture if auto-resume is blocked; retried on focus/visibility
          });
        }
      };
    }
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      try {
        await ctx.resume();
      } catch {
        // Ignore transient resume errors when resuming from background lock
      }
    }
    return { ctx, analyser: analyser!, monitor: monitorGainNode! };
  };

  const ensureRunning = async () => {
    if (!ctx || mode === 'OFF' || ctx.state === 'closed') return;
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        // Safe no-op if OS audio session is temporarily locked
      }
    }
  };

  const fadeOutSynthDetached = (reason: ProbeResetReason = 'device_switch'): boolean => {
    if (mode !== 'SYNTH' || !ctx || !synthFadeGain) return false;
    const oldOscs = [oscLeft, oscRight, oscSub, oscHarmonic, oscFocus, oscBeat, oscPan];
    const oldNodes = [
      leftGain,
      rightGain,
      leftPanner,
      rightPanner,
      subGain,
      subPanner,
      harmonicGain,
      focusGain,
      shimmerPanner,
      panDepthGain,
      pulseGain,
      beatDepthGain,
      preFilterPad,
      warmthFilter,
      perceptualGain,
      transitionGain,
      syncCalGain,
      limiter,
      synthFadeGain,
    ];
    try {
      synthFadeGain.gain.cancelScheduledValues(ctx.currentTime);
      synthFadeGain.gain.setTargetAtTime(0, ctx.currentTime, 0.015);
    } catch {
      // Ignore fade scheduling edge case
    }
    oscLeft = null;
    oscRight = null;
    oscSub = null;
    oscHarmonic = null;
    oscFocus = null;
    oscBeat = null;
    oscPan = null;
    leftGain = null;
    rightGain = null;
    leftPanner = null;
    rightPanner = null;
    subGain = null;
    subPanner = null;
    harmonicGain = null;
    focusGain = null;
    shimmerPanner = null;
    panDepthGain = null;
    pulseGain = null;
    beatDepthGain = null;
    preFilterPad = null;
    warmthFilter = null;
    perceptualGain = null;
    transitionGain = null;
    syncCalGain = null;
    limiter = null;
    synthFadeGain = null;
    sourceNode = null;
    mode = 'OFF';
    scheduledParams = new WeakMap<AudioParam, number>();
    for (let i = 0; i < peakHolds.length; i += 1) peakHolds[i] = 0;
    emitReset(reason);

    window.setTimeout(() => {
      for (const osc of oldOscs) {
        try {
          osc?.stop();
        } catch {
          // Ignore already stopped oscillator
        }
        osc?.disconnect();
      }
      for (const n of oldNodes) {
        try {
          n?.disconnect();
        } catch {
          // Ignore disconnect edge case
        }
      }
    }, 80);
    return true;
  };

  let orbitInputs: {
    elevationDeg: number;
    spreadPct: number;
    radiusM: number;
    stereoWidth: number;
    fallbackAzimuthDeg: number;
  } | null = null;
  let orbitTimer: number | null = null;

  const applyOrbitNow = () => {
    if (!ctx || !orbitInputs || !leftPanner || !rightPanner || !shimmerPanner) return;
    const i = orbitInputs;
    const az = sampleOrbitAzimuth(performance.now(), i.fallbackAzimuthDeg);
    const orbit = computeSpatialOrbitPositions(az, i.elevationDeg, i.spreadPct, i.radiusM);
    const now = ctx.currentTime;
    const tc = 0.06;
    applyPannerPoint(leftPanner, orbit.left, -i.stereoWidth, now, tc);
    applyPannerPoint(rightPanner, orbit.right, i.stereoWidth, now, tc);
    if (subPanner) applyPannerPoint(subPanner, orbit.sub, 0, now, tc * 1.5);
    applyPannerPoint(shimmerPanner, orbit.shimmer, 0, now, tc * 1.2);
  };

  const startOrbitTimer = () => {
    if (orbitTimer !== null) return;
    orbitTimer = window.setInterval(() => {
      if (!ctx || !leftPanner || ctx.state === 'closed') {
        if (orbitTimer !== null) window.clearInterval(orbitTimer);
        orbitTimer = null;
        return;
      }
      applyOrbitNow();
    }, 50);
  };

  const teardownSource = (keepFileElement = false) => {
    for (const osc of [oscLeft, oscRight, oscSub, oscHarmonic, oscFocus, oscBeat, oscPan]) {
      try {
        osc?.stop();
      } catch {
        // Ignore already stopped oscillator
      }
      osc?.disconnect();
    }
    for (const node of [
      leftGain,
      rightGain,
      leftPanner,
      rightPanner,
      subGain,
      subPanner,
      harmonicGain,
      focusGain,
      shimmerPanner,
      panDepthGain,
      pulseGain,
      beatDepthGain,
      preFilterPad,
      warmthFilter,
      perceptualGain,
      transitionGain,
      syncCalGain,
      limiter,
      synthFadeGain,
    ]) {
      try {
        node?.disconnect();
      } catch {
        // Ignore disconnect edge cases
      }
    }
    oscLeft = null;
    oscRight = null;
    oscSub = null;
    oscHarmonic = null;
    oscFocus = null;
    oscBeat = null;
    oscPan = null;
    leftGain = null;
    rightGain = null;
    leftPanner = null;
    rightPanner = null;
    subGain = null;
    subPanner = null;
    harmonicGain = null;
    focusGain = null;
    shimmerPanner = null;
    panDepthGain = null;
    pulseGain = null;
    beatDepthGain = null;
    preFilterPad = null;
    warmthFilter = null;
    perceptualGain = null;
    transitionGain = null;
    syncCalGain = null;
    limiter = null;
    synthFadeGain = null;
    scheduledParams = new WeakMap<AudioParam, number>();

    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // Ignore disconnect edge cases
      }
      sourceNode = null;
    }

    if (micStream) {
      micStream.getTracks().forEach((track) => track.stop());
      micStream = null;
    }

    if (!keepFileElement && audioEl) {
      audioEl.pause();
      audioEl.removeAttribute('src');
      audioEl.load();
      if (mediaElSource) {
        try {
          mediaElSource.disconnect();
        } catch {
          // Ignore disconnect edge cases
        }
        mediaElSource = null;
      }
      audioEl = null;
      if (fileObjectUrl) {
        URL.revokeObjectURL(fileObjectUrl);
        fileObjectUrl = null;
      }
      fileName = null;
    }

    for (let i = 0; i < peakHolds.length; i += 1) {
      peakHolds[i] = 0;
    }
    emitReset(keepFileElement ? 'device_switch' : 'stop');
    mode = 'OFF';
  };

  const setMonitor = (enabled: boolean, gain: number) => {
    if (!monitorGainNode || !ctx) return;
    const clamped = enabled ? Math.max(0, Math.min(0.45, gain)) : 0;
    // Smoother 50ms ramp prevents zipper noise and crackles during volume changes
    monitorGainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.05);
  };

  const computeListeningGraphParams = (
    target: WaveProbeSynthTarget,
    trimOffsetHz: number,
    probeMode: ProbeModeId = 'DELIBERATE'
  ) => {
    // Enforce exact shared mode bounds (carrier, binaural L/R split, cutoff, Q, waveform)
    const bounded = clampTargetToModeBounds(target, probeMode, trimOffsetHz);
    const l = target.listening;

    const carrierHz = bounded.carrierHz;
    const beatHz = bounded.beatHz;
    const leftHz = bounded.leftHz;
    const rightHz = bounded.rightHz;
    const subHz = Math.max(40, Math.min(600, carrierHz / 2));
    const shimmerHz = Math.min(12000, carrierHz * 1.5 + beatHz * 0.25);

    const width = Math.max(0, Math.min(1, Number.isFinite(l.stereoWidth) ? l.stereoWidth : 0.72));
    const panRateHz = Math.max(0.02, Math.min(1.5, Number.isFinite(l.panRateHz) ? l.panRateHz : 0.08));
    const panDepth = Math.max(0, Math.min(0.9, width * 0.8));

    // Conservative gain staging keeps summed oscillators + pulse LFO well below unity
    const subLevel = Math.max(0, Math.min(0.22, (Number.isFinite(l.subAnchorGain) ? l.subAnchorGain : 0.14) * 0.42));
    const shimmerLevel = Math.max(
      0,
      Math.min(0.18, (Number.isFinite(l.shimmerMix) ? l.shimmerMix : 0.1) * (Number.isFinite(target.harmonicMix) ? target.harmonicMix : 0.25) * 0.48)
    );
    const modDepth = Math.max(0.02, Math.min(0.24, (Number.isFinite(l.isochronicPulseDepth) ? l.isochronicPulseDepth : 0.12) * 0.55));
    const pulseBase = Math.max(0.35, 0.84 - modDepth);

    const cutoffHz = bounded.filterCutoffHz;
    const filterQ = bounded.filterQ;
    const perceptualLinear = Math.pow(10, bounded.perceptualTrimDb / 20);

    // 360° HRTF orbit coordinates & smooth transition envelope
    const azimuthDeg = Number.isFinite(l.azimuthDeg) ? l.azimuthDeg! : 0;
    const elevationDeg = Number.isFinite(l.elevationDeg) ? l.elevationDeg! : 0;
    const spread360Pct = Number.isFinite(l.spread360Pct) ? l.spread360Pct! : width * 100;
    const orbitRadiusM = Number.isFinite(l.orbitRadiusM) ? l.orbitRadiusM! : 1.8;
    const transitionMorphPct = Number.isFinite(l.transitionMorphPct) ? l.transitionMorphPct! : 100;
    const orbit = computeSpatialOrbitPositions(azimuthDeg, elevationDeg, spread360Pct, orbitRadiusM);
    const transitionLinear = Math.max(0.76, Math.min(1, 0.84 + 0.16 * (transitionMorphPct / 100)));

    // Gentle warm detuned focus voice driven by tension density & progressive focus buildup
    const tensionNorm = Math.max(0, Math.min(1, Number.isFinite(l.tensionDensityNorm) ? l.tensionDensityNorm! : 0.18));
    const buildupNorm = Math.max(0, Math.min(1, Number.isFinite(l.focusBuildupNorm) ? l.focusBuildupNorm! : 0.45));
    const focusHz = Math.min(
      probeMode === 'SLEEP' ? 240 : 720,
      carrierHz * (1.0015 + tensionNorm * 0.0045) + beatHz * 0.25
    );
    const focusLevel = Math.max(
      0,
      Math.min(probeMode === 'SLEEP' ? 0.032 : 0.092, tensionNorm * (0.025 + buildupNorm * 0.07))
    );

    lastBoundClamped = bounded.wasClamped;
    lastConvergenceErrorHz = bounded.convergenceErrorHz;
    lastContinuityState = bounded.wasClamped ? 'CONVERGING' : 'LOCKED';
    lastFocusBuildupNorm = buildupNorm;

    return {
      leftHz,
      rightHz,
      subHz,
      shimmerHz,
      focusHz,
      focusLevel,
      beatHz,
      width,
      panRateHz,
      panDepth,
      subLevel,
      shimmerLevel,
      modDepth,
      pulseBase,
      cutoffHz,
      filterQ,
      perceptualLinear,
      transitionLinear,
      orbit,
      waveform: bounded.waveform,
    };
  };

  const createHrtfPanner = (audioCtx: AudioContext): PannerNode | null => {
    if (typeof audioCtx.createPanner !== 'function') return null;
    try {
      const p = audioCtx.createPanner();
      p.panningModel = 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = 1;
      p.maxDistance = 10;
      p.rolloffFactor = 0.65;
      p.coneInnerAngle = 360;
      p.coneOuterAngle = 360;
      p.coneOuterGain = 1;
      return p;
    } catch {
      return null;
    }
  };

  const setSmoothParam = (
    param: AudioParam,
    value: number,
    now: number,
    tc: number,
    epsilon = 0.0025
  ) => {
    if (!Number.isFinite(value)) return;
    const prev = scheduledParams.get(param);
    if (prev !== undefined && Math.abs(value - prev) <= epsilon) {
      return;
    }
    scheduledParams.set(param, value);
    param.setTargetAtTime(value, now, tc);
  };

  const applyPannerPoint = (
    panner: PannerNode | StereoPannerNode | null,
    point: SpatialPoint3D,
    stereoFallback: number,
    now: number,
    tc: number
  ) => {
    if (!panner) return;
    if ('positionX' in panner && panner.positionX) {
      setSmoothParam(panner.positionX, point.x, now, tc, 0.002);
      setSmoothParam(panner.positionY, point.y, now, tc, 0.002);
      setSmoothParam(panner.positionZ, point.z, now, tc, 0.002);
    } else if ('setPosition' in panner && typeof panner.setPosition === 'function') {
      panner.setPosition(point.x, point.y, point.z);
    } else if ('pan' in panner && Number.isFinite(stereoFallback)) {
      setSmoothParam(panner.pan, Math.max(-1, Math.min(1, stereoFallback)), now, tc, 0.008);
    }
  };

  const startSynth = async (opts: AudioSynthLockOptions) => {
    if (!fadeOutSynthDetached('device_switch')) {
      teardownSource();
    }
    const { ctx: audioCtx, analyser: node } = await ensureContext();
    const p = computeListeningGraphParams(opts.target, opts.trimOffsetHz, opts.probeMode ?? 'DELIBERATE');

    // Configure listener orientation safely for consistent 360° HRTF head-center framing
    if (audioCtx.listener && 'forwardX' in audioCtx.listener && audioCtx.listener.forwardX) {
      try {
        audioCtx.listener.forwardX.value = 0;
        audioCtx.listener.forwardY.value = 0;
        audioCtx.listener.forwardZ.value = -1;
        audioCtx.listener.upX.value = 0;
        audioCtx.listener.upY.value = 1;
        audioCtx.listener.upZ.value = 0;
      } catch {
        // Ignore read-only listener properties in legacy implementations
      }
    }

    // Stereo binaural carrier pair with 360° HRTF antipodal orbiting (StereoPanner fallback)
    const leftOsc = audioCtx.createOscillator();
    leftOsc.type = p.waveform;
    leftOsc.frequency.value = p.leftHz;
    const lGain = audioCtx.createGain();
    lGain.gain.value = 0.25;
    const lPan: PannerNode | StereoPannerNode = createHrtfPanner(audioCtx) ?? audioCtx.createStereoPanner();
    applyPannerPoint(lPan, p.orbit.left, -p.width, audioCtx.currentTime, 0.01);

    const rightOsc = audioCtx.createOscillator();
    rightOsc.type = p.waveform;
    rightOsc.frequency.value = p.rightHz;
    const rGain = audioCtx.createGain();
    rGain.gain.value = 0.25;
    const rPan: PannerNode | StereoPannerNode = createHrtfPanner(audioCtx) ?? audioCtx.createStereoPanner();
    applyPannerPoint(rPan, p.orbit.right, p.width, audioCtx.currentTime, 0.01);

    // Warm sub-octave sine grounding bed with gentle counterweight orbit
    const subOsc = audioCtx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = p.subHz;
    const sGain = audioCtx.createGain();
    sGain.gain.value = p.subLevel;
    const sPan = createHrtfPanner(audioCtx);
    if (sPan) applyPannerPoint(sPan, p.orbit.sub, 0, audioCtx.currentTime, 0.01);

    // Elevated 360° harmonic fifth shimmer halo oscillator
    const harmOsc = audioCtx.createOscillator();
    harmOsc.type = 'sine';
    harmOsc.frequency.value = p.shimmerHz;
    const hGain = audioCtx.createGain();
    hGain.gain.value = p.shimmerLevel;
    const shPan: PannerNode | StereoPannerNode = createHrtfPanner(audioCtx) ?? audioCtx.createStereoPanner();
    applyPannerPoint(shPan, p.orbit.shimmer, 0, audioCtx.currentTime, 0.01);

    // Subtle detuned focus voice driven by tension density & progressive focus buildup
    const focusOsc = audioCtx.createOscillator();
    focusOsc.type = 'sine';
    focusOsc.frequency.value = p.focusHz;
    const fGain = audioCtx.createGain();
    fGain.gain.value = p.focusLevel;

    // Slow stereo drift LFO (drives fallback StereoPanner & keeps gentle shimmer motion)
    const panLfo = audioCtx.createOscillator();
    panLfo.type = 'sine';
    panLfo.frequency.value = p.panRateHz;
    const pDepth = audioCtx.createGain();
    pDepth.gain.value = p.panDepth;

    // Isochronic pulse modulation bus driven at backend wave-round beatHz
    const pGain = audioCtx.createGain();
    pGain.gain.value = p.pulseBase;
    const beatLfo = audioCtx.createOscillator();
    beatLfo.type = 'sine';
    beatLfo.frequency.value = p.beatHz;
    const lfoDepth = audioCtx.createGain();
    lfoDepth.gain.value = p.modDepth;

    // Pre-filter headroom pad prevents resonant filter boost from clipping
    const filterPad = audioCtx.createGain();
    filterPad.gain.value = 0.65;

    // Warmth low-pass filter, equal-loudness trim, smooth transition morph, and peak limiter
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.cutoffHz;
    filter.Q.value = p.filterQ;

    const eqGain = audioCtx.createGain();
    eqGain.gain.value = p.perceptualLinear;

    const morphGain = audioCtx.createGain();
    morphGain.gain.value = p.transitionLinear;

    const calGain = audioCtx.createGain();
    calGain.gain.value =
      opts.syncCalibration && opts.syncCalibration.enabled
        ? Math.max(0.5, Math.min(1, opts.syncCalibration.envelopeGain))
        : 1;

    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;

    // Click-free fade-in envelope on synth start
    const fadeGain = audioCtx.createGain();
    fadeGain.gain.value = 0;

    // Connect 360° binaural listening graph
    leftOsc.connect(lGain);
    lGain.connect(lPan);
    lPan.connect(pGain);

    rightOsc.connect(rGain);
    rGain.connect(rPan);
    rPan.connect(pGain);

    subOsc.connect(sGain);
    if (sPan) {
      sGain.connect(sPan);
      sPan.connect(pGain);
    } else {
      sGain.connect(pGain);
    }

    harmOsc.connect(hGain);
    hGain.connect(shPan);
    focusOsc.connect(fGain);
    fGain.connect(shPan);
    shPan.connect(pGain);

    if ('pan' in shPan) {
      panLfo.connect(pDepth);
      pDepth.connect(shPan.pan);
    }

    beatLfo.connect(lfoDepth);
    lfoDepth.connect(pGain.gain);

    pGain.connect(filterPad);
    filterPad.connect(filter);
    filter.connect(eqGain);
    eqGain.connect(morphGain);
    morphGain.connect(calGain);
    calGain.connect(comp);
    comp.connect(fadeGain);
    fadeGain.connect(node);

    leftOsc.start();
    rightOsc.start();
    subOsc.start();
    harmOsc.start();
    focusOsc.start();
    beatLfo.start();
    panLfo.start();

    fadeGain.gain.setTargetAtTime(1, audioCtx.currentTime, 0.055);

    oscLeft = leftOsc;
    oscRight = rightOsc;
    oscSub = subOsc;
    oscHarmonic = harmOsc;
    oscFocus = focusOsc;
    oscBeat = beatLfo;
    oscPan = panLfo;
    leftGain = lGain;
    rightGain = rGain;
    leftPanner = lPan;
    rightPanner = rPan;
    subGain = sGain;
    subPanner = sPan;
    harmonicGain = hGain;
    focusGain = fGain;
    shimmerPanner = shPan;
    panDepthGain = pDepth;
    pulseGain = pGain;
    beatDepthGain = lfoDepth;
    preFilterPad = filterPad;
    warmthFilter = filter;
    perceptualGain = eqGain;
    transitionGain = morphGain;
    syncCalGain = calGain;
    limiter = comp;
    synthFadeGain = fadeGain;
    sourceNode = fadeGain;
    mode = 'SYNTH';

    setMonitor(opts.monitorEnabled, opts.monitorGain);
  };

  const applyProbeTarget = (opts: AudioSynthLockOptions) => {
    if (
      mode !== 'SYNTH' ||
      !ctx ||
      !oscLeft ||
      !oscRight ||
      !oscSub ||
      !oscHarmonic ||
      !oscBeat ||
      !oscPan ||
      !leftPanner ||
      !rightPanner ||
      !subGain ||
      !harmonicGain ||
      !panDepthGain ||
      !pulseGain ||
      !beatDepthGain ||
      !warmthFilter ||
      !perceptualGain
    ) {
      return;
    }
    const now = ctx.currentTime;
    const syncCal = opts.syncCalibration;
    const calActive = Boolean(
      syncCal &&
      syncCal.enabled &&
      (syncCal.stage === 'PHASE1_QUIESCE' || syncCal.stage === 'PHASE2_LOCK')
    );
    const inPhase1 = Boolean(calActive && syncCal?.stage === 'PHASE1_QUIESCE');
    const inPhase2 = Boolean(calActive && syncCal?.stage === 'PHASE2_LOCK');

    lastSyncStage = syncCal ? syncCal.stage : 'IDLE';
    lastSyncPct = syncCal ? syncCal.overallPct : 100;

    const rawGlide = Number.isFinite(opts.target.synthGlideSec) ? opts.target.synthGlideSec : 0.32;
    const p2TauSec = inPhase2 && syncCal ? Math.max(0.24, (syncCal.phase2DurationMs / 1000) * 0.42) : rawGlide * 1.15;
    const freqTc = Math.max(0.26, Math.min(1.55, inPhase1 ? Math.max(0.38, rawGlide * 1.35) : p2TauSec));
    const shimmerTc = Math.max(0.45, Math.min(1.95, freqTc * 1.55));
    const p = computeListeningGraphParams(opts.target, opts.trimOffsetHz, opts.probeMode ?? 'DELIBERATE');

    const calGainTarget = calActive && syncCal
      ? Math.max(0.55, Math.min(1, syncCal.envelopeGain))
      : 1;
    const calCutoffDamp = calActive && syncCal
      ? Math.max(0.58, Math.min(1, syncCal.cutoffDamp))
      : 1;
    const dampedCutoffHz = Math.max(180, p.cutoffHz * calCutoffDamp);

    // Asymmetric filter glide: extra gentle rise into bright highs, smooth fall back to warm lows
    const filterTc = dampedCutoffHz > warmthFilter.frequency.value
      ? Math.max(0.48, Math.min(2.1, freqTc * 1.6))
      : Math.max(0.36, Math.min(1.85, inPhase1 ? 0.28 : freqTc * 1.35));

    const safeTarget = (param: AudioParam, value: number, timeConstant = freqTc, epsilon = 0.0025) => {
      setSmoothParam(param, value, now, timeConstant, epsilon);
    };

    // Dedicated 2-phase modality calibration gain envelope (decoupled from round morph)
    if (syncCalGain) {
      const calGainTc = inPhase1 ? 0.1 : inPhase2 ? 0.18 : 0.24;
      safeTarget(syncCalGain.gain, calGainTarget, calGainTc, 0.002);
    }

    // True near-zero silent crossfade waveform swap: eliminates harmonic pops on sine/triangle/sawtooth switches
    if (oscLeft.type !== p.waveform || oscRight.type !== p.waveform) {
      const targetLeft = oscLeft;
      const targetRight = oscRight;
      const targetFade = synthFadeGain;
      const nextWave = p.waveform;
      clearWaveformSwapTimer();
      if (targetFade) {
        targetFade.gain.cancelScheduledValues(now);
        targetFade.gain.setTargetAtTime(0.008, now, 0.022);
      }
      waveformSwapTimer = window.setTimeout(() => {
        waveformSwapTimer = null;
        if (oscLeft === targetLeft && oscRight === targetRight) {
          targetLeft.type = nextWave;
          targetRight.type = nextWave;
          if (targetFade && ctx) {
            targetFade.gain.cancelScheduledValues(ctx.currentTime);
            targetFade.gain.setTargetAtTime(1, ctx.currentTime, 0.135);
          }
        }
      }, 95);
    }

    safeTarget(oscLeft.frequency, p.leftHz, freqTc, 0.06);
    safeTarget(oscRight.frequency, p.rightHz, freqTc, 0.06);
    safeTarget(oscSub.frequency, p.subHz, freqTc * 1.25, 0.06);
    safeTarget(oscHarmonic.frequency, p.shimmerHz, shimmerTc, 0.08);
    if (oscFocus) safeTarget(oscFocus.frequency, p.focusHz, shimmerTc, 0.08);
    safeTarget(oscBeat.frequency, p.beatHz, freqTc * 1.2, 0.03);
    safeTarget(oscPan.frequency, p.panRateHz, shimmerTc, 0.004);

    // Orbit follows a continuous clock (not the 250 ms stepped snapshot) with a short time
    // constant; the old 0.4-1.9 s glide made audio trail the published azimuth and visuals.
    const l = opts.target.listening;
    orbitInputs = {
      elevationDeg: Number.isFinite(l.elevationDeg) ? l.elevationDeg! : 0,
      spreadPct: Number.isFinite(l.spread360Pct) ? l.spread360Pct! : p.width * 100,
      radiusM: Number.isFinite(l.orbitRadiusM) ? l.orbitRadiusM! : 1.8,
      stereoWidth: p.width,
      fallbackAzimuthDeg: Number.isFinite(l.azimuthDeg) ? l.azimuthDeg! : 0,
    };
    updateOrbitClock(orbitInputs.fallbackAzimuthDeg, performance.now());
    applyOrbitNow();
    startOrbitTimer();

    safeTarget(panDepthGain.gain, p.panDepth, shimmerTc, 0.004);
    safeTarget(subGain.gain, p.subLevel, freqTc * 1.35, 0.002);
    safeTarget(harmonicGain.gain, p.shimmerLevel * (inPhase1 ? 0.72 : 1), shimmerTc, 0.002);
    if (focusGain) safeTarget(focusGain.gain, p.focusLevel * (inPhase1 ? 0.55 : 1), shimmerTc, 0.0015);
    safeTarget(pulseGain.gain, p.pulseBase, freqTc * 1.35, 0.002);
    safeTarget(beatDepthGain.gain, p.modDepth, freqTc * 1.45, 0.002);

    safeTarget(warmthFilter.frequency, dampedCutoffHz, filterTc, 2.0);
    safeTarget(warmthFilter.Q, p.filterQ, filterTc, 0.01);
    safeTarget(perceptualGain.gain, p.perceptualLinear, Math.max(0.45, freqTc * 1.4), 0.002);
    if (transitionGain && Number.isFinite(p.transitionLinear)) {
      safeTarget(transitionGain.gain, p.transitionLinear, Math.max(0.55, freqTc * 2.2), 0.002);
    }

    setMonitor(opts.monitorEnabled, opts.monitorGain);
  };

  const startMic = async () => {
    if (!isMicCaptureSupported()) {
      throw new Error('Microphone capture is unavailable in this browser context. Use Synth or Audio File.');
    }
    if (!fadeOutSynthDetached('device_switch')) {
      teardownSource();
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Microphone permission denied.';
        throw new Error(`Microphone access blocked (${message}). Try Synth or Audio File instead.`);
      }
    }

    const { ctx: audioCtx, analyser: node } = await ensureContext();
    const micNode = audioCtx.createMediaStreamSource(stream);
    micNode.connect(node);

    micStream = stream;
    sourceNode = micNode;
    mode = 'MIC';
    setMonitor(false, 0);
  };

  const startFile = async (file: File, monitorEnabled: boolean, monitorGain: number) => {
    if (!fadeOutSynthDetached('device_switch')) {
      teardownSource();
    }
    const { ctx: audioCtx, analyser: node } = await ensureContext();

    const objectUrl = URL.createObjectURL(file);
    const el = new Audio();
    el.src = objectUrl;
    el.loop = true;
    el.preload = 'auto';

    const mediaSrc = audioCtx.createMediaElementSource(el);
    mediaSrc.connect(node);

    audioEl = el;
    fileObjectUrl = objectUrl;
    fileName = file.name;
    mediaElSource = mediaSrc;
    sourceNode = mediaSrc;
    mode = 'FILE';

    setMonitor(monitorEnabled, monitorGain);
    await el.play();

    return {
      name: file.name,
      durationSec: Number.isFinite(el.duration) ? el.duration : 0,
    };
  };

  const toggleFilePlayback = async (): Promise<boolean> => {
    if (mode !== 'FILE' || !audioEl) return false;
    if (ctx && ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (audioEl.paused) {
      await audioEl.play();
      return true;
    }
    audioEl.pause();
    return false;
  };

  const stop = () => {
    // Capture & smoothly fade out active synth nodes so stopping never clicks or pops
    if (fadeOutSynthDetached('stop')) {
      setMonitor(false, 0);
      return;
    }

    teardownSource();
    setMonitor(false, 0);
  };

  const dispose = () => {
    teardownSource();
    for (const node of [dcBlocker, safetyPadGain, masterLimiter, softClipper, analyser, monitorGainNode]) {
      try {
        node?.disconnect();
      } catch {
        // Ignore disconnect edge cases
      }
    }
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {
        // Ignore close errors on unmount
      });
    }
    ctx = null;
    analyser = null;
    dcBlocker = null;
    safetyPadGain = null;
    masterLimiter = null;
    softClipper = null;
    monitorGainNode = null;
    emitReset('dispose');
  };

  const sample = (): AudioTelemetryFrame => {
    if (mode === 'OFF' || !ctx || !analyser) {
      return EMPTY_TELEMETRY_FRAME;
    }

    analyser.getFloatTimeDomainData(timeBuf);
    analyser.getByteFrequencyData(freqByteBuf);

    const n = timeBuf.length;
    let sumSq = 0;
    let peak = 0;
    let zeroCrossings = 0;
    let prev = timeBuf[0] ?? 0;

    for (let i = 0; i < n; i += 1) {
      const s = timeBuf[i] ?? 0;
      sumSq += s * s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if ((prev >= 0 && s < 0) || (prev < 0 && s >= 0)) {
        zeroCrossings += 1;
      }
      prev = s;
    }

    const rms = Math.sqrt(sumSq / Math.max(1, n));
    const rmsDb = toDb(rms);
    const peakDb = toDb(peak);
    const zcrPct = (zeroCrossings / Math.max(1, n - 1)) * 100;

    const sampleRate = ctx.sampleRate;
    const binCount = freqByteBuf.length;
    const nyquist = sampleRate / 2;
    const binHz = nyquist / Math.max(1, binCount);

    let maxBinVal = 0;
    let maxBinIndex = 0;
    let weightedSum = 0;
    let magSum = 0;

    for (let i = 1; i < binCount; i += 1) {
      const v = freqByteBuf[i] ?? 0;
      if (v > maxBinVal) {
        maxBinVal = v;
        maxBinIndex = i;
      }
      const mag = v / 255;
      weightedSum += mag * (i * binHz);
      magSum += mag;
    }

    const dominantHz = maxBinVal > 8 ? maxBinIndex * binHz : 0;
    const centroidHz = magSum > 0.05 ? weightedSum / magSum : 0;

    const bands: AudioBandMetric[] = DEFAULT_AUDIO_BANDS.map((def, idx) => {
      const startBin = Math.max(1, Math.floor(def.minHz / binHz));
      const endBin = Math.min(binCount - 1, Math.ceil(def.maxHz / binHz));
      let acc = 0;
      let maxInBand = 0;
      let count = 0;
      for (let i = startBin; i <= endBin; i += 1) {
        const v = (freqByteBuf[i] ?? 0) / 255;
        acc += v;
        if (v > maxInBand) maxInBand = v;
        count += 1;
      }
      const avg = count > 0 ? acc / count : 0;
      const blended = Math.min(1, avg * 0.55 + maxInBand * 0.45);
      peakHolds[idx] = Math.max(blended, Math.max(0, (peakHolds[idx] ?? 0) - 0.008));
      const bandDb = blended <= 0.001 ? -96 : Math.max(-96, Math.min(0, -90 + blended * 90));
      return {
        ...def,
        value: blended,
        peakHold: peakHolds[idx] ?? blended,
        db: bandDb,
      };
    });

    const waveStep = n / 128;
    for (let i = 0; i < 128; i += 1) {
      waveformBuf[i] = timeBuf[Math.floor(i * waveStep)] ?? 0;
    }

    const minFreq = 24;
    const maxFreq = Math.min(16000, nyquist);
    const ratio = maxFreq / minFreq;
    for (let i = 0; i < 64; i += 1) {
      const f0 = minFreq * Math.pow(ratio, i / 64);
      const f1 = minFreq * Math.pow(ratio, (i + 1) / 64);
      const b0 = Math.max(1, Math.floor(f0 / binHz));
      const b1 = Math.min(binCount - 1, Math.max(b0, Math.ceil(f1 / binHz)));
      let best = 0;
      for (let b = b0; b <= b1; b += 1) {
        const val = (freqByteBuf[b] ?? 0) / 255;
        if (val > best) best = val;
      }
      spectrumBuf[i] = best;
    }

    return {
      source: mode,
      active: mode !== 'FILE' ? true : Boolean(audioEl && !audioEl.paused),
      sampleRate,
      fftSize: analyser.fftSize,
      rmsDb,
      peakDb,
      dominantHz,
      centroidHz,
      zcrPct,
      clipping: peak >= 0.98,
      timestampMs: Date.now(),
      bands,
      waveform: waveformBuf,
      spectrum: spectrumBuf,
    };
  };

  return {
    startSynth,
    applyProbeTarget,
    startMic,
    startFile,
    toggleFilePlayback,
    setMonitor,
    ensureRunning,
    stop,
    dispose,
    sample,
    getSource: () => mode,
    getDiagnostics: () => ({
      contextState: ctx ? ctx.state : 'uninitialized',
      sampleRate: ctx ? ctx.sampleRate : 48000,
      fftSize: analyser ? analyser.fftSize : fftSize,
      baseLatencyMs:
        ctx && typeof ctx.baseLatency === 'number' ? Number((ctx.baseLatency * 1000).toFixed(2)) : null,
      outputLatencyMs:
        ctx && typeof (ctx as AudioContext & { outputLatency?: number }).outputLatency === 'number'
          ? Number((((ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) * 1000).toFixed(2))
          : null,
      mode,
      boundClamped: lastBoundClamped,
      convergenceErrorHz: lastConvergenceErrorHz,
      continuityState: lastContinuityState,
      syncStage: lastSyncStage,
      syncPct: lastSyncPct,
      dcBlockerActive: Boolean(dcBlocker),
      focusBuildupNorm: lastFocusBuildupNorm,
    }),
    getFileState: () => ({
      name: fileName,
      playing: Boolean(audioEl && !audioEl.paused),
      currentTime: audioEl?.currentTime ?? 0,
      duration: audioEl && Number.isFinite(audioEl.duration) ? audioEl.duration : 0,
    }),
    bindLease: (lease: DeviceLease) => {
      if (activeLease.deviceId !== lease.deviceId || activeLease.sessionEpoch !== lease.sessionEpoch) {
        emitReset('device_switch');
      }
      activeLease = { ...lease };
    },
    revokeLease: (reason: ProbeResetReason = 'lease_revoked') => {
      const marker = emitReset(reason);
      activeLease = revokeDeviceLease(activeLease);
      return marker;
    },
    getLastResetMarker: () => lastResetMarker,
  };
}

export function frameToSnapshot(frame: AudioTelemetryFrame): AudioTelemetrySnapshot {
  return {
    timestampIso: new Date(frame.timestampMs || Date.now()).toISOString(),
    source: frame.source,
    sampleRate: frame.sampleRate,
    fftSize: frame.fftSize,
    rmsDb: Number(frame.rmsDb.toFixed(2)),
    peakDb: Number(frame.peakDb.toFixed(2)),
    dominantHz: Number(frame.dominantHz.toFixed(1)),
    centroidHz: Number(frame.centroidHz.toFixed(1)),
    zcrPct: Number(frame.zcrPct.toFixed(2)),
    bands: frame.bands.map((b) => ({
      label: b.label,
      hzRange: b.hzRange,
      value: Number(b.value.toFixed(4)),
      db: Number(b.db.toFixed(1)),
    })),
  };
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function downloadAudioTelemetryJson(history: AudioTelemetrySnapshot[]) {
  const payload = {
    engine: 'SY4-EEG BlockMind Web Audio Telemetry (Backend Wave-Round Locked)',
    capturedAt: new Date().toISOString(),
    sampleCount: history.length,
    samples: history,
  };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `sy4-audio-telemetry-${Date.now()}.json`,
    'application/json'
  );
}

export function downloadAudioTelemetryCsv(history: AudioTelemetrySnapshot[]) {
  const headers = [
    'timestamp_iso',
    'source',
    'sample_rate_hz',
    'fft_size',
    'rms_dbfs',
    'peak_dbfs',
    'dominant_hz',
    'centroid_hz',
    'zcr_pct',
    ...DEFAULT_AUDIO_BANDS.map((b) => `band_${b.label.toLowerCase().replace('-', '_')}`),
  ];
  const rows = history.map((s) => [
    s.timestampIso,
    s.source,
    String(s.sampleRate),
    String(s.fftSize),
    s.rmsDb.toFixed(2),
    s.peakDb.toFixed(2),
    s.dominantHz.toFixed(1),
    s.centroidHz.toFixed(1),
    s.zcrPct.toFixed(2),
    ...s.bands.map((b) => b.value.toFixed(4)),
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerDownload(csv, `sy4-audio-telemetry-${Date.now()}.csv`, 'text/csv;charset=utf-8');
}
