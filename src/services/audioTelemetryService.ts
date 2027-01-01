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

import {
  clampTargetToModeBounds,
  type ProbeContinuityState,
  type ProbeModeId,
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
  let oscBeat: OscillatorNode | null = null;
  let oscPan: OscillatorNode | null = null;

  let leftGain: GainNode | null = null;
  let rightGain: GainNode | null = null;
  let leftPanner: StereoPannerNode | null = null;
  let rightPanner: StereoPannerNode | null = null;
  let subGain: GainNode | null = null;
  let harmonicGain: GainNode | null = null;
  let shimmerPanner: StereoPannerNode | null = null;
  let panDepthGain: GainNode | null = null;
  let pulseGain: GainNode | null = null;
  let beatDepthGain: GainNode | null = null;
  let warmthFilter: BiquadFilterNode | null = null;
  let perceptualGain: GainNode | null = null;
  let limiter: DynamicsCompressorNode | null = null;

  // Shared master output anti-clip chain (protects SYNTH and FILE from volume crackles)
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

      // Route analyser through the shared safety limiter & soft-clip guard before speaker output
      analyser.connect(safetyPadGain);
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

  const teardownSource = (keepFileElement = false) => {
    for (const osc of [oscLeft, oscRight, oscSub, oscHarmonic, oscBeat, oscPan]) {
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
      harmonicGain,
      shimmerPanner,
      panDepthGain,
      pulseGain,
      beatDepthGain,
      preFilterPad,
      warmthFilter,
      perceptualGain,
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
    oscBeat = null;
    oscPan = null;
    leftGain = null;
    rightGain = null;
    leftPanner = null;
    rightPanner = null;
    subGain = null;
    harmonicGain = null;
    shimmerPanner = null;
    panDepthGain = null;
    pulseGain = null;
    beatDepthGain = null;
    preFilterPad = null;
    warmthFilter = null;
    perceptualGain = null;
    limiter = null;
    synthFadeGain = null;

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

    lastBoundClamped = bounded.wasClamped;
    lastConvergenceErrorHz = bounded.convergenceErrorHz;
    lastContinuityState = bounded.wasClamped ? 'CONVERGING' : 'LOCKED';

    return {
      leftHz,
      rightHz,
      subHz,
      shimmerHz,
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
      waveform: bounded.waveform,
    };
  };

  const startSynth = async (opts: AudioSynthLockOptions) => {
    teardownSource();
    const { ctx: audioCtx, analyser: node } = await ensureContext();
    const p = computeListeningGraphParams(opts.target, opts.trimOffsetHz, opts.probeMode ?? 'DELIBERATE');

    // Stereo binaural carrier pair (headroom-staged so L+R+sub+shimmer stay clean)
    const leftOsc = audioCtx.createOscillator();
    leftOsc.type = p.waveform;
    leftOsc.frequency.value = p.leftHz;
    const lGain = audioCtx.createGain();
    lGain.gain.value = 0.24;
    const lPan = audioCtx.createStereoPanner();
    lPan.pan.value = -p.width;

    const rightOsc = audioCtx.createOscillator();
    rightOsc.type = p.waveform;
    rightOsc.frequency.value = p.rightHz;
    const rGain = audioCtx.createGain();
    rGain.gain.value = 0.24;
    const rPan = audioCtx.createStereoPanner();
    rPan.pan.value = p.width;

    // Warm sub-octave sine grounding bed
    const subOsc = audioCtx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = p.subHz;
    const sGain = audioCtx.createGain();
    sGain.gain.value = p.subLevel;

    // Drifting harmonic fifth shimmer oscillator
    const harmOsc = audioCtx.createOscillator();
    harmOsc.type = 'sine';
    harmOsc.frequency.value = p.shimmerHz;
    const hGain = audioCtx.createGain();
    hGain.gain.value = p.shimmerLevel;
    const shPan = audioCtx.createStereoPanner();
    shPan.pan.value = 0;

    // Slow stereo drift LFO for harmonic shimmer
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

    // Warmth low-pass filter, equal-loudness trim, and soft peak limiter
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.cutoffHz;
    filter.Q.value = p.filterQ;

    const eqGain = audioCtx.createGain();
    eqGain.gain.value = p.perceptualLinear;

    const comp = audioCtx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;

    // Click-free fade-in envelope on synth start
    const fadeGain = audioCtx.createGain();
    fadeGain.gain.value = 0;

    // Connect stereo listening graph
    leftOsc.connect(lGain);
    lGain.connect(lPan);
    lPan.connect(pGain);

    rightOsc.connect(rGain);
    rGain.connect(rPan);
    rPan.connect(pGain);

    subOsc.connect(sGain);
    sGain.connect(pGain);

    harmOsc.connect(hGain);
    hGain.connect(shPan);
    shPan.connect(pGain);

    panLfo.connect(pDepth);
    pDepth.connect(shPan.pan);

    beatLfo.connect(lfoDepth);
    lfoDepth.connect(pGain.gain);

    pGain.connect(filterPad);
    filterPad.connect(filter);
    filter.connect(eqGain);
    eqGain.connect(comp);
    comp.connect(fadeGain);
    fadeGain.connect(node);

    leftOsc.start();
    rightOsc.start();
    subOsc.start();
    harmOsc.start();
    beatLfo.start();
    panLfo.start();

    fadeGain.gain.setTargetAtTime(1, audioCtx.currentTime, 0.04);

    oscLeft = leftOsc;
    oscRight = rightOsc;
    oscSub = subOsc;
    oscHarmonic = harmOsc;
    oscBeat = beatLfo;
    oscPan = panLfo;
    leftGain = lGain;
    rightGain = rGain;
    leftPanner = lPan;
    rightPanner = rPan;
    subGain = sGain;
    harmonicGain = hGain;
    shimmerPanner = shPan;
    panDepthGain = pDepth;
    pulseGain = pGain;
    beatDepthGain = lfoDepth;
    preFilterPad = filterPad;
    warmthFilter = filter;
    perceptualGain = eqGain;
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
    const tc = Math.max(0.08, Math.min(0.8, Number.isFinite(opts.target.synthGlideSec) ? opts.target.synthGlideSec : 0.14));
    const p = computeListeningGraphParams(opts.target, opts.trimOffsetHz, opts.probeMode ?? 'DELIBERATE');

    const safeTarget = (param: AudioParam, value: number) => {
      if (Number.isFinite(value)) {
        param.setTargetAtTime(value, now, tc);
      }
    };

    // Click-free waveform swap: briefly dip synthFadeGain before switching oscillator shape
    if (oscLeft.type !== p.waveform || oscRight.type !== p.waveform) {
      const targetLeft = oscLeft;
      const targetRight = oscRight;
      const targetFade = synthFadeGain;
      const nextWave = p.waveform;
      clearWaveformSwapTimer();
      if (targetFade) {
        targetFade.gain.setTargetAtTime(0.08, now, 0.008);
      }
      waveformSwapTimer = window.setTimeout(() => {
        waveformSwapTimer = null;
        if (oscLeft === targetLeft && oscRight === targetRight) {
          targetLeft.type = nextWave;
          targetRight.type = nextWave;
          if (targetFade && ctx) {
            targetFade.gain.setTargetAtTime(1, ctx.currentTime, 0.024);
          }
        }
      }, 22);
    }

    safeTarget(oscLeft.frequency, p.leftHz);
    safeTarget(oscRight.frequency, p.rightHz);
    safeTarget(oscSub.frequency, p.subHz);
    safeTarget(oscHarmonic.frequency, p.shimmerHz);
    safeTarget(oscBeat.frequency, p.beatHz);
    safeTarget(oscPan.frequency, p.panRateHz);

    safeTarget(leftPanner.pan, -p.width);
    safeTarget(rightPanner.pan, p.width);
    safeTarget(panDepthGain.gain, p.panDepth);
    safeTarget(subGain.gain, p.subLevel);
    safeTarget(harmonicGain.gain, p.shimmerLevel);
    safeTarget(pulseGain.gain, p.pulseBase);
    safeTarget(beatDepthGain.gain, p.modDepth);

    safeTarget(warmthFilter.frequency, p.cutoffHz);
    safeTarget(warmthFilter.Q, p.filterQ);
    safeTarget(perceptualGain.gain, p.perceptualLinear);

    setMonitor(opts.monitorEnabled, opts.monitorGain);
  };

  const startMic = async () => {
    if (!isMicCaptureSupported()) {
      throw new Error('Microphone capture is unavailable in this browser context. Use Synth or Audio File.');
    }
    teardownSource();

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
    teardownSource();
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
    if (mode === 'SYNTH' && ctx && synthFadeGain) {
      const oldOscs = [oscLeft, oscRight, oscSub, oscHarmonic, oscBeat, oscPan];
      const oldNodes = [
        leftGain,
        rightGain,
        leftPanner,
        rightPanner,
        subGain,
        harmonicGain,
        shimmerPanner,
        panDepthGain,
        pulseGain,
        beatDepthGain,
        preFilterPad,
        warmthFilter,
        perceptualGain,
        limiter,
        synthFadeGain,
      ];
      try {
        synthFadeGain.gain.setTargetAtTime(0, ctx.currentTime, 0.014);
      } catch {
        // Ignore fade scheduling edge case
      }
      // Detach active references immediately so a rapid restart never collides with old nodes
      oscLeft = null;
      oscRight = null;
      oscSub = null;
      oscHarmonic = null;
      oscBeat = null;
      oscPan = null;
      leftGain = null;
      rightGain = null;
      leftPanner = null;
      rightPanner = null;
      subGain = null;
      harmonicGain = null;
      shimmerPanner = null;
      panDepthGain = null;
      pulseGain = null;
      beatDepthGain = null;
      preFilterPad = null;
      warmthFilter = null;
      perceptualGain = null;
      limiter = null;
      synthFadeGain = null;
      sourceNode = null;
      mode = 'OFF';
      for (let i = 0; i < peakHolds.length; i += 1) peakHolds[i] = 0;
      emitReset('stop');
      setMonitor(false, 0);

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
      }, 65);
      return;
    }

    teardownSource();
    setMonitor(false, 0);
  };

  const dispose = () => {
    teardownSource();
    for (const node of [safetyPadGain, masterLimiter, softClipper, analyser, monitorGainNode]) {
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
