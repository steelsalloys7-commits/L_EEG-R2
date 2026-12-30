/**
 * Live Web Audio API telemetry engine (100% offline, zero external deps).
 *
 * Supports three real signal sources:
 * - SYNTH: built-in OscillatorNode (+ subtle harmonic overtone) routed through AnalyserNode
 *          before the monitor GainNode so telemetry works immediately even when muted.
 * - MIC:   navigator.mediaDevices.getUserMedia audio input stream with honest error reporting.
 * - FILE:  local audio file playback via HTMLAudioElement + MediaElementAudioSourceNode.
 */

export type AudioSourceMode = 'OFF' | 'SYNTH' | 'MIC' | 'FILE';
export type SynthWaveform = 'sine' | 'triangle' | 'sawtooth' | 'square';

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

export interface AudioSynthOptions {
  frequencyHz: number;
  waveform: SynthWaveform;
  harmonicMix: number; // 0..1 secondary octave harmonic level
  monitorEnabled: boolean;
  monitorGain: number; // 0..0.4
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

export interface AudioTelemetryEngine {
  startSynth: (opts: AudioSynthOptions) => Promise<void>;
  updateSynth: (opts: AudioSynthOptions) => void;
  startMic: () => Promise<void>;
  startFile: (file: File, monitorEnabled: boolean, monitorGain: number) => Promise<{ name: string; durationSec: number }>;
  toggleFilePlayback: () => Promise<boolean>;
  setMonitor: (enabled: boolean, gain: number) => void;
  stop: () => void;
  dispose: () => void;
  sample: () => AudioTelemetryFrame;
  getSource: () => AudioSourceMode;
  getFileState: () => { name: string | null; playing: boolean; currentTime: number; duration: number };
}

export function createAudioTelemetryEngine(fftSize = 2048): AudioTelemetryEngine {
  let ctx: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let monitorGainNode: GainNode | null = null;
  let sourceNode: AudioNode | null = null;

  // Synth nodes
  let oscMain: OscillatorNode | null = null;
  let oscHarmonic: OscillatorNode | null = null;
  let harmonicGain: GainNode | null = null;
  let synthBus: GainNode | null = null;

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
  const peakHolds = DEFAULT_AUDIO_BANDS.map(() => 0);

  const ensureContext = async (): Promise<{ ctx: AudioContext; analyser: AnalyserNode; monitor: GainNode }> => {
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }
    if (!ctx || ctx.state === 'closed') {
      ctx = new AudioCtx();
      analyser = ctx.createAnalyser();
      analyser.fftSize = fftSize;
      analyser.smoothingTimeConstant = 0.78;
      analyser.minDecibels = -96;
      analyser.maxDecibels = -6;

      monitorGainNode = ctx.createGain();
      monitorGainNode.gain.value = 0;
      analyser.connect(monitorGainNode);
      monitorGainNode.connect(ctx.destination);

      timeBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      freqByteBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return { ctx, analyser: analyser!, monitor: monitorGainNode! };
  };

  const teardownSource = (keepFileElement = false) => {
    try {
      oscMain?.stop();
    } catch {
      // Ignore already stopped oscillator
    }
    try {
      oscHarmonic?.stop();
    } catch {
      // Ignore already stopped oscillator
    }
    oscMain?.disconnect();
    oscHarmonic?.disconnect();
    harmonicGain?.disconnect();
    synthBus?.disconnect();
    oscMain = null;
    oscHarmonic = null;
    harmonicGain = null;
    synthBus = null;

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
    mode = 'OFF';
  };

  const setMonitor = (enabled: boolean, gain: number) => {
    if (!monitorGainNode || !ctx) return;
    const clamped = enabled ? Math.max(0, Math.min(0.45, gain)) : 0;
    monitorGainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.025);
  };

  const startSynth = async (opts: AudioSynthOptions) => {
    teardownSource();
    const { ctx: audioCtx, analyser: node } = await ensureContext();

    const bus = audioCtx.createGain();
    bus.gain.value = 0.6;

    const main = audioCtx.createOscillator();
    main.type = opts.waveform;
    main.frequency.value = Math.max(30, Math.min(8000, opts.frequencyHz));

    const overtone = audioCtx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.value = Math.min(12000, opts.frequencyHz * 2.5);

    const hGain = audioCtx.createGain();
    hGain.gain.value = Math.max(0, Math.min(0.6, opts.harmonicMix * 0.45));

    main.connect(bus);
    overtone.connect(hGain);
    hGain.connect(bus);
    bus.connect(node);

    main.start();
    overtone.start();

    oscMain = main;
    oscHarmonic = overtone;
    harmonicGain = hGain;
    synthBus = bus;
    sourceNode = bus;
    mode = 'SYNTH';

    setMonitor(opts.monitorEnabled, opts.monitorGain);
  };

  const updateSynth = (opts: AudioSynthOptions) => {
    if (mode !== 'SYNTH' || !ctx || !oscMain || !oscHarmonic || !harmonicGain) return;
    const now = ctx.currentTime;
    const freq = Math.max(30, Math.min(8000, opts.frequencyHz));
    oscMain.type = opts.waveform;
    oscMain.frequency.setTargetAtTime(freq, now, 0.02);
    oscHarmonic.frequency.setTargetAtTime(Math.min(12000, freq * 2.5), now, 0.02);
    harmonicGain.gain.setTargetAtTime(Math.max(0, Math.min(0.6, opts.harmonicMix * 0.45)), now, 0.025);
    setMonitor(opts.monitorEnabled, opts.monitorGain);
  };

  const startMic = async () => {
    if (!isMicCaptureSupported()) {
      throw new Error('Microphone capture is unavailable in this browser context. Use Test Synth or Audio File.');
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
        throw new Error(`Microphone access blocked (${message}). Try Test Synth or Audio File instead.`);
      }
    }

    const { ctx: audioCtx, analyser: node } = await ensureContext();
    const micNode = audioCtx.createMediaStreamSource(stream);
    micNode.connect(node);

    micStream = stream;
    sourceNode = micNode;
    mode = 'MIC';
    // Always keep monitor muted on microphone to prevent acoustic feedback loops.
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
    teardownSource();
    setMonitor(false, 0);
  };

  const dispose = () => {
    teardownSource();
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {
        // Ignore close errors on unmount
      });
    }
    ctx = null;
    analyser = null;
    monitorGainNode = null;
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

    // 7-band energy aggregation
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

    // Downsample waveform (128 pts) and spectrum (64 log-spaced pts) for crisp canvas rendering
    const waveform: number[] = new Array(128);
    const waveStep = n / 128;
    for (let i = 0; i < 128; i += 1) {
      waveform[i] = timeBuf[Math.floor(i * waveStep)] ?? 0;
    }

    const spectrum: number[] = new Array(64);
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
      spectrum[i] = best;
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
      waveform,
      spectrum,
    };
  };

  return {
    startSynth,
    updateSynth,
    startMic,
    startFile,
    toggleFilePlayback,
    setMonitor,
    stop,
    dispose,
    sample,
    getSource: () => mode,
    getFileState: () => ({
      name: fileName,
      playing: Boolean(audioEl && !audioEl.paused),
      currentTime: audioEl?.currentTime ?? 0,
      duration: audioEl && Number.isFinite(audioEl.duration) ? audioEl.duration : 0,
    }),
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
    engine: 'SY4-EEG BlockMind Web Audio Telemetry',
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
