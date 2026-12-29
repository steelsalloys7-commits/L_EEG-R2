import React, { useState } from 'react';
import {
  Activity,
  Camera,
  Database,
  Download,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { LocalVaultState } from '../services/storageService';
import { createInitialSensorPaths } from '../services/atlasOdmService';
import { HudCard, SectionHeader, Sparkline } from './HudPrimitives';

interface SpectTabProps {
  state: AxiomState;
  vault: LocalVaultState;
  onUpdateField: <K extends keyof AxiomState>(key: K, value: AxiomState[K]) => void;
  onCaptureSnapshot: () => void;
  onDeleteStat: (id: number) => void;
  onDeleteRoomRecord: (id: number) => void;
  onDeleteDriftLog: (id: number) => void;
  onClearAll: () => void;
  onToast: (msg: string) => void;
}

const FILTER_OPTIONS = ['ALL', 'SY4-EEG', 'as[core]', 'IMU-6DOF', 'GLSL-PIPE', 'CRIT-DRIFT', 'ROOM-SHA'];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const SpectTab: React.FC<SpectTabProps> = ({
  state,
  vault,
  onUpdateField,
  onCaptureSnapshot,
  onDeleteStat,
  onDeleteRoomRecord,
  onDeleteDriftLog,
  onClearAll,
  onToast,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  const invFps = (1000 / Math.max(1, state.currentFrameMs)).toFixed(1);
  const invStability = ((1 - state.perturbation) * 100).toFixed(1);
  const spectRatio = (((1 - state.perturbation) * 100) / Math.max(1, state.cognitiveLoadPct)).toFixed(2);

  const filteredPaths =
    state.spectSensorFilter === 'ALL'
      ? state.spectSensorPaths
      : state.spectSensorPaths.filter((p) => p.shortCode === state.spectSensorFilter);

  const handleExportJson = () => {
    try {
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          mode: 'OFFLINE_ZERO_SECRET_LOCAL_VAULT',
          vault,
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sy4-eeg-spect-vault-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onToast('Exported SPECT vault JSON');
    } catch {
      onToast('Unable to export vault JSON');
    }
  };

  const handleCalibratePaths = () => {
    onUpdateField('spectSensorPaths', createInitialSensorPaths());
    onUpdateField('spectSensorHealthPct', 99);
    onToast('Calibrated 6/6 SPECT sensor bus paths');
  };

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Inverted Developer Stats Card */}
      <HudCard accent="cyan">
        <SectionHeader
          title="Inverted Developer Stats"
          subtitle="Live 1000/ms frame-rate inversion & stability index"
          rightText={state.spectInvertedMode ? 'INVERTED' : 'RAW'}
          rightColor={state.spectInvertedMode ? '#00F3FF' : '#94A3B8'}
        />

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
              {state.spectInvertedMode ? 'Inv FPS' : 'Frame Ms'}
            </div>
            <div className="mt-1 font-mono-tech text-sm font-bold text-[#00F3FF]">
              {state.spectInvertedMode ? `${invFps} Hz` : `${state.currentFrameMs.toFixed(1)} ms`}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
              {state.spectInvertedMode ? 'Stability' : 'Entropy'}
            </div>
            <div className="mt-1 font-mono-tech text-sm font-bold text-[#00FF9D]">
              {state.spectInvertedMode ? `${invStability}%` : state.perturbation.toFixed(3)}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">SPECT Ratio</div>
            <div className="mt-1 font-mono-tech text-sm font-bold text-[#E2E8F0]">{spectRatio}×</div>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onUpdateField('spectInvertedMode', !state.spectInvertedMode)}
            className="flex-1 rounded-lg border border-[#00F3FF]/40 bg-[#00F3FF]/10 px-3 py-1.5 text-[11px] font-semibold text-[#00F3FF] transition hover:bg-[#00F3FF]/20"
          >
            {state.spectInvertedMode ? 'Switch to Raw Metrics' : 'Switch to Inverted Mode'}
          </button>
          <button
            type="button"
            onClick={onCaptureSnapshot}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/15 px-3 py-1.5 text-[11px] font-semibold text-[#00FF9D] transition hover:bg-[#00FF9D]/25"
          >
            <Camera className="h-3.5 w-3.5" />
            Capture Snapshot
          </button>
        </div>
      </HudCard>

      {/* 6-Path SPECT Room Sensor Dashboard */}
      <HudCard accent="green">
        <SectionHeader
          title="6-Path SPECT Room Sensor Bus (Simulated)"
          subtitle={`Health ${state.spectSensorHealthPct}% · ${state.spectSensorPackets} simulated browser packets`}
          rightText={state.spectSensorStreaming ? 'SIM STREAM' : 'PAUSED'}
          rightColor={state.spectSensorStreaming ? '#00FF9D' : '#FFAA00'}
        />

        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = state.spectSensorFilter === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => onUpdateField('spectSensorFilter', opt)}
                className={`rounded-md border px-2 py-1 font-mono-tech text-[10px] font-semibold transition ${
                  active
                    ? 'border-[#00FF9D]/70 bg-[#00FF9D]/15 text-[#00FF9D]'
                    : 'border-[#1E293B] bg-[#05070B]/60 text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>

        <div className="mb-2.5 flex gap-2">
          <button
            type="button"
            onClick={() => onUpdateField('spectSensorStreaming', !state.spectSensorStreaming)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#05070B]/70 px-2.5 py-1.5 text-[11px] font-medium text-[#E2E8F0] hover:border-[#00F3FF]/50"
          >
            {state.spectSensorStreaming ? <Pause className="h-3.5 w-3.5 text-[#FFAA00]" /> : <Play className="h-3.5 w-3.5 text-[#00FF9D]" />}
            {state.spectSensorStreaming ? 'Pause Bus' : 'Resume Bus'}
          </button>
          <button
            type="button"
            onClick={handleCalibratePaths}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#05070B]/70 px-2.5 py-1.5 text-[11px] font-medium text-[#94A3B8] hover:border-[#00F3FF]/50 hover:text-[#E2E8F0]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Calibrate
          </button>
        </div>

        <div className="space-y-2">
          {filteredPaths.map((path) => {
            const color = path.sha256Verified
              ? path.driftIntensity >= 0.4
                ? '#FFAA00'
                : '#00FF9D'
              : '#FF0055';
            return (
              <div
                key={path.id}
                className="rounded-lg border border-[#1E293B] bg-[#05070B]/75 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E2E8F0]">
                      <Activity className="h-3 w-3 shrink-0" style={{ color }} />
                      <span className="truncate">{path.shortCode} · {path.title}</span>
                    </div>
                    <div className="mt-0.5 truncate font-mono-tech text-[10px] text-[#64748B]">
                      {path.sourceUri}
                    </div>
                  </div>
                  <span
                    className="shrink-0 font-mono-tech text-[10px] font-bold"
                    style={{ color }}
                  >
                    {path.statusLabel}
                  </span>
                </div>
                <div className="mt-1.5">
                  <Sparkline values={path.history} min={0} max={1} color={color} height={26} />
                </div>
                <div className="mt-1 flex items-center justify-between font-mono-tech text-[10px] text-[#94A3B8]">
                  <span className="truncate">{path.primaryReadout}</span>
                  <span className="shrink-0">{path.sampleRateHz} Hz · {path.latencyMs.toFixed(2)} ms</span>
                </div>
              </div>
            );
          })}
        </div>
      </HudCard>

      {/* Persisted SPECT Stats Table */}
      <HudCard>
        <SectionHeader
          title="SPECT Stat Snapshots"
          subtitle="Browser localStorage only (not Android Room/Keystore)"
          rightText={`${vault.spectStats.length} rows`}
          rightColor="#00F3FF"
        />
        {vault.spectStats.length === 0 ? (
          <p className="py-3 text-center text-[11px] text-[#64748B]">No snapshots stored yet. Capture one above.</p>
        ) : (
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {vault.spectStats.map((rec) => (
              <div
                key={rec.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/65 p-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E2E8F0]">
                    <ShieldCheck
                      className="h-3 w-3 shrink-0"
                      style={{ color: rec.sha256Verified ? '#00FF9D' : '#FF0055' }}
                    />
                    <span className="truncate">{rec.sessionTitle}</span>
                  </div>
                  <div className="mt-0.5 font-mono-tech text-[10px] text-[#94A3B8]">
                    {rec.invertedFrameRate.toFixed(1)} Hz Inv · {rec.invertedStabilityIndex.toFixed(1)}% Stab · Load {rec.cognitiveLoadPct}%
                  </div>
                  <div className="mt-0.5 font-mono-tech text-[9px] text-[#64748B]">
                    {rec.contractPhase} · SHA {rec.sha256Digest.slice(0, 12)} · {formatTime(rec.timestamp)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteStat(rec.id)}
                  aria-label="Delete snapshot"
                  className="rounded p-1 text-[#64748B] hover:bg-[#FF0055]/15 hover:text-[#FF0055]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </HudCard>

      {/* Persisted Room WAL Records */}
      <HudCard>
        <SectionHeader
          title="SPECT Room Records"
          subtitle="localStorage audit ledger (not Room/Keystore encrypted)"
          rightText={`${vault.spectRoomRecords.length} rows`}
          rightColor="#00FF9D"
        />
        {vault.spectRoomRecords.length === 0 ? (
          <p className="py-3 text-center text-[11px] text-[#64748B]">No room records stored.</p>
        ) : (
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {vault.spectRoomRecords.map((rec) => (
              <div
                key={rec.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/65 p-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold text-[#E2E8F0]">{rec.sessionTitle}</div>
                  <div className="mt-0.5 font-mono-tech text-[10px] text-[#94A3B8]">
                    {rec.dominantBand} · {rec.biometricDriftLog}
                  </div>
                  <div className="mt-0.5 font-mono-tech text-[9px] text-[#64748B]">
                    {rec.sha256IntegrityStatus} · {rec.sha256Digest.slice(0, 12)} · {formatTime(rec.timestamp)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteRoomRecord(rec.id)}
                  aria-label="Delete room record"
                  className="rounded p-1 text-[#64748B] hover:bg-[#FF0055]/15 hover:text-[#FF0055]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </HudCard>

      {/* Persisted Unicritic Drift Logs */}
      <HudCard accent="amber">
        <SectionHeader
          title="Unicritic Drift Logs"
          subtitle="Recorded redline & stress events"
          rightText={`${vault.unicriticDriftLogs.length} rows`}
          rightColor="#FFAA00"
        />
        {vault.unicriticDriftLogs.length === 0 ? (
          <p className="py-3 text-center text-[11px] text-[#64748B]">No drift logs recorded.</p>
        ) : (
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {vault.unicriticDriftLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/65 p-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                    <span style={{ color: log.verdictLevel === 'CRITICUS' ? '#FF0055' : log.verdictLevel === 'ADMONITIO' ? '#FFAA00' : '#00FF9D' }}>
                      {log.verdictLevel}
                    </span>
                    <span className="truncate text-[#E2E8F0]">{log.triggerSource}</span>
                  </div>
                  <div className="mt-0.5 font-mono-tech text-[10px] text-[#94A3B8]">
                    Load {log.biometricLoadPct}% · Drift {log.driftIntensity.toFixed(2)} · {log.dominantFrequencyHz.toFixed(1)} Hz
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-[#64748B]">{log.remediationNote}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteDriftLog(log.id)}
                  aria-label="Delete drift log"
                  className="rounded p-1 text-[#64748B] hover:bg-[#FF0055]/15 hover:text-[#FF0055]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </HudCard>

      {/* Vault Export / Clear */}
      <HudCard>
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-[#E2E8F0]">
          <Database className="h-3.5 w-3.5 text-[#00F3FF]" />
          <span>Local Vault Operations</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#00F3FF]/45 bg-[#00F3FF]/10 px-3 py-2 text-[11px] font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
          >
            <Download className="h-3.5 w-3.5" />
            Export Vault JSON
          </button>
          {confirmClear ? (
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="rounded-lg border border-[#FF0055]/60 bg-[#FF0055]/20 px-3 py-2 text-[11px] font-semibold text-[#FF0055]"
              >
                Confirm Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-2 text-[11px] text-[#94A3B8]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#FF0055]/35 bg-[#FF0055]/10 px-3 py-2 text-[11px] font-semibold text-[#FF0055] hover:bg-[#FF0055]/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All
            </button>
          )}
        </div>
      </HudCard>
    </div>
  );
};
