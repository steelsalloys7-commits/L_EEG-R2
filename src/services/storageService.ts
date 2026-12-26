import {
  ScriptVerificationRecord,
  SpectRoomRecord,
  SpectStatRecord,
  UnicriticDriftLogRecord,
  UnicriticVerdictRecord,
} from '../types/axiom';
import { sha256Hex } from './cryptoService';

const STORAGE_KEY = 'sy4_eeg_blockmind_vault_v1';

export interface LocalVaultState {
  spectStats: SpectStatRecord[];
  spectRoomRecords: SpectRoomRecord[];
  scriptVerifications: ScriptVerificationRecord[];
  unicriticVerdicts: UnicriticVerdictRecord[];
  unicriticDriftLogs: UnicriticDriftLogRecord[];
}

function createSeedVault(): LocalVaultState {
  const now = Date.now();
  const seedHash1 = sha256Hex('BOOT-SEED|SY4-EEG|EPISTULA|HEX_REFLEX');
  const seedHash2 = sha256Hex('BOOT-SEED|OSA-AX-INF00|SQLX|VERIFIED');

  return {
    spectStats: [
      {
        id: 1001,
        sessionTitle: 'BOOT-SYNC · Hex Reflex Core',
        activeShader: 'Hex Reflex Core',
        rgbMode: 'Focus [B]',
        contractPhase: 'EPISTULA',
        asIfTunnelStatus: 'LOCKED',
        cognitiveLoadPct: 31,
        rawFrameMs: 16.6,
        invertedFrameRate: 60.2,
        rawEntropy: 0.02,
        invertedStabilityIndex: 98.0,
        spectCognitiveRatio: 3.16,
        gigaOpsEquivalent: 12.4,
        p50Ms: 16.4,
        p95Ms: 17.8,
        p99Ms: 19.2,
        spectralDominance: 'Beta (13-30Hz)',
        healCycles: 1,
        biometricDriftLog: 'NOMINAL · 0.00 Drift · Alpha-Beta Phase Lock',
        biometricDriftIntensity: 0.0,
        sha256IntegrityStatus: 'VERIFIED',
        sha256Digest: seedHash1,
        sha256Verified: true,
        timestamp: now - 120_000,
      },
      {
        id: 1002,
        sessionTitle: 'BASELINE · Crystal Neural',
        activeShader: 'Crystal Neural',
        rgbMode: 'Truth [G]',
        contractPhase: 'EPISTULA',
        asIfTunnelStatus: 'LOCKED',
        cognitiveLoadPct: 26,
        rawFrameMs: 16.9,
        invertedFrameRate: 59.2,
        rawEntropy: 0.03,
        invertedStabilityIndex: 97.0,
        spectCognitiveRatio: 3.73,
        gigaOpsEquivalent: 10.8,
        p50Ms: 16.8,
        p95Ms: 18.2,
        p99Ms: 20.1,
        spectralDominance: 'Alpha (8-13Hz)',
        healCycles: 2,
        biometricDriftLog: 'NOMINAL · 0.02 Drift · Crystalline Verification',
        biometricDriftIntensity: 0.02,
        sha256IntegrityStatus: 'VERIFIED',
        sha256Digest: seedHash2,
        sha256Verified: true,
        timestamp: now - 60_000,
      },
    ],
    spectRoomRecords: [
      {
        id: 2001,
        sessionTitle: 'ROOM-WAL · Boot Equilibrium',
        biometricDriftLog: 'NOMINAL · Alpha-Beta Locked',
        biometricDriftIntensity: 0.0,
        cognitiveLoadPct: 31,
        dominantBand: 'Beta (13-30Hz)',
        sha256IntegrityStatus: 'VERIFIED',
        sha256Digest: seedHash1,
        sha256Verified: true,
        invertedFrameRate: 60.2,
        invertedStabilityIndex: 98.0,
        timestamp: now - 110_000,
      },
      {
        id: 2002,
        sessionTitle: 'ROOM-WAL · Sensor Bus 6/6 Sealed',
        biometricDriftLog: 'NOMINAL · 6/6 Paths Verified',
        biometricDriftIntensity: 0.01,
        cognitiveLoadPct: 28,
        dominantBand: 'Alpha (8-13Hz)',
        sha256IntegrityStatus: 'VERIFIED',
        sha256Digest: seedHash2,
        sha256Verified: true,
        invertedFrameRate: 59.8,
        invertedStabilityIndex: 97.6,
        timestamp: now - 45_000,
      },
    ],
    scriptVerifications: [
      {
        id: 3001,
        scriptTitle: 'Osa-A-X-inf00 · OpenAPI Contract Packet',
        crateCategory: 'openapi',
        rawCharCount: 318,
        cleanedCharCount: 244,
        sha256Digest: seedHash1,
        isVerified: true,
        timestamp: now - 90_000,
      },
    ],
    unicriticVerdicts: [
      {
        id: 4001,
        verdictLevel: 'OPTIMAL',
        consensusScore: 96,
        glslAxisScore: 98,
        eegAxisScore: 92,
        codexAxisScore: 100,
        driftIntensity: 0.02,
        primaryFinding: 'All Tri-Axis Invariants Nominal (EPISTULA)',
        remediationApplied: true,
        timestamp: now - 80_000,
      },
    ],
    unicriticDriftLogs: [
      {
        id: 5001,
        triggerSource: 'BOOT-SYNC',
        verdictLevel: 'OPTIMAL',
        rgbBiometricMode: 'FOCUS',
        biometricLoadPct: 31,
        dominantFrequencyHz: 18.2,
        phaseCoherencePct: 92,
        driftIntensity: 0.0,
        compositeShaderDistortion: 0.0,
        redlineActive: false,
        remediationNote: 'Tri-axis boot equilibrium sealed locally.',
        timestamp: now - 75_000,
      },
    ],
  };
}

export function loadVault(): LocalVaultState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedVault();
      saveVault(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<LocalVaultState>;
    const seed = createSeedVault();
    return {
      spectStats: Array.isArray(parsed.spectStats) ? parsed.spectStats : seed.spectStats,
      spectRoomRecords: Array.isArray(parsed.spectRoomRecords) ? parsed.spectRoomRecords : seed.spectRoomRecords,
      scriptVerifications: Array.isArray(parsed.scriptVerifications)
        ? parsed.scriptVerifications
        : seed.scriptVerifications,
      unicriticVerdicts: Array.isArray(parsed.unicriticVerdicts) ? parsed.unicriticVerdicts : seed.unicriticVerdicts,
      unicriticDriftLogs: Array.isArray(parsed.unicriticDriftLogs) ? parsed.unicriticDriftLogs : seed.unicriticDriftLogs,
    };
  } catch {
    return createSeedVault();
  }
}

export function saveVault(vault: LocalVaultState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(vault));
  } catch {
    // Ignore storage quota errors gracefully in offline mode
  }
}

const WORKBENCH_KEY = 'sy4_eeg_workbench_v8_prefs';

export interface WorkbenchPrefs {
  inputA: string;
  inputB: string;
  healedMode: boolean;
  activePersona: string;
  ofsmPerm: string;
  ofsmPolicy: 'barrier' | 'local';
  ofsmRestore: 'correct' | 'wrong';
  opsRevision: number;
  activeMedia: 'FLOPPY14.IMG' | 'APK_2684.BIN' | 'OS_RPI4.ISO' | 'DEV_OFFS.HTM';
  cockpitExpanded: boolean;
}

export function loadWorkbenchPrefs(): Partial<WorkbenchPrefs> {
  try {
    const raw = window.localStorage.getItem(WORKBENCH_KEY);
    return raw ? (JSON.parse(raw) as Partial<WorkbenchPrefs>) : {};
  } catch {
    return {};
  }
}

export function saveWorkbenchPrefs(prefs: Partial<WorkbenchPrefs>): void {
  try {
    const prev = loadWorkbenchPrefs();
    window.localStorage.setItem(WORKBENCH_KEY, JSON.stringify({ ...prev, ...prefs }));
  } catch {
    // Ignore storage errors in offline mode
  }
}

