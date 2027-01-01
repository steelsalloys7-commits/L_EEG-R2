import React, { useEffect, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Bot,
  Code2,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Layers,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Workflow,
} from 'lucide-react';
import { AssistantTab } from './components/AssistantTab';
import { AudioControlBar } from './components/AudioControlBar';
import { AudioTelemetryPanel } from './components/AudioTelemetryPanel';
import {
  BenchmarkReportModal,
  EmbeddedProfilerModal,
  FilterStudioModal,
  GlslSourceModal,
  ProtocolOModal,
} from './components/AxiomModals';
import { BiometricsTab } from './components/BiometricsTab';
import { CodexTab } from './components/CodexTab';
import { ControlTab } from './components/ControlTab';
import { GlslViewport } from './components/GlslViewport';
import {
  LatticeProcessingOverlay,
  ProcessingOverlayStatus,
} from './components/LatticeProcessingOverlay';
import { OfsmTab } from './components/OfsmTab';
import { OpsTab } from './components/OpsTab';
import { PresetExportModal } from './components/PresetExportModal';
import { SpectTab } from './components/SpectTab';
import { TunnelTab } from './components/TunnelTab';
import { UnicriticTab } from './components/UnicriticTab';
import { useAudioTelemetry } from './hooks/useAudioTelemetry';
import { useAxiomEngine } from './hooks/useAxiomEngine';
import { evaluateAtlasOdmState } from './services/atlasOdmService';
import {
  BUILT_IN_PRESETS,
  WorkspacePreset,
  getAlloyById,
  loadCustomPresets,
  persistPresetWorkbench,
  saveCustomPresets,
} from './services/presetExportService';
import { loadWorkbenchPrefs, saveWorkbenchPrefs } from './services/storageService';
import { CONTRACT_PHASES, HUD_TABS, HudTab, UNICRITIC_LEVEL_META } from './types/axiom';

const TAB_ICONS: Record<HudTab, React.FC<{ className?: string }>> = {
  TUNNEL: Layers,
  AUDIO: AudioWaveform,
  BIOMETRICS: Activity,
  UNICRITIC: ShieldAlert,
  CODEX: Cpu,
  SPECT: Database,
  CONTROL: Sliders,
  OFSM: Workflow,
  OPS: GitBranch,
  ASSISTANT: Bot,
};

export function App() {
  const engine = useAxiomEngine();
  const audio = useAudioTelemetry();
  const { state, vault } = engine;
  const [cockpitExpanded, setCockpitExpanded] = useState<boolean>(() => Boolean(loadWorkbenchPrefs().cockpitExpanded));
  const [customPresets, setCustomPresets] = useState<WorkspacePreset[]>(() => loadCustomPresets());
  const [activePresetId, setActivePresetId] = useState<string>(BUILT_IN_PRESETS[0].id);
  const [presetModalSection, setPresetModalSection] = useState<'PRESETS' | 'EXPORT' | null>(null);
  const [presetEpoch, setPresetEpoch] = useState<number>(0);
  const [processingStatus, setProcessingStatus] = useState<ProcessingOverlayStatus | null>(null);
  const [ambientLatticeOpen, setAmbientLatticeOpen] = useState<boolean>(false);
  const [bootActive, setBootActive] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [bootProgress, setBootProgress] = useState<number>(0.18);

  useEffect(() => {
    if (!bootActive) return;
    const t1 = window.setTimeout(() => setBootProgress(0.54), 380);
    const t2 = window.setTimeout(() => setBootProgress(0.86), 820);
    const t3 = window.setTimeout(() => setBootProgress(1), 1180);
    const tDone = window.setTimeout(() => setBootActive(false), 1460);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(tDone);
    };
  }, [bootActive]);

  const bootStatusText =
    bootProgress < 0.45
      ? 'Initializing WebGL shader pipeline...'
      : bootProgress < 0.8
        ? 'Restoring local vault & presets...'
        : bootProgress < 1
          ? 'Calibrating Sub-Threshold Lattice II...'
          : 'Ready';

  const activeOverlayStatus: ProcessingOverlayStatus | null = ambientLatticeOpen
    ? {
        mode: 'ambient',
        title: 'Sub-Threshold Lattice II',
        subtitle: 'Move to bend · Click / tap to pulse',
      }
    : processingStatus
      ? processingStatus
      : bootActive
        ? {
            mode: 'boot',
            title: 'SY4-EEG BlockMind',
            subtitle: 'Sub-Threshold Lattice II · Local Air-Gapped Workspace',
            statusText: bootStatusText,
            progress: bootProgress,
          }
        : null;

  const allPresets = [...BUILT_IN_PRESETS, ...customPresets];
  const phase = CONTRACT_PHASES[state.contractPhase];
  const verdictMeta = UNICRITIC_LEVEL_META[state.unicriticEvaluation.verdictLevel];

  const toggleCockpitWidth = () => {
    setCockpitExpanded((prev) => {
      const next = !prev;
      saveWorkbenchPrefs({ cockpitExpanded: next });
      return next;
    });
  };

  const applyWorkspacePreset = (preset: WorkspacePreset) => {
    engine.applyMetallurgiaPreset(getAlloyById(preset.alloyId));
    engine.updateField('activeShader', preset.shader.activeShader);
    engine.updateField('hexScale', preset.shader.hexScale);
    engine.updateField('reflexDensity', preset.shader.reflexDensity);
    engine.updateField('magPressure', preset.shader.magPressure);
    engine.updateField('antiMagPulse', preset.shader.antiMagPulse);
    engine.updateField('maxSteps', preset.shader.maxSteps);
    engine.updateField('renderScale', preset.shader.renderScale);
    engine.updateField('fxaaEnabled', preset.shader.fxaaEnabled);
    engine.updateField('rotatingFrequencyHz', preset.shader.rotatingFrequencyHz);
    engine.updateField('rgbMode', preset.biometrics.rgbMode);
    engine.updateField('screenFilterAntMode', preset.biometrics.screenFilterAntMode);
    engine.updateField('screenFilterAntIntensity', preset.biometrics.screenFilterAntIntensity);
    engine.updateField('activeTab', preset.targetTab);
    persistPresetWorkbench(preset);
    setActivePresetId(preset.id);
    setPresetEpoch((e) => e + 1);
  };

  const handleSaveCustomPreset = (preset: WorkspacePreset) => {
    setCustomPresets((prev) => {
      const next = [...prev, preset];
      saveCustomPresets(next);
      return next;
    });
    setActivePresetId(preset.id);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveCustomPresets(next);
      return next;
    });
    if (activePresetId === id) {
      setActivePresetId(BUILT_IN_PRESETS[0].id);
    }
  };

  const handleToggleAtlasFlag = (
    flag: 'rgbKnowable' | 'frqKnowable' | 'atlasLostPath' | 'orIfLieDetected' | 'odmGateOn'
  ) => {
    const nextPrev = { ...state.atlasOdmState, [flag]: !state.atlasOdmState[flag] };
    engine.updateField(
      'atlasOdmState',
      evaluateAtlasOdmState({
        prev: nextPrev,
        eegBands: state.eegBands,
        simTimeSec: state.simTime,
        perturbation: state.perturbation,
        glslGateTrue: state.glslGateTrue,
        checkPassTrueOnly: state.localInterconnectState.checkPassTrueOnly,
      })
    );
  };

  const handleSelectCenterLine = (code: string) => {
    engine.updateField('atlasOdmState', {
      ...state.atlasOdmState,
      selectedLineCode: code,
    });
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#050711] text-[#E2E8F0]">
      {/* Top HUD Command Bar */}
      <header className="z-20 flex shrink-0 min-w-0 items-center justify-between gap-3 border-b border-slate-400/14 bg-[#090D1C]/72 px-3 py-2 backdrop-blur-md md:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(103,232,249,0.75)]" aria-hidden="true" />
            <h1 className="truncate font-display text-xs font-bold tracking-[0.14em] text-slate-100 sm:text-sm">
              SY4-EEG <span className="text-cyan-300">BlockMind</span>
            </h1>
          </div>

          <div className="hidden items-center gap-2.5 text-[11px] text-[#94A3B8] lg:flex">
            <span aria-hidden="true">·</span>
            <span className="font-mono-tech text-[#E2E8F0]">{state.currentFps} FPS</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tech font-semibold" style={{ color: phase.color }}>
              {state.contractPhase}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tech font-semibold" style={{ color: verdictMeta.color }}>
              Unicritic {state.unicriticEvaluation.consensusScore}%
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAmbientLatticeOpen(true)}
            title="Open Sub-Threshold Lattice II ambient view"
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-violet-400/25 bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-medium text-violet-200 transition hover:bg-violet-500/25 active:scale-95"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Lattice</span>
          </button>
          <button
            type="button"
            onClick={() => setPresetModalSection('PRESETS')}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-400/20 bg-slate-700/35 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-cyan-300/40 hover:text-cyan-200 active:scale-95"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Presets</span>
          </button>
          <button
            type="button"
            onClick={() => engine.updateField('showGlslModal', true)}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-400/20 bg-slate-700/35 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-cyan-300/40 hover:text-cyan-200 active:scale-95"
          >
            <Code2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">GLSL</span>
          </button>
          <button
            type="button"
            onClick={() => engine.updateField('showProtocolOModal', true)}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-400/20 bg-slate-700/35 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-[#00FF9D]/45 hover:text-[#00FF9D] active:scale-95"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Protocol O</span>
          </button>
          <button
            type="button"
            onClick={() => engine.updateField('hudVisible', !state.hudVisible)}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-cyan-300/25 bg-cyan-400/15 px-2.5 py-1.5 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-400/25 active:scale-95"
          >
            {state.hudVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{state.hudVisible ? 'Hide HUD' : 'Show HUD'}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace: Full-bleed WebGL Viewport + Floating HUD Cockpit */}
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:block">
        <div
          className={`relative w-full md:absolute md:inset-0 md:h-full ${
            state.hudVisible
              ? 'h-[32dvh] min-h-[140px] max-h-[36dvh] shrink-0 md:min-h-0 md:max-h-none'
              : 'min-h-0 flex-1 h-full'
          }`}
        >
          <GlslViewport
            state={state}
            onFrameTelemetry={engine.onGlFrameTelemetry}
            onOrbitalTouch={(yaw, pitch) => {
              engine.updateField('orbitalYawNorm', yaw);
              engine.updateField('orbitalPitchNorm', pitch);
            }}
            audioDriveRef={audio.visualDriveRef}
            avSyncPrefs={audio.avSyncPrefs}
          />
        </div>

        {/* Floating Glassmorphic Cockpit Panel */}
        {state.hudVisible && (
          <aside
            className={`glass-panel z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t border-slate-400/14 transition-[width] duration-200 md:absolute md:right-3 md:top-3 md:bottom-3 md:max-w-[calc(100%-1.5rem)] md:rounded-2xl ${
              cockpitExpanded ? 'md:w-[min(860px,68vw)]' : 'md:w-[440px] lg:w-[480px]'
            }`}
          >
            {/* Tab Navigation Bar + Desktop Expand Toggle */}
            <div className="flex shrink-0 items-stretch border-b border-slate-400/14 bg-[#050711]/60">
              <nav
                aria-label="HUD Subsystems"
                className="flex flex-1 items-stretch overflow-x-auto"
              >
                {HUD_TABS.map((tab) => {
                  const Icon = TAB_ICONS[tab.id];
                  const active = state.activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => engine.updateField('activeTab', tab.id)}
                      className={`relative flex shrink-0 flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap px-2.5 py-2 text-[10px] font-medium transition ${
                        active ? 'text-[#00F3FF]' : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="font-display text-[9px] font-bold tracking-wider">
                        {tab.label}
                      </span>
                      {active && (
                        <span
                          className="absolute bottom-0 left-1.5 right-1.5 h-0.5 rounded-full bg-[#00F3FF]"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={toggleCockpitWidth}
                title={cockpitExpanded ? 'Compact cockpit panel' : 'Expand cockpit panel'}
                aria-label={cockpitExpanded ? 'Compact cockpit panel' : 'Expand cockpit panel'}
                className="hidden shrink-0 items-center justify-center border-l border-[#1E293B] px-2.5 text-[#94A3B8] transition hover:text-[#00F3FF] md:flex"
              >
                {cockpitExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            </div>

            {/* Compact Single-Line Preset Quick-Bar */}
            <div className="flex shrink-0 items-center gap-1.5 border-b border-slate-400/14 bg-[#050711]/55 px-3 py-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#00F3FF]" aria-hidden="true" />
              <select
                aria-label="Active workspace preset"
                value={activePresetId}
                onChange={(e) => {
                  const chosen = allPresets.find((p) => p.id === e.target.value);
                  if (chosen) {
                    applyWorkspacePreset(chosen);
                    engine.showToast(`Applied preset "${chosen.name}"`);
                  }
                }}
                className="min-w-0 flex-1 truncate rounded-md border border-[#1E293B] bg-[#0C1322] px-2 py-1 font-mono-tech text-[10px] font-medium text-[#E2E8F0] focus:border-[#00F3FF]/60 focus:outline-none"
              >
                <optgroup label="Built-in Profiles" className="bg-[#0C1322] text-[#94A3B8]">
                  {BUILT_IN_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0C1322] text-[#E2E8F0]">
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                {customPresets.length > 0 && (
                  <optgroup label="Custom Saved" className="bg-[#0C1322] text-[#94A3B8]">
                    {customPresets.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#0C1322] text-[#E2E8F0]">
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <button
                type="button"
                onClick={() => setPresetModalSection('PRESETS')}
                className="shrink-0 whitespace-nowrap rounded-md border border-[#1E293B] bg-[#0C1322] px-2 py-1 text-[10px] font-medium text-[#CBD5E1] transition hover:border-[#00F3FF]/50 hover:text-[#00F3FF]"
              >
                Manage
              </button>
              <button
                type="button"
                onClick={() => setPresetModalSection('EXPORT')}
                className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-[#00FF9D]/40 bg-[#00FF9D]/10 px-2 py-1 text-[10px] font-semibold text-[#00FF9D] transition hover:bg-[#00FF9D]/20"
              >
                <Download className="h-3 w-3" />
                Export
              </button>
            </div>

            {/* Always-Visible Persistent Audio Control Bar (separate from Assist TTS) */}
            <AudioControlBar
              audio={audio}
              isAudioTabActive={state.activeTab === 'AUDIO'}
              onOpenAudioTab={() => engine.updateField('activeTab', 'AUDIO')}
            />

            {/* Scrollable Active Tab Body */}
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
              {state.activeTab === 'TUNNEL' && (
                <TunnelTab
                  state={state}
                  onSelectShader={engine.selectShaderPreset}
                  onUpdateField={engine.updateField}
                  onUpdateMagPressure={engine.updateMagPressure}
                  onInjectFracture={() => engine.injectFracture(0.85)}
                  onRepackageHeal={engine.triggerRepackageHeal}
                  onStartBenchmark={engine.startBenchmark}
                  onInjectInterconnectFault={engine.injectInterconnectFault}
                  onRemediateInterconnectLocal={engine.remediateInterconnectLocal}
                  onRunOdmCommand={engine.runOdmCommand}
                  onReanchorAtlas={engine.reanchorAtlasAndRestore}
                  onCycleSonicSwap={engine.cycleSonicSwapMode}
                  onToggleAtlasFlag={handleToggleAtlasFlag}
                  onSelectCenterLine={handleSelectCenterLine}
                  onOpenAudioTab={() => engine.updateField('activeTab', 'AUDIO')}
                  audioDriveRef={audio.visualDriveRef}
                />
              )}

              {state.activeTab === 'AUDIO' && (
                <AudioTelemetryPanel audio={audio} />
              )}

              {state.activeTab === 'BIOMETRICS' && (
                <BiometricsTab
                  state={state}
                  probeState={audio.probeState}
                  probeStatus={audio.probeStatus}
                  onOpenAudioTab={() => engine.updateField('activeTab', 'AUDIO')}
                  onUpdateField={engine.updateField}
                  onUpdateEegBand={engine.updateEegBand}
                  onApplyPreset={engine.applyBiometricPreset}
                  onInjectAsCorePulse={engine.injectAsCorePulse}
                />
              )}

              {state.activeTab === 'UNICRITIC' && (
                <UnicriticTab
                  state={state}
                  verdicts={vault.unicriticVerdicts}
                  onInjectDrift={engine.injectCriticalDrift}
                  onExecuteRemediation={engine.executeUnicriticRemediation}
                  onRemediateSingleAxis={engine.remediateSingleAxis}
                  onToggleDistortion={(enabled) =>
                    engine.updateField('unicriticDistortionEnabled', enabled)
                  }
                  onSimulateContinuity={engine.simulateContinuityAutoRemediate}
                  onLogManualVerdict={engine.logManualVerdict}
                  onDeleteVerdict={engine.deleteVerdict}
                />
              )}

              {state.activeTab === 'CODEX' && (
                <CodexTab
                  state={state}
                  verifications={vault.scriptVerifications}
                  onUpdateField={engine.updateField}
                  onLoadEntry={engine.loadCodexEntryIntoVerifier}
                  onExecuteCleanAndVerify={engine.executeCleanAndVerifyScript}
                  onApplyAlloy={engine.applyMetallurgiaPreset}
                  onSimulateLicensingDrift={engine.simulateLicensingDrift}
                  onSelfCorrectLicensing={engine.selfCorrectLicensing}
                  onSealWhitepaper={engine.sealWhitepaperDigest}
                  onCopyToast={engine.showToast}
                />
              )}

              {state.activeTab === 'SPECT' && (
                <SpectTab
                  state={state}
                  vault={vault}
                  onUpdateField={engine.updateField}
                  onCaptureSnapshot={engine.captureSpectSnapshot}
                  onDeleteStat={engine.deleteSpectStat}
                  onDeleteRoomRecord={engine.deleteSpectRoomRecord}
                  onDeleteDriftLog={engine.deleteDriftLog}
                  onClearAll={engine.clearAllSpectRecords}
                  onToast={engine.showToast}
                />
              )}

              {state.activeTab === 'CONTROL' && (
                <ControlTab
                  onToast={engine.showToast}
                  presetEpoch={presetEpoch}
                  onProcessingChange={setProcessingStatus}
                />
              )}

              {state.activeTab === 'OFSM' && (
                <OfsmTab
                  onToast={engine.showToast}
                  presetEpoch={presetEpoch}
                  onProcessingChange={setProcessingStatus}
                />
              )}

              {state.activeTab === 'OPS' && (
                <OpsTab
                  state={state}
                  onApplyAlloy={engine.applyMetallurgiaPreset}
                  onToast={engine.showToast}
                  presetEpoch={presetEpoch}
                  onProcessingChange={setProcessingStatus}
                />
              )}

              {state.activeTab === 'ASSISTANT' && (
                <AssistantTab
                  onToast={engine.showToast}
                  callbacks={{
                    onNavigateTab: (tab) => engine.updateField('activeTab', tab),
                    onSelectShader: (shader) => engine.selectShaderPreset(shader),
                    onSetRgbMode: (mode) => engine.updateField('rgbMode', mode),
                    onOpenExport: () => setPresetModalSection('EXPORT'),
                    onOpenLattice: () => setAmbientLatticeOpen(true),
                    onTriggerHeal: () => engine.triggerRepackageHeal(),
                    onRunProtocolO: () => engine.updateField('showProtocolOModal', true),
                    getWorkspaceSummary: () => ({
                      activeTab: state.activeTab,
                      activeShader: state.activeShader,
                      rgbMode: state.rgbMode,
                      dominantFrequencyHz: state.dominantFrequencyHz,
                      unicriticScore: state.unicriticEvaluation.consensusScore,
                      perturbationPct: Math.round(state.perturbation * 100),
                    }),
                  }}
                />
              )}
            </div>
          </aside>
        )}

        {/* Toast Notification Banner */}
        {state.toastMessage && (
          <div className="glass-panel toast-enter pointer-events-none fixed right-5 top-14 z-[60] rounded-xl px-3.5 py-2 font-mono-tech text-xs text-cyan-100">
            {state.toastMessage}
          </div>
        )}
      </main>

      {/* Modals */}
      {state.showGlslModal && (
        <GlslSourceModal
          state={state}
          onClose={() => engine.updateField('showGlslModal', false)}
          onToast={engine.showToast}
        />
      )}

      {state.benchmarkReport && !state.benchmarkActive && (
        <BenchmarkReportModal
          state={state}
          onClose={() => engine.updateField('benchmarkReport', null)}
        />
      )}

      {state.showProfilerModal && (
        <EmbeddedProfilerModal onClose={() => engine.updateField('showProfilerModal', false)} />
      )}

      {state.showProtocolOModal && (
        <ProtocolOModal
          state={state}
          probeState={audio.probeState}
          onGenerateCert={engine.generateProtocolOCert}
          onClose={() => engine.updateField('showProtocolOModal', false)}
        />
      )}

      {state.showFilterStudioModal && (
        <FilterStudioModal
          state={state}
          onUpdateField={engine.updateField}
          onClose={() => engine.updateField('showFilterStudioModal', false)}
          onToast={engine.showToast}
        />
      )}

      {presetModalSection !== null && (
        <PresetExportModal
          initialSection={presetModalSection}
          state={state}
          vault={vault}
          customPresets={customPresets}
          activePresetId={activePresetId}
          onApplyPreset={applyWorkspacePreset}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onClose={() => setPresetModalSection(null)}
          onToast={engine.showToast}
        />
      )}

      {activeOverlayStatus && (
        <LatticeProcessingOverlay
          status={activeOverlayStatus}
          onDismiss={() => {
            if (ambientLatticeOpen) setAmbientLatticeOpen(false);
            else if (processingStatus) setProcessingStatus(null);
            else if (bootActive) setBootActive(false);
          }}
          onToast={engine.showToast}
          audioDriveRef={audio.visualDriveRef}
        />
      )}
    </div>
  );
}

export default App;
