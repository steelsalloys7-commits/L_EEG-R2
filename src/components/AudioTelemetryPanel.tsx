import React, { useEffect, useRef, useState } from 'react';
import {
  AudioWaveform,
  Download,
  FileAudio,
  Mic,
  Pause,
  Play,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AudioSourceMode,
  AudioTelemetryEngine,
  AudioTelemetryFrame,
  AudioTelemetrySnapshot,
  createAudioTelemetryEngine,
  downloadAudioTelemetryCsv,
  downloadAudioTelemetryJson,
  EMPTY_TELEMETRY_FRAME,
  frameToSnapshot,
  isMicCaptureSupported,
  isWebAudioSupported,
  SynthWaveform,
} from '../services/audioTelemetryService';
import { HudCard } from './HudPrimitives';

const BAND_COLORS = ['#FF0055', '#FF6B00', '#FFAA00', '#00FF9D', '#00F3FF', '#60A5FA', '#B829FF'];
const WAVEFORMS: SynthWaveform[] = ['sine', 'triangle', 'sawtooth', 'square'];
const MAX_HISTORY_SAMPLES = 180;

interface AudioTelemetryPanelProps {
  /** Optional callback to notify parent of live active source status (throttled). */
  onStatusChange?: (active: boolean, source: AudioSourceMode) => void;
}

export const AudioTelemetryPanel: React.FC<AudioTelemetryPanelProps> = ({ onStatusChange }) => {
  const engineRef = useRef<AudioTelemetryEngine | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastUiPushRef = useRef<number>(0);
  const lastHistoryPushRef = useRef<number>(0);
  const historyRef = useRef<AudioTelemetrySnapshot[]>([]);

  const [source, setSource] = useState<AudioSourceMode>('OFF');
  const [frame, setFrame] = useState<AudioTelemetryFrame>(EMPTY_TELEMETRY_FRAME);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(0);

  // Synth controls (monitor muted by default so live telemetry starts silently)
  const [synthFreq, setSynthFreq] = useState<number>(432);
  const [synthWave, setSynthWave] = useState<SynthWaveform>('sine');
  const [harmonicMix, setHarmonicMix] = useState<number>(0.35);
  const [monitorEnabled, setMonitorEnabled] = useState<boolean>(false);
  const [monitorGain, setMonitorGain] = useState<number>(0.12);

  // File state
  const [fileName, setFileName] = useState<string | null>(null);
  const [filePlaying, setFilePlaying] = useState<boolean>(false);

  const webAudioOk = isWebAudioSupported();
  const micOk = isMicCaptureSupported();

  // Initialize engine once & clean up on unmount
  useEffect(() => {
    const engine = createAudioTelemetryEngine(2048);
    engineRef.current = engine;
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Push synth parameter changes smoothly into running oscillators
  useEffect(() => {
    if (source === 'SYNTH' && engineRef.current) {
      engineRef.current.updateSynth({
        frequencyHz: synthFreq,
        waveform: synthWave,
        harmonicMix,
        monitorEnabled,
        monitorGain,
      });
    }
  }, [source, synthFreq, synthWave, harmonicMix, monitorEnabled, monitorGain]);

  // Push monitor changes for file playback
  useEffect(() => {
    if (source === 'FILE' && engineRef.current) {
      engineRef.current.setMonitor(monitorEnabled, monitorGain);
    }
  }, [source, monitorEnabled, monitorGain]);

  // Notify parent on source change
  useEffect(() => {
    onStatusChange?.(source !== 'OFF', source);
  }, [source, onStatusChange]);

  // Canvas & throttled telemetry sampling loop
  useEffect(() => {
    const drawFrame = (data: AudioTelemetryFrame) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cssW = canvas.clientWidth || 320;
      const cssH = canvas.clientHeight || 112;
      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) return;
      ctx2d.save();
      ctx2d.scale(dpr, dpr);

      // Background obsidian
      ctx2d.fillStyle = '#050711';
      ctx2d.fillRect(0, 0, cssW, cssH);

      const midSplit = Math.floor(cssH * 0.52);

      // Subtle divider grid
      ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx2d.lineWidth = 1;
      ctx2d.beginPath();
      ctx2d.moveTo(0, midSplit);
      ctx2d.lineTo(cssW, midSplit);
      ctx2d.stroke();

      // Center zero-axis for oscilloscope
      const waveCenter = midSplit / 2;
      ctx2d.strokeStyle = 'rgba(103, 232, 249, 0.16)';
      ctx2d.setLineDash([3, 3]);
      ctx2d.beginPath();
      ctx2d.moveTo(0, waveCenter);
      ctx2d.lineTo(cssW, waveCenter);
      ctx2d.stroke();
      ctx2d.setLineDash([]);

      // Time-domain waveform
      const wf = data.waveform;
      ctx2d.strokeStyle = data.clipping ? '#FF0055' : data.active ? '#67e8f9' : 'rgba(148, 163, 184, 0.32)';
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

      // Bottom FFT log-frequency spectrum bars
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
        ctx2d.globalAlpha = data.active ? 0.82 : 0.4;
        ctx2d.fillRect(i * step + 0.5, cssH - 4 - h, barW, h);
      }
      ctx2d.globalAlpha = 1;

      // Tiny corner labels
      ctx2d.fillStyle = 'rgba(148, 163, 184, 0.65)';
      ctx2d.font = '9px "JetBrains Mono", ui-monospace, monospace';
      ctx2d.fillText('WAVEFORM', 6, 11);
      ctx2d.fillText('LOG FFT 24Hz-16kHz', 6, barTop + 8);

      ctx2d.restore();
    };

    if (source === 'OFF') {
      drawFrame(EMPTY_TELEMETRY_FRAME);
      return;
    }

    const tick = (now: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const next = engine.sample();
      drawFrame(next);

      if (now - lastUiPushRef.current >= 80) {
        lastUiPushRef.current = now;
        setFrame(next);
        if (next.source === 'FILE') {
          setFilePlaying(engine.getFileState().playing);
        }
      }

      if (next.active && now - lastHistoryPushRef.current >= 250) {
        lastHistoryPushRef.current = now;
        historyRef.current.push(frameToSnapshot(next));
        if (historyRef.current.length > MAX_HISTORY_SAMPLES) {
          historyRef.current.shift();
        }
        setSampleCount(historyRef.current.length);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [source]);

  const handleStartSynth = async () => {
    setErrorMsg(null);
    if (!engineRef.current) return;
    try {
      await engineRef.current.startSynth({
        frequencyHz: synthFreq,
        waveform: synthWave,
        harmonicMix,
        monitorEnabled,
        monitorGain,
      });
      setSource('SYNTH');
      setFileName(null);
      setFilePlaying(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start Web Audio synth.');
    }
  };

  const handleStartMic = async () => {
    setErrorMsg(null);
    if (!engineRef.current) return;
    try {
      await engineRef.current.startMic();
      setSource('MIC');
      setFileName(null);
      setFilePlaying(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access microphone.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !engineRef.current) return;
    setErrorMsg(null);
    try {
      const info = await engineRef.current.startFile(file, monitorEnabled, monitorGain);
      setSource('FILE');
      setFileName(info.name);
      setFilePlaying(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to decode selected audio file.');
    }
  };

  const handleToggleFilePlay = async () => {
    if (!engineRef.current || source !== 'FILE') return;
    try {
      const playing = await engineRef.current.toggleFilePlayback();
      setFilePlaying(playing);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Playback interrupted.');
    }
  };

  const handleStop = () => {
    engineRef.current?.stop();
    setSource('OFF');
    setFrame(EMPTY_TELEMETRY_FRAME);
    setFilePlaying(false);
    setErrorMsg(null);
  };

  const handleExportCsv = () => {
    const payload = historyRef.current.length > 0 ? historyRef.current : [frameToSnapshot(frame)];
    downloadAudioTelemetryCsv(payload);
  };

  const handleExportJson = () => {
    const payload = historyRef.current.length > 0 ? historyRef.current : [frameToSnapshot(frame)];
    downloadAudioTelemetryJson(payload);
  };

  const handleClearLog = () => {
    historyRef.current = [];
    setSampleCount(0);
  };

  const statusLabel =
    source === 'OFF' ? 'STANDBY' : frame.clipping ? 'CLIPPING' : `LIVE · ${source}`;
  const statusColor =
    source === 'OFF' ? '#94A3B8' : frame.clipping ? '#FF0055' : '#00FF9D';

  return (
    <HudCard accent={source !== 'OFF' ? 'cyan' : 'slate'}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <AudioWaveform className="h-3.5 w-3.5 text-cyan-300" />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Live Web Audio Telemetry
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
            Real browser <span className="font-mono-tech text-slate-300">AnalyserNode</span> FFT
            (2048 pts · {frame.sampleRate.toLocaleString()} Hz) · offline, no external API
          </p>
        </div>
        <span
          className="shrink-0 whitespace-nowrap font-mono-tech text-[11px] font-bold"
          style={{ color: statusColor }}
        >
          {statusLabel}
        </span>
      </div>

      {/* Signal Source Controls */}
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={!webAudioOk}
          onClick={handleStartSynth}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
            source === 'SYNTH'
              ? 'border-cyan-300/60 bg-cyan-400/20 text-cyan-200'
              : 'border-slate-400/20 bg-[#050711]/70 text-slate-200 hover:border-cyan-300/40'
          }`}
        >
          <AudioWaveform className="h-3.5 w-3.5" />
          Test Synth
        </button>

        <button
          type="button"
          disabled={!webAudioOk || !micOk}
          onClick={handleStartMic}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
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
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
            source === 'FILE'
              ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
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
            onClick={handleStop}
            className="shrink-0 whitespace-nowrap ml-auto flex items-center gap-1 rounded-xl border border-[#FF0055]/45 bg-[#FF0055]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#FF0055] hover:bg-[#FF0055]/20 cursor-pointer"
          >
            <Square className="h-3 w-3" />
            Stop
          </button>
        )}
      </div>

      {/* Error banner if mic blocked or unsupported */}
      {errorMsg && (
        <div className="mb-2.5 rounded-xl border border-[#FFAA00]/40 bg-[#FFAA00]/10 px-2.5 py-2 text-[11px] text-[#FDE68A]">
          {errorMsg}
        </div>
      )}

      {/* Synth Controls when active */}
      {source === 'SYNTH' && (
        <div className="mb-2.5 rounded-xl border border-cyan-300/20 bg-[#050711]/75 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {WAVEFORMS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setSynthWave(w)}
                  className={`rounded-lg border px-2 py-0.5 font-mono-tech text-[10px] uppercase cursor-pointer ${
                    synthWave === w
                      ? 'border-cyan-300/60 bg-cyan-400/20 text-cyan-200'
                      : 'border-slate-500/20 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setMonitorEnabled((v) => !v)}
              className={`shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                monitorEnabled
                  ? 'border-[#00FF9D]/50 bg-[#00FF9D]/15 text-[#00FF9D]'
                  : 'border-slate-500/25 text-slate-300 hover:border-cyan-300/40'
              }`}
              title="Toggle speaker output (telemetry always runs even when muted)"
            >
              {monitorEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
              {monitorEnabled ? 'Audio On' : 'Muted'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <div className="flex items-center justify-between text-[10px] mb-1">
                <span className="text-slate-400">Tone Frequency</span>
                <span className="font-mono-tech text-cyan-200 tabular-nums">{synthFreq} Hz</span>
              </div>
              <input
                type="range"
                min={40}
                max={4000}
                step={1}
                value={synthFreq}
                onChange={(e) => setSynthFreq(Number(e.target.value))}
                className="axiom-slider w-full"
              />
            </div>
            <div>
              <div className="flex items-center justify-between text-[10px] mb-1">
                <span className="text-slate-400">Harmonic Overtone</span>
                <span className="font-mono-tech text-slate-200 tabular-nums">
                  {Math.round(harmonicMix * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={harmonicMix}
                onChange={(e) => setHarmonicMix(Number(e.target.value))}
                className="axiom-slider purple w-full"
              />
            </div>
          </div>
          {monitorEnabled && (
            <div>
              <div className="flex items-center justify-between text-[10px] mb-1">
                <span className="text-slate-400">Monitor Gain</span>
                <span className="font-mono-tech text-[#00FF9D] tabular-nums">
                  {Math.round((monitorGain / 0.45) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.45}
                step={0.01}
                value={monitorGain}
                onChange={(e) => setMonitorGain(Number(e.target.value))}
                className="axiom-slider green w-full"
              />
            </div>
          )}
        </div>
      )}

      {/* Local file controls when active */}
      {source === 'FILE' && fileName && (
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-400/25 bg-[#050711]/75 px-2.5 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleToggleFilePlay}
              className="shrink-0 flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/15 px-2 py-1 text-[10px] font-semibold text-violet-200 cursor-pointer"
            >
              {filePlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {filePlaying ? 'Pause' : 'Play'}
            </button>
            <span className="truncate font-mono-tech text-[10px] text-slate-300">{fileName}</span>
          </div>
          <button
            type="button"
            onClick={() => setMonitorEnabled((v) => !v)}
            className={`shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold cursor-pointer ${
              monitorEnabled
                ? 'border-[#00FF9D]/50 bg-[#00FF9D]/15 text-[#00FF9D]'
                : 'border-slate-500/25 text-slate-300'
            }`}
          >
            {monitorEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            {monitorEnabled ? 'Audio On' : 'Muted'}
          </button>
        </div>
      )}

      {/* Oscilloscope + FFT Log Spectrum Canvas */}
      <div className="relative mb-2.5 overflow-hidden rounded-xl border border-slate-400/18 bg-[#050711]">
        <canvas
          ref={canvasRef}
          className="block h-[118px] w-full"
          aria-label="Live Web Audio waveform oscilloscope and log-frequency FFT spectrum"
        />
        {source === 'OFF' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-lg border border-slate-400/20 bg-[#050711]/85 px-2.5 py-1 font-mono-tech text-[10px] text-slate-300">
              Select Test Synth, Mic Input, or Audio File to stream live telemetry
            </span>
          </div>
        )}
      </div>

      {/* 7-Band Real Audio FFT Bars with Peak Hold */}
      <div className="mb-2.5 grid grid-cols-7 gap-1 rounded-xl border border-[#1E293B] bg-[#050711]/75 p-2">
        {frame.bands.map((b, i) => (
          <div key={b.label} className="flex flex-col items-center gap-1">
            <div className="relative flex h-12 w-full items-end justify-center rounded bg-[#0C1322] overflow-hidden">
              <div
                className="w-2.5 rounded-t transition-all duration-75"
                style={{
                  height: `${Math.round(b.value * 100)}%`,
                  backgroundColor: BAND_COLORS[i],
                }}
              />
              {b.peakHold > 0.02 && (
                <div
                  className="absolute left-1/2 -translate-x-1/2 h-[2px] w-3 rounded-full bg-white/80"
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

      {/* Core Metric Strip */}
      <div className="mb-2.5 grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-center">
        <div className="rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
          <div className="text-[9px] text-[#94A3B8]">RMS</div>
          <div className="font-mono-tech text-[11px] font-bold text-cyan-200 tabular-nums">
            {source === 'OFF' ? '--' : `${frame.rmsDb.toFixed(1)} dB`}
          </div>
        </div>
        <div className="rounded-lg border border-[#1E293B] bg-[#050711]/70 px-1.5 py-1.5">
          <div className="text-[9px] text-[#94A3B8]">Peak</div>
          <div
            className={`font-mono-tech text-[11px] font-bold tabular-nums ${
              frame.clipping ? 'text-[#FF0055]' : 'text-[#00FF9D]'
            }`}
          >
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

      {/* Snapshot Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <span className="font-mono-tech text-slate-400 tabular-nums">
          Buffered: {sampleCount}/{MAX_HISTORY_SAMPLES} frames
          {source === 'MIC' && ' · Monitor auto-muted to prevent feedback'}
        </span>
        <div className="flex items-center gap-1.5">
          {sampleCount > 0 && (
            <button
              type="button"
              onClick={handleClearLog}
              className="rounded-lg border border-slate-500/25 px-2 py-1 text-slate-300 hover:border-slate-300/40 cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            disabled={source === 'OFF' && sampleCount === 0}
            onClick={handleExportCsv}
            className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-cyan-300/35 bg-cyan-400/12 px-2 py-1 font-semibold text-cyan-200 hover:bg-cyan-400/20 disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-3 w-3" />
            CSV
          </button>
          <button
            type="button"
            disabled={source === 'OFF' && sampleCount === 0}
            onClick={handleExportJson}
            className="shrink-0 whitespace-nowrap flex items-center gap-1 rounded-lg border border-[#00FF9D]/35 bg-[#00FF9D]/12 px-2 py-1 font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/20 disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-3 w-3" />
            JSON
          </button>
        </div>
      </div>
    </HudCard>
  );
};
