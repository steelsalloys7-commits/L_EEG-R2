import React, { useState } from 'react';
import { Activity, Lock, Search, Zap } from 'lucide-react';
import { WAVE_BAND_META, type WaveProbeSnapshot } from '../../shared/waveProbeContract';
import { AxiomState } from '../hooks/useAxiomEngine';
import { ProbeConnectionStatus } from '../hooks/useAudioTelemetry';
import { AS_CORE_PROFILES, RgbChannelAxis } from '../services/asCoreService';
import { DEFAULT_HINT_SYMBOL, RETRO_HUNT_SYMBOL, lookupPressureHint } from '../services/pressureChecks';
import {
  AS_IF_TUNNEL_STATES,
  CONTRACT_PHASES,
  EegBandState,
  RGB_COGNITIVE_MODES,
  RgbCognitiveModeId,
  getDominantBandName,
} from '../types/axiom';
import { HudCard, SectionHeader, SliderRow, Sparkline } from './HudPrimitives';

interface BiometricsTabProps {
  state: AxiomState;
  probeState?: WaveProbeSnapshot | null;
  probeStatus?: ProbeConnectionStatus;
  onOpenAudioTab?: () => void;
  onUpdateField: <K extends keyof AxiomState>(key: K, value: AxiomState[K]) => void;
  onUpdateEegBand: (band: keyof EegBandState, val: number) => void;
  onApplyPreset: (preset: 'DEEP_FOCUS' | 'CREATIVE' | 'CALM_TRUTH' | 'HIGH_STRESS') => void;
  onInjectAsCorePulse: (axis: RgbChannelAxis) => void;
}

export const BiometricsTab: React.FC<BiometricsTabProps> = ({
  state,
  probeState,
  probeStatus,
  onOpenAudioTab,
  onUpdateField,
  onUpdateEegBand,
  onApplyPreset,
  onInjectAsCorePulse,
}) => {
  const [hintQuery, setHintQuery] = useState(DEFAULT_HINT_SYMBOL);
  const hintResult = lookupPressureHint(hintQuery);
  const asCore = state.asCoreFrame;
  const phase = CONTRACT_PHASES[state.contractPhase];
  const tunnel = AS_IF_TUNNEL_STATES[state.asIfTunnelState];
  const orderedCount = state.osaMatrix.filter((c) => c.isOrdered).length;

  const syncBandsToProbe = () => {
    if (!probeState) return;
    onUpdateEegBand('delta', Number(Math.min(1, probeState.weights.delta * 1.65).toFixed(2)));
    onUpdateEegBand('theta', Number(Math.min(1, probeState.weights.theta * 1.65).toFixed(2)));
    onUpdateEegBand('alpha', Number(Math.min(1, probeState.weights.alpha * 1.65).toFixed(2)));
    onUpdateEegBand('beta', Number(Math.min(1, probeState.weights.beta * 1.65).toFixed(2)));
    onUpdateEegBand('gamma', Number(Math.min(1, probeState.weights.gamma * 1.65).toFixed(2)));
  };

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Backend Wave-Round Probe Cross-Link */}
      {probeState && (
        <HudCard accent={probeStatus === 'LIVE' ? 'green' : 'amber'} className="py-2.5">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#00FF9D]" />
              <span className="truncate font-display text-[11px] font-bold tracking-wider text-[#E2E8F0]">
                Backend Wave Probe · {probeState.roundLabel}
              </span>
            </div>
            <span className="shrink-0 font-mono-tech text-[10px] text-cyan-200 tabular-nums">
              {probeState.target.carrierHz.toFixed(1)} Hz / {probeState.target.beatHz.toFixed(1)} Hz
            </span>
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-tech text-[10px] text-slate-300 tabular-nums">
            {WAVE_BAND_META.map((b) => (
              <span key={b.key}>
                <span style={{ color: b.color }}>{b.key[0].toUpperCase()}</span>{' '}
                {Math.round(probeState.weights[b.key] * 100)}%
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={syncBandsToProbe}
              className="shrink-0 whitespace-nowrap rounded-lg border border-[#00FF9D]/45 bg-[#00FF9D]/14 px-2.5 py-1 text-[10px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/22 cursor-pointer"
            >
              Sync EEG Bands to Probe
            </button>
            {onOpenAudioTab && (
              <button
                type="button"
                onClick={onOpenAudioTab}
                className="shrink-0 whitespace-nowrap rounded-lg border border-slate-400/20 px-2.5 py-1 text-[10px] text-slate-300 hover:border-cyan-300/40 hover:text-cyan-200 cursor-pointer"
              >
                Open Audio Studio
              </button>
            )}
          </div>
        </HudCard>
      )}

      {/* as[core] Real-Time RGB Stream */}
      <HudCard accent="cyan">
        <SectionHeader
          title="as[core] RGB Biometric Stream (Simulated)"
          subtitle={`${asCore.asCoreToken} · Balance ${asCore.rgbChromaticBalancePct}% · no physical BLE/EEG hardware`}
          rightText={state.asCoreStreamActive ? `${state.asCoreCadenceHz} Hz Sim` : 'Paused'}
          rightColor={state.asCoreStreamActive ? '#00FF9D' : '#FFAA00'}
        />

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg border border-[#FF0055]/35 bg-[#05070B]/70 p-2">
            <div className="text-[10px] text-[#94A3B8]">Red · Creativity</div>
            <div className="font-mono-tech text-sm font-bold text-[#FF0055]">
              {(asCore.redChannelCreativity * 100).toFixed(0)}%
            </div>
            <Sparkline values={asCore.historyR} min={0} max={1} color="#FF0055" height={24} />
          </div>
          <div className="rounded-lg border border-[#00FF9D]/35 bg-[#05070B]/70 p-2">
            <div className="text-[10px] text-[#94A3B8]">Green · Truth</div>
            <div className="font-mono-tech text-sm font-bold text-[#00FF9D]">
              {(asCore.greenChannelTruth * 100).toFixed(0)}%
            </div>
            <Sparkline values={asCore.historyG} min={0} max={1} color="#00FF9D" height={24} />
          </div>
          <div className="rounded-lg border border-[#00F3FF]/35 bg-[#05070B]/70 p-2">
            <div className="text-[10px] text-[#94A3B8]">Blue · Focus</div>
            <div className="font-mono-tech text-sm font-bold text-[#00F3FF]">
              {(asCore.blueChannelFocus * 100).toFixed(0)}%
            </div>
            <Sparkline values={asCore.historyB} min={0} max={1} color="#00F3FF" height={24} />
          </div>
        </div>

        {/* Stream Profiles */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {AS_CORE_PROFILES.map((p) => (
            <button
              key={p.id}
              onClick={() => onUpdateField('asCoreProfileId', p.id)}
              className={`rounded-md border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                state.asCoreProfileId === p.id
                  ? 'border-[#00F3FF] bg-[#00F3FF]/15 text-[#00F3FF]'
                  : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8] hover:text-[#E2E8F0]'
              }`}
            >
              {p.title}
            </button>
          ))}
        </div>

        {/* Pulse Triggers */}
        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          <button
            onClick={() => onInjectAsCorePulse('R')}
            className="flex items-center justify-center gap-1 rounded-lg border border-[#FF0055]/50 bg-[#FF0055]/12 py-1.5 text-[10px] font-semibold text-[#FF0055] cursor-pointer"
          >
            <Zap className="h-3 w-3" /> Pulse [R]
          </button>
          <button
            onClick={() => onInjectAsCorePulse('G')}
            className="flex items-center justify-center gap-1 rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 py-1.5 text-[10px] font-semibold text-[#00FF9D] cursor-pointer"
          >
            <Zap className="h-3 w-3" /> Pulse [G]
          </button>
          <button
            onClick={() => onInjectAsCorePulse('B')}
            className="flex items-center justify-center gap-1 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/12 py-1.5 text-[10px] font-semibold text-[#00F3FF] cursor-pointer"
          >
            <Zap className="h-3 w-3" /> Pulse [B]
          </button>
        </div>

        <div className="mt-3 space-y-2">
          <SliderRow
            label="Red Gain"
            valueText={`${state.asCoreRChannelGain.toFixed(2)}×`}
            value={state.asCoreRChannelGain}
            min={0.2}
            max={2.0}
            step={0.05}
            onChange={(v) => onUpdateField('asCoreRChannelGain', v)}
            colorClass="pink"
          />
          <SliderRow
            label="Green Gain"
            valueText={`${state.asCoreGChannelGain.toFixed(2)}×`}
            value={state.asCoreGChannelGain}
            min={0.2}
            max={2.0}
            step={0.05}
            onChange={(v) => onUpdateField('asCoreGChannelGain', v)}
            colorClass="green"
          />
          <SliderRow
            label="Blue Gain"
            valueText={`${state.asCoreBChannelGain.toFixed(2)}×`}
            value={state.asCoreBChannelGain}
            min={0.2}
            max={2.0}
            step={0.05}
            onChange={(v) => onUpdateField('asCoreBChannelGain', v)}
          />
        </div>

        <div className="mt-2.5 flex gap-2">
          <button
            onClick={() => {
              onUpdateField('asCoreStreamActive', !state.asCoreStreamActive);
              onUpdateField('mockStreamEnabled', !state.asCoreStreamActive);
            }}
            className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold cursor-pointer ${
              state.asCoreStreamActive
                ? 'border-[#00FF9D]/50 bg-[#00FF9D]/12 text-[#00FF9D]'
                : 'border-[#FFAA00]/50 bg-[#FFAA00]/12 text-[#FFAA00]'
            }`}
          >
            {state.asCoreStreamActive ? 'Stream: Live' : 'Stream: Manual Sliders'}
          </button>
          <button
            onClick={() => onUpdateField('blockMindStasis', !state.blockMindStasis)}
            className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold cursor-pointer ${
              state.blockMindStasis
                ? 'border-[#B829FF] bg-[#B829FF]/20 text-[#B829FF]'
                : 'border-[#1E293B] bg-[#05070B] text-[#E2E8F0]'
            }`}
          >
            BlockMind: {state.blockMindStasis ? 'Stasis [-]' : 'Flow [+-]'}
          </button>
        </div>
      </HudCard>

      {/* RGB Cognitive Mode */}
      <HudCard>
        <SectionHeader title="RGB Cognitive Sync Mode" subtitle="Tints the 3D shader lattice & telemetry" />
        <div className="grid grid-cols-2 gap-2">
          {RGB_COGNITIVE_MODES.map((m) => {
            const active = state.rgbMode === m.id;
            return (
              <button
                key={m.id}
                onClick={() => onUpdateField('rgbMode', m.id as RgbCognitiveModeId)}
                className="rounded-lg border p-2 text-left transition-colors cursor-pointer"
                style={{
                  borderColor: active ? m.color : '#1E293B',
                  backgroundColor: active ? `${m.color}18` : 'rgba(5,7,11,0.6)',
                }}
              >
                <div className="text-[11px] font-bold" style={{ color: active ? m.color : '#E2E8F0' }}>
                  {m.title}
                </div>
                <div className="mt-0.5 text-[10px] leading-snug text-[#94A3B8]">{m.subtitle}</div>
              </button>
            );
          })}
        </div>
      </HudCard>

      {/* 5-Band EEG Control */}
      <HudCard>
        <SectionHeader
          title="SY4-EEG 5-Band Spectrum"
          subtitle={`Dominant: ${getDominantBandName(state.eegBands)} · ${state.dominantFrequencyHz.toFixed(1)} Hz`}
          rightText={`Load ${state.cognitiveLoadPct}%`}
          rightColor={state.cognitiveLoadPct > 75 ? '#FF0055' : '#00FF9D'}
        />
        <div className="mb-2.5 rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
          <Sparkline values={state.eegWaveHistory} min={0} max={100} color="#B829FF" height={38} />
        </div>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(['DEEP_FOCUS', 'CREATIVE', 'CALM_TRUTH', 'HIGH_STRESS'] as const).map((p) => (
            <button
              key={p}
              onClick={() => onApplyPreset(p)}
              className="rounded border border-[#1E293B] bg-[#05070B] px-2 py-1 text-[10px] text-[#E2E8F0] hover:border-[#00F3FF]/50 cursor-pointer"
            >
              {p.replace('_', ' ')}
            </button>
          ))}
        </div>
        <div className="space-y-2.5">
          <SliderRow
            label="Delta (0.5–4 Hz)"
            valueText={state.eegBands.delta.toFixed(2)}
            value={state.eegBands.delta}
            min={0.05}
            max={1.0}
            step={0.01}
            onChange={(v) => onUpdateEegBand('delta', v)}
            colorClass="purple"
          />
          <SliderRow
            label="Theta (4–8 Hz)"
            valueText={state.eegBands.theta.toFixed(2)}
            value={state.eegBands.theta}
            min={0.05}
            max={1.0}
            step={0.01}
            onChange={(v) => onUpdateEegBand('theta', v)}
            colorClass="pink"
          />
          <SliderRow
            label="Alpha (8–13 Hz)"
            valueText={state.eegBands.alpha.toFixed(2)}
            value={state.eegBands.alpha}
            min={0.05}
            max={1.0}
            step={0.01}
            onChange={(v) => onUpdateEegBand('alpha', v)}
            colorClass="green"
          />
          <SliderRow
            label="Beta (13–30 Hz)"
            valueText={state.eegBands.beta.toFixed(2)}
            value={state.eegBands.beta}
            min={0.05}
            max={1.0}
            step={0.01}
            onChange={(v) => onUpdateEegBand('beta', v)}
          />
          <SliderRow
            label="Gamma (30–100 Hz)"
            valueText={state.eegBands.gamma.toFixed(2)}
            value={state.eegBands.gamma}
            min={0.05}
            max={1.0}
            step={0.01}
            onChange={(v) => onUpdateEegBand('gamma', v)}
            colorClass="amber"
          />
        </div>
      </HudCard>

      {/* Contract Phase & Osa Matrix */}
      <HudCard>
        <SectionHeader
          title="Contract Phase & Osa Matrix"
          subtitle={`${phase.id} (${phase.meaning}) · ${tunnel.label}`}
          rightText={`${orderedCount}/10 Ordered`}
          rightColor={phase.color}
        />
        <div className="grid grid-cols-2 gap-1.5">
          {state.osaMatrix.map((cell) => (
            <div
              key={cell.code}
              className="flex items-center justify-between rounded-md border px-2 py-1.5 text-[10px]"
              style={{
                borderColor: cell.isOrdered ? 'rgba(0,255,157,0.35)' : 'rgba(255,170,0,0.45)',
                backgroundColor: 'rgba(5,7,11,0.65)',
              }}
            >
              <div className="min-w-0">
                <div className="font-mono-tech font-bold text-[#E2E8F0]">{cell.code}</div>
                <div className="truncate text-[9px] text-[#94A3B8]">{cell.axisLabel}</div>
              </div>
              <span
                className="font-mono-tech font-bold"
                style={{ color: cell.isOrdered ? '#00FF9D' : '#FFAA00' }}
              >
                {cell.entropyValue.toFixed(2)}
              </span>
            </div>
          ))}
        </div>
      </HudCard>

      {/* Unicircle Pressure Hint Lookup */}
      <HudCard>
        <SectionHeader
          title="Unicircle Pressure Hint Lookup"
          subtitle="Read-only symbolic lookup; never mutates sliders, logs, or network"
        />
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={hintQuery}
              onChange={(e) => setHintQuery(e.target.value)}
              placeholder="Try 1++ or Retro 7 Hunt"
              className="w-full rounded-lg border border-[#1E293B] bg-[#05070B] py-1.5 pl-8 pr-2.5 text-[11px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
            />
          </div>
          <button
            onClick={() => setHintQuery(DEFAULT_HINT_SYMBOL)}
            className="rounded border border-[#1E293B] bg-[#05070B] px-2 py-1.5 text-[10px] text-[#00F3FF] cursor-pointer"
          >
            {DEFAULT_HINT_SYMBOL}
          </button>
          <button
            onClick={() => setHintQuery(RETRO_HUNT_SYMBOL)}
            className="rounded border border-[#1E293B] bg-[#05070B] px-2 py-1.5 text-[10px] text-[#B829FF] cursor-pointer"
          >
            Retro 7
          </button>
        </div>
        <div className="mt-2 rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5 text-[11px]">
          {hintResult.found ? (
            <div className="text-[#00FF9D]">
              <span className="font-mono-tech font-bold">{hintResult.symbol}:</span> {hintResult.hint}
            </div>
          ) : (
            <div className="text-[#94A3B8]">
              Unknown symbolic label: <span className="font-mono-tech text-[#E2E8F0]">{hintResult.symbol || '(empty)'}</span>
            </div>
          )}
        </div>
      </HudCard>
    </div>
  );
};
