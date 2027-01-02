import React, { useEffect, useRef } from 'react';
import {
  AudioWaveform,
  Download,
  Eye,
  FileAudio,
  Lock,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  computeSpatialOrbitPositions,
  getListeningProfileSpec,
  getProbeModeSpec,
  WAVE_BAND_META,
  WAVE_LISTENING_PROFILES,
  WAVE_PROBE_LOCK_BOUNDS,
  WAVE_PROBE_MODES,
  WAVE_ROUND_PRESETS,
} from '../../shared/waveProbeContract';
import {
  AudioTelemetryController,
  MAX_AUDIO_HISTORY_SAMPLES,
} from '../hooks/useAudioTelemetry';
import { AudioTelemetryFrame } from '../services/audioTelemetryService';
import { HudCard } from './HudPrimitives';

const BAND_COLORS = ['#FF0055', '#FF6B00', '#FFAA00', '#00FF9D', '#00F3FF', '#60A5FA', '#B829FF'];

interface AudioTelemetryPanelProps {
  audio: AudioTelemetryController;
}

/**
 * Dedicated Audio Studio tab driven by the single shared AudioTelemetryController.
 * Synth carrier frequency, waveform, harmonic mix, and beat LFO are locked strictly
 * to the Express backend async Wave-Round Probe — users may only apply bounded
 * micro-trim (+/-8 Hz), select/advance backend wave rounds, or adjust monitor mute/gain.
 */
export const AudioTelemetryPanel: React.FC<AudioTelemetryPanelProps> = ({ audio }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const avBassBarRef = useRef<HTMLDivElement | null>(null);
  const avMidBarRef = useRef<HTMLDivElement | null>(null);
  const avHighBarRef = useRef<HTMLDivElement | null>(null);
  const avOnsetBarRef = useRef<HTMLDivElement | null>(null);
  const avBeatBarRef = useRef<HTMLDivElement | null>(null);

  const {
    source,
    frame,
    errorMsg,
    sampleCount,
    probeStatus,
    probeState,
    probeError,
    trimOffsetHz,
    personalization,
    monitorEnabled,
    monitorGain,
    fileName,
    filePlaying,
    webAudioOk,
    micOk,
  } = audio;

  // 60 FPS oscilloscope + log-frequency FFT spectrum drawn directly from shared engine
  useEffect(() => {
    const drawFrame = (data: AudioTelemetryFrame) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = canvas.clientWidth || 320;
      const cssH = canvas.clientHeight || 148;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;
      ctx2d.save();
      ctx2d.scale(dpr, dpr);

      ctx2d.fillStyle = '#050711';
      ctx2d.fillRect(0, 0, cssW, cssH);

      const midSplit = Math.floor(cssH * 0.52);

      ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, midSplit);
      ctx2d.lineTo(cssW, midSplit);
      ctx2d.stroke();

      const waveCenter = midSplit / 2;
      ctx2d.strokeStyle = 'rgba(103, 232, 249, 0.16)';
      ctx2d.setLineDash([3, 3]);
      ctx2d.beginPath();
      ctx2d.moveTo(0, waveCenter);
      ctx2d.lineTo(cssW, waveCenter);
      ctx2d.stroke();
      ctx2d.setLineDash([]);

      const wf = data.waveform;
      ctx2d.strokeStyle = data.clipping
        ? '#FF0055'
        : data.active
          ? '#67e8f9'
          : 'rgba(148, 163, 184, 0.32)';
      ctx2d.lineWidth = 1.6;
      ctx2d.beginPath();
      for (let i = 0; i < wf.length; i += 1) {
        const x = (i / Math.max(1, wf.length - 1)) * cssW;
        const amp = Math.max(-1, Math.min(1, wf[i] ?? 0));
        const y = waveCenter - amp * (midSplit * 0.42);
        if (i === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
      ctx2d.stroke();

      const spec = data.spectrum;
      const barTop = midSplit + 6;
      const barMaxH = cssH - barTop - 4;
      const step = cssW / Math.max(1, spec.length);
      const barW = Math.max(1.5, step - 1.5);

      for (let i = 0; i < spec.length; i += 1) {
        const val = spec[i] ?? 0;
        const h = Math.max(1, val * barMaxH);
        const ratio = i / Math.max(1, spec.length - 1);
        const color =
          ratio < 0.2
            ? '#FF0055'
            : ratio < 0.4
              ? '#FFAA00'
              : ratio < 0.65
                ? '#00FF9D'
                : ratio < 0.85
                  ? '#00F3FF'
                  : '#B829FF';
        ctx2d.fillStyle = data.active ? color : 'rgba(148, 163, 184, 0.18)';
        ctx2d.globalAlpha = data.active ? 0.84 : 0.4;
        ctx2d.fillRect(i * step + 0.5, cssH - 4 - h, barW, h);
      }
      ctx2d.globalAlpha = 1;

      ctx2d.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx2d.font = '9px "JetBrains Mono", ui-monospace, monospace';
      ctx2d.fillText('WAVEFORM', 6, 11);
      ctx2d.fillText('LOG FFT 24Hz-16kHz', 6, barTop + 8);

      ctx2d.restore();
    };

    return audio.subscribeFrame(drawFrame);
  }, [audio.subscribeFrame]);

  // 60 FPS DOM-ref meters for Audio-Visual Lane Sync (zero React re-renders)
  useEffect(() => {
    return audio.subscribeVisualDrive((drive) => {
      const setBar = (el: HTMLDivElement | null, val: number) => {
        if (el) {
          el.style.transform = `scaleX(${Math.max(0, Math.min(1, val)).toFixed(3)})`;
        }
      };
      setBar(avBassBarRef.current, drive.bass);
      setBar(avMidBarRef.current, drive.mid);
      setBar(avHighBarRef.current, drive.high);
      setBar(avOnsetBarRef.current, drive.onset);
      setBar(avBeatBarRef.current, drive.beatPulse);
    });
  }, [audio.subscribeVisualDrive]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void audio.startFile(file);
  };

  const statusLabel =
    source === 'OFF' ? 'STANDBY' : !frame.active ? `INACTIVE · ${source}` : frame.clipping ? 'CLIPPING' : `LIVE · ${source}`;
  const statusColor =
    source === 'OFF' || !frame.active ? '#94A3B8' : frame.clipping ? '#FF0055' : '#00FF9D';
  const listening = probeState?.target.listening ?? null;
  const diagnostics = audio.getDiagnostics();
  const activeModeSpec = probeState ? getProbeModeSpec(probeState.probeMode) : WAVE_PROBE_MODES[0];
  const lockedCarrier = probeState ? probeState.target.carrierHz + trimOffsetHz : 0;
  const lockedLeftHz = listening ? listening.leftHz + trimOffsetHz : 0;
  const lockedRightHz = listening ? listening.rightHz + trimOffsetHz : 0;

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* 1. Backend Async Wave-Round Probe (Authoritative Synth Clock) */}
      <HudCard accent={probeStatus === 'LIVE' ? (probeState?.probeMode === 'SLEEP' ? 'cyan' : 'green') : 'amber'}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#00FF9D]" />
              <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
                Backend Wave-Round Probe
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
              Async SSE stream locking synth carrier, beat LFO, waveform & harmonics to{' '}
              <span className="font-mono-tech text-slate-200">δ/θ/α/β/γ</span> rounds
            </p>
          </div>
          <span
            className="shrink-0 whitespace-nowrap font-mono-tech text-[10px] font-bold"
            style={{
              color:
                probeStatus === 'LIVE'
                  ? probeState?.running
                    ? '#00FF9D'
                    : '#FFAA00'
                  : probeStatus === 'LOCAL'
                    ? '#00E5FF'
                    : '#FF0055',
            }}
          >
            {probeStatus === 'LIVE'
              ? probeState?.running
                ? 'SSE LIVE'
                : 'PAUSED'
              : probeStatus === 'LOCAL'
                ? probeState?.running
                  ? 'LOCAL ENGINE'
                  : 'PAUSED'
                : probeStatus}
          </span>
        </div>

        {probeError && (
          <div className="mb-2 rounded-lg border border-[#FFAA00]/40 bg-[#FFAA00]/10 px-2.5 py-1.5 text-[11px] text-[#FDE68A]">
            {probeError}
          </div>
        )}

        {probeState && (
          <>
            {/* Probe Listening Mode: Deliberate Focus vs Overnight Sleep */}
            <div className="mb-2.5">
              <div className="mb-1 flex items-center justify-between text-[10px] text-[#94A3B8]">
                <span className="font-semibold text-slate-200">Probe Listening Mode</span>
                <span className="font-mono-tech text-[9px] text-slate-400">
                  {activeModeSpec.modeTrimDb < 0
                    ? `${activeModeSpec.modeTrimDb} dB · Sine Only · ${Math.round(activeModeSpec.durationMultiplier * 12)}s rounds`
                    : 'Full 6-round spectrum · Conscious binaural'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {WAVE_PROBE_MODES.map((m) => {
                  const selected = probeState.probeMode === m.id;
                  const isSleep = m.id === 'SLEEP';
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void audio.setProbeMode(m.id)}
                      className={`rounded-xl border px-2.5 py-2 text-left transition cursor-pointer ${
                        selected
                          ? isSleep
                            ? 'border-violet-400/70 bg-violet-500/18 text-violet-100'
                            : 'border-[#00FF9D]/65 bg-[#00FF9D]/14 text-[#E2E8F0]'
                          : 'border-slate-400/18 bg-[#050711]/70 text-slate-300 hover:border-cyan-300/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                          {isSleep ? (
                            <Moon className={`h-3.5 w-3.5 ${selected ? 'text-violet-300' : 'text-slate-400'}`} />
                          ) : (
                            <Eye className={`h-3.5 w-3.5 ${selected ? 'text-[#00FF9D]' : 'text-slate-400'}`} />
                          )}
                          {m.label}
                        </span>
                        <span className="font-mono-tech text-[9px] text-slate-400">
                          {isSleep ? 'Gentle' : 'Active'}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-slate-400">{m.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Autonomous Crystallization meter */}
            {listening && (
              <div className="mb-2.5 rounded-xl border border-cyan-300/20 bg-[#050711]/75 p-2">
                <div className="mb-1 flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-semibold text-slate-200">
                    Autonomous Crystallization
                  </span>
                  <span
                    className="font-mono-tech font-bold tabular-nums"
                    style={{
                      color:
                        listening.crystalState === 'LOCKED'
                          ? '#00FF9D'
                          : listening.crystalState === 'CONVERGING'
                            ? '#67E8F9'
                            : '#FFAA00',
                    }}
                  >
                    {listening.crystalState} · {Math.round(listening.crystallizationPct)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0C1322]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, listening.crystallizationPct))}%`,
                      background:
                        listening.crystalState === 'LOCKED'
                          ? 'linear-gradient(90deg, #00F3FF, #00FF9D)'
                          : listening.crystalState === 'CONVERGING'
                            ? 'linear-gradient(90deg, #A78BFA, #67E8F9)'
                            : '#FFAA00',
                    }}
                  />
                </div>
              </div>
            )}

            {/* 2-Phase Audio Sync Calibration (Modality Transition Bridge) */}
            {(() => {
              const cal = audio.syncCalibration;
              const isP1 = cal.enabled && cal.stage === 'PHASE1_QUIESCE';
              const isP2 = cal.enabled && cal.stage === 'PHASE2_LOCK';
              const isSynced = cal.enabled && cal.stage === 'SYNCED';
              const stageLabel = !cal.enabled
                ? 'BYPASSED'
                : isP1
                  ? 'P1 · QUIESCE'
                  : isP2
                    ? 'P2 · LOCK'
                    : isSynced
                      ? 'SYNC LOCKED'
                      : 'READY';
              const stageColor = !cal.enabled
                ? '#64748B'
                : isP1
                  ? '#FFAA00'
                  : isP2
                    ? '#67E8F9'
                    : '#00FF9D';
              const reasonLabel = cal.reason ? cal.reason.replace(/_/g, ' ') : 'standby';

              return (
                <div className="mb-2.5 rounded-xl border border-violet-400/22 bg-[#050711]/75 p-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="font-semibold text-slate-200 truncate">
                        2-Phase Sync Calibration
                      </span>
                      <span
                        className="shrink-0 whitespace-nowrap font-mono-tech font-bold tabular-nums text-[9px]"
                        style={{ color: stageColor }}
                      >
                        {stageLabel}
                        {isP1 || isP2 ? ` · ${Math.round(cal.overallPct)}%` : ''}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void audio.recalibrateAudioSync()}
                        title="Run a fresh 2-phase modality sync calibration cycle"
                        className="rounded-md border border-cyan-300/35 bg-cyan-400/12 px-1.5 py-0.5 font-mono-tech text-[9px] font-semibold text-cyan-200 hover:bg-cyan-400/22 cursor-pointer"
                      >
                        Recal
                      </button>
                      <button
                        type="button"
                        onClick={() => void audio.toggleTwoPhaseSync()}
                        title="Toggle 2-phase audio transition calibration between modality changes"
                        className={`rounded-md border px-1.5 py-0.5 font-mono-tech text-[9px] font-semibold cursor-pointer ${
                          cal.enabled
                            ? 'border-[#00FF9D]/55 bg-[#00FF9D]/14 text-[#00FF9D]'
                            : 'border-slate-400/20 bg-slate-800/40 text-slate-400'
                        }`}
                      >
                        {cal.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  {/* Dual-Segment Phase 1 (Quiesce/Align) -> Phase 2 (Lock/Bloom) Bars */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between font-mono-tech text-[8px] text-slate-400 tabular-nums">
                        <span>P1 Quiesce</span>
                        <span>{Math.round(cal.phase1Pct)}% · {cal.phase1DurationMs}ms</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[#0C1322]">
                        <div
                          className="h-full rounded-full transition-all duration-150"
                          style={{
                            width: `${Math.min(100, Math.max(0, cal.phase1Pct))}%`,
                            background: 'linear-gradient(90deg, #A78BFA, #FFAA00)',
                          }}
                        />
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between font-mono-tech text-[8px] text-slate-400 tabular-nums">
                        <span>P2 Lock</span>
                        <span>{Math.round(cal.phase2Pct)}% · {cal.phase2DurationMs}ms</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-[#0C1322]">
                        <div
                          className="h-full rounded-full transition-all duration-150"
                          style={{
                            width: `${Math.min(100, Math.max(0, cal.phase2Pct))}%`,
                            background: 'linear-gradient(90deg, #67E8F9, #00FF9D)',
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[8px] text-slate-400 tabular-nums">
                    <span className="truncate">
                      {cal.fromLabel && cal.toLabel
                        ? `${cal.fromLabel} → ${cal.toLabel} (${reasonLabel})`
                        : 'Armed for mode, profile, round & source switches'}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-slate-300">
                      Δ{cal.freqErrorHz.toFixed(1)}Hz · {cal.loudnessDeltaDb >= 0 ? `+${cal.loudnessDeltaDb.toFixed(1)}` : cal.loudnessDeltaDb.toFixed(1)}dB · #{cal.completedCount}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Active round metadata & progress bar */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#94A3B8]">
              <span>
                <span className="font-semibold text-slate-100">{probeState.roundLabel}</span>
                {' · '}
                Cycle <span className="font-mono-tech tabular-nums">{probeState.cycleIndex}</span>
                {' · '}
                Round{' '}
                <span className="font-mono-tech tabular-nums">
                  {probeState.roundIndex + 1}/{activeModeSpec.allowedRoundIds.length}
                </span>
                {' · '}
                SHA <span className="font-mono-tech text-cyan-200">{probeState.digestSha256}</span>
              </span>
              <span className="font-mono-tech tabular-nums text-slate-300">
                {probeState.roundProgressPct.toFixed(0)}%
              </span>
            </div>
            <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#0C1322]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-[#00FF9D] to-violet-400 transition-all duration-200"
                style={{ width: `${Math.min(100, probeState.roundProgressPct)}%` }}
              />
            </div>

            {/* 5-Band EEG Wave Weights (Delta / Theta / Alpha / Beta / Gamma) */}
            <div className="mb-2.5 grid grid-cols-5 gap-1.5 rounded-xl border border-[#1E293B] bg-[#050711]/75 p-2">
              {WAVE_BAND_META.map((band) => {
                const weight = probeState.weights[band.key];
                const hz = probeState.target.bandFrequenciesHz[band.key];
                const isDom = probeState.dominantBand === band.key;
                return (
                  <div key={band.key} className="flex flex-col items-center gap-1">
                    <div className="flex h-12 w-full items-end justify-center rounded bg-[#0C1322] overflow-hidden">
                      <div
                        className="w-4 rounded-t transition-all duration-200"
                        style={{
                          height: `${Math.max(6, Math.round(weight * 100))}%`,
                          backgroundColor: band.color,
                          opacity: isDom ? 1 : 0.65,
                        }}
                      />
                    </div>
                    <span className={`text-[9px] font-semibold ${isDom ? 'text-white' : 'text-slate-400'}`}>
                      {band.label.split(' ')[0]}
                    </span>
                    <span className="font-mono-tech text-[8px] text-slate-400 tabular-nums">
                      {Math.round(weight * 100)}% · {hz.toFixed(1)}Hz
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Round Controls (user picks server-defined round & profile, NEVER raw DSP params) */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void audio.toggleProbeRunning()}
                className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-slate-400/25 bg-[#050711] px-2.5 py-1 text-[10px] font-semibold text-slate-200 hover:border-cyan-300/45 cursor-pointer"
              >
                {probeState.running ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {probeState.running ? 'Pause Cycle' : 'Resume Cycle'}
              </button>
              <button
                type="button"
                onClick={() => void audio.toggleAutonomousSync()}
                className={`shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold cursor-pointer ${
                  probeState.autonomousSync
                    ? 'border-[#00FF9D]/55 bg-[#00FF9D]/14 text-[#00FF9D]'
                    : 'border-[#FFAA00]/45 bg-[#FFAA00]/10 text-[#FDE68A]'
                }`}
              >
                {probeState.autonomousSync ? 'Auto-Cycle On' : 'Hold Round'}
              </button>
              <button
                type="button"
                onClick={() => void audio.advanceProbeRound()}
                className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-cyan-300/40 bg-cyan-400/15 px-2.5 py-1 text-[10px] font-semibold text-cyan-200 hover:bg-cyan-400/25 cursor-pointer"
              >
                <SkipForward className="h-3 w-3" />
                Advance Round
              </button>
            </div>

            {/* Listening Profile Selector (server-defined acoustic tuning) */}
            <div className="mb-2.5">
              <div className="mb-1 flex items-center justify-between text-[10px] text-[#94A3B8]">
                <span className="font-semibold text-slate-300">Listening Profile</span>
                <span className="font-mono-tech text-[9px] text-slate-400">
                  {getListeningProfileSpec(probeState.listeningProfile).label}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {WAVE_LISTENING_PROFILES.map((profile) => {
                  const active = probeState.listeningProfile === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      title={profile.description}
                      onClick={() => void audio.setListeningProfile(profile.id)}
                      className={`rounded-lg border px-2 py-1.5 text-left transition cursor-pointer ${
                        active
                          ? 'border-cyan-300/65 bg-cyan-400/16 text-cyan-100'
                          : 'border-slate-400/16 bg-[#050711]/70 text-slate-300 hover:border-cyan-300/40'
                      }`}
                    >
                      <div className="truncate text-[10px] font-semibold">{profile.label}</div>
                      <div className="font-mono-tech text-[8px] text-slate-400">
                        {profile.binauralFactor === 0
                          ? 'Isochronic'
                          : `${Math.round(profile.binauralFactor * 100)}% Binaural`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {WAVE_ROUND_PRESETS.map((preset) => {
                const active = probeState.roundId === preset.id;
                const allowed = activeModeSpec.allowedRoundIds.includes(preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!allowed}
                    title={
                      allowed
                        ? preset.description
                        : 'Unavailable in Overnight Sleep mode — switch to Deliberate Focus to activate.'
                    }
                    onClick={() => void audio.selectProbeRound(preset.id)}
                    className={`rounded-lg border px-2 py-1.5 text-left transition ${
                      !allowed
                        ? 'cursor-not-allowed border-slate-500/12 bg-[#050711]/35 text-slate-500 opacity-50'
                        : active
                          ? probeState.probeMode === 'SLEEP'
                            ? 'cursor-pointer border-violet-400/65 bg-violet-500/18 text-violet-100'
                            : 'cursor-pointer border-[#00FF9D]/60 bg-[#00FF9D]/14 text-[#E2E8F0]'
                          : 'cursor-pointer border-slate-400/16 bg-[#050711]/70 text-slate-300 hover:border-cyan-300/40'
                    }`}
                  >
                    <div className="truncate text-[10px] font-semibold">{preset.label}</div>
                    <div className="font-mono-tech text-[9px] text-slate-400 tabular-nums">
                      {preset.baseCarrierHz} Hz · {preset.baseBeatHz} Hz ·{' '}
                      {activeModeSpec.forceSineWaveform && allowed ? 'sine' : preset.waveform}
                    </div>
                  </button>
                );
              })}
            </div>
            {probeState.probeMode === 'SLEEP' && (
              <p className="mt-1.5 text-[10px] text-violet-200/80">
                Overnight Sleep keeps cycling strictly between gentle Delta-Theta Ground and Theta-Alpha Bridge pure sine rounds (max 440 Hz warmth filter, -5.5 dB attenuation).
              </p>
            )}
          </>
        )}
      </HudCard>

      {/* 1b. Probe Personalization (Complexity & Goal Diversion Sliders) */}
      <HudCard accent={personalization.goalDiversionPct > 0 ? 'amber' : 'purple'}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-violet-300" />
              <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
                Probe Personalization
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
              Shape harmonic complexity and bounded goal diversion inside{' '}
              <span className="font-mono-tech text-slate-200">{activeModeSpec.shortLabel}</span> mode limits
            </p>
          </div>
          <button
            type="button"
            onClick={audio.resetPersonalization}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-400/22 bg-[#050711] px-2 py-1 text-[10px] font-semibold text-slate-300 transition hover:border-cyan-300/45 hover:text-cyan-200 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>

        {/* Quick Personalization Presets */}
        <div className="mb-3 grid grid-cols-3 gap-1.5">
          {[
            {
              label: 'Canonical',
              sub: '0% divert · 28% tens',
              values: { complexityPct: 35, goalDiversionPct: 0, diversionBiasPct: 0, adaptationRatePct: 50, spatialSpreadPct: 68, orbitSpeedPct: 36, tensionDensityPct: 28, focusBuildupPct: 40 },
            },
            {
              label: 'Exploratory',
              sub: '38% divert · 54% tens',
              values: { complexityPct: 68, goalDiversionPct: 38, diversionBiasPct: 20, adaptationRatePct: 45, spatialSpreadPct: 85, orbitSpeedPct: 58, tensionDensityPct: 54, focusBuildupPct: 68 },
            },
            {
              label: 'Deep Diverge',
              sub: '75% divert · 78% tens',
              values: { complexityPct: 86, goalDiversionPct: 75, diversionBiasPct: -35, adaptationRatePct: 32, spatialSpreadPct: 100, orbitSpeedPct: 44, tensionDensityPct: 78, focusBuildupPct: 88 },
            },
          ].map((preset) => {
            const matches =
              personalization.complexityPct === preset.values.complexityPct &&
              personalization.goalDiversionPct === preset.values.goalDiversionPct &&
              personalization.diversionBiasPct === preset.values.diversionBiasPct &&
              (personalization.spatialSpreadPct ?? 68) === preset.values.spatialSpreadPct &&
              (personalization.tensionDensityPct ?? 28) === preset.values.tensionDensityPct &&
              (personalization.focusBuildupPct ?? 40) === preset.values.focusBuildupPct;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => audio.setPersonalization(preset.values)}
                className={`rounded-lg border px-2 py-1.5 text-left transition cursor-pointer ${
                  matches
                    ? 'border-violet-400/65 bg-violet-500/18 text-violet-100'
                    : 'border-slate-400/16 bg-[#050711]/70 text-slate-300 hover:border-violet-400/40'
                }`}
              >
                <div className="truncate text-[10px] font-semibold">{preset.label}</div>
                <div className="font-mono-tech text-[8px] text-slate-400">{preset.sub}</div>
              </button>
            );
          })}
        </div>

        {/* Live 360° Binaural Orbital Field Radar */}
        {(() => {
          if (!listening || !Number.isFinite(listening.azimuthDeg) ||
              !Number.isFinite(listening.elevationDeg) || !Number.isFinite(listening.spread360Pct) ||
              !Number.isFinite(listening.orbitRadiusM) || !Number.isFinite(listening.transitionMorphPct)) {
            return <div className="mb-3 text-[10px] text-amber-300">Spatial state unavailable ({probeStatus}). No orbit position to display.</div>;
          }
          const az = listening.azimuthDeg!;
          const el = listening.elevationDeg!;
          const sp = listening.spread360Pct!;
          const rad = listening.orbitRadiusM!;
          const morph = listening.transitionMorphPct!;
          const orbit = computeSpatialOrbitPositions(az, el, sp, rad);
          const scale = 36 / Math.max(1.2, rad * 1.15);
          const mapX = (x: number) => 56 + x * scale;
          const mapY = (z: number) => 48 + z * scale;
          return (
            <div className="mb-3 flex items-center gap-3 rounded-xl border border-cyan-300/18 bg-[#050711]/80 px-2.5 py-2">
              <svg
                viewBox="0 0 112 96"
                className="h-20 w-24 shrink-0"
                aria-label="Probe control-state orbital field radar"
              >
                <circle cx="56" cy="48" r="36" fill="none" stroke="rgba(103,232,249,0.16)" strokeWidth="1" strokeDasharray="3 3" />
                <circle cx="56" cy="48" r="22" fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
                <line x1="20" y1="48" x2="92" y2="48" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
                <line x1="56" y1="12" x2="56" y2="84" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
                {/* Listener head marker */}
                <circle cx="56" cy="48" r="4" fill="#0C1322" stroke="#94A3B8" strokeWidth="1.2" />
                {/* Axis tether connecting antipodal L/R binaural pair */}
                <line
                  x1={mapX(orbit.left.x)}
                  y1={mapY(orbit.left.z)}
                  x2={mapX(orbit.right.x)}
                  y2={mapY(orbit.right.z)}
                  stroke="rgba(103,232,249,0.28)"
                  strokeWidth="1"
                />
                {/* Sub anchor */}
                <circle cx={mapX(orbit.sub.x)} cy={mapY(orbit.sub.z)} r="3.2" fill="#60A5FA" opacity="0.85" />
                {/* Elevated shimmer halo */}
                <circle cx={mapX(orbit.shimmer.x)} cy={mapY(orbit.shimmer.z)} r="3.6" fill="#00FF9D" opacity="0.9" />
                {/* Left binaural carrier */}
                <circle cx={mapX(orbit.left.x)} cy={mapY(orbit.left.z)} r="4.6" fill="#67E8F9" />
                {/* Right binaural carrier */}
                <circle cx={mapX(orbit.right.x)} cy={mapY(orbit.right.z)} r="4.6" fill="#A78BFA" />
              </svg>
              <div className="min-w-0 flex-1 space-y-1 font-mono-tech text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">Probe orbit · {probeStatus}</span>
                  <span className="text-cyan-200 tabular-nums">{sp.toFixed(0)}% spread</span>
                </div>
                <div className="text-[9px] text-slate-400">
                  Web Audio: {diagnostics?.contextState ?? 'initializing'} · {diagnostics?.spatialRenderer ?? 'none'} · {frame.active ? 'source active' : 'source inactive'}
                </div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[9px] text-slate-400 tabular-nums">
                  <span>Azimuth: <strong className="text-slate-200">{az.toFixed(0)}°</strong></span>
                  <span>Elev: <strong className="text-slate-200">{el >= 0 ? `+${el.toFixed(0)}` : el.toFixed(0)}°</strong></span>
                  <span>Radius: <strong className="text-slate-200">{rad.toFixed(2)}m</strong></span>
                  <span>Morph: <strong className="text-[#00FF9D]">{morph.toFixed(0)}%</strong></span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[8px] text-slate-400">
                  <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-cyan-300" />L</span>
                  <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-violet-400" />R</span>
                  <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-[#00FF9D]" />Shimmer</span>
                  <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-400" />Sub</span>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Visual Lane Sync (60 FPS WebGL + 2D Lane + Lattice Drive) */}
        <div className="mb-3 rounded-xl border border-[#00FF9D]/22 bg-[#050711]/75 p-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-200">
              <Sparkles className="h-3 w-3 text-[#00FF9D]" />
              <span>Visual Lane Sync</span>
            </div>
            <button
              type="button"
              onClick={audio.toggleAvSync}
              className={`rounded-md border px-2 py-0.5 font-mono-tech text-[9px] font-semibold transition cursor-pointer ${
                audio.avSyncPrefs.enabled
                  ? 'border-[#00FF9D]/60 bg-[#00FF9D]/15 text-[#00FF9D]'
                  : 'border-slate-400/20 bg-slate-800/40 text-slate-400'
              }`}
            >
              {audio.avSyncPrefs.enabled ? 'ACTIVE' : 'OFF'}
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5 text-[8px] font-mono-tech text-slate-400">
            {[
              { label: 'BASS', ref: avBassBarRef, color: '#FF6B00' },
              { label: 'MID', ref: avMidBarRef, color: '#00FF9D' },
              { label: 'HIGH', ref: avHighBarRef, color: '#67E8F9' },
              { label: 'ONSET', ref: avOnsetBarRef, color: '#F472B6' },
              { label: 'BEAT', ref: avBeatBarRef, color: '#A78BFA' },
            ].map((m) => (
              <div key={m.label} className="space-y-1">
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-800/90">
                  <div
                    ref={m.ref}
                    className="h-full w-full origin-left rounded-full will-change-transform"
                    style={{ transform: 'scaleX(0)', backgroundColor: m.color }}
                  />
                </div>
                <div className="text-center tracking-wider">{m.label}</div>
              </div>
            ))}
          </div>

          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="av-sync-intensity-slider" className="truncate font-semibold text-slate-300">
                Sync Reaction Depth
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-[#00FF9D] tabular-nums">
                {audio.avSyncPrefs.intensityPct}%
              </span>
            </div>
            <input
              id="av-sync-intensity-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={audio.avSyncPrefs.intensityPct}
              onChange={(e) => audio.setAvSyncPrefs({ intensityPct: Number(e.target.value) })}
              className="axiom-slider green"
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { key: 'orbitCameraLock', label: 'Orbit Cam' },
                { key: 'onsetPulseEnabled', label: 'Onset Pulse' },
                { key: 'laneOverlayEnabled', label: 'Lane Arc' },
              ] as const
            ).map((opt) => {
              const on = audio.avSyncPrefs[opt.key];
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => audio.setAvSyncPrefs({ [opt.key]: !on })}
                  className={`rounded-lg border px-2 py-1 font-mono-tech text-[9px] font-semibold transition cursor-pointer ${
                    on
                      ? 'border-cyan-300/50 bg-cyan-400/14 text-cyan-100'
                      : 'border-slate-400/18 bg-[#0C1322] text-slate-400 hover:border-slate-300/35'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Personalization Sliders */}
        <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-spread-slider" className="truncate font-semibold text-slate-300">
                360° Spread
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-cyan-200 tabular-nums">
                {personalization.spatialSpreadPct ?? 68}%
              </span>
            </div>
            <input
              id="probe-spread-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.spatialSpreadPct ?? 68}
              onChange={(e) => audio.setPersonalization({ spatialSpreadPct: Number(e.target.value) })}
              className="axiom-slider"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              All-round HRTF depth & antipodal L/R binaural separation
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-orbit-slider" className="truncate font-semibold text-slate-300">
                Orbit Speed
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-violet-300 tabular-nums">
                {personalization.orbitSpeedPct ?? 36}%
              </span>
            </div>
            <input
              id="probe-orbit-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.orbitSpeedPct ?? 36}
              onChange={(e) => audio.setPersonalization({ orbitSpeedPct: Number(e.target.value) })}
              className="axiom-slider purple"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Rotation pace of the combined binaural dome & elevated halo
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-complexity-slider" className="truncate font-semibold text-slate-300">
                Complexity
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-violet-300 tabular-nums">
                {personalization.complexityPct}%
              </span>
            </div>
            <input
              id="probe-complexity-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.complexityPct}
              onChange={(e) => audio.setPersonalization({ complexityPct: Number(e.target.value) })}
              className="axiom-slider purple"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Harmonics, shimmer, filter Q, stereo width & cross-band ripple
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-diversion-slider" className="truncate font-semibold text-slate-300">
                Goal Diversion
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-[#FFAA00] tabular-nums">
                {personalization.goalDiversionPct}%
              </span>
            </div>
            <input
              id="probe-diversion-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.goalDiversionPct}
              onChange={(e) => audio.setPersonalization({ goalDiversionPct: Number(e.target.value) })}
              className="axiom-slider amber"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Bounded departure from active round target (never breaks mode ceiling)
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-bias-slider" className="truncate font-semibold text-slate-300">
                Diversion Bias
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-cyan-200 tabular-nums">
                {personalization.diversionBiasPct > 0
                  ? `+${personalization.diversionBiasPct}% Alert`
                  : personalization.diversionBiasPct < 0
                    ? `${personalization.diversionBiasPct}% Calm`
                    : '0% Bal'}
              </span>
            </div>
            <input
              id="probe-bias-slider"
              type="range"
              min={-100}
              max={100}
              step={5}
              value={personalization.diversionBiasPct}
              onChange={(e) => audio.setPersonalization({ diversionBiasPct: Number(e.target.value) })}
              className="axiom-slider"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Steers diversion calmer (δ/θ), balanced oscillation, or brighter (β/γ)
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-adapt-slider" className="truncate font-semibold text-slate-300">
                Adaptation Rate
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-[#00FF9D] tabular-nums">
                {personalization.adaptationRatePct}%
              </span>
            </div>
            <input
              id="probe-adapt-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.adaptationRatePct}
              onChange={(e) => audio.setPersonalization({ adaptationRatePct: Number(e.target.value) })}
              className="axiom-slider green"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Controls glide & convergence speed ({probeState ? `${probeState.target.synthGlideSec.toFixed(2)}s glide` : 'adaptive glide'})
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-tension-slider" className="truncate font-semibold text-slate-300">
                Tension Density
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-[#FFAA00] tabular-nums">
                {personalization.tensionDensityPct ?? 28}%
              </span>
            </div>
            <input
              id="probe-tension-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.tensionDensityPct ?? 28}
              onChange={(e) => audio.setPersonalization({ tensionDensityPct: Number(e.target.value) })}
              className="axiom-slider amber"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Warm detune, filter Q & stereo swell
              {listening?.tensionDensityNorm !== undefined
                ? ` (${Math.round(listening.tensionDensityNorm * 100)}% eff.)`
                : ''}
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <label htmlFor="probe-buildup-slider" className="truncate font-semibold text-slate-300">
                Focus Buildup
              </label>
              <span className="shrink-0 whitespace-nowrap font-mono-tech font-bold text-[#00FF9D] tabular-nums">
                {personalization.focusBuildupPct ?? 40}%
              </span>
            </div>
            <input
              id="probe-buildup-slider"
              type="range"
              min={0}
              max={100}
              step={1}
              value={personalization.focusBuildupPct ?? 40}
              onChange={(e) => audio.setPersonalization({ focusBuildupPct: Number(e.target.value) })}
              className="axiom-slider green"
            />
            <p className="text-[9px] leading-snug text-slate-400">
              Quintic round bloom & harmonic focus voice
              {listening?.focusBuildupNorm !== undefined
                ? ` (${Math.round(listening.focusBuildupNorm * 100)}% live)`
                : ''}
            </p>
          </div>
        </div>
      </HudCard>

      {/* 2. Live Web Audio Studio (Oscilloscope + 7-Band FFT + Locked Synth Specs) */}
      <HudCard accent={source !== 'OFF' ? 'cyan' : 'slate'}>
        <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <AudioWaveform className="h-3.5 w-3.5 text-cyan-300" />
              <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
                Live Web Audio Studio
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
              Real browser <span className="font-mono-tech text-slate-300">AnalyserNode</span> FFT
              (2048 pts · {frame.sampleRate.toLocaleString()} Hz)
            </p>
          </div>
          <span
            className="shrink-0 whitespace-nowrap font-mono-tech text-[11px] font-bold"
            style={{ color: statusColor }}
          >
            {statusLabel}
          </span>
        </div>

        <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={!webAudioOk || !probeState}
            onClick={() => void audio.startSynth()}
            className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
              source === 'SYNTH'
                ? 'border-cyan-300/60 bg-cyan-400/20 text-cyan-100'
                : 'border-slate-400/20 bg-[#050711]/70 text-slate-200 hover:border-cyan-300/40'
            }`}
          >
            <AudioWaveform className="h-3.5 w-3.5" />
            Start Probe Synth
          </button>

          <button
            type="button"
            disabled={!webAudioOk || !micOk}
            onClick={() => void audio.startMic()}
            className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
              source === 'MIC'
                ? 'border-[#00FF9D]/60 bg-[#00FF9D]/18 text-[#00FF9D]'
                : 'border-slate-400/20 bg-[#050711]/70 text-slate-200 hover:border-[#00FF9D]/40'
            }`}
          >
            <Mic className="h-3.5 w-3.5" />
            Mic Input
          </button>

          <button
            type="button"
            disabled={!webAudioOk}
            onClick={() => fileInputRef.current?.click()}
            className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
              source === 'FILE'
                ? 'border-violet-400/60 bg-violet-500/20 text-violet-100'
                : 'border-slate-400/20 bg-[#050711]/70 text-slate-200 hover:border-violet-400/40'
            }`}
          >
            <FileAudio className="h-3.5 w-3.5" />
            Audio File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={handleFileChange}
          />

          {source !== 'OFF' && (
            <button
              type="button"
              onClick={audio.stop}
              className="shrink-0 whitespace-nowrap ml-auto flex items-center gap-1 rounded-xl border border-[#FF0055]/45 bg-[#FF0055]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#FF0055] hover:bg-[#FF0055]/20 cursor-pointer"
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="mb-2.5 rounded-xl border border-[#FFAA00]/40 bg-[#FFAA00]/10 px-2.5 py-2 text-[11px] text-[#FDE68A]">
            {errorMsg}
          </div>
        )}

        <div className="relative mb-2.5 overflow-hidden rounded-xl border border-slate-400/18 bg-[#050711]">
          <canvas
            ref={canvasRef}
            className="block h-[156px] w-full"
            aria-label="Live Web Audio waveform oscilloscope and log-frequency FFT spectrum"
          />
          {source === 'OFF' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <span className="rounded-lg border border-slate-400/20 bg-[#050711]/85 px-2.5 py-1 font-mono-tech text-[10px] text-slate-300">
                Click Start Probe Synth, Mic Input, or Audio File
              </span>
            </div>
          )}
        </div>

        {/* 7-Band Audio FFT Bars */}
        <div className="mb-2.5 grid grid-cols-7 gap-1 rounded-xl border border-[#1E293B] bg-[#050711]/75 p-2">
          {frame.bands.map((b, i) => (
            <div key={b.label} className="flex flex-col items-center gap-1">
              <div className="relative flex h-12 w-full items-end justify-center rounded bg-[#0C1322] overflow-hidden">
                <div
                  className="w-3 rounded-t transition-all duration-75"
                  style={{ height: `${Math.round(b.value * 100)}%`, backgroundColor: BAND_COLORS[i] }}
                />
                {b.peakHold > 0.02 && (
                  <div
                    className="absolute left-1/2 -translate-x-1/2 h-[2px] w-3.5 rounded-full bg-white/80"
                    style={{ bottom: `${Math.min(96, Math.round(b.peakHold * 100))}%` }}
                  />
                )}
              </div>
              <span className="text-[9px] font-semibold text-slate-300">{b.label}</span>
              <span className="font-mono-tech text-[8px] text-slate-400 tabular-nums">
                {source === 'OFF' ? '--' : `${Math.round(b.db)}`}
              </span>
            </div>
          ))}
        </div>

        {/* Live Telemetry Metric Strip */}
        <div className="mb-2.5 grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-center">
          <div className="rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
            <div className="text-[9px] text-[#94A3B8]">RMS</div>
            <div className="font-mono-tech text-[11px] font-bold text-cyan-200 tabular-nums">
              {source === 'OFF' ? '--' : `${frame.rmsDb.toFixed(1)} dB`}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
            <div className="text-[9px] text-[#94A3B8]">Peak</div>
            <div className={`font-mono-tech text-[11px] font-bold tabular-nums ${frame.clipping ? 'text-[#FF0055]' : 'text-[#00FF9D]'}`}>
              {source === 'OFF' ? '--' : `${frame.peakDb.toFixed(1)} dB`}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
            <div className="text-[9px] text-[#94A3B8]">Peak Hz</div>
            <div className="font-mono-tech text-[11px] font-bold text-[#FFAA00] tabular-nums">
              {source === 'OFF' ? '--' : `${Math.round(frame.dominantHz)} Hz`}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
            <div className="text-[9px] text-[#94A3B8]">Centroid</div>
            <div className="font-mono-tech text-[11px] font-bold text-violet-300 tabular-nums">
              {source === 'OFF' ? '--' : `${Math.round(frame.centroidHz)} Hz`}
            </div>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
            <div className="text-[9px] text-[#94A3B8]">ZCR</div>
            <div className="font-mono-tech text-[11px] font-bold text-slate-200 tabular-nums">
              {source === 'OFF' ? '--' : `${frame.zcrPct.toFixed(1)}%`}
            </div>
          </div>
        </div>

        {/* Locked Synth Parameters + Bounded User Trim/Monitor */}
        <div className="mb-2.5 rounded-xl border border-cyan-300/20 bg-[#050711]/75 p-2.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-200">
              <Lock className="h-3 w-3 text-[#00FF9D]" />
              Synth Parameters Locked by Backend Probe
            </span>
            <button
              type="button"
              onClick={audio.toggleMonitor}
              className={`shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                monitorEnabled
                  ? 'border-[#00FF9D]/50 bg-[#00FF9D]/15 text-[#00FF9D]'
                  : 'border-slate-500/25 text-slate-300 hover:border-cyan-300/40'
              }`}
            >
              {monitorEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
              {monitorEnabled ? 'Audio On' : 'Muted'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-center font-mono-tech text-[10px]">
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">L / R Binaural</div>
              <div className="font-bold text-cyan-200 tabular-nums">
                {listening ? `${lockedLeftHz.toFixed(1)} / ${lockedRightHz.toFixed(1)}` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">Beat LFO (locked)</div>
              <div className="font-bold text-violet-300 tabular-nums">
                {probeState ? `${probeState.target.beatHz.toFixed(1)} Hz` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">LPF Cutoff / Q</div>
              <div className="font-bold text-[#00FF9D] tabular-nums">
                {listening ? `${Math.round(listening.filterCutoffHz)} Hz / ${listening.filterQ.toFixed(1)}` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">Waveform (locked)</div>
              <div className="font-bold uppercase text-[#FFAA00]">
                {probeState ? `${probeState.target.waveform} · ${lockedCarrier.toFixed(0)}Hz` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">Sub Anchor</div>
              <div className="font-bold text-sky-300 tabular-nums">
                {listening ? `${Math.round(listening.subAnchorGain * 100)}%` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">Shimmer Mix</div>
              <div className="font-bold text-fuchsia-300 tabular-nums">
                {listening ? `${Math.round(listening.shimmerMix * 100)}%` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">Width / Pan Hz</div>
              <div className="font-bold text-cyan-100 tabular-nums">
                {listening ? `${Math.round(listening.stereoWidth * 100)}% · ${listening.panRateHz.toFixed(2)}` : '--'}
              </div>
            </div>
            <div className="rounded-lg border border-slate-400/14 bg-[#0C1322] py-1.5">
              <div className="text-[9px] text-slate-400">Loudness Trim</div>
              <div className="font-bold text-[#00FF9D] tabular-nums">
                {listening ? `${listening.perceptualTrimDb.toFixed(1)} dB` : '--'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <label htmlFor="probe-fine-trim-slider" className="truncate text-slate-400">
                  Fine Trim (±{WAVE_PROBE_LOCK_BOUNDS.maxTrimOffsetHz} Hz max)
                </label>
                <span className="shrink-0 whitespace-nowrap font-mono-tech text-cyan-200 tabular-nums">
                  {trimOffsetHz >= 0 ? `+${trimOffsetHz.toFixed(1)}` : trimOffsetHz.toFixed(1)} Hz
                </span>
              </div>
              <input
                id="probe-fine-trim-slider"
                type="range"
                min={-WAVE_PROBE_LOCK_BOUNDS.maxTrimOffsetHz}
                max={WAVE_PROBE_LOCK_BOUNDS.maxTrimOffsetHz}
                step={0.5}
                value={trimOffsetHz}
                onChange={(e) => audio.setTrimOffsetHz(Number(e.target.value))}
                className="axiom-slider"
              />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <label htmlFor="probe-monitor-gain-slider" className="truncate text-slate-400">
                  Monitor Gain
                </label>
                <span className="shrink-0 whitespace-nowrap font-mono-tech text-[#00FF9D] tabular-nums">
                  {Math.round((monitorGain / 0.45) * 100)}%
                </span>
              </div>
              <input
                id="probe-monitor-gain-slider"
                type="range"
                min={0}
                max={0.45}
                step={0.01}
                disabled={source === 'MIC'}
                value={monitorGain}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  audio.setMonitorGain(next);
                  if (next > 0 && !monitorEnabled && source !== 'MIC') {
                    audio.setMonitorEnabled(true);
                  }
                }}
                className="axiom-slider green"
              />
            </div>
          </div>
          <p className="text-[10px] text-slate-400">
            Carrier, binaural split, warmth filter cutoff/Q, sub anchor, shimmer drift, harmonic level, and beat modulation are governed by the backend wave probe and cannot be freely overridden.
          </p>
        </div>

        {source === 'FILE' && fileName && (
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-400/25 bg-[#050711]/75 px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => void audio.toggleFilePlay()}
                className="shrink-0 flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/15 px-2 py-1 text-[10px] font-semibold text-violet-200 cursor-pointer"
              >
                {filePlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {filePlaying ? 'Pause' : 'Play'}
              </button>
              <span className="truncate font-mono-tech text-[10px] text-slate-300">{fileName}</span>
            </div>
            <span className="font-mono-tech text-[9px] text-slate-400">Loop active</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
          <span className="font-mono-tech text-slate-400 tabular-nums">
            Buffered: {sampleCount}/{MAX_AUDIO_HISTORY_SAMPLES} frames
          </span>
          <div className="flex items-center gap-1.5">
            {sampleCount > 0 && (
              <button
                type="button"
                onClick={audio.clearLog}
                className="rounded-lg border border-slate-500/25 px-2 py-1 text-slate-300 hover:border-slate-300/40 cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={source === 'OFF' && sampleCount === 0}
              onClick={audio.exportCsv}
              className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-cyan-300/35 bg-cyan-400/12 px-2 py-1 font-semibold text-cyan-200 hover:bg-cyan-400/20 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              CSV
            </button>
            <button
              type="button"
              disabled={source === 'OFF' && sampleCount === 0}
              onClick={audio.exportJson}
              className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-[#00FF9D]/35 bg-[#00FF9D]/12 px-2 py-1 font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/20 disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3 w-3" />
              JSON
            </button>
          </div>
        </div>
      </HudCard>

      {/* 3. Recent Backend-Sealed Wave Rounds */}
      {probeState && probeState.history.length > 0 && (
        <HudCard accent="slate">
          <h4 className="mb-2 font-display text-[11px] font-bold tracking-wider text-[#E2E8F0]">
            Async Wave-Round History (Server-Sealed)
          </h4>
          <div className="max-h-36 divide-y divide-slate-400/10 overflow-y-auto font-mono-tech text-[10px]">
            {probeState.history.slice(0, 8).map((entry, idx) => (
              <div
                key={`${entry.cycleIndex}-${entry.roundIndex}-${entry.digestSha256}-${entry.timestampIso}-${idx}`}
                className="flex items-center justify-between gap-2 py-1 text-slate-300"
              >
                <span className="truncate">
                  C{entry.cycleIndex}·R{entry.roundIndex + 1} {entry.roundLabel}
                </span>
                <span className="shrink-0 text-slate-400 tabular-nums">
                  {getProbeModeSpec(entry.probeMode).shortLabel} · {Math.round(entry.crystallizationPct)}% · {getListeningProfileSpec(entry.listeningProfile).label} · {entry.carrierHz.toFixed(1)}/{entry.beatHz.toFixed(1)}Hz · {entry.digestSha256.slice(0, 8)}
                </span>
              </div>
            ))}
          </div>
        </HudCard>
      )}
    </div>
  );
};
