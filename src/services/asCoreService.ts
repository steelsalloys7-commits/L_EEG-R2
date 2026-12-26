import {
  AsIfTunnelStateId,
  ContractPhaseId,
  EegBandState,
  RgbCognitiveModeId,
} from '../types/axiom';
import { sha256Hex } from './cryptoService';

export type AsCoreStreamProfileId =
  | 'equilibrium'
  | 'creativity_r'
  | 'truth_g'
  | 'focus_b'
  | 'tri_wave';

export interface AsCoreStreamProfileSpec {
  id: AsCoreStreamProfileId;
  tag: string;
  title: string;
  subtitle: string;
  targetRgbMode: RgbCognitiveModeId;
  defaultPolarityTarget: number;
}

export const AS_CORE_PROFILES: AsCoreStreamProfileSpec[] = [
  {
    id: 'equilibrium',
    tag: 'as[core::equilibrium]',
    title: 'Equilibrium',
    subtitle: 'Balanced R·G·B Tri-Chromatic Lock · BlockMind [+-] 0.00',
    targetRgbMode: 'BIO_SYNC',
    defaultPolarityTarget: 0.0,
  },
  {
    id: 'creativity_r',
    tag: 'as[core::creativity_r]',
    title: 'Red [R]',
    subtitle: 'Theta-Gamma Creativity Surge · Unblock Mind [+] Kinetic Flow',
    targetRgbMode: 'CREATIVITY',
    defaultPolarityTarget: 0.72,
  },
  {
    id: 'truth_g',
    tag: 'as[core::truth_g]',
    title: 'Green [G]',
    subtitle: 'Alpha Crystalline Verification · Epistula Truth Seal',
    targetRgbMode: 'TRUTH',
    defaultPolarityTarget: 0.15,
  },
  {
    id: 'focus_b',
    tag: 'as[core::focus_b]',
    title: 'Blue [B]',
    subtitle: 'Beta-SMR Deep Tunnel Coherence · BlockMind Precision Lock',
    targetRgbMode: 'FOCUS',
    defaultPolarityTarget: -0.45,
  },
  {
    id: 'tri_wave',
    tag: 'as[core::tri_wave]',
    title: 'Tri-Wave',
    subtitle: 'Harmonic R→G→B Phase Sweep · Dynamic BlockMind [+-] Modulation',
    targetRgbMode: 'BIO_SYNC',
    defaultPolarityTarget: 0.0,
  },
];

export type RgbChannelAxis = 'R' | 'G' | 'B';

export interface AsCoreRgbBiometricFrame {
  frameSequenceId: number;
  asCoreToken: string;
  profileId: AsCoreStreamProfileId;
  rgbMode: RgbCognitiveModeId;
  redChannelCreativity: number;
  greenChannelTruth: number;
  blueChannelFocus: number;
  rgbSynchroVector: [number, number, number];
  rgbChromaticBalancePct: number;
  eegBands: EegBandState;
  dominantFrequencyHz: number;
  phaseCoherencePct: number;
  cognitiveLoadPct: number;
  blockMindPolarityDrive: number;
  contractPhase: ContractPhaseId;
  asIfTunnelState: AsIfTunnelStateId;
  historyR: number[];
  historyG: number[];
  historyB: number[];
  sha256FrameSeal: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class AsCoreStreamEngine {
  private seq = 1;
  private rPulse = 0;
  private gPulse = 0;
  private bPulse = 0;
  private historyR: number[] = Array(48).fill(0.48);
  private historyG: number[] = Array(48).fill(0.82);
  private historyB: number[] = Array(48).fill(0.86);

  injectPulse(axis: RgbChannelAxis, intensity = 0.45) {
    const c = clamp(intensity, 0.1, 0.85);
    if (axis === 'R') this.rPulse = Math.min(0.9, this.rPulse + c);
    if (axis === 'G') this.gPulse = Math.min(0.9, this.gPulse + c);
    if (axis === 'B') this.bPulse = Math.min(0.9, this.bPulse + c);
  }

  step(params: {
    simTimeSec: number;
    perturbation: number;
    somaticStabilityPct: number;
    profileId: AsCoreStreamProfileId;
    rGain: number;
    gGain: number;
    bGain: number;
  }): AsCoreRgbBiometricFrame {
    const { simTimeSec, perturbation, somaticStabilityPct, profileId, rGain, gGain, bGain } = params;
    this.rPulse = this.rPulse > 0.004 ? Math.max(0, this.rPulse - 0.025) : 0;
    this.gPulse = this.gPulse > 0.004 ? Math.max(0, this.gPulse - 0.025) : 0;
    this.bPulse = this.bPulse > 0.004 ? Math.max(0, this.bPulse - 0.025) : 0;
    this.seq += 1;

    const baseBands: EegBandState = {
      delta: clamp(0.24 + 0.06 * Math.sin(simTimeSec * 0.7), 0.05, 1),
      theta: clamp(0.45 + 0.09 * Math.sin(simTimeSec * 1.1 + 0.4), 0.05, 1),
      alpha: clamp(0.68 + 0.09 * Math.cos(simTimeSec * 0.9), 0.05, 1),
      beta: clamp(0.72 + 0.1 * Math.sin(simTimeSec * 1.6 + 1.2), 0.05, 1),
      gamma: clamp(0.4 + 0.08 * Math.cos(simTimeSec * 2.4), 0.05, 1),
    };

    const waveR = 0.08 * Math.sin(simTimeSec * 2.1) + 0.04 * Math.cos(simTimeSec * 4.3);
    const waveG = 0.07 * Math.cos(simTimeSec * 1.6) + 0.03 * Math.sin(simTimeSec * 3.2);
    const waveB = 0.08 * Math.sin(simTimeSec * 2.7 + 1.1) + 0.04 * Math.cos(simTimeSec * 5.0);

    const biasR = profileId === 'creativity_r' ? 0.22 : profileId === 'tri_wave' ? 0.14 * Math.sin(simTimeSec * 0.9) : 0;
    const biasG =
      profileId === 'truth_g'
        ? 0.2
        : profileId === 'equilibrium'
          ? 0.12
          : profileId === 'tri_wave'
            ? 0.14 * Math.sin(simTimeSec * 0.9 + 2.094)
            : 0;
    const biasB = profileId === 'focus_b' ? 0.22 : profileId === 'tri_wave' ? 0.14 * Math.sin(simTimeSec * 0.9 + 4.188) : 0;

    const rawR = clamp((baseBands.theta * 0.62 + baseBands.gamma * 0.38 + waveR + biasR) * rGain + this.rPulse, 0.05, 1);
    const rawG = clamp((baseBands.alpha * 0.78 + (1 - perturbation) * 0.22 + waveG + biasG) * gGain + this.gPulse, 0.05, 1);
    const rawB = clamp((baseBands.beta * 0.72 + baseBands.alpha * 0.28 + waveB + biasB) * bGain + this.bPulse, 0.05, 1);

    const eegBands: EegBandState = {
      delta: clamp(baseBands.delta * (0.9 + 0.1 * rawG), 0.05, 1),
      theta: clamp(rawR * 0.75 + baseBands.theta * 0.25, 0.05, 1),
      alpha: clamp(rawG * 0.8 + baseBands.alpha * 0.2, 0.05, 1),
      beta: clamp(rawB * 0.78 + baseBands.beta * 0.22, 0.05, 1),
      gamma: clamp((rawR * 0.52 + rawB * 0.48) * 0.65 + baseBands.gamma * 0.35, 0.05, 1),
    };

    const rgbSynchroVector: [number, number, number] = [
      clamp(0.32 + rawR * 1.08 + perturbation * 0.25, 0.25, 1.55),
      clamp(0.32 + rawG * 1.08 * (1 - perturbation * 0.35), 0.25, 1.55),
      clamp(0.32 + rawB * 1.12, 0.25, 1.55),
    ];

    const mean = (rawR + rawG + rawB) / 3;
    const disp = (Math.abs(rawR - mean) + Math.abs(rawG - mean) + Math.abs(rawB - mean)) / 3;
    const balancePct = clamp(Math.round((1 - disp * 0.85) * 100 * (1 - perturbation * 0.3)), 35, 100);

    let polarityDrive = 0;
    if (profileId === 'equilibrium') polarityDrive = clamp((rawR - rawB) * 0.35 * (1 - rawG * 0.5), -0.28, 0.28);
    else if (profileId === 'creativity_r') polarityDrive = clamp(0.48 + rawR * 0.45 - rawB * 0.15, 0.38, 1);
    else if (profileId === 'truth_g') polarityDrive = clamp((rawR - rawB) * 0.25, -0.22, 0.22);
    else if (profileId === 'focus_b') polarityDrive = clamp(-0.42 - rawB * 0.45 + rawR * 0.15, -1, -0.36);
    else polarityDrive = clamp(Math.sin(simTimeSec * 0.85) * 0.78 + (rawR - rawB) * 0.22, -1, 1);

    const motionPenalty = (100 - somaticStabilityPct) * 0.32;
    const cogLoadPct = clamp(
      Math.round(
        eegBands.beta * 36 + eegBands.gamma * 30 + eegBands.theta * 18 - eegBands.alpha * 18 + perturbation * 35 + motionPenalty
      ),
      8,
      99
    );

    const phaseCoherencePct = clamp(Math.round(52 + rawG * 44 - perturbation * 28), 48, 100);
    const dominantFrequencyHz =
      rawR > rawG && rawR > rawB ? 6.8 + rawR * 4.2 : rawG >= rawB ? 10.4 + rawG * 2.4 : 16.5 + rawB * 6.5;

    const contractPhase: ContractPhaseId =
      perturbation > 0.42 ? 'LITTERAE' : perturbation > 0.06 || cogLoadPct > 78 ? 'SATIS' : 'EPISTULA';
    const asIfTunnelState: AsIfTunnelStateId =
      perturbation > 0.35 ? 'NOT_YET' : perturbation > 0.05 || cogLoadPct > 74 ? 'CONVERGING' : 'LOCKED';

    this.historyR = [...this.historyR.slice(1), rawR];
    this.historyG = [...this.historyG.slice(1), rawG];
    this.historyB = [...this.historyB.slice(1), rawB];

    const rgbMode: RgbCognitiveModeId =
      profileId === 'creativity_r'
        ? 'CREATIVITY'
        : profileId === 'truth_g'
          ? 'TRUTH'
          : profileId === 'focus_b'
            ? 'FOCUS'
            : 'BIO_SYNC';

    const token = `as[core::${profileId}#${String(this.seq % 10000).padStart(4, '0')}]`;
    const sealPayload = `${token}|R=${rawR.toFixed(3)}|G=${rawG.toFixed(3)}|B=${rawB.toFixed(3)}|POL=${polarityDrive.toFixed(2)}|PHASE=${contractPhase}`;
    const sha256FrameSeal = sha256Hex(sealPayload);

    return {
      frameSequenceId: this.seq,
      asCoreToken: token,
      profileId,
      rgbMode,
      redChannelCreativity: rawR,
      greenChannelTruth: rawG,
      blueChannelFocus: rawB,
      rgbSynchroVector,
      rgbChromaticBalancePct: balancePct,
      eegBands,
      dominantFrequencyHz,
      phaseCoherencePct,
      cognitiveLoadPct: cogLoadPct,
      blockMindPolarityDrive: polarityDrive,
      contractPhase,
      asIfTunnelState,
      historyR: this.historyR,
      historyG: this.historyG,
      historyB: this.historyB,
      sha256FrameSeal,
    };
  }
}

export function createInitialAsCoreFrame(): AsCoreRgbBiometricFrame {
  return {
    frameSequenceId: 1,
    asCoreToken: 'as[core::equilibrium#0001]',
    profileId: 'equilibrium',
    rgbMode: 'FOCUS',
    redChannelCreativity: 0.48,
    greenChannelTruth: 0.82,
    blueChannelFocus: 0.86,
    rgbSynchroVector: [0.48, 1.12, 1.32],
    rgbChromaticBalancePct: 94,
    eegBands: { delta: 0.25, theta: 0.48, alpha: 0.68, beta: 0.74, gamma: 0.42 },
    dominantFrequencyHz: 18.2,
    phaseCoherencePct: 92,
    cognitiveLoadPct: 32,
    blockMindPolarityDrive: 0.0,
    contractPhase: 'EPISTULA',
    asIfTunnelState: 'LOCKED',
    historyR: Array(48).fill(0.48),
    historyG: Array(48).fill(0.82),
    historyB: Array(48).fill(0.86),
    sha256FrameSeal: 'a5c09e00112233445566778899aabbccddeeff00112233445566778899aabbcc',
  };
}
