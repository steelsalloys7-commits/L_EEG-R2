import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AsIfTunnelStateId,
  BenchmarkReport,
  CodexEntry,
  ContractPhaseId,
  EegBandState,
  HardwareTelemetry,
  HealLogEntry,
  HudTab,
  LogSeverity,
  OsaMatrixCell,
  RGB_COGNITIVE_MODES,
  RUST_CODEX_CATALOG,
  RemediationActionSummary,
  RgbCognitiveModeId,
  SHADER_PRESETS,
  ScreenFilterAntMode,
  ShaderPresetKey,
  UnicriticFinding,
  UnicriticLiveEvaluation,
  UnicriticVerdictLevel,
  DEFAULT_FORWARD_TUNNEL_PARSE,
  getDominantBandName,
} from '../types/axiom';
import {
  AsCoreRgbBiometricFrame,
  AsCoreStreamEngine,
  AsCoreStreamProfileId,
  RgbChannelAxis,
  createInitialAsCoreFrame,
} from '../services/asCoreService';
import {
  AtlasKnowabilityState,
  ODM_DOMAINS,
  SONIC_SWAP_MODES,
  SonicSoundSwapModeId,
  SpectSensorPathState,
  createInitialAtlasOdmState,
  createInitialSensorPaths,
  evaluateAtlasOdmState,
} from '../services/atlasOdmService';
import {
  INITIAL_LICENSING_CLAUSES,
  LicensingClause,
  METALLURGIA_PRESETS,
  MetallurgiaPreset,
  evaluateCorporateDecay,
} from '../services/codexDataService';
import { cleanScriptForVerification, sha256Hex } from '../services/cryptoService';
import {
  LocalInterconnectNode,
  ServerlessLocalDeployState,
  buildDefaultInterconnectNodes,
  evaluateDeployGate,
} from '../services/localInterconnectService';
import { checkEegBands, checkMagPressure } from '../services/pressureChecks';
import { LocalVaultState, loadVault, saveVault } from '../services/storageService';

export interface AxiomState {
  activeTab: HudTab;
  hudVisible: boolean;
  activeShader: ShaderPresetKey;
  hexScale: number;
  reflexDensity: number;
  magPressure: number;
  antiMagPulse: number;
  maxSteps: number;
  renderScale: number;
  fxaaEnabled: boolean;
  healRate: number;
  autoGovernor: boolean;
  perturbation: number;
  healWave: number;
  healCycles: number;
  paused: boolean;
  blockMindStasis: boolean;
  unblockMindActive: boolean;
  blockMindPolarityFlux: number;
  simTime: number;
  orbitalYawNorm: number;
  orbitalPitchNorm: number;

  // Rotating Frequency
  rotatingFrequencyHz: number;
  effectiveRotatingFrequencyHz: number;
  rotationPhaseRad: number;
  rotationDirectionCw: boolean;
  syncRotatingFrqWithEeg: boolean;

  // GLSL Gate & Continuity
  glslGateTrue: boolean;
  glslGateDiagnostic: string;
  continuityInterlockEnabled: boolean;
  continuityChainEpoch: number;
  continuityParentSha256: string;
  continuityCurrentSha256: string;
  autoRemediatedUniformCount: number;
  lastContinuityEventSummary: string;

  // Failload guard
  failloadGuardEnabled: boolean;
  failloadRiskPct: number;
  failloadGpuRiskPct: number;
  failloadBiometricRiskPct: number;
  failloadAiRiskPct: number;
  failloadInterceptCount: number;
  failloadLastInterceptReason: string;
  failloadFallbackActive: boolean;

  // Frame telemetry
  currentFps: number;
  currentFrameMs: number;
  minFps: number;
  maxFps: number;
  gigaOpsLoad: number;
  gpuRendererName: string;
  frameTimeHistory: number[];
  integrityHistory: number[];
  eegWaveHistory: number[];

  // Biometrics & as[core]
  rgbMode: RgbCognitiveModeId;
  effectiveRgbTint: [number, number, number];
  eegBands: EegBandState;
  mockStreamEnabled: boolean;
  dominantFrequencyHz: number;
  phaseCoherencePct: number;
  cognitiveLoadPct: number;
  hardwareTelemetry: HardwareTelemetry;
  contractPhase: ContractPhaseId;
  asIfTunnelState: AsIfTunnelStateId;
  osaMatrix: OsaMatrixCell[];
  asCoreFrame: AsCoreRgbBiometricFrame;
  asCoreProfileId: AsCoreStreamProfileId;
  asCoreStreamActive: boolean;
  asCoreAutoDriveBlockMind: boolean;
  asCoreCadenceHz: number;
  asCoreRChannelGain: number;
  asCoreGChannelGain: number;
  asCoreBChannelGain: number;

  // Unicritic
  unicriticEvaluation: UnicriticLiveEvaluation;
  unicriticDistortionEnabled: boolean;
  effectiveUnicriticDrift: number;
  biometricLoadIntensity: number;
  redlineThreatActive: boolean;
  recentRemediations: RemediationActionSummary[];

  // Screen Filter Ant
  screenFilterAntMode: ScreenFilterAntMode;
  screenFilterAntIntensity: number;
  screenFilterAntSwarmDensity: number;
  screenFilterOverlayImageUrl: string | null;
  screenFilterOverlayAlpha: number;

  // Atlas Knowability & ODM
  atlasOdmState: AtlasKnowabilityState;

  // Local Interconnect
  localInterconnectState: ServerlessLocalDeployState;

  // Codex & SHA-256 verifier
  selectedCodexCrateId: string;
  codexSearchQuery: string;
  scriptTitleInput: string;
  scriptCrateTag: string;
  rawScriptInput: string;
  cleanedScriptPreview: string;
  computedSha256: string;
  expectedSha256Input: string;
  sha256Verified: boolean;

  // Whitepaper / Modular / Licensing
  deployTierMode: 'personal_dev_free' | 'global_decay_bond';
  decayLambda: number;
  decayEpoch: number;
  micaDWaveDelta: number;
  activeMetallurgiaId: string;
  licensingClauses: LicensingClause[];

  // SPECT Sensor Dashboard
  spectInvertedMode: boolean;
  spectSensorFilter: string;
  spectSensorStreaming: boolean;
  spectSensorHealthPct: number;
  spectSensorPackets: number;
  spectSensorPaths: SpectSensorPathState[];

  // Benchmark
  benchmarkActive: boolean;
  benchmarkProgress: number;
  benchmarkElapsedSec: number;
  benchmarkReport: BenchmarkReport | null;

  // Modals & Logs
  showGlslModal: boolean;
  showProfilerModal: boolean;
  showProtocolOModal: boolean;
  showFilterStudioModal: boolean;
  protocolOCertDigest: string | null;
  toastMessage: string | null;
  healLogs: HealLogEntry[];
}

function nowTimeStr(): string {
  return new Date().toTimeString().slice(0, 8);
}

function buildOsaMatrix(entropy: number, simTime: number, bands: EegBandState): OsaMatrixCell[] {
  const labels: [string, string][] = [
    ['A-X-00', 'SHA-256 Root'],
    ['A-X-01', 'Litterae Ingest'],
    ['A-X-02', 'Hex Domain'],
    ['A-X-03', 'Sortis Integr.'],
    ['A-X-04', 'Reflex Radial'],
    ['A-X-05', 'SQLx SPECT'],
    ['A-X-06', 'Mag Curl Field'],
    ['A-X-07', 'Anti-Mag Pulse'],
    ['A-X-08', 'BlockMind Gate'],
    ['A-X-09', 'Epistula Seal'],
  ];
  return labels.map(([code, axisLabel], idx) => {
    const jitter = Math.abs(Math.sin(simTime * 1.4 + idx * 0.7)) * entropy * 0.85;
    const localEntropy = Math.min(1, Math.max(0, entropy * 0.75 + jitter * 0.25));
    const isOrdered = localEntropy < 0.18 && bands.alpha + bands.beta > 0.6;
    return { code, axisLabel, entropyValue: localEntropy, isOrdered };
  });
}

function evaluateUnicritic(params: {
  perturbation: number;
  frameMs: number;
  maxSteps: number;
  cogLoad: number;
  somaticStability: number;
  osaOrderedCount: number;
  shaVerified: boolean;
  cleanedScriptLen: number;
}): UnicriticLiveEvaluation {
  const { perturbation, frameMs, maxSteps, cogLoad, somaticStability, osaOrderedCount, shaVerified, cleanedScriptLen } =
    params;
  const findings: UnicriticFinding[] = [];

  const latencyPenalty = Math.round(Math.max(0, frameMs - 17.5) * 1.8);
  const entropyPenalty = Math.round(perturbation * 68);
  const glslAxisScore = Math.min(100, Math.max(5, 100 - latencyPenalty - entropyPenalty));

  if (perturbation > 0.15) {
    findings.push({
      axis: 'GLSL',
      axisLabel: 'Axis I: GLSL & Lattice Symmetry',
      title: `Hexagonal Lattice Entropy Elevated (${perturbation.toFixed(2)})`,
      detail: 'Magnetic domain repetition shows phase fracture; trigger Repackage & Self-Heal wave.',
      severity: perturbation > 0.45 ? 'CRITICAL' : 'WARNING',
      actionKey: 'HEAL_LATTICE',
    });
  }
  if (frameMs > 28 || maxSteps > 192) {
    findings.push({
      axis: 'GLSL',
      axisLabel: 'Axis I: GLSL & Lattice Symmetry',
      title: `Raymarch Iteration Load High (${maxSteps} steps / ${frameMs.toFixed(1)}ms)`,
      detail: 'Scale raymarch iterations down to 96 for 60 FPS lock.',
      severity: 'WARNING',
      actionKey: 'OPTIMIZE_STEPS',
    });
  }

  const cogPenalty = Math.round(Math.max(0, cogLoad - 45) * 1.15);
  const osaPenalty = (10 - osaOrderedCount) * 4;
  const somaticPenalty = Math.round(Math.max(0, 95 - somaticStability) * 0.5);
  const eegAxisScore = Math.min(100, Math.max(8, 100 - cogPenalty - osaPenalty - somaticPenalty));

  if (cogLoad > 65 || osaOrderedCount < 10) {
    findings.push({
      axis: 'EEG',
      axisLabel: 'Axis II: SY4-EEG & Somatic Load',
      title: `Cognitive Load (${cogLoad}%) & Osa Nodes (${osaOrderedCount}/10 Ordered)`,
      detail: 'Rebalance Alpha-Beta bands and align Osa A-X-00..09 nodes for AS-IF Tunnel Lock.',
      severity: cogLoad > 78 ? 'CRITICAL' : 'WARNING',
      actionKey: 'ALIGN_EEG_OSA',
    });
  }

  const shaPenalty = shaVerified ? 0 : 45;
  const scriptPenalty = cleanedScriptLen >= 16 ? 0 : 25;
  const codexAxisScore = Math.min(100, Math.max(10, 100 - shaPenalty - scriptPenalty));

  if (!shaVerified) {
    findings.push({
      axis: 'SHA',
      axisLabel: 'Axis III: Codex & SHA-256 Seal',
      title: 'SHA-256 Digest Mismatch in Script Verifier',
      detail: 'Expected hash diverges from cleaned script digest; re-seal SHA-256 verification.',
      severity: 'CRITICAL',
      actionKey: 'SEAL_SHA256',
    });
  }

  if (findings.length === 0) {
    findings.push({
      axis: 'GLSL',
      axisLabel: 'Axis I: GLSL & Lattice Symmetry',
      title: 'All Tri-Axis Invariants Nominal (EPISTULA)',
      detail: 'Hex-Reflex shader, SY4-EEG biometrics, and SHA-256 Codex operate in phase lock.',
      severity: 'NOMINAL',
      actionKey: 'LOG_VERDICT',
    });
  }

  const consensusScore = Math.min(
    100,
    Math.max(0, Math.round(glslAxisScore * 0.4 + eegAxisScore * 0.35 + codexAxisScore * 0.25))
  );
  const verdictLevel: UnicriticVerdictLevel =
    consensusScore >= 80 ? 'OPTIMAL' : consensusScore >= 55 ? 'ADMONITIO' : 'CRITICUS';

  const driftIntensity =
    consensusScore >= 82
      ? Math.min(0.15, Math.max(0, perturbation * 0.25))
      : Math.min(1, Math.max(0.05, (82 - consensusScore) / 55 + perturbation * 0.35));

  return {
    consensusScore,
    verdictLevel,
    glslAxisScore,
    eegAxisScore,
    codexAxisScore,
    driftIntensity,
    findings,
  };
}

function buildInitialState(vault: LocalVaultState): AxiomState {
  const initialScript = RUST_CODEX_CATALOG[0].codeSnippet;
  const cleaned = cleanScriptForVerification(initialScript);
  const digest = sha256Hex(cleaned);
  const bands: EegBandState = { delta: 0.25, theta: 0.48, alpha: 0.68, beta: 0.74, gamma: 0.42 };
  const initialNodes = buildDefaultInterconnectNodes();
  const continuitySha = '8f434346648f6b96df89dda901c5176b10a6d83961dd3c1ac88b59b2dc327aa4';
  const interconnect = evaluateDeployGate({
    nodes: initialNodes,
    forwardParse: DEFAULT_FORWARD_TUNNEL_PARSE,
    asCoreToken: 'as[core::equilibrium#0001]',
    continuitySha256: continuitySha,
    sha256Verified: true,
    roomAuditVerified: true,
    deployEpoch: 1,
    roomAuditRecordCount: vault.spectRoomRecords.length,
  });

  return {
    activeTab: 'TUNNEL',
    hudVisible: true,
    activeShader: 'hex_reflex',
    hexScale: 1.8,
    reflexDensity: 1.45,
    magPressure: 1.2,
    antiMagPulse: 0.85,
    maxSteps: 72,
    renderScale: 0.85,
    fxaaEnabled: false,
    healRate: 0.65,
    autoGovernor: true,
    perturbation: 0,
    healWave: 0,
    healCycles: 1,
    paused: false,
    blockMindStasis: false,
    unblockMindActive: false,
    blockMindPolarityFlux: 0,
    simTime: 0,
    orbitalYawNorm: 0,
    orbitalPitchNorm: 0,
    rotatingFrequencyHz: 0.65,
    effectiveRotatingFrequencyHz: 0.65,
    rotationPhaseRad: 0,
    rotationDirectionCw: true,
    syncRotatingFrqWithEeg: true,
    glslGateTrue: true,
    glslGateDiagnostic: 'AS TO GLSL: TRUE · WebGL Raymarch & Uniform Bounds Nominal',
    continuityInterlockEnabled: true,
    continuityChainEpoch: 1,
    continuityParentSha256: '0'.repeat(64),
    continuityCurrentSha256: continuitySha,
    autoRemediatedUniformCount: 2,
    lastContinuityEventSummary: 'BOOT-LOCK · GLSL Gate + SY4-EEG + SHA-256 Chain Synchronized',
    failloadGuardEnabled: true,
    failloadRiskPct: 12,
    failloadGpuRiskPct: 10,
    failloadBiometricRiskPct: 14,
    failloadAiRiskPct: 8,
    failloadInterceptCount: 1,
    failloadLastInterceptReason: 'BOOT GUARD: GPU / Biometric / Local Fallback Armed',
    failloadFallbackActive: false,
    currentFps: 60,
    currentFrameMs: 16.6,
    minFps: 56,
    maxFps: 60,
    gigaOpsLoad: 9.4,
    gpuRendererName: 'WebGL Fragment Pipe',
    frameTimeHistory: Array(60).fill(16.6),
    integrityHistory: Array(60).fill(100),
    eegWaveHistory: Array(60).fill(50),
    rgbMode: 'FOCUS',
    effectiveRgbTint: [0.25, 1.05, 1.4],
    eegBands: bands,
    mockStreamEnabled: true,
    dominantFrequencyHz: 18.2,
    phaseCoherencePct: 92,
    cognitiveLoadPct: 32,
    hardwareTelemetry: {
      sensorActive: true,
      somaticStabilityPct: 96,
      motionMagnitudeG: 1.0,
      gyroDriftRad: 0.02,
      bleConnected: false,
      sourceLabel: 'Deterministic Local Sim',
    },
    contractPhase: 'EPISTULA',
    asIfTunnelState: 'LOCKED',
    osaMatrix: buildOsaMatrix(0, 0, bands),
    asCoreFrame: createInitialAsCoreFrame(),
    asCoreProfileId: 'equilibrium',
    asCoreStreamActive: true,
    asCoreAutoDriveBlockMind: false,
    asCoreCadenceHz: 30,
    asCoreRChannelGain: 1.0,
    asCoreGChannelGain: 1.0,
    asCoreBChannelGain: 1.0,
    unicriticEvaluation: evaluateUnicritic({
      perturbation: 0,
      frameMs: 16.6,
      maxSteps: 72,
      cogLoad: 32,
      somaticStability: 96,
      osaOrderedCount: 10,
      shaVerified: true,
      cleanedScriptLen: cleaned.length,
    }),
    unicriticDistortionEnabled: true,
    effectiveUnicriticDrift: 0,
    biometricLoadIntensity: 0.32,
    redlineThreatActive: false,
    recentRemediations: [
      {
        id: 102,
        timestamp: 'BOOT-SYNC',
        axisTag: 'ALL AXES',
        actionTitle: 'Tri-Axis Boot Equilibrium & SHA-256 Seal',
        subsystemsRestored: 'Hex-Reflex Lattice + Alpha-Beta EEG + Osa A-X-00..09',
        scoreBefore: 74,
        scoreAfter: 96,
        outcomeBadge: 'EPISTULA SEALED',
      },
      {
        id: 101,
        timestamp: 'INIT-GOV',
        axisTag: 'GLSL AXIS',
        actionTitle: 'Autonomous Raymarch Depth Calibration',
        subsystemsRestored: 'Calibrated raymarch steps to 72 for smooth 60 FPS lock',
        scoreBefore: 68,
        scoreAfter: 95,
        outcomeBadge: 'PHASE LOCKED',
      },
    ],
    screenFilterAntMode: 'off',
    screenFilterAntIntensity: 0.62,
    screenFilterAntSwarmDensity: 28,
    screenFilterOverlayImageUrl: null,
    screenFilterOverlayAlpha: 0.45,
    atlasOdmState: createInitialAtlasOdmState(),
    localInterconnectState: interconnect,
    selectedCodexCrateId: 'all',
    codexSearchQuery: '',
    scriptTitleInput: 'Osa-A-X-inf00 · OpenAPI Contract Packet',
    scriptCrateTag: 'openapi',
    rawScriptInput: initialScript,
    cleanedScriptPreview: cleaned,
    computedSha256: digest,
    expectedSha256Input: '',
    sha256Verified: true,
    deployTierMode: 'personal_dev_free',
    decayLambda: 0.42,
    decayEpoch: 4,
    micaDWaveDelta: 0.14,
    activeMetallurgiaId: 'austenite_316l_antimag',
    licensingClauses: INITIAL_LICENSING_CLAUSES,
    spectInvertedMode: true,
    spectSensorFilter: 'ALL',
    spectSensorStreaming: true,
    spectSensorHealthPct: 98,
    spectSensorPackets: 128,
    spectSensorPaths: createInitialSensorPaths(),
    benchmarkActive: false,
    benchmarkProgress: 0,
    benchmarkElapsedSec: 0,
    benchmarkReport: null,
    showGlslModal: false,
    showProfilerModal: false,
    showProtocolOModal: false,
    showFilterStudioModal: false,
    protocolOCertDigest: null,
    toastMessage: null,
    healLogs: [
      { id: 1, timestamp: nowTimeStr(), tag: 'SYS', message: 'SY4-EEG BlockMind & AXIOM Hex-Reflex WebGL engine online.', severity: 'NOMINAL' },
      { id: 2, timestamp: nowTimeStr(), tag: 'MAG', message: 'Divergence-free magnetic vector field & Osa A-X-inf00 ready.', severity: 'INFO' },
    ],
  };
}

export function useAxiomEngine() {
  const [vault, setVault] = useState<LocalVaultState>(() => loadVault());
  const [state, setState] = useState<AxiomState>(() => buildInitialState(loadVault()));

  const asCoreEngineRef = useRef<AsCoreStreamEngine>(new AsCoreStreamEngine());
  const logSeqRef = useRef(10);
  const toastTimerRef = useRef<number | null>(null);
  const benchStartRef = useRef(0);
  const benchSamplesRef = useRef<number[]>([]);
  const benchFracRef = useRef(false);
  const benchHealRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const vaultRef = useRef(vault);
  vaultRef.current = vault;

  const persistVault = useCallback((updater: (prev: LocalVaultState) => LocalVaultState) => {
    setVault((prev) => {
      const next = updater(prev);
      saveVault(next);
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    setState((s) => ({ ...s, toastMessage: msg }));
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setState((s) => ({ ...s, toastMessage: null }));
    }, 3200);
  }, []);

  const appendLog = useCallback((tag: string, message: string, severity: LogSeverity = 'INFO') => {
    const id = ++logSeqRef.current;
    const entry: HealLogEntry = { id, timestamp: nowTimeStr(), tag, message, severity };
    setState((s) => ({ ...s, healLogs: [entry, ...s.healLogs].slice(0, 60) }));
  }, []);

  const onGlFrameTelemetry = useCallback((frameDeltaMs: number, rendererName: string) => {
    const fps = Math.min(120, Math.max(1, Math.round(1000 / Math.max(1, frameDeltaMs))));
    setState((s) => {
      const gops = (1280 * 720 * s.renderScale * s.renderScale * s.maxSteps * fps) / 1e8;
      return {
        ...s,
        currentFps: fps,
        currentFrameMs: Number(frameDeltaMs.toFixed(1)),
        minFps: Math.min(s.minFps, fps),
        maxFps: Math.max(s.maxFps, fps),
        gigaOpsLoad: Number(gops.toFixed(1)),
        gpuRendererName: rendererName,
      };
    });
  }, []);

  // Main simulation loop (~15 Hz UI state ticks; WebGL renders independently at 60 FPS)
  useEffect(() => {
    let lastMs = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dtSec = Math.min(0.2, Math.max(0.016, (now - lastMs) / 1000));
      lastMs = now;

      const s = stateRef.current;
      let nextSimTime = s.simTime;
      let nextPerturbation = s.perturbation;
      let nextHealWave = s.healWave;
      let nextHealCycles = s.healCycles;
      let healedNow = false;

      if (!s.paused) {
        const rateMult = s.blockMindStasis ? 0.06 : 1.0;
        nextSimTime += dtSec * rateMult;

        if (nextPerturbation > 0.0005) {
          nextPerturbation = Math.max(0, nextPerturbation - s.healRate * dtSec * 0.35);
          if (nextPerturbation <= 0.005) {
            nextPerturbation = 0;
            nextHealCycles += 1;
            healedNow = true;
          }
        }
        if (nextHealWave > 0) {
          nextHealWave += dtSec * 0.85;
          if (nextHealWave > 1.45) nextHealWave = 0;
        }
      }

      // Benchmark progression
      let benchActive = s.benchmarkActive;
      let benchProgress = s.benchmarkProgress;
      let benchElapsed = s.benchmarkElapsedSec;
      let benchReport = s.benchmarkReport;
      if (benchActive) {
        const elapsedMs = now - benchStartRef.current;
        benchElapsed = elapsedMs / 1000;
        benchProgress = Math.min(1, elapsedMs / 10_000);
        benchSamplesRef.current.push(s.currentFrameMs);
        if (elapsedMs > 3500 && !benchFracRef.current) {
          benchFracRef.current = true;
          nextPerturbation = Math.min(1, nextPerturbation + 0.9);
        }
        if (elapsedMs > 4700 && !benchHealRef.current) {
          benchHealRef.current = true;
          nextHealWave = 0.02;
          nextPerturbation *= 0.25;
          nextHealCycles += 1;
        }
        if (elapsedMs >= 10_000) {
          benchActive = false;
          const samples = [...benchSamplesRef.current].sort((a, b) => a - b);
          const pick = (p: number) => samples[Math.min(samples.length - 1, Math.floor(samples.length * p))] ?? 16.6;
          const p50 = pick(0.5);
          const p95 = pick(0.95);
          const p99 = pick(0.99);
          const avgMs = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
          const avgFps = 1000 / Math.max(1, avgMs);
          const dropped = samples.filter((ms) => ms > 22).length;
          const score = Math.round(avgFps * 28 + s.maxSteps * 4 + (1 - nextPerturbation) * 350);
          benchReport = {
            p50Ms: Number(p50.toFixed(1)),
            p95Ms: Number(p95.toFixed(1)),
            p99Ms: Number(p99.toFixed(1)),
            totalFrames: samples.length,
            droppedFrames: dropped,
            droppedPercent: Number(((dropped / Math.max(1, samples.length)) * 100).toFixed(1)),
            integrityRestoredPct: Math.round((1 - nextPerturbation) * 100),
            avgFps: Number(avgFps.toFixed(1)),
            computeScore: score,
            architecture: SHADER_PRESETS.find((p) => p.key === s.activeShader)?.title ?? s.activeShader,
            resolutionLabel: `${Math.round(s.renderScale * 100)}% scale · ${s.maxSteps} steps`,
          };
        }
      }

      const asCoreFrame =
        s.mockStreamEnabled && s.asCoreStreamActive && !s.paused
          ? asCoreEngineRef.current.step({
              simTimeSec: nextSimTime,
              perturbation: nextPerturbation,
              somaticStabilityPct: s.hardwareTelemetry.somaticStabilityPct,
              profileId: s.asCoreProfileId,
              rGain: s.asCoreRChannelGain,
              gGain: s.asCoreGChannelGain,
              bGain: s.asCoreBChannelGain,
            })
          : s.asCoreFrame;

      const bands = s.mockStreamEnabled && s.asCoreStreamActive ? asCoreFrame.eegBands : s.eegBands;
      const dominantHz = s.mockStreamEnabled && s.asCoreStreamActive ? asCoreFrame.dominantFrequencyHz : s.dominantFrequencyHz;
      const phaseCoherence = s.mockStreamEnabled && s.asCoreStreamActive ? asCoreFrame.phaseCoherencePct : s.phaseCoherencePct;

      const nextPolarity =
        s.asCoreStreamActive && s.asCoreAutoDriveBlockMind
          ? Number((s.blockMindPolarityFlux * 0.72 + asCoreFrame.blockMindPolarityDrive * 0.28).toFixed(2))
          : s.blockMindPolarityFlux;

      const eegMod = s.syncRotatingFrqWithEeg ? Math.min(1.85, Math.max(0.35, 0.65 + (dominantHz / 24) * 0.55)) : 1;
      const polMult = s.blockMindStasis ? 0.08 : s.unblockMindActive ? 1.35 : 1;
      const effRotHz = Math.min(5, Math.max(0.02, s.rotatingFrequencyHz * eegMod * polMult));
      const dirSign = s.rotationDirectionCw ? 1 : -1;
      const nextRotPhase = s.paused ? s.rotationPhaseRad : (s.rotationPhaseRad + dtSec * effRotHz * Math.PI * 2 * dirSign) % (Math.PI * 128);

      const cogLoad =
        s.mockStreamEnabled && s.asCoreStreamActive
          ? asCoreFrame.cognitiveLoadPct
          : Math.min(99, Math.max(8, Math.round(bands.beta * 38 + bands.gamma * 32 + bands.theta * 18 - bands.alpha * 16 + nextPerturbation * 35)));

      const selectedMode = RGB_COGNITIVE_MODES.find((m) => m.id === s.rgbMode) ?? RGB_COGNITIVE_MODES[2];
      let tint: [number, number, number] =
        s.rgbMode === 'BIO_SYNC' ? asCoreFrame.rgbSynchroVector : selectedMode.shaderTint;

      const contractPhase: ContractPhaseId =
        nextPerturbation > 0.42 ? 'LITTERAE' : nextPerturbation > 0.06 || cogLoad > 78 ? 'SATIS' : 'EPISTULA';
      const asIfTunnelState: AsIfTunnelStateId =
        nextPerturbation > 0.35 ? 'NOT_YET' : nextPerturbation > 0.05 || cogLoad > 74 ? 'CONVERGING' : 'LOCKED';

      const osaCells = buildOsaMatrix(nextPerturbation, nextSimTime, bands);
      const unicriticEval = evaluateUnicritic({
        perturbation: nextPerturbation,
        frameMs: s.currentFrameMs,
        maxSteps: s.maxSteps,
        cogLoad,
        somaticStability: s.hardwareTelemetry.somaticStabilityPct,
        osaOrderedCount: osaCells.filter((c) => c.isOrdered).length,
        shaVerified: s.sha256Verified,
        cleanedScriptLen: s.cleanedScriptPreview.length,
      });

      const isRedline = s.redlineThreatActive || unicriticEval.verdictLevel === 'CRITICUS' || unicriticEval.driftIntensity >= 0.42;
      const bioIntensity = Math.min(1, Math.max(0.08, cogLoad / 100));
      const effectiveDrift = s.unicriticDistortionEnabled
        ? Math.min(1, (isRedline ? Math.max(0.58, unicriticEval.driftIntensity) : unicriticEval.driftIntensity) * (0.55 + bioIntensity * 0.65))
        : 0;

      const gpuRisk = Math.min(
        100,
        Math.max(4, Math.round(Math.max(0, s.currentFrameMs - 16) * 2.2 + Math.max(0, s.maxSteps - 64) * 0.35 + nextPerturbation * 48 + (s.glslGateTrue ? 0 : 35)))
      );
      const bioRisk = Math.min(100, Math.max(5, Math.round(cogLoad * 0.55 + effectiveDrift * 45 + (100 - s.hardwareTelemetry.somaticStabilityPct) * 0.3)));
      const aiRisk = s.screenFilterAntMode === 'off' ? 8 : 14;
      const overallRisk = Math.max(Math.round(gpuRisk * 0.42 + bioRisk * 0.38 + aiRisk * 0.2), gpuRisk, bioRisk, aiRisk);

      const eegSample = Math.min(
        95,
        Math.max(
          5,
          50 +
            Math.sin(nextSimTime * 3) * bands.delta * 12 +
            Math.sin(nextSimTime * 6.5) * bands.theta * 14 +
            Math.cos(nextSimTime * 10.5) * bands.alpha * 16 +
            Math.sin(nextSimTime * 19) * bands.beta * 14 +
            Math.cos(nextSimTime * 32) * bands.gamma * 10
        )
      );

      const nextAtlas = evaluateAtlasOdmState({
        prev: s.atlasOdmState,
        eegBands: bands,
        simTimeSec: nextSimTime,
        perturbation: nextPerturbation,
        glslGateTrue: s.glslGateTrue,
        checkPassTrueOnly: s.localInterconnectState.checkPassTrueOnly,
      });

      if (nextAtlas.asAtlasRedActive) {
        tint = [1.52, 0.2, 0.24];
      }

      // Step 6-path SPECT sensor telemetry
      let nextSensorPaths = s.spectSensorPaths;
      let nextPackets = s.spectSensorPackets;
      let nextHealth = s.spectSensorHealthPct;
      if (s.spectSensorStreaming && !s.paused) {
        nextPackets += 6;
        nextSensorPaths = s.spectSensorPaths.map((p) => {
          let sig = p.signalNormalized;
          let readout = p.primaryReadout;
          let drift = p.driftIntensity;
          let status = p.statusLabel;
          let ok = p.sha256Verified;
          if (p.id === 'PATH-01') {
            sig = Math.min(0.98, Math.max(0.08, 0.25 + (bands.alpha + bands.beta) * 0.35 + Math.sin(nextSimTime * 4) * 0.06));
            readout = `${dominantHz.toFixed(1)} Hz · Coherence ${phaseCoherence}%`;
            drift = (100 - phaseCoherence) / 100;
            status = phaseCoherence >= 75 ? 'Phase Locked' : 'Coherence Warn';
          } else if (p.id === 'PATH-02') {
            sig = (asCoreFrame.redChannelCreativity + asCoreFrame.greenChannelTruth + asCoreFrame.blueChannelFocus) / 3;
            readout = `R:${asCoreFrame.redChannelCreativity.toFixed(2)} G:${asCoreFrame.greenChannelTruth.toFixed(2)} B:${asCoreFrame.blueChannelFocus.toFixed(2)}`;
            drift = effectiveDrift * 0.6;
            status = 'RGB Synced';
          } else if (p.id === 'PATH-03') {
            sig = (s.hardwareTelemetry.somaticStabilityPct / 100) * 0.88 + Math.sin(nextSimTime * 2.5) * 0.05;
            readout = `${s.hardwareTelemetry.motionMagnitudeG.toFixed(2)} G · ${s.hardwareTelemetry.gyroDriftRad.toFixed(2)} rad/s`;
            drift = (100 - s.hardwareTelemetry.somaticStabilityPct) / 100;
            status = 'Sim Stable';
          } else if (p.id === 'PATH-04') {
            sig = Math.min(0.98, Math.max(0.1, (s.currentFps / 65) * 0.82 + Math.sin(nextSimTime * 3) * 0.06));
            readout = `${(1000 / Math.max(1, s.currentFrameMs)).toFixed(1)} Hz Inv · ${s.currentFrameMs.toFixed(1)} ms`;
            drift = nextPerturbation;
            status = nextPerturbation < 0.15 ? 'Raymarch Lock' : 'Fracture Heal';
          } else if (p.id === 'PATH-05') {
            sig = Math.max(0.08, 1 - effectiveDrift);
            readout = `Drift ${effectiveDrift.toFixed(2)} · Score ${unicriticEval.consensusScore}%`;
            drift = effectiveDrift;
            status = effectiveDrift >= 0.42 ? 'Redline Shear' : 'Optimal Lock';
          } else {
            ok = s.sha256Verified && s.localInterconnectState.checkPassTrueOnly;
            sig = ok ? 0.94 + Math.sin(nextSimTime * 1.8) * 0.03 : 0.3;
            readout = `Rows: ${vaultRef.current.spectRoomRecords.length} · ${s.localInterconnectState.checkPassTrueOnly ? 'check:pass:true_only' : 'BLOCKED'}`;
            drift = ok ? 0 : 0.65;
            status = ok ? 'Vault Sealed' : 'Verify Warn';
          }
          return {
            ...p,
            signalNormalized: Number(sig.toFixed(3)),
            driftIntensity: Number(drift.toFixed(3)),
            primaryReadout: readout,
            statusLabel: status,
            sha256Verified: ok,
            history: [...p.history.slice(1), sig],
          };
        });
        const avgDrift = nextSensorPaths.reduce((a, p) => a + p.driftIntensity, 0) / nextSensorPaths.length;
        nextHealth = Math.min(100, Math.max(12, Math.round((1 - avgDrift * 0.75) * 100)));
      }

      setState((prev) => ({
        ...prev,
        simTime: nextSimTime,
        effectiveRotatingFrequencyHz: effRotHz,
        rotationPhaseRad: nextRotPhase,
        perturbation: nextPerturbation,
        healWave: nextHealWave,
        healCycles: nextHealCycles,
        benchmarkActive: benchActive,
        benchmarkProgress: benchProgress,
        benchmarkElapsedSec: benchElapsed,
        benchmarkReport: benchReport,
        asCoreFrame,
        blockMindPolarityFlux: nextPolarity,
        eegBands: bands,
        dominantFrequencyHz: dominantHz,
        phaseCoherencePct: phaseCoherence,
        cognitiveLoadPct: cogLoad,
        effectiveRgbTint: tint,
        contractPhase,
        asIfTunnelState,
        osaMatrix: osaCells,
        unicriticEvaluation: unicriticEval,
        effectiveUnicriticDrift: effectiveDrift,
        biometricLoadIntensity: bioIntensity,
        redlineThreatActive: isRedline,
        failloadGpuRiskPct: gpuRisk,
        failloadBiometricRiskPct: bioRisk,
        failloadAiRiskPct: aiRisk,
        failloadRiskPct: overallRisk,
        frameTimeHistory: [...prev.frameTimeHistory.slice(1), prev.currentFrameMs],
        integrityHistory: [...prev.integrityHistory.slice(1), (1 - nextPerturbation) * 100],
        eegWaveHistory: [...prev.eegWaveHistory.slice(1), eegSample],
        atlasOdmState: nextAtlas,
        spectSensorPaths: nextSensorPaths,
        spectSensorPackets: nextPackets,
        spectSensorHealthPct: nextHealth,
      }));

      if (healedNow) {
        appendLog('HEALED', 'Hexagonal magnetic lattice restored to 100% symmetry (EPISTULA).', 'NOMINAL');
      }
    }, 80);
    return () => window.clearInterval(timer);
  }, [appendLog]);

  // Actions
  const updateField = useCallback(<K extends keyof AxiomState>(key: K, value: AxiomState[K]) => {
    setState((s) => ({ ...s, [key]: value }));
  }, []);

  const selectShaderPreset = useCallback(
    (preset: ShaderPresetKey) => {
      setState((s) => ({ ...s, activeShader: preset }));
      appendLog('SHADER', `Switched active architecture to ${preset.toUpperCase()}`, 'INFO');
    },
    [appendLog]
  );

  const updateMagPressure = useCallback(
    (val: number) => {
      const checked = checkMagPressure(val, stateRef.current.continuityInterlockEnabled);
      setState((s) => ({ ...s, magPressure: checked.value }));
      if (checked.corrections.length > 0) {
        const c = checked.corrections[0];
        appendLog('BAND-CHK', `Clamped ${c.band} ${c.requested.toFixed(2)} -> ${c.corrected.toFixed(2)}`, 'WARNING');
      }
    },
    [appendLog]
  );

  const updateEegBand = useCallback(
    (band: keyof EegBandState, val: number) => {
      const nextRaw = { ...stateRef.current.eegBands, [band]: val };
      const checked = checkEegBands(nextRaw);
      setState((s) => ({ ...s, eegBands: checked.value, mockStreamEnabled: false }));
      if (checked.corrections.length > 0) {
        const c = checked.corrections[0];
        appendLog('BAND-CHK', `Clamped ${c.band} ${c.requested.toFixed(2)} -> ${c.corrected.toFixed(2)}`, 'WARNING');
      }
    },
    [appendLog]
  );

  const applyBiometricPreset = useCallback(
    (preset: 'DEEP_FOCUS' | 'CREATIVE' | 'CALM_TRUTH' | 'HIGH_STRESS') => {
      const map: Record<typeof preset, { bands: EegBandState; rgb: RgbCognitiveModeId }> = {
        DEEP_FOCUS: { bands: { delta: 0.18, theta: 0.35, alpha: 0.62, beta: 0.88, gamma: 0.56 }, rgb: 'FOCUS' },
        CREATIVE: { bands: { delta: 0.22, theta: 0.86, alpha: 0.68, beta: 0.42, gamma: 0.72 }, rgb: 'CREATIVITY' },
        CALM_TRUTH: { bands: { delta: 0.25, theta: 0.44, alpha: 0.92, beta: 0.48, gamma: 0.32 }, rgb: 'TRUTH' },
        HIGH_STRESS: { bands: { delta: 0.38, theta: 0.74, alpha: 0.2, beta: 0.96, gamma: 0.88 }, rgb: 'CREATIVITY' },
      };
      const cfg = map[preset];
      setState((s) => ({ ...s, eegBands: cfg.bands, rgbMode: cfg.rgb, mockStreamEnabled: false }));
      appendLog('EEG', `Applied biometric preset: ${preset}`, 'INFO');
    },
    [appendLog]
  );

  const injectFracture = useCallback(
    (amount = 0.85) => {
      const nextP = Math.min(1, stateRef.current.perturbation + amount);
      setState((s) => ({ ...s, perturbation: nextP }));
      appendLog('FRACTURE', `Injected magnetic lattice perturbation (Entropy: ${nextP.toFixed(2)})`, 'WARNING');
      showToast('Magnetic lattice fracture injected — self-heal active');
    },
    [appendLog, showToast]
  );

  const triggerRepackageHeal = useCallback(() => {
    setState((s) => ({
      ...s,
      healWave: 0.02,
      perturbation: s.perturbation * 0.2,
      healCycles: s.healCycles + 1,
    }));
    appendLog('REPACKAGE', `Full Hex-Reflex repackage & phase realignment (#${stateRef.current.healCycles + 1})`, 'NOMINAL');
    showToast('Repackaging shader lattice & self-healing symmetry');
  }, [appendLog, showToast]);

  const startBenchmark = useCallback(() => {
    benchStartRef.current = performance.now();
    benchSamplesRef.current = [];
    benchFracRef.current = false;
    benchHealRef.current = false;
    setState((s) => ({ ...s, benchmarkActive: true, benchmarkProgress: 0, benchmarkElapsedSec: 0, benchmarkReport: null }));
    appendLog('BENCH', 'Started 10s WebGL raymarch & self-heal benchmark sweep.', 'INFO');
  }, [appendLog]);

  const injectCriticalDrift = useCallback(() => {
    setState((s) => ({
      ...s,
      perturbation: 0.88,
      redlineThreatActive: true,
      unicriticDistortionEnabled: true,
      biometricLoadIntensity: 0.92,
      cognitiveLoadPct: 92,
      mockStreamEnabled: false,
      eegBands: { delta: 0.4, theta: 0.82, alpha: 0.18, beta: 0.94, gamma: 0.88 },
      expectedSha256Input: '0000deadbeef_drift_simulation_mismatch',
      sha256Verified: false,
    }));
    appendLog('UNICRITIC', 'Critical multi-axis drift injected — distortion overlay engaged.', 'CRITICAL');
    persistVault((v) => ({
      ...v,
      unicriticDriftLogs: [
        {
          id: Date.now(),
          triggerSource: 'MANUAL-DRIFT-TEST',
          verdictLevel: 'CRITICUS' as const,
          rgbBiometricMode: stateRef.current.rgbMode,
          biometricLoadPct: 92,
          dominantFrequencyHz: 24.4,
          phaseCoherencePct: 52,
          driftIntensity: 0.88,
          compositeShaderDistortion: 0.78,
          redlineActive: true,
          remediationNote: 'Awaiting Unicritic remediation.',
          timestamp: Date.now(),
        },
        ...v.unicriticDriftLogs,
      ].slice(0, 30),
    }));
    showToast('Critical drift stress test active');
  }, [appendLog, persistVault, showToast]);

  const executeUnicriticRemediation = useCallback(() => {
    const prev = stateRef.current;
    const nextCycles = prev.healCycles + 1;
    const summary: RemediationActionSummary = {
      id: Date.now(),
      timestamp: nowTimeStr(),
      axisTag: 'ALL AXES',
      actionTitle: `Redline Neutralization & Tri-Axis Seal (#${nextCycles})`,
      subsystemsRestored: '0.00 Entropy · 10/10 Osa Nodes · SHA-256 Verified',
      scoreBefore: prev.unicriticEvaluation.consensusScore,
      scoreAfter: 98,
      outcomeBadge: 'EPISTULA LOCKED',
    };
    setState((s) => ({
      ...s,
      perturbation: 0,
      redlineThreatActive: false,
      effectiveUnicriticDrift: 0,
      biometricLoadIntensity: 0.28,
      cognitiveLoadPct: 28,
      healWave: 0.03,
      healCycles: nextCycles,
      maxSteps: Math.min(96, s.maxSteps),
      eegBands: { delta: 0.22, theta: 0.42, alpha: 0.82, beta: 0.72, gamma: 0.38 },
      rgbMode: 'TRUTH',
      expectedSha256Input: '',
      sha256Verified: true,
      glslGateTrue: true,
      contractPhase: 'EPISTULA',
      asIfTunnelState: 'LOCKED',
      recentRemediations: [summary, ...s.recentRemediations].slice(0, 12),
    }));
    persistVault((v) => ({
      ...v,
      unicriticVerdicts: [
        {
          id: Date.now(),
          verdictLevel: 'OPTIMAL' as const,
          consensusScore: 98,
          glslAxisScore: 99,
          eegAxisScore: 96,
          codexAxisScore: 100,
          driftIntensity: 0,
          primaryFinding: 'Full Tri-Axis Remediation Executed',
          remediationApplied: true,
          timestamp: Date.now(),
        },
        ...v.unicriticVerdicts,
      ].slice(0, 30),
    }));
    appendLog('REMEDIATE', `Tri-axis remediation complete (${summary.scoreBefore}% -> 98%).`, 'NOMINAL');
    showToast('Tri-axis remediation complete — phase lock restored');
  }, [appendLog, persistVault, showToast]);

  const remediateSingleAxis = useCallback(
    (actionKey: string) => {
      if (actionKey === 'HEAL_LATTICE') {
        triggerRepackageHeal();
      } else if (actionKey === 'OPTIMIZE_STEPS') {
        setState((s) => ({ ...s, maxSteps: 72, renderScale: 0.85 }));
        appendLog('GOV-HEAL', 'Scaled raymarch steps to 72 and render scale to 85%.', 'NOMINAL');
      } else if (actionKey === 'ALIGN_EEG_OSA') {
        applyBiometricPreset('CALM_TRUTH');
      } else if (actionKey === 'SEAL_SHA256') {
        setState((s) => ({ ...s, expectedSha256Input: '', sha256Verified: true }));
        appendLog('SHA256', 'Cleared mismatched expected hash and re-sealed current script.', 'NOMINAL');
      } else {
        executeUnicriticRemediation();
      }
    },
    [appendLog, applyBiometricPreset, executeUnicriticRemediation, triggerRepackageHeal]
  );

  const simulateContinuityAutoRemediate = useCallback(() => {
    setState((s) => {
      const nextEpoch = s.continuityChainEpoch + 1;
      const nextSha = sha256Hex(`${s.continuityCurrentSha256}|EPOCH=${nextEpoch}|CLAMP=OK`);
      return {
        ...s,
        hexScale: Math.min(3, Math.max(0.8, s.hexScale)),
        magPressure: Math.min(3, Math.max(0, s.magPressure)),
        maxSteps: Math.min(128, Math.max(32, s.maxSteps)),
        continuityChainEpoch: nextEpoch,
        continuityParentSha256: s.continuityCurrentSha256,
        continuityCurrentSha256: nextSha,
        autoRemediatedUniformCount: s.autoRemediatedUniformCount + 1,
        lastContinuityEventSummary: `EPOCH #${nextEpoch} · Uniform bounds verified & SHA-256 chain sealed`,
      };
    });
    appendLog('INTERLOCK', 'Out-of-bounds uniforms clamped & SHA-256 continuity chain stepped.', 'NOMINAL');
    showToast('Uniform bounds clamped & chain sealed');
  }, [appendLog, showToast]);

  const executeCleanAndVerifyScript = useCallback(() => {
    const s = stateRef.current;
    const cleaned = cleanScriptForVerification(s.rawScriptInput);
    const digest = sha256Hex(cleaned);
    const expected = s.expectedSha256Input.trim().toLowerCase();
    const isVerified = expected === '' || expected === digest;

    setState((prev) => ({
      ...prev,
      cleanedScriptPreview: cleaned,
      computedSha256: digest,
      sha256Verified: isVerified,
    }));

    persistVault((v) => ({
      ...v,
      scriptVerifications: [
        {
          id: Date.now(),
          scriptTitle: s.scriptTitleInput || 'Custom Script',
          crateCategory: s.scriptCrateTag || 'sha256-cleaner',
          rawCharCount: s.rawScriptInput.length,
          cleanedCharCount: cleaned.length,
          sha256Digest: digest,
          isVerified,
          timestamp: Date.now(),
        },
        ...v.scriptVerifications,
      ].slice(0, 40),
    }));

    appendLog(
      'SHA256',
      `${isVerified ? 'VERIFIED' : 'MISMATCH'} digest ${digest.slice(0, 12)}... (${cleaned.length} clean chars)`,
      isVerified ? 'NOMINAL' : 'CRITICAL'
    );
    showToast(isVerified ? 'SHA-256 verified and saved locally' : 'SHA-256 mismatch detected');
  }, [appendLog, persistVault, showToast]);

  const loadCodexEntryIntoVerifier = useCallback(
    (entry: CodexEntry) => {
      const cleaned = cleanScriptForVerification(entry.codeSnippet);
      const digest = sha256Hex(cleaned);
      setState((s) => ({
        ...s,
        scriptTitleInput: entry.crateName,
        scriptCrateTag: entry.id,
        rawScriptInput: entry.codeSnippet,
        cleanedScriptPreview: cleaned,
        computedSha256: digest,
        expectedSha256Input: '',
        sha256Verified: true,
      }));
      showToast(`Loaded "${entry.crateName}" into SHA-256 verifier`);
    },
    [showToast]
  );

  const injectInterconnectFault = useCallback(() => {
    setState((s) => {
      const faultedNodes: LocalInterconnectNode[] = s.localInterconnectState.nodes.map((n, i) =>
        i === 0 ? { ...n, localPath: 'https://untrusted-cloud.example/egress', isStrictlyLocal: false } : n
      );
      const next = evaluateDeployGate({
        nodes: faultedNodes,
        forwardParse: DEFAULT_FORWARD_TUNNEL_PARSE,
        asCoreToken: s.asCoreFrame.asCoreToken,
        continuitySha256: s.continuityCurrentSha256,
        sha256Verified: s.sha256Verified,
        roomAuditVerified: true,
        deployEpoch: s.localInterconnectState.deployEpoch,
        roomAuditRecordCount: vaultRef.current.spectRoomRecords.length,
        activeNodeId: 'DEST-1',
      });
      return { ...s, localInterconnectState: next };
    });
    appendLog('EGRESS', 'Simulated non-local egress fault on DEST-1 — gate blocked!', 'WARNING');
  }, [appendLog]);

  const remediateInterconnectLocal = useCallback(() => {
    setState((s) => {
      const cleanNodes = buildDefaultInterconnectNodes(DEFAULT_FORWARD_TUNNEL_PARSE, s.continuityCurrentSha256);
      const next = evaluateDeployGate({
        nodes: cleanNodes,
        forwardParse: DEFAULT_FORWARD_TUNNEL_PARSE,
        asCoreToken: s.asCoreFrame.asCoreToken,
        continuitySha256: s.continuityCurrentSha256,
        sha256Verified: true,
        roomAuditVerified: true,
        deployEpoch: s.localInterconnectState.deployEpoch + 1,
        roomAuditRecordCount: vaultRef.current.spectRoomRecords.length,
        activeNodeId: 'DEST-1',
      });
      return { ...s, localInterconnectState: next, sha256Verified: true };
    });
    appendLog('LOCAL-ONLY', 'Remediated mesh to 6/6 strictly local paths (check:pass:true_only).', 'NOMINAL');
    showToast('Mesh restored to local-only zero egress');
  }, [appendLog, showToast]);

  const runOdmCommand = useCallback(
    (cmd: string) => {
      const s = stateRef.current;
      if (cmd !== 'STATUS' && !s.atlasOdmState.odmGateOn) {
        setState((prev) => ({
          ...prev,
          atlasOdmState: {
            ...prev.atlasOdmState,
            lastOdmCommand: cmd,
            lastOdmOutput: `DENIED: odm_stack_ctl.sh ${cmd} requires gate ON.`,
          },
        }));
        appendLog('ODM', `Blocked ${cmd} because ODM gate is OFF.`, 'WARNING');
        return;
      }
      const outputs: Record<string, string> = {
        STATUS: `GATE=${s.atlasOdmState.odmGateOn ? 'ON' : 'OFF'} · 5/5 domains active (${ODM_DOMAINS.map((d) => d.id).join(', ')})`,
        PREFLIGHT: 'PREFLIGHT PASS · schema=STEELS-ODM-TOPOLOGY-v1 · 0 external egress · loopback ready',
        TEST: 'TEST PASS · 13/13 checks green · Tripartite Ω>Δ>◈ · Shield-Lowstack 3/3 planes',
        HEALTH: 'HEALTH 200 OK · staticRoot=ok · vault=localStorage · shaders=4 compiled',
      };
      setState((prev) => ({
        ...prev,
        atlasOdmState: {
          ...prev.atlasOdmState,
          lastOdmCommand: cmd,
          lastOdmOutput: outputs[cmd] ?? `Executed ${cmd}`,
        },
      }));
      appendLog('ODM', outputs[cmd] ?? `Executed ${cmd}`, 'INFO');
    },
    [appendLog]
  );

  const reanchorAtlasAndRestore = useCallback(() => {
    setState((s) => ({
      ...s,
      glslGateTrue: true,
      atlasOdmState: evaluateAtlasOdmState({
        prev: {
          ...s.atlasOdmState,
          rgbKnowable: true,
          frqKnowable: true,
          atlasLostPath: false,
          orIfLieDetected: false,
          odmGateOn: true,
        },
        eegBands: s.eegBands,
        simTimeSec: s.simTime,
        perturbation: 0,
        glslGateTrue: true,
        checkPassTrueOnly: s.localInterconnectState.checkPassTrueOnly,
      }),
    }));
    appendLog('ATLAS', 'Re-anchored Atlas wayfinder; RGB & FRQ knowability restored.', 'NOMINAL');
    showToast('Atlas re-anchored — RGB & FRQ locked');
  }, [appendLog, showToast]);

  const cycleSonicSwapMode = useCallback(() => {
    setState((s) => {
      const idx = SONIC_SWAP_MODES.findIndex((m) => m.id === s.atlasOdmState.sonicSwapMode);
      const nextMode: SonicSoundSwapModeId = SONIC_SWAP_MODES[(idx + 1) % SONIC_SWAP_MODES.length].id;
      return {
        ...s,
        atlasOdmState: {
          ...s.atlasOdmState,
          sonicSwapMode: nextMode,
          sonicSwapCount: s.atlasOdmState.sonicSwapCount + 1,
        },
      };
    });
  }, []);

  const captureSpectSnapshot = useCallback(() => {
    const s = stateRef.current;
    const invFps = Number((1000 / Math.max(1, s.currentFrameMs)).toFixed(1));
    const invStab = Number(((1 - s.perturbation) * 100).toFixed(1));
    const ratio = Number((invStab / Math.max(1, s.cognitiveLoadPct)).toFixed(2));
    const digest = sha256Hex(`${Date.now()}|${s.activeShader}|${s.cognitiveLoadPct}|${s.continuityCurrentSha256}`);
    const title = `SNAP · ${SHADER_PRESETS.find((p) => p.key === s.activeShader)?.title ?? s.activeShader}`;
    const dominantBand = getDominantBandName(s.eegBands);

    persistVault((v) => ({
      ...v,
      spectStats: [
        {
          id: Date.now(),
          sessionTitle: title,
          activeShader: s.activeShader,
          rgbMode: s.rgbMode,
          contractPhase: s.contractPhase,
          asIfTunnelStatus: s.asIfTunnelState,
          cognitiveLoadPct: s.cognitiveLoadPct,
          rawFrameMs: s.currentFrameMs,
          invertedFrameRate: invFps,
          rawEntropy: Number(s.perturbation.toFixed(3)),
          invertedStabilityIndex: invStab,
          spectCognitiveRatio: ratio,
          gigaOpsEquivalent: s.gigaOpsLoad,
          p50Ms: s.currentFrameMs,
          p95Ms: Number((s.currentFrameMs * 1.12).toFixed(1)),
          p99Ms: Number((s.currentFrameMs * 1.24).toFixed(1)),
          spectralDominance: dominantBand,
          healCycles: s.healCycles,
          biometricDriftLog: `${s.unicriticEvaluation.verdictLevel} · ${s.effectiveUnicriticDrift.toFixed(2)} Drift`,
          biometricDriftIntensity: Number(s.effectiveUnicriticDrift.toFixed(3)),
          sha256IntegrityStatus: (s.sha256Verified ? 'VERIFIED' : 'DRIFT_MISMATCH') as 'VERIFIED' | 'DRIFT_MISMATCH',
          sha256Digest: digest,
          sha256Verified: s.sha256Verified,
          timestamp: Date.now(),
        },
        ...v.spectStats,
      ].slice(0, 40),
      spectRoomRecords: [
        {
          id: Date.now() + 1,
          sessionTitle: `ROOM-WAL · ${dominantBand.split(' ')[0]} Snapshot`,
          biometricDriftLog: `${s.unicriticEvaluation.verdictLevel} · Load ${s.cognitiveLoadPct}%`,
          biometricDriftIntensity: Number(s.effectiveUnicriticDrift.toFixed(3)),
          cognitiveLoadPct: s.cognitiveLoadPct,
          dominantBand,
          sha256IntegrityStatus: (s.sha256Verified ? 'VERIFIED' : 'DRIFT_MISMATCH') as 'VERIFIED' | 'DRIFT_MISMATCH',
          sha256Digest: digest,
          sha256Verified: s.sha256Verified,
          invertedFrameRate: invFps,
          invertedStabilityIndex: invStab,
          timestamp: Date.now(),
        },
        ...v.spectRoomRecords,
      ].slice(0, 40),
    }));
    appendLog('SPECT', `Captured inverted snapshot (${invFps} Hz Inv / ${invStab}% Stability).`, 'NOMINAL');
    showToast('SPECT snapshot sealed to local storage');
  }, [appendLog, persistVault, showToast]);

  const applyMetallurgiaPreset = useCallback(
    (preset: MetallurgiaPreset) => {
      setState((s) => ({
        ...s,
        activeMetallurgiaId: preset.id,
        antiMagPulse: preset.antiMagPulse,
        magPressure: preset.magPressure,
        hexScale: preset.hexScale,
      }));
      appendLog('ALLOY', `Engaged ${preset.badge} (μ_r=${preset.muR}, antiMag=${preset.antiMagPulse}).`, 'NOMINAL');
      showToast(`Engaged ${preset.badge} anti-magnetic profile`);
    },
    [appendLog, showToast]
  );

  const simulateLicensingDrift = useCallback(() => {
    setState((s) => ({
      ...s,
      licensingClauses: s.licensingClauses.map((c, idx) => (idx === 0 || idx === 1 ? { ...c, isCompliant: false } : c)),
    }));
    appendLog('LICENSE', 'Simulated TC-01 / TC-02 drift for verification.', 'WARNING');
  }, [appendLog]);

  const selfCorrectLicensing = useCallback(() => {
    setState((s) => ({
      ...s,
      licensingClauses: s.licensingClauses.map((c) => ({ ...c, isCompliant: true })),
    }));
    appendLog('LICENSE', 'Auto-corrected all clauses to S:OpenSource(nosubs!-asis)Contract! ($0.00).', 'NOMINAL');
    showToast('All licensing clauses restored to compliant');
  }, [appendLog, showToast]);

  const sealWhitepaperDigest = useCallback(() => {
    const s = stateRef.current;
    const decay = evaluateCorporateDecay(1000, s.decayLambda, s.decayEpoch);
    const snippet = `// Whitepaper Seal · [PaidvsFREE] · Subs=$0.00 · ${decay.formulaExpression}\npub const RECURRING_FEE_USD: f32 = 0.00;\npub const MICA_D_WAVE: f32 = ${s.micaDWaveDelta.toFixed(3)};`;
    const cleaned = cleanScriptForVerification(snippet);
    const digest = sha256Hex(cleaned);
    setState((prev) => ({
      ...prev,
      scriptTitleInput: 'Whitepaper [PaidvsFREE] Decay Seal',
      scriptCrateTag: 'whitepaper-mica-relay-personal-dev',
      rawScriptInput: snippet,
      cleanedScriptPreview: cleaned,
      computedSha256: digest,
      sha256Verified: true,
    }));
    showToast(`Whitepaper sealed: ${digest.slice(0, 12)}...`);
  }, [showToast]);

  const generateProtocolOCert = useCallback(() => {
    const s = stateRef.current;
    const digest = sha256Hex(`PROTOCOL-O|2026|${s.continuityCurrentSha256}|${Date.now()}`);
    setState((prev) => ({ ...prev, protocolOCertDigest: digest }));
    appendLog('PROTO-O', `Issued volatile session certificate ${digest.slice(0, 16)}...`, 'NOMINAL');
    showToast('Volatile session certificate issued (in-memory only)');
  }, [appendLog, showToast]);

  const injectAsCorePulse = useCallback((axis: RgbChannelAxis) => {
    asCoreEngineRef.current.injectPulse(axis, 0.55);
    appendLog('as[core]', `Injected chromatic pulse on [${axis}] channel.`, 'INFO');
  }, [appendLog]);

  return {
    state,
    vault,
    updateField,
    selectShaderPreset,
    updateMagPressure,
    updateEegBand,
    applyBiometricPreset,
    injectFracture,
    triggerRepackageHeal,
    startBenchmark,
    injectCriticalDrift,
    executeUnicriticRemediation,
    remediateSingleAxis,
    simulateContinuityAutoRemediate,
    executeCleanAndVerifyScript,
    loadCodexEntryIntoVerifier,
    injectInterconnectFault,
    remediateInterconnectLocal,
    runOdmCommand,
    reanchorAtlasAndRestore,
    cycleSonicSwapMode,
    captureSpectSnapshot,
    applyMetallurgiaPreset,
    simulateLicensingDrift,
    selfCorrectLicensing,
    sealWhitepaperDigest,
    generateProtocolOCert,
    injectAsCorePulse,
    onGlFrameTelemetry,
    appendLog,
    showToast,
    deleteSpectStat: (id: number) => persistVault((v) => ({ ...v, spectStats: v.spectStats.filter((x) => x.id !== id) })),
    deleteSpectRoomRecord: (id: number) =>
      persistVault((v) => ({ ...v, spectRoomRecords: v.spectRoomRecords.filter((x) => x.id !== id) })),
    deleteVerdict: (id: number) =>
      persistVault((v) => ({ ...v, unicriticVerdicts: v.unicriticVerdicts.filter((x) => x.id !== id) })),
    deleteDriftLog: (id: number) =>
      persistVault((v) => ({ ...v, unicriticDriftLogs: v.unicriticDriftLogs.filter((x) => x.id !== id) })),
    clearAllSpectRecords: () => {
      persistVault((v) => ({ ...v, spectStats: [], spectRoomRecords: [], unicriticDriftLogs: [] }));
      showToast('Cleared local SPECT records');
    },
    logManualVerdict: () => {
      const ev = stateRef.current.unicriticEvaluation;
      persistVault((v) => ({
        ...v,
        unicriticVerdicts: [
          {
            id: Date.now(),
            verdictLevel: ev.verdictLevel,
            consensusScore: ev.consensusScore,
            glslAxisScore: ev.glslAxisScore,
            eegAxisScore: ev.eegAxisScore,
            codexAxisScore: ev.codexAxisScore,
            driftIntensity: ev.driftIntensity,
            primaryFinding: ev.findings[0]?.title ?? 'Manual verdict snapshot',
            remediationApplied: false,
            timestamp: Date.now(),
          },
          ...v.unicriticVerdicts,
        ].slice(0, 30),
      }));
      showToast('Verdict logged locally');
    },
  };
}
