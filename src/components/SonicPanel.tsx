import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { SonicResonanceApi } from '../hooks/useSonicResonance';
import { SONIC_SWAP_MODES, SonicSoundSwapModeId } from '../services/atlasOdmService';
import { HudCard, SectionHeader } from './HudPrimitives';

interface SonicPanelProps {
  state: AxiomState;
  sonic: SonicResonanceApi;
  onUpdateField: <K extends keyof AxiomState>(key: K, value: AxiomState[K]) => void;
  onToast: (msg: string) => void;
}

const BAND_COLORS = ['#FF0055', '#FF7A00', '#FFD500', '#00FF9D', '#00F3FF', '#4D7CFF', '#B14DFF'];

export const SonicPanel: React.FC<SonicPanelProps> = ({ state, sonic, onUpdateField, onToast }) => {
  const atlas = state.atlasOdmState;
  const gateOpen = atlas.odmGateOn && state.localInterconnectState.checkPassTrueOnly && !state.paused;
  const status = !sonic.enabled ? 'OFF' : !gateOpen ? 'GATED' : atlas.asAtlasRedActive ? 'RED ALERT' : 'LIVE';
  const statusColor = status === 'LIVE' ? '#00FF9D' : status === 'OFF' ? '#94A3B8' : status === 'GATED' ? '#FFAA00' : '#FF0055';

  const handleToggle = async () => {
    try {
      const on = await sonic.toggle();
      onToast(on ? 'Sonic resonance started' : 'Sonic resonance stopped');
    } catch {
      onToast('Audio could not start');
    }
  };

  const handleMode = (id: SonicSoundSwapModeId) => {
    if (id === atlas.sonicSwapMode) return;
    onUpdateField('atlasOdmState', { ...atlas, sonicSwapMode: id, sonicSwapCount: atlas.sonicSwapCount + 1 });
  };

  return (
    <HudCard accent="cyan">
      <SectionHeader
        title="Sonic Resonance"
        subtitle="7-band EEG spectrum to audio, gated by ODM"
        rightText={status}
        rightColor={statusColor}
      />

      <div className="mb-2.5 flex gap-2">
        <button
          type="button"
          onClick={handleToggle}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#00F3FF]/40 bg-[#00F3FF]/10 px-3 py-1.5 text-[11px] font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
        >
          {sonic.enabled ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          {sonic.enabled ? 'Stop Audio' : 'Start Audio'}
        </button>
        <label className="flex flex-1 items-center gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/70 px-2.5 text-[10px] text-[#94A3B8]">
          Level
          <input
            type="range"
            min={0.01}
            max={0.2}
            step={0.01}
            value={sonic.level}
            onChange={(e) => sonic.setLevel(Number(e.target.value))}
            className="flex-1"
            aria-label="Master level"
          />
        </label>
      </div>

      <div className="mb-2.5 space-y-1.5">
        {SONIC_SWAP_MODES.map((m) => {
          const active = atlas.sonicSwapMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => handleMode(m.id)}
              className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition ${
                active
                  ? 'border-[#00F3FF]/70 bg-[#00F3FF]/15'
                  : 'border-[#1E293B] bg-[#05070B]/60 hover:border-[#00F3FF]/40'
              }`}
            >
              <div className={`text-[11px] font-semibold ${active ? 'text-[#00F3FF]' : 'text-[#E2E8F0]'}`}>{m.title}</div>
              <div className="truncate text-[10px] text-[#64748B]">{m.subtitle}</div>
            </button>
          );
        })}
      </div>

      <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5">
        <div className="mb-1 flex justify-between font-mono-tech text-[10px] text-[#94A3B8]">
          <span>EEG IN (top) / AUDIO OUT PROBE (bottom)</span>
          <span>swaps {atlas.sonicSwapCount}</span>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {atlas.fftBands.map((b, i) => (
            <div key={b.label} className="flex flex-col items-center gap-1">
              <div className="flex h-12 w-full items-end rounded bg-[#0B1220]">
                <div
                  className="w-full rounded"
                  style={{ height: `${Math.round(b.value * 100)}%`, background: BAND_COLORS[i] }}
                />
              </div>
              <div className="flex h-8 w-full items-start rounded bg-[#0B1220]">
                <div
                  className="w-full rounded opacity-70"
                  style={{ height: `${Math.round(Math.min(1, (sonic.audioProbe[i] ?? 0) * 2) * 100)}%`, background: BAND_COLORS[i] }}
                />
              </div>
              <span className="font-mono-tech text-[8px] text-[#64748B]">{b.label}</span>
            </div>
          ))}
        </div>
      </div>
    </HudCard>
  );
};
