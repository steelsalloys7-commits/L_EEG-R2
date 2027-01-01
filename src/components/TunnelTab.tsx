import React from 'react';
import {
  Activity,
  AudioWaveform,
  Compass,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { ODM_ALLOWLIST_COMMANDS, ODM_DOMAINS, SONIC_SWAP_MODES } from '../services/atlasOdmService';
import { SCREEN_FILTER_MODES, SHADER_PRESETS, ShaderPresetKey } from '../types/axiom';
import { HudCard, SectionHeader, SliderRow, Sparkline } from './HudPrimitives';
import { SubThresholdLatticeCanvas } from './SubThresholdLatticeCanvas';
import { AudioVisualDrive } from '../services/audioVisualSync';

interface TunnelTabProps {
  state: AxiomState;
  onSelectShader: (key: ShaderPresetKey) => void;
  onUpdateField: <K extends keyof AxiomState>(key: K, value: AxiomState[K]) => void;
  onUpdateMagPressure: (val: number) => void;
  onInjectFracture: () => void;
  onRepackageHeal: () => void;
  onStartBenchmark: () => void;
  onInjectInterconnectFault: () => void;
  onRemediateInterconnectLocal: () => void;
  onRunOdmCommand: (cmd: string) => void;
  onReanchorAtlas: () => void;
  onCycleSonicSwap: () => void;
  onToggleAtlasFlag: (flag: 'rgbKnowable' | 'frqKnowable' | 'atlasLostPath' | 'orIfLieDetected' | 'odmGateOn') => void;
  onSelectCenterLine: (code: string) => void;
  onOpenAudioTab: () => void;
  audioDriveRef?: React.MutableRefObject<AudioVisualDrive>;
}

export const TunnelTab: React.FC<TunnelTabProps> = ({
  state,
  onSelectShader,
  onUpdateField,
  onUpdateMagPressure,
  onInjectFracture,
  onRepackageHeal,
  onStartBenchmark,
  onInjectInterconnectFault,
  onRemediateInterconnectLocal,
  onRunOdmCommand,
  onReanchorAtlas,
  onCycleSonicSwap,
  onToggleAtlasFlag,
  onSelectCenterLine,
  onOpenAudioTab,
  audioDriveRef,
}) => {
  const integrityPct = Math.round((1 - state.perturbation) * 100);
  const atlas = state.atlasOdmState;
  const activeSwap = SONIC_SWAP_MODES.find((m) => m.id === atlas.sonicSwapMode) ?? SONIC_SWAP_MODES[0];

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Live Telemetry & Sparklines */}
      <HudCard accent="cyan">
        <SectionHeader
          title="Hex-Reflex Telemetry"
          subtitle={`${state.gpuRendererName} · ${state.gigaOpsLoad.toFixed(1)} GOPS`}
          rightText={`${state.currentFps} FPS · ${state.currentFrameMs.toFixed(1)} ms`}
          rightColor="#00F3FF"
        />
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="mb-1 flex items-center justify-between text-[10px] text-[#94A3B8]">
              <span>Frame Time</span>
              <span className="font-mono-tech text-[#00F3FF]">{state.currentFrameMs.toFixed(1)} ms</span>
            </div>
            <Sparkline values={state.frameTimeHistory} min={8} max={45} color="#00F3FF" height={34} />
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="mb-1 flex items-center justify-between text-[10px] text-[#94A3B8]">
              <span>Lattice Integrity</span>
              <span className="font-mono-tech text-[#00FF9D]">{integrityPct}%</span>
            </div>
            <Sparkline values={state.integrityHistory} min={0} max={100} color={integrityPct > 80 ? '#00FF9D' : '#FFAA00'} height={34} />
          </div>
        </div>

        {/* Action Strip */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={onInjectFracture}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#FF0055]/60 bg-[#FF0055]/15 px-3 py-2 text-[11px] font-semibold text-[#FF0055] transition-colors hover:bg-[#FF0055]/25 cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5" />
            Inject Fracture
          </button>
          <button
            onClick={onRepackageHeal}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#00FF9D]/60 bg-[#00FF9D]/15 px-3 py-2 text-[11px] font-semibold text-[#00FF9D] transition-colors hover:bg-[#00FF9D]/25 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Repackage & Heal
          </button>
          <button
            onClick={() => onUpdateField('paused', !state.paused)}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#121A28] px-3 py-2 text-[11px] font-semibold text-[#E2E8F0] transition-colors hover:border-[#00F3FF]/50 cursor-pointer"
          >
            {state.paused ? <Play className="h-3.5 w-3.5 text-[#00FF9D]" /> : <Pause className="h-3.5 w-3.5 text-[#FFAA00]" />}
            {state.paused ? 'Resume' : 'Pause'}
          </button>
          <button
            onClick={onStartBenchmark}
            disabled={state.benchmarkActive}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/12 px-3 py-2 text-[11px] font-semibold text-[#00F3FF] transition-colors hover:bg-[#00F3FF]/22 disabled:opacity-50 cursor-pointer"
          >
            <Activity className="h-3.5 w-3.5" />
            {state.benchmarkActive ? `Sweeping ${Math.round(state.benchmarkProgress * 100)}%` : 'Run 10s Benchmark'}
          </button>
        </div>

        {state.benchmarkActive && (
          <div className="lattice-fade-in relative mt-2.5 h-16 overflow-hidden rounded-xl border border-cyan-300/25 bg-[#050711]">
            <SubThresholdLatticeCanvas
              compact
              interactive={false}
              ariaLabel="Benchmark sweep lattice"
              audioDriveRef={audioDriveRef}
            />
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-[#050711]/85 via-[#050711]/35 to-transparent p-2.5">
              <div className="flex items-center justify-between font-mono-tech text-[10px]">
                <span className="flex items-center gap-1.5 text-cyan-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300" aria-hidden="true" />
                  Benchmark sweep active
                </span>
                <span className="tabular-nums text-cyan-100">{Math.round(state.benchmarkProgress * 100)}%</span>
              </div>
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-slate-400/20">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 transition-[width] duration-100"
                  style={{ width: `${Math.round(state.benchmarkProgress * 100)}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </HudCard>

      {/* Shader Presets */}
      <HudCard>
        <SectionHeader title="GLSL Shader Architecture" subtitle="4 compiled WebGL fragment pipelines" />
        <div className="grid grid-cols-2 gap-2">
          {SHADER_PRESETS.map((preset) => {
            const active = state.activeShader === preset.key;
            return (
              <button
                key={preset.key}
                onClick={() => onSelectShader(preset.key)}
                className={`rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-[#00F3FF] bg-[#00F3FF]/12 text-[#E2E8F0]'
                    : 'border-[#1E293B] bg-[#05070B]/60 text-[#94A3B8] hover:border-[#334155]'
                }`}
              >
                <div className="font-display text-[11px] font-bold tracking-wide text-[#E2E8F0]">
                  {preset.title}
                </div>
                <div className="mt-0.5 text-[10px] text-[#00F3FF]/80">{preset.complexityTag}</div>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-[#94A3B8]">
          {SHADER_PRESETS.find((p) => p.key === state.activeShader)?.description}
        </p>
      </HudCard>

      {/* Raymarch & Rotating Frequency Controls */}
      <HudCard>
        <SectionHeader
          title="Lattice & Raymarch Uniforms"
          subtitle="Real-time WebGL parameters"
          rightText={`Rot ${state.effectiveRotatingFrequencyHz.toFixed(2)} Hz`}
          rightColor="#B829FF"
        />
        <div className="space-y-3">
          <SliderRow
            label="Hex Lattice Scale"
            valueText={state.hexScale.toFixed(2)}
            value={state.hexScale}
            min={0.8}
            max={3.0}
            step={0.05}
            onChange={(v) => onUpdateField('hexScale', v)}
          />
          <SliderRow
            label="Reflex Light Density"
            valueText={state.reflexDensity.toFixed(2)}
            value={state.reflexDensity}
            min={0.4}
            max={2.6}
            step={0.05}
            onChange={(v) => onUpdateField('reflexDensity', v)}
            colorClass="amber"
          />
          <SliderRow
            label="Magnetic Pressure (0.0–3.0)"
            valueText={state.magPressure.toFixed(2)}
            value={state.magPressure}
            min={0}
            max={3}
            step={0.05}
            onChange={onUpdateMagPressure}
            colorClass="pink"
          />
          <SliderRow
            label="Anti-Mag Boundary Pulse"
            valueText={state.antiMagPulse.toFixed(2)}
            value={state.antiMagPulse}
            min={0.1}
            max={2.0}
            step={0.05}
            onChange={(v) => onUpdateField('antiMagPulse', v)}
            colorClass="purple"
          />
          <SliderRow
            label="Rotating Frequency"
            valueText={`${state.rotatingFrequencyHz.toFixed(2)} Hz`}
            value={state.rotatingFrequencyHz}
            min={0.05}
            max={3.0}
            step={0.05}
            onChange={(v) => onUpdateField('rotatingFrequencyHz', v)}
            colorClass="purple"
          />
          <SliderRow
            label="Self-Heal Rate"
            valueText={state.healRate.toFixed(2)}
            value={state.healRate}
            min={0.1}
            max={2.0}
            step={0.05}
            onChange={(v) => onUpdateField('healRate', v)}
            colorClass="green"
          />
          <div className="grid grid-cols-2 gap-3">
            <SliderRow
              label="Raymarch Steps"
              valueText={`${state.maxSteps}`}
              value={state.maxSteps}
              min={32}
              max={128}
              step={8}
              onChange={(v) => onUpdateField('maxSteps', v)}
            />
            <SliderRow
              label="Render Scale"
              valueText={`${Math.round(state.renderScale * 100)}%`}
              value={state.renderScale}
              min={0.45}
              max={1.0}
              step={0.05}
              onChange={(v) => onUpdateField('renderScale', v)}
            />
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={() => onUpdateField('rotationDirectionCw', !state.rotationDirectionCw)}
              className="rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] hover:border-[#00F3FF]/50 cursor-pointer"
            >
              Dir: {state.rotationDirectionCw ? 'CW' : 'CCW'}
            </button>
            <button
              onClick={() => onUpdateField('syncRotatingFrqWithEeg', !state.syncRotatingFrqWithEeg)}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                state.syncRotatingFrqWithEeg
                  ? 'border-[#00FF9D]/50 bg-[#00FF9D]/10 text-[#00FF9D]'
                  : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8]'
              }`}
            >
              EEG Rot Sync: {state.syncRotatingFrqWithEeg ? 'On' : 'Off'}
            </button>
            <button
              onClick={() => onUpdateField('fxaaEnabled', !state.fxaaEnabled)}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] cursor-pointer ${
                state.fxaaEnabled
                  ? 'border-[#00F3FF]/50 bg-[#00F3FF]/10 text-[#00F3FF]'
                  : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8]'
              }`}
            >
              FXAA 4-Tap: {state.fxaaEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      </HudCard>

      {/* Screen Filter Ant Overlay */}
      <HudCard>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#00FF9D]" />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">Screen Filter Ant</h3>
          </div>
          <button
            onClick={() => onUpdateField('showFilterStudioModal', true)}
            className="text-[11px] font-semibold text-[#00F3FF] hover:underline cursor-pointer"
          >
            Open Studio
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SCREEN_FILTER_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => onUpdateField('screenFilterAntMode', m.id)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                state.screenFilterAntMode === m.id
                  ? 'border-[#00FF9D] bg-[#00FF9D]/15 text-[#00FF9D]'
                  : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8] hover:text-[#E2E8F0]'
              }`}
            >
              {m.title}
            </button>
          ))}
        </div>
        {state.screenFilterAntMode !== 'off' && (
          <div className="mt-2.5 space-y-2">
            <SliderRow
              label="Filter Intensity"
              valueText={`${Math.round(state.screenFilterAntIntensity * 100)}%`}
              value={state.screenFilterAntIntensity}
              min={0.1}
              max={1.0}
              step={0.02}
              onChange={(v) => onUpdateField('screenFilterAntIntensity', v)}
              colorClass="green"
            />
            {state.screenFilterAntMode === 'ant_grid' && (
              <SliderRow
                label="Swarm Density"
                valueText={`${state.screenFilterAntSwarmDensity} agents`}
                value={state.screenFilterAntSwarmDensity}
                min={6}
                max={80}
                step={2}
                onChange={(v) => onUpdateField('screenFilterAntSwarmDensity', v)}
                colorClass="green"
              />
            )}
          </div>
        )}
      </HudCard>

      {/* GLSL Gate & Failload Guard */}
      <HudCard accent={state.glslGateTrue ? 'green' : 'amber'}>
        <SectionHeader
          title="GLSL Gate & Failload Guard"
          subtitle={state.glslGateDiagnostic}
          rightText={`Risk ${state.failloadRiskPct}%`}
          rightColor={state.failloadRiskPct > 65 ? '#FF0055' : '#00FF9D'}
        />
        <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="text-[#94A3B8]">GPU Risk</div>
            <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#00F3FF]">{state.failloadGpuRiskPct}%</div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="text-[#94A3B8]">Bio Risk</div>
            <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#FFAA00]">{state.failloadBiometricRiskPct}%</div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="text-[#94A3B8]">Filter Load</div>
            <div className="mt-0.5 font-mono-tech text-xs font-bold text-[#00FF9D]">{state.failloadAiRiskPct}%</div>
          </div>
        </div>
        <div className="mt-2.5 flex gap-2">
          <button
            onClick={() =>
              onUpdateField('glslGateTrue', !state.glslGateTrue)
            }
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-semibold cursor-pointer ${
              state.glslGateTrue
                ? 'border-[#FFAA00]/50 bg-[#FFAA00]/12 text-[#FFAA00]'
                : 'border-[#00FF9D]/60 bg-[#00FF9D]/15 text-[#00FF9D]'
            }`}
          >
            {state.glslGateTrue ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            {state.glslGateTrue ? 'Trigger Sanctuary Fallback' : 'Restore GLSL Gate TRUE'}
          </button>
        </div>
      </HudCard>

      {/* Live Audio Shortcut (controls now persistent above all tabs + dedicated Audio tab) */}
      <HudCard accent="cyan" className="py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AudioWaveform className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
            <span className="text-[11px] text-slate-200 truncate">
              Live Web Audio controls are pinned above every tab
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAudioTab}
            className="shrink-0 whitespace-nowrap rounded-lg border border-cyan-300/40 bg-cyan-400/12 px-2.5 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-400/20 cursor-pointer"
          >
            Open Audio Tab
          </button>
        </div>
      </HudCard>

      {/* Atlas Knowability & Center File-Line Spine */}
      <HudCard accent={atlas.asAtlasRedActive ? 'pink' : 'cyan'}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Compass className={`h-3.5 w-3.5 ${atlas.asAtlasRedActive ? 'text-[#FF0055]' : 'text-[#00F3FF]'}`} />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Atlas Knowability & ODM
            </h3>
          </div>
          <span
            className="font-mono-tech text-[10px] font-bold"
            style={{ color: atlas.asAtlasRedActive ? '#FF0055' : '#00FF9D' }}
          >
            {atlas.asAtlasRedActive ? 'AS ATLAS (RED)' : 'LOCKED'}
          </span>
        </div>

        {/* Simulated EEG-Derived 7-Band POT-FFT Bars */}
        <div className="mb-1 flex items-center justify-between text-[9px] text-[#94A3B8]">
          <span>Atlas 7-Band POT-FFT</span>
          <span className="font-mono-tech text-slate-400">SIMULATED (EEG-derived)</span>
        </div>
        <div className="mb-2.5 grid grid-cols-7 gap-1 rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
          {atlas.fftBands.map((b, i) => {
            const colors = ['#FF0055', '#FF6B00', '#FFAA00', '#00FF9D', '#00F3FF', '#60A5FA', '#B829FF'];
            return (
              <div key={b.label} className="flex flex-col items-center gap-1">
                <div className="flex h-12 w-full items-end justify-center rounded bg-[#0C1322]">
                  <div
                    className="w-2.5 rounded-t transition-all duration-100"
                    style={{ height: `${Math.round(b.value * 100)}%`, backgroundColor: colors[i] }}
                  />
                </div>
                <span className="text-[9px] text-[#94A3B8]">{b.label}</span>
              </div>
            );
          })}
        </div>

        <div className="mb-2 flex flex-wrap gap-1.5">
          <button
            onClick={() => onToggleAtlasFlag('rgbKnowable')}
            className={`rounded border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
              atlas.rgbKnowable ? 'border-[#00FF9D]/50 text-[#00FF9D]' : 'border-[#FF0055]/60 bg-[#FF0055]/15 text-[#FF0055]'
            }`}
          >
            RGB: {atlas.rgbKnowable ? 'Knowable' : 'Lost'}
          </button>
          <button
            onClick={() => onToggleAtlasFlag('frqKnowable')}
            className={`rounded border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
              atlas.frqKnowable ? 'border-[#00FF9D]/50 text-[#00FF9D]' : 'border-[#FF0055]/60 bg-[#FF0055]/15 text-[#FF0055]'
            }`}
          >
            FRQ: {atlas.frqKnowable ? 'Knowable' : 'Lost'}
          </button>
          <button
            onClick={() => onToggleAtlasFlag('orIfLieDetected')}
            className={`rounded border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
              !atlas.orIfLieDetected ? 'border-[#1E293B] text-[#94A3B8]' : 'border-[#FF0055]/60 bg-[#FF0055]/15 text-[#FF0055]'
            }`}
          >
            Lie Check: {atlas.orIfLieDetected ? 'Triggered' : 'Clear'}
          </button>
          <button
            onClick={onCycleSonicSwap}
            className="rounded border border-[#B829FF]/50 bg-[#B829FF]/12 px-2 py-1 text-[10px] font-semibold text-[#B829FF] cursor-pointer"
          >
            Swap: {activeSwap.title.split(' ')[0]}
          </button>
          <button
            onClick={onReanchorAtlas}
            className="rounded border border-[#00F3FF]/50 bg-[#00F3FF]/12 px-2 py-1 text-[10px] font-semibold text-[#00F3FF] cursor-pointer"
          >
            Re-anchor
          </button>
        </div>

        {/* Center File-Line Spine */}
        <div className="space-y-1">
          {atlas.centerSpineLines.map((line) => (
            <button
              key={line.lineCode}
              onClick={() => onSelectCenterLine(line.lineCode)}
              className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-[10px] transition-colors cursor-pointer ${
                atlas.selectedLineCode === line.lineCode
                  ? 'border-[#00F3FF]/60 bg-[#00F3FF]/10'
                  : 'border-[#1E293B] bg-[#05070B]/60'
              }`}
            >
              <span className="truncate font-semibold text-[#E2E8F0]">
                {line.lineCode} · {line.thoughtTitle}
              </span>
              <span
                className="shrink-0 font-mono-tech font-bold"
                style={{ color: line.isAtlasRedAlert ? '#FF0055' : '#00FF9D' }}
              >
                {line.liveVerdict}
              </span>
            </button>
          ))}
        </div>

        {/* ODM Stack Controller */}
        <div className="mt-2.5 rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-[#94A3B8]">
              odm_stack_ctl · {ODM_DOMAINS.length} domains
            </span>
            <button
              onClick={() => onToggleAtlasFlag('odmGateOn')}
              className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                atlas.odmGateOn ? 'bg-[#00FF9D]/20 text-[#00FF9D]' : 'bg-[#FF0055]/20 text-[#FF0055]'
              }`}
            >
              Gate: {atlas.odmGateOn ? 'ON' : 'OFF'}
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {ODM_ALLOWLIST_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                onClick={() => onRunOdmCommand(cmd)}
                className="rounded border border-[#1E293B] bg-[#0C1322] px-2 py-1 font-mono-tech text-[10px] text-[#E2E8F0] hover:border-[#00F3FF]/60 cursor-pointer"
              >
                {cmd}
              </button>
            ))}
          </div>
          <p className="mt-2 font-mono-tech text-[10px] text-[#00F3FF]/90">{atlas.lastOdmOutput}</p>
        </div>
      </HudCard>

      {/* Local-Only Paths Interconnect */}
      <HudCard accent={state.localInterconnectState.checkPassTrueOnly ? 'green' : 'pink'}>
        <SectionHeader
          title="Local-Only Interconnect (Browser Sim)"
          subtitle={`${state.localInterconnectState.statusSummary} · native enforcement lives in :app`}
          rightText={state.localInterconnectState.assertionToken}
          rightColor={state.localInterconnectState.checkPassTrueOnly ? '#00FF9D' : '#FF0055'}
        />
        <div className="space-y-1">
          {state.localInterconnectState.nodes.map((node) => (
            <div
              key={node.id}
              className="flex items-center justify-between gap-2 rounded-md border border-[#1E293B] bg-[#05070B]/60 px-2.5 py-1.5 text-[10px]"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[#E2E8F0] truncate">
                  {node.id} · {node.code}
                </div>
                <div className="font-mono-tech text-[9px] text-[#64748B] truncate">{node.localPath}</div>
              </div>
              <span
                className="shrink-0 font-mono-tech font-bold"
                style={{ color: node.isStrictlyLocal ? '#00FF9D' : '#FF0055' }}
              >
                {node.isStrictlyLocal ? 'LOCAL' : 'EGRESS'}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            onClick={onInjectInterconnectFault}
            className="rounded-lg border border-[#FFAA00]/50 bg-[#FFAA00]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#FFAA00] cursor-pointer"
          >
            Simulate Egress Fault
          </button>
          <button
            onClick={onRemediateInterconnectLocal}
            className="rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#00FF9D] cursor-pointer"
          >
            Restore Local Only
          </button>
        </div>
      </HudCard>

      {/* Live Event Log */}
      <HudCard>
        <div className="mb-2 flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#94A3B8]" />
          <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">Event Log</h3>
        </div>
        <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
          {state.healLogs.slice(0, 14).map((log) => {
            const color =
              log.severity === 'CRITICAL'
                ? '#FF0055'
                : log.severity === 'WARNING'
                  ? '#FFAA00'
                  : log.severity === 'NOMINAL'
                    ? '#00FF9D'
                    : '#00F3FF';
            return (
              <div key={log.id} className="flex gap-2 text-[10px] leading-snug">
                <span className="shrink-0 font-mono-tech text-[#64748B]">{log.timestamp}</span>
                <span className="shrink-0 font-mono-tech font-bold" style={{ color }}>
                  [{log.tag}]
                </span>
                <span className="text-[#CBD5E1]">{log.message}</span>
              </div>
            );
          })}
        </div>
      </HudCard>
    </div>
  );
};
