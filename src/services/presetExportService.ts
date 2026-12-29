import { AxiomState } from '../hooks/useAxiomEngine';
import { ANDROID_COMPAT_MATRIX } from './androidCompatibility';
import { METALLURGIA_PRESETS } from './codexDataService';
import { sha256Hex } from './cryptoService';
import { DEFAULT_INPUT_A, DEFAULT_INPUT_B } from './controlRoomService';
import { computeRegister0x200f } from './opsUpdateService';
import { LocalVaultState, WorkbenchPrefs, loadWorkbenchPrefs, saveWorkbenchPrefs } from './storageService';
import { HudTab, RgbCognitiveModeId, ScreenFilterAntMode, ShaderPresetKey } from '../types/axiom';

const CUSTOM_PRESETS_KEY = 'sy4_eeg_custom_presets_v1';

export interface WorkspacePreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  targetTab: HudTab;
  shader: {
    activeShader: ShaderPresetKey;
    hexScale: number;
    reflexDensity: number;
    magPressure: number;
    antiMagPulse: number;
    maxSteps: number;
    renderScale: number;
    fxaaEnabled: boolean;
    rotatingFrequencyHz: number;
  };
  biometrics: {
    rgbMode: RgbCognitiveModeId;
    screenFilterAntMode: ScreenFilterAntMode;
    screenFilterAntIntensity: number;
  };
  alloyId: string;
  workbench: Partial<WorkbenchPrefs>;
}

export const BUILT_IN_PRESETS: WorkspacePreset[] = [
  {
    id: 'crystalline-baseline',
    name: 'Crystalline Baseline',
    description: 'Balanced 60 FPS Hex Reflex Core with Focus [B], 316L alloy, and barrier/correct OFSM.',
    builtIn: true,
    targetTab: 'TUNNEL',
    shader: {
      activeShader: 'hex_reflex',
      hexScale: 1.8,
      reflexDensity: 1.45,
      magPressure: 0.65,
      antiMagPulse: 1.45,
      maxSteps: 72,
      renderScale: 0.85,
      fxaaEnabled: false,
      rotatingFrequencyHz: 0.65,
    },
    biometrics: {
      rgbMode: 'FOCUS',
      screenFilterAntMode: 'off',
      screenFilterAntIntensity: 0.6,
    },
    alloyId: 'austenite_316l_antimag',
    workbench: {
      inputA: DEFAULT_INPUT_A,
      inputB: DEFAULT_INPUT_B,
      healedMode: false,
      activePersona: 'index.html',
      ofsmPerm: 'ABC',
      ofsmPolicy: 'barrier',
      ofsmRestore: 'correct',
      activeMedia: 'FLOPPY14.IMG',
    },
  },
  {
    id: 'forensic-control',
    name: 'Forensic Control v8',
    description: 'Crystal Neural shader, Truth [G], Mu-Metal shield, and fully synced A1–A13 Control Room.',
    builtIn: true,
    targetTab: 'CONTROL',
    shader: {
      activeShader: 'crystal_neural',
      hexScale: 2.2,
      reflexDensity: 1.3,
      magPressure: 0.42,
      antiMagPulse: 1.75,
      maxSteps: 64,
      renderScale: 0.9,
      fxaaEnabled: false,
      rotatingFrequencyHz: 0.45,
    },
    biometrics: {
      rgbMode: 'TRUTH',
      screenFilterAntMode: 'cyber_shield',
      screenFilterAntIntensity: 0.5,
    },
    alloyId: 'mumetal_shield_antimag',
    workbench: {
      healedMode: true,
      activePersona: 'semanticview.html',
      ofsmPerm: 'ABC',
      ofsmPolicy: 'barrier',
      ofsmRestore: 'correct',
      activeMedia: 'OS_RPI4.ISO',
    },
  },
  {
    id: 'barrier-proof-lab',
    name: 'Barrier Proof Lab',
    description: 'Voronoi lattice paired with Inconel 718 cryo alloy and Three-OFSM barrier verifier.',
    builtIn: true,
    targetTab: 'OFSM',
    shader: {
      activeShader: 'voronoi',
      hexScale: 2.05,
      reflexDensity: 1.5,
      magPressure: 0.55,
      antiMagPulse: 1.6,
      maxSteps: 68,
      renderScale: 0.85,
      fxaaEnabled: false,
      rotatingFrequencyHz: 0.55,
    },
    biometrics: {
      rgbMode: 'FOCUS',
      screenFilterAntMode: 'ant_grid',
      screenFilterAntIntensity: 0.45,
    },
    alloyId: 'inconel_718_cryo',
    workbench: {
      healedMode: true,
      activePersona: 'introspect.html',
      ofsmPerm: 'ABC',
      ofsmPolicy: 'barrier',
      ofsmRestore: 'correct',
      activeMedia: 'DEV_OFFS.HTM',
    },
  },
  {
    id: 'stress-redline',
    name: 'Stress & Drift Audit',
    description: 'Mandelbulb 3D, Creativity [R], Nitronic 50 alloy, and local/wrong OFSM mismatch study.',
    builtIn: true,
    targetTab: 'UNICRITIC',
    shader: {
      activeShader: 'fractal',
      hexScale: 1.85,
      reflexDensity: 1.65,
      magPressure: 0.78,
      antiMagPulse: 1.3,
      maxSteps: 84,
      renderScale: 0.8,
      fxaaEnabled: false,
      rotatingFrequencyHz: 1.15,
    },
    biometrics: {
      rgbMode: 'CREATIVITY',
      screenFilterAntMode: 'argon_halo',
      screenFilterAntIntensity: 0.55,
    },
    alloyId: 'nitronic_50_antimag',
    workbench: {
      healedMode: false,
      activePersona: 'ambient.html',
      ofsmPerm: 'ABC',
      ofsmPolicy: 'local',
      ofsmRestore: 'wrong',
      activeMedia: 'APK_2684.BIN',
    },
  },
  {
    id: 'minimal-optical',
    name: 'Minimal Optical Ops',
    description: 'Warm amber blue-light filter with Bio-Sync RGB and Operations / Auto-Updater workbench.',
    builtIn: true,
    targetTab: 'OPS',
    shader: {
      activeShader: 'hex_reflex',
      hexScale: 1.65,
      reflexDensity: 1.15,
      magPressure: 0.65,
      antiMagPulse: 1.45,
      maxSteps: 56,
      renderScale: 0.8,
      fxaaEnabled: false,
      rotatingFrequencyHz: 0.35,
    },
    biometrics: {
      rgbMode: 'BIO_SYNC',
      screenFilterAntMode: 'amber_block',
      screenFilterAntIntensity: 0.45,
    },
    alloyId: 'austenite_316l_antimag',
    workbench: {
      healedMode: true,
      activePersona: 'index.html',
      ofsmPerm: 'CAB',
      ofsmPolicy: 'barrier',
      ofsmRestore: 'correct',
      activeMedia: 'FLOPPY14.IMG',
    },
  },
];

export function loadCustomPresets(): WorkspacePreset[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidPreset) : [];
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: WorkspacePreset[]): void {
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors in offline mode
  }
}

export function isValidPreset(obj: unknown): obj is WorkspacePreset {
  if (!obj || typeof obj !== 'object') return false;
  const p = obj as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    typeof p.targetTab === 'string' &&
    Boolean(p.shader && typeof p.shader === 'object') &&
    Boolean(p.biometrics && typeof p.biometrics === 'object')
  );
}

export function snapshotCurrentPreset(state: AxiomState, name: string, description: string): WorkspacePreset {
  const wb = loadWorkbenchPrefs();
  return {
    id: `custom-${Date.now()}`,
    name: name.trim() || 'Custom Preset',
    description: description.trim() || `Saved from ${state.activeTab} · ${state.activeShader}`,
    builtIn: false,
    targetTab: state.activeTab,
    shader: {
      activeShader: state.activeShader,
      hexScale: state.hexScale,
      reflexDensity: state.reflexDensity,
      magPressure: state.magPressure,
      antiMagPulse: state.antiMagPulse,
      maxSteps: state.maxSteps,
      renderScale: state.renderScale,
      fxaaEnabled: state.fxaaEnabled,
      rotatingFrequencyHz: state.rotatingFrequencyHz,
    },
    biometrics: {
      rgbMode: state.rgbMode,
      screenFilterAntMode: state.screenFilterAntMode,
      screenFilterAntIntensity: state.screenFilterAntIntensity,
    },
    alloyId: state.activeMetallurgiaId,
    workbench: {
      inputA: wb.inputA,
      inputB: wb.inputB,
      healedMode: wb.healedMode,
      activePersona: wb.activePersona,
      ofsmPerm: wb.ofsmPerm,
      ofsmPolicy: wb.ofsmPolicy,
      ofsmRestore: wb.ofsmRestore,
      activeMedia: wb.activeMedia,
    },
  };
}

export function persistPresetWorkbench(preset: WorkspacePreset): void {
  if (preset.workbench) {
    saveWorkbenchPrefs(preset.workbench);
  }
}

export function getAlloyById(alloyId: string) {
  return METALLURGIA_PRESETS.find((a) => a.id === alloyId) ?? METALLURGIA_PRESETS[0];
}

function downloadBlob(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function exportPresetJson(preset: WorkspacePreset): void {
  const seal = sha256Hex(JSON.stringify(preset));
  const payload = JSON.stringify(
    {
      schema: 'SY4-EEG-WORKSPACE-PRESET-v1',
      exportedAt: new Date().toISOString(),
      sha256Seal: seal,
      preset,
    },
    null,
    2
  );
  const safeName = preset.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset';
  downloadBlob(payload, `sy4-eeg-preset-${safeName}.json`, 'application/json');
}

export function exportFullBundleJson(state: AxiomState, vault: LocalVaultState, activePresetName: string): string {
  const wb = loadWorkbenchPrefs();
  const reg = computeRegister0x200f(0x0700);
  const body = {
    schema: 'SY4-EEG-FULL-BUNDLE-v8',
    exportedAt: new Date().toISOString(),
    mode: 'OFFLINE_ZERO_SECRET',
    activePresetName,
    register0x200f: reg,
    snapshot: snapshotCurrentPreset(state, activePresetName, 'Current live workspace snapshot'),
    telemetry: {
      fps: state.currentFps,
      frameMs: state.currentFrameMs,
      contractPhase: state.contractPhase,
      unicriticScore: state.unicriticEvaluation.consensusScore,
      unicriticVerdict: state.unicriticEvaluation.verdictLevel,
      cognitiveLoadPct: state.cognitiveLoadPct,
      dominantFrequencyHz: state.dominantFrequencyHz,
      phaseCoherencePct: state.phaseCoherencePct,
    },
    workbench: wb,
    vault,
  };
  const sha256Seal = sha256Hex(JSON.stringify(body));
  downloadBlob(JSON.stringify({ ...body, sha256Seal }, null, 2), `sy4-eeg-bundle-${Date.now()}.json`, 'application/json');
  return sha256Seal;
}

export function exportTelemetryCsv(state: AxiomState, vault: LocalVaultState): void {
  const header =
    'record_type,timestamp,title,shader,rgb_mode,contract_phase,cognitive_load_pct,inv_fps,stability_pct,sha256_status,sha256_digest';
  const liveRow = [
    'LIVE',
    new Date().toISOString(),
    'Current Frame',
    state.activeShader,
    state.rgbMode,
    state.contractPhase,
    state.cognitiveLoadPct,
    (1000 / Math.max(1, state.currentFrameMs)).toFixed(1),
    ((1 - state.perturbation) * 100).toFixed(1),
    state.sha256Verified ? 'VERIFIED' : 'DRIFT_MISMATCH',
    state.computedSha256,
  ].join(',');

  const statRows = vault.spectStats.map((r) =>
    [
      'SPECT_STAT',
      new Date(r.timestamp).toISOString(),
      `"${r.sessionTitle.replace(/"/g, '""')}"`,
      r.activeShader,
      r.rgbMode,
      r.contractPhase,
      r.cognitiveLoadPct,
      r.invertedFrameRate.toFixed(1),
      r.invertedStabilityIndex.toFixed(1),
      r.sha256IntegrityStatus,
      r.sha256Digest,
    ].join(',')
  );
  downloadBlob([header, liveRow, ...statRows].join('\n'), `sy4-eeg-telemetry-${Date.now()}.csv`, 'text/csv');
}

export function exportAuditMarkdown(state: AxiomState, vault: LocalVaultState, activePresetName: string): void {
  const wb = loadWorkbenchPrefs();
  const reg = computeRegister0x200f(0x0700);
  const alloy = getAlloyById(state.activeMetallurgiaId);
  const md = [
    `# SY4-EEG BlockMind — Workspace Audit Report`,
    ``,
    `- **Generated**: ${new Date().toISOString()}`,
    `- **Active Preset**: ${activePresetName}`,
    `- **Mode**: Offline Zero-Secret (\`localStorage\`)`,
    `- **Register Guard**: \`${reg.enforcedHex}\` (mask \`${reg.mask}\`, b15 parity = \`${reg.b15Parity}\`)`,
    ``,
    `## Active Render & Biometrics`,
    `| Field | Value |`,
    `| --- | --- |`,
    `| Shader Preset | \`${state.activeShader}\` |`,
    `| Raymarch Steps / Scale | ${state.maxSteps} / ${Math.round(state.renderScale * 100)}% |`,
    `| Alloy Profile | ${alloy.badge} (μ_r = ${alloy.muR}) |`,
    `| RGB Cognitive Mode | \`${state.rgbMode}\` |`,
    `| Dominant EEG / Coherence | ${state.dominantFrequencyHz.toFixed(1)} Hz / ${state.phaseCoherencePct}% |`,
    `| Contract Phase | \`${state.contractPhase}\` |`,
    `| Unicritic Consensus | ${state.unicriticEvaluation.consensusScore}% (\`${state.unicriticEvaluation.verdictLevel}\`) |`,
    `| Screen Filter Mode | \`${state.screenFilterAntMode}\` |`,
    ``,
    `## Workbench State`,
    `- **Control Room Sync**: ${wb.healedMode ? '13/13 Synapses · 10/10 Placeholders (100%)' : 'Baseline Audit (40% / 46%)'}`,
    `- **Active Persona**: \`${wb.activePersona ?? 'index.html'}\``,
    `- **Three-OFSM Config**: \`${wb.ofsmPerm ?? 'ABC'}\` · \`${wb.ofsmPolicy ?? 'barrier'}\` / \`${wb.ofsmRestore ?? 'correct'}\``,
    `- **Ops Target Media**: \`${wb.activeMedia ?? 'FLOPPY14.IMG'}\` (Rev #${wb.opsRevision ?? 1})`,
    ``,
    `## Local Vault Summary`,
    `- SPECT Stat Snapshots: ${vault.spectStats.length}`,
    `- SPECT Room Records: ${vault.spectRoomRecords.length}`,
    `- Script Verifications: ${vault.scriptVerifications.length}`,
    `- Unicritic Verdicts: ${vault.unicriticVerdicts.length}`,
    `- Unicritic Drift Logs: ${vault.unicriticDriftLogs.length}`,
    `- Latest SHA-256 Digest: \`${state.computedSha256}\` (simulated client digest — not an APK integrity seal)`,
    ``,
    `## Native Android Reconciliation (API 29–36)`,
    `> Web preview binds \`0.0.0.0:3000\` and persists data in \`localStorage\`; native enforcement lives in the separate \`:app\` Kotlin module (\`127.0.0.1:8420\` loopback ODM client).`,
    ``,
    `| Priority | Component | Web Root | Native :app | Status |`,
    `| --- | --- | --- | --- | --- |`,
    ...ANDROID_COMPAT_MATRIX.map(
      (r) => `| ${r.priority} | ${r.component} | ${r.webStatus} | ${r.androidStatus} | ${r.statusKind} |`
    ),
  ].join('\n');
  downloadBlob(md, `sy4-eeg-audit-${Date.now()}.md`, 'text/markdown');
}

export function parseImportedPresetJson(rawText: string): {
  preset?: WorkspacePreset;
  error?: string;
} {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const candidate = parsed.preset ?? parsed.snapshot ?? parsed;
    if (!isValidPreset(candidate)) {
      return { error: 'JSON does not match a valid SY4-EEG workspace preset schema.' };
    }
    const clean: WorkspacePreset = {
      ...candidate,
      id: `imported-${Date.now()}`,
      builtIn: false,
    };
    return { preset: clean };
  } catch {
    return { error: 'Invalid JSON file — could not parse contents.' };
  }
}
