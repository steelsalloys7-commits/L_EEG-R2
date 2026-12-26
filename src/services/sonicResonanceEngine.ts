import { SonicSoundSwapModeId } from './atlasOdmService';

export interface SonicInput {
  fft: number[];
  mode: SonicSoundSwapModeId;
  dominantHz: number;
  coherencePct: number;
  perturbation: number;
  drift: number;
  cogLoadPct: number;
  rotationPhaseRad: number;
  gateOpen: boolean;
  redAlert: boolean;
}

const N = 7;
const BASE = [55, 110, 220, 440, 880, 1760, 3520];
const HARM = [1, 2, 3, 4, 5, 6, 8];
const PROBE_EDGES = [0, 80, 160, 320, 640, 1280, 2560, 8000];

interface Voice {
  osc: OscillatorNode;
  lfo: OscillatorNode;
  lfoG: GainNode;
  oscG: GainNode;
  res: BiquadFilterNode;
  resG: GainNode;
  pan: StereoPannerNode;
  phase: number;
}

export class SonicResonanceEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private analyser!: AnalyserNode;
  private voices: Voice[] = [];
  private probeBuf = new Uint8Array(0);
  private level = 0.1;
  private lastMode: SonicSoundSwapModeId | null = null;

  get running(): boolean {
    return this.ctx !== null;
  }

  async start(level = 0.1): Promise<void> {
    this.level = Math.min(0.2, Math.max(0.01, level));
    if (this.ctx) {
      await this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.ratio.value = 12;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.probeBuf = new Uint8Array(this.analyser.frequencyBinCount);
    this.master.connect(limiter);
    limiter.connect(this.analyser);
    limiter.connect(ctx.destination);

    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = nb;
    noise.loop = true;
    const noiseG = ctx.createGain();
    noiseG.gain.value = 0.25;
    noise.connect(noiseG);
    noise.start();

    this.voices = Array.from({ length: N }, (_, i) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = BASE[i];
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 3 + i * 0.4;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 0;
      lfo.connect(lfoG);
      lfoG.connect(osc.detune);
      const oscG = ctx.createGain();
      oscG.gain.value = 0;
      const res = ctx.createBiquadFilter();
      res.type = 'bandpass';
      res.frequency.value = BASE[i];
      res.Q.value = 30;
      const resG = ctx.createGain();
      resG.gain.value = 0;
      const pan = ctx.createStereoPanner();
      osc.connect(oscG);
      oscG.connect(pan);
      noiseG.connect(res);
      res.connect(resG);
      resG.connect(pan);
      pan.connect(this.master);
      osc.start();
      lfo.start();
      return { osc, lfo, lfoG, oscG, res, resG, pan, phase: (i / N) * Math.PI * 2 };
    });
    this.ctx = ctx;
    await ctx.resume();
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
  }

  stop(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.voices = [];
    this.lastMode = null;
  }

  setLevel(level: number): void {
    this.level = Math.min(0.2, Math.max(0.01, level));
  }

  /** Read-only 7-band output levels (0..1). Never feed back into EEG/FFT state. */
  probe(): number[] {
    if (!this.ctx) return Array(N).fill(0);
    this.analyser.getByteFrequencyData(this.probeBuf);
    const nyq = this.ctx.sampleRate / 2;
    const bins = this.probeBuf.length;
    return Array.from({ length: N }, (_, i) => {
      const a = Math.floor((PROBE_EDGES[i] / nyq) * bins);
      const b = Math.max(a + 1, Math.floor((PROBE_EDGES[i + 1] / nyq) * bins));
      let s = 0;
      for (let k = a; k < b; k++) s += this.probeBuf[k];
      return s / (b - a) / 255;
    });
  }

  update(inp: SonicInput, dt: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const tc = 0.08;

    const modeChanged = this.lastMode !== null && this.lastMode !== inp.mode;
    this.lastMode = inp.mode;
    const target = inp.gateOpen ? this.level * (inp.redAlert ? 0.45 : 1) : 0;
    if (modeChanged) {
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(0, now, 0.015);
      this.master.gain.setTargetAtTime(target, now + 0.08, 0.05);
    } else {
      this.master.gain.setTargetAtTime(target, now, 0.05);
    }
    if (!inp.gateOpen) return;

    const instab = Math.min(1, inp.perturbation * 0.7 + inp.drift * 0.6);
    const K = 0.4 + (inp.coherencePct / 100) * 2.2;
    const fund = Math.min(220, Math.max(55, inp.dominantHz * 6));
    const mean = Math.atan2(
      this.voices.reduce((a, v) => a + Math.sin(v.phase), 0),
      this.voices.reduce((a, v) => a + Math.cos(v.phase), 0)
    );

    this.voices.forEach((v, i) => {
      let c = 0;
      this.voices.forEach((w) => {
        c += Math.sin(w.phase - v.phase);
      });
      v.phase = (v.phase + dt * (0.8 + i * 0.15 + (K / N) * c)) % (Math.PI * 2);
      const sync = 1 - Math.min(1, Math.abs(Math.sin((v.phase - mean) / 2)));
      const lvl = Math.min(0.9, (inp.fft[i] ?? 0) * (1 - 0.6 * inp.drift) * (0.55 + 0.45 * sync));

      let hz = BASE[i];
      let pan = 0;
      let addG = 0;
      let resG = 0;
      let type: OscillatorType = 'sine';

      if (inp.mode === 'prismatic_swap') {
        pan = ((i - 3) / 3) * 0.8;
        addG = lvl * 0.3;
      } else if (inp.mode === 'chroma_cascade') {
        hz = fund * HARM[i];
        const lag = Math.sin(inp.rotationPhaseRad - i * 0.55);
        addG = lvl * 0.3 * (0.6 + 0.4 * lag);
        pan = lag * 0.6;
        type = 'triangle';
      } else {
        hz = BASE[i] * (1 + 0.01 * Math.sin(v.phase - mean));
        resG = lvl * 1.4;
        pan = Math.sin(inp.rotationPhaseRad + i) * 0.5;
        v.res.Q.setTargetAtTime(Math.max(4, 60 * (1 - instab)), now, tc);
        v.res.frequency.setTargetAtTime(hz, now, tc);
      }
      if (inp.redAlert) hz *= i % 2 ? 1.0595 : 0.9439;

      if (v.osc.type !== type) v.osc.type = type;
      v.osc.frequency.setTargetAtTime(hz, now, tc);
      v.oscG.gain.setTargetAtTime(addG, now, tc);
      v.resG.gain.setTargetAtTime(resG, now, tc);
      v.lfoG.gain.setTargetAtTime(instab * 45 * (0.4 + inp.cogLoadPct / 160), now, tc);
      v.lfo.frequency.setTargetAtTime(2 + instab * 9 + i * 0.3, now, tc);
      v.pan.pan.setTargetAtTime(pan, now, tc);
    });
  }
}
