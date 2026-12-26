import { EegBandState } from '../types/axiom';
import { sha256Hex } from './cryptoService';

export interface OdmDomainSpec {
  id: string;
  scope: string;
  activeModule: string;
  gateContract: string;
  deferredTarget: string;
}

export const ODM_DOMAINS: OdmDomainSpec[] = [
  { id: 'DOM-01', scope: 'Hardware & Sensors', activeModule: 'Guarded status allowlist', gateContract: 'Explicit action consent', deferredTarget: 'TermuxHardwareBridge' },
  { id: 'DOM-02', scope: 'Connectivity & Radio', activeModule: 'Air-gapped local loopback', gateContract: 'Zero outbound access', deferredTarget: 'OmniChannelServer' },
  { id: 'DOM-03', scope: 'Audio & Media', activeModule: 'Needle DSP & 7-Band FFT', gateContract: 'Probe only without mutation', deferredTarget: 'MultiModalExtractorTriage' },
  { id: 'DOM-04', scope: 'Messaging & Contacts', activeModule: 'Serenity & Poise isolation', gateContract: 'Zero inbox or clipboard reads', deferredTarget: 'KnowledgeVaultRAG' },
  { id: 'DOM-05', scope: 'Apps & System Actions', activeModule: 'Gate controller & simulator', gateContract: 'Blocked when status is off', deferredTarget: 'CactusRuntimeEngine' },
];

export type SonicSoundSwapModeId = 'prismatic_swap' | 'chroma_cascade' | 'quantum_resonance';

export const SONIC_SWAP_MODES: { id: SonicSoundSwapModeId; title: string; subtitle: string }[] = [
  { id: 'prismatic_swap', title: 'Prismatic Spectrum Swap', subtitle: '7-Band POT-FFT Audio ⇄ 7-Color Iridescent O-Ring Ribbons' },
  { id: 'chroma_cascade', title: 'Chroma Synesthesia Cascade', subtitle: 'Harmonic Hz Phase Transfer ⇄ Bioluminescent Petal Waves' },
  { id: 'quantum_resonance', title: 'Quantum O-Ring Resonance', subtitle: 'Sonic Tension String Transfer ⇄ Dual-Lip Rainbow Torus' },
];

export interface CenterFileLineNode {
  lineCode: string;
  fileLineRef: string;
  thoughtTitle: string;
  liveVerdict: string;
  isKnowableAndLocked: boolean;
  isAtlasRedAlert: boolean;
}

export interface AtlasKnowabilityState {
  rgbKnowable: boolean;
  frqKnowable: boolean;
  atlasLostPath: boolean;
  orIfLieDetected: boolean;
  asAtlasRedActive: boolean;
  selectedLineCode: string;
  odmGateOn: boolean;
  lastOdmCommand: string;
  lastOdmOutput: string;
  sonicSwapMode: SonicSoundSwapModeId;
  sonicSwapCount: number;
  fftBands: { label: string; value: number }[];
  centerSpineLines: CenterFileLineNode[];
  spineSealSha256: string;
}

export const ODM_ALLOWLIST_COMMANDS = ['STATUS', 'PREFLIGHT', 'TEST', 'HEALTH'];

export function evaluateAtlasOdmState(params: {
  prev: AtlasKnowabilityState;
  eegBands: EegBandState;
  simTimeSec: number;
  perturbation: number;
  glslGateTrue: boolean;
  checkPassTrueOnly: boolean;
}): AtlasKnowabilityState {
  const { prev, eegBands, simTimeSec, perturbation, glslGateTrue, checkPassTrueOnly } = params;
  const asAtlasRedActive =
    !prev.rgbKnowable || !prev.frqKnowable || prev.atlasLostPath || prev.orIfLieDetected || !glslGateTrue || !checkPassTrueOnly;

  const fftBands = [
    { label: 'SUB', value: Math.min(1, Math.max(0.08, eegBands.delta * 0.9 + 0.08 * Math.sin(simTimeSec * 2.1))) },
    { label: 'BASS', value: Math.min(1, Math.max(0.1, eegBands.theta * 0.85 + 0.1 * Math.cos(simTimeSec * 2.9))) },
    { label: 'L-MID', value: Math.min(1, Math.max(0.12, (eegBands.theta + eegBands.alpha) * 0.5 + 0.09 * Math.sin(simTimeSec * 3.4))) },
    { label: 'MID', value: Math.min(1, Math.max(0.15, eegBands.alpha * 0.95 + 0.08 * Math.cos(simTimeSec * 4.1))) },
    { label: 'U-MID', value: Math.min(1, Math.max(0.12, eegBands.beta * 0.88 + 0.1 * Math.sin(simTimeSec * 4.8))) },
    { label: 'PRES', value: Math.min(1, Math.max(0.1, (eegBands.beta + eegBands.gamma) * 0.48 + 0.08 * Math.cos(simTimeSec * 5.2))) },
    { label: 'BRIL', value: Math.min(1, Math.max(0.08, eegBands.gamma * 0.9 + 0.07 * Math.sin(simTimeSec * 6.0))) },
  ];

  const centerSpineLines: CenterFileLineNode[] = [
    {
      lineCode: 'L0',
      fileLineRef: 'odm_stack_ctl.sh:1',
      thoughtTitle: 'Loopback Gate Controller',
      liveVerdict: prev.odmGateOn ? 'GATE ON · Allowlist Ready' : 'GATE OFF · Execution Blocked',
      isKnowableAndLocked: prev.odmGateOn,
      isAtlasRedAlert: !prev.odmGateOn,
    },
    {
      lineCode: 'L1',
      fileLineRef: 'ShieldLowstackPolicy.ts:42',
      thoughtTitle: 'Zero-Egress Local Path Gate',
      liveVerdict: checkPassTrueOnly ? 'check:pass:true_only' : 'EGRESS FAULT DETECTED',
      isKnowableAndLocked: checkPassTrueOnly,
      isAtlasRedAlert: !checkPassTrueOnly,
    },
    {
      lineCode: 'L2',
      fileLineRef: 'AtlasKnowability.ts:68',
      thoughtTitle: 'RGB & FRQ Knowability Probe',
      liveVerdict:
        prev.rgbKnowable && prev.frqKnowable
          ? 'RGB + FRQ KNOWABLE'
          : `${!prev.rgbKnowable ? 'RGB?' : ''} ${!prev.frqKnowable ? 'FRQ?' : ''} UNKNOWN`,
      isKnowableAndLocked: prev.rgbKnowable && prev.frqKnowable,
      isAtlasRedAlert: !prev.rgbKnowable || !prev.frqKnowable,
    },
    {
      lineCode: 'L3',
      fileLineRef: 'RegisterHygiene.ts:0x200F',
      thoughtTitle: 'Pre-Emission Tension Clamp',
      liveVerdict: perturbation < 0.25 ? '0x200F Nominal' : `Perturbation ${perturbation.toFixed(2)}`,
      isKnowableAndLocked: perturbation < 0.25 && !prev.orIfLieDetected,
      isAtlasRedAlert: prev.orIfLieDetected || perturbation >= 0.45,
    },
    {
      lineCode: 'L4',
      fileLineRef: 'AsAtlasSentinel.ts:112',
      thoughtTitle: 'Wayfinder Path Lock',
      liveVerdict: asAtlasRedActive ? 'AS ATLAS (RED) · Lost Path' : 'Path Anchored · Locked',
      isKnowableAndLocked: !asAtlasRedActive,
      isAtlasRedAlert: asAtlasRedActive,
    },
  ];

  return {
    ...prev,
    asAtlasRedActive,
    fftBands,
    centerSpineLines,
    spineSealSha256: sha256Hex(
      `SPINE|RGB=${prev.rgbKnowable}|FRQ=${prev.frqKnowable}|LOST=${prev.atlasLostPath}|LIE=${prev.orIfLieDetected}|GATE=${prev.odmGateOn}|SWAP=${prev.sonicSwapCount}`
    ).slice(0, 16),
  };
}

export function createInitialAtlasOdmState(): AtlasKnowabilityState {
  const base: AtlasKnowabilityState = {
    rgbKnowable: true,
    frqKnowable: true,
    atlasLostPath: false,
    orIfLieDetected: false,
    asAtlasRedActive: false,
    selectedLineCode: 'L2',
    odmGateOn: true,
    lastOdmCommand: 'STATUS',
    lastOdmOutput: 'STEELS-ODM-TOPOLOGY-v1 · 5/5 domains air-gapped · loopback 127.0.0.1:8420',
    sonicSwapMode: 'prismatic_swap',
    sonicSwapCount: 1,
    fftBands: [],
    centerSpineLines: [],
    spineSealSha256: 'a1b2c3d4e5f60718',
  };
  return evaluateAtlasOdmState({
    prev: base,
    eegBands: { delta: 0.25, theta: 0.48, alpha: 0.68, beta: 0.74, gamma: 0.42 },
    simTimeSec: 0,
    perturbation: 0,
    glslGateTrue: true,
    checkPassTrueOnly: true,
  });
}

export interface SpectSensorPathState {
  id: string;
  shortCode: string;
  title: string;
  sourceUri: string;
  columnRef: string;
  primaryReadout: string;
  signalNormalized: number;
  driftIntensity: number;
  sampleRateHz: number;
  latencyMs: number;
  sha256Verified: boolean;
  packetDigestHex: string;
  statusLabel: string;
  history: number[];
}

export function createInitialSensorPaths(): SpectSensorPathState[] {
  const defs = [
    ['PATH-01', 'SY4-EEG', 'SY4-EEG 5-Band Spectral Bus', 'sensor://sy4-eeg/5-band-fft', 'spect_room_records.dominant_band', '18.2 Hz · Coherence 92%', 60, 0.42],
    ['PATH-02', 'as[core]', 'as[core] Tri-Chromatic RGB Stream', 'sensor://as-core/rgb-synchro', 'spect_room_records.biometric_drift_log', 'R:0.48 G:0.82 B:0.86', 30, 0.55],
    ['PATH-03', 'IMU-6DOF', 'Somatic Accelerometer & Gyro IMU', 'sensor://hardware-imu/accel-gyro', 'spect_room_records.inverted_stability_index', '1.00 G · 0.02 rad/s (96%)', 60, 0.38],
    ['PATH-04', 'GLSL-PIPE', '3D Hex-Reflex Raymarch Telemetry', 'sensor://glsl-pipe/frame-telemetry', 'spect_room_records.inverted_frame_rate', '60.2 Hz Inv · 16.6 ms', 60, 0.66],
    ['PATH-05', 'CRIT-DRIFT', 'Unicritic Drift & Continuity Gate', 'sensor://unicritic/drift-interlock', 'spect_room_records.biometric_drift_intensity', '0.00 Drift · Score 96%', 30, 0.48],
    ['PATH-06', 'ROOM-SHA', 'SHA-256 Seal & Local Vault Sink', 'localstorage://sy4_eeg_blockmind_vault_v1', 'spect_room_records.sha256_digest', 'VERIFIED · check:pass:true_only', 30, 0.62],
  ] as const;

  return defs.map(([id, shortCode, title, sourceUri, columnRef, primaryReadout, rate, lat], idx) => ({
    id,
    shortCode,
    title,
    sourceUri,
    columnRef,
    primaryReadout,
    signalNormalized: 0.72 + idx * 0.03,
    driftIntensity: 0,
    sampleRateHz: rate,
    latencyMs: lat,
    sha256Verified: true,
    packetDigestHex: sha256Hex(`INIT|${id}|${idx}`),
    statusLabel: 'Nominal Lock',
    history: Array.from({ length: 36 }, (_, i) => Math.min(0.96, Math.max(0.15, 0.72 + idx * 0.03 + Math.sin(i * 0.3 + idx) * 0.08))),
  }));
}
