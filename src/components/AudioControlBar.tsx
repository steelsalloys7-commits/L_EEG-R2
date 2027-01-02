import React, { useEffect, useRef } from 'react';
import {
  AudioWaveform,
  Eye,
  FileAudio,
  Lock,
  Mic,
  Moon,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getListeningProfileSpec, getProbeModeSpec } from '../../shared/waveProbeContract';
import { AudioTelemetryController } from '../hooks/useAudioTelemetry';

interface AudioControlBarProps {
  audio: AudioTelemetryController;
  isAudioTabActive: boolean;
  onOpenAudioTab: () => void;
}

/**
 * Persistent, always-visible audio control strip mounted below the Preset Quick-Bar.
 * Displays live backend Wave-Round Probe lock status (alpha/theta/gamma/beta/delta sync),
 * source toggles (Synth, Mic, File), Mute/Volume, Stop, and a 60 FPS RMS meter.
 */
export const AudioControlBar: React.FC<AudioControlBarProps> = ({
  audio,
  isAudioTabActive,
  onOpenAudioTab,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const meterFillRef = useRef<HTMLDivElement | null>(null);
  const meterDbRef = useRef<HTMLSpanElement | null>(null);
  const avPulseDotRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    return audio.subscribeFrame((data) => {
      const fill = meterFillRef.current;
      const label = meterDbRef.current;
      const norm = data.active ? Math.max(0, Math.min(1, (data.rmsDb + 60) / 60)) : 0;
      if (fill) {
        fill.style.transform = `scaleX(${norm.toFixed(3)})`;
        fill.style.backgroundColor = data.clipping
          ? '#FF0055'
          : data.source === 'MIC'
            ? '#00FF9D'
            : data.source === 'FILE'
              ? '#A78BFA'
              : '#67E8F9';
      }
      if (label) {
        label.textContent = data.active
          ? data.clipping
            ? 'CLIP'
            : `${Math.round(data.rmsDb)}dB`
          : 'OFF';
        label.style.color = data.clipping
          ? '#FF0055'
          : data.active
            ? '#E2E8F0'
            : '#64748B';
      }
    });
  }, [audio.subscribeFrame]);

  useEffect(() => {
    return audio.subscribeVisualDrive((drive) => {
      const dot = avPulseDotRef.current;
      if (!dot) return;
      if (!drive.active) {
        dot.style.transform = 'scale(0.85)';
        dot.style.opacity = '0.35';
        return;
      }
      const boost = Math.min(1, drive.bass * 0.65 + drive.onset * 0.8 + drive.beatPulse * 0.25);
      dot.style.transform = `scale(${(0.9 + boost * 0.65).toFixed(2)})`;
      dot.style.opacity = `${(0.55 + boost * 0.45).toFixed(2)}`;
    });
  }, [audio.subscribeVisualDrive]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void audio.startFile(file);
    }
  };

  const isMic = audio.source === 'MIC';
  const effectiveMuted = isMic || !audio.monitorEnabled;
  const volPct = Math.round((audio.monitorGain / 0.45) * 100);
  const probe = audio.probeState;

  return (
    <div
      role="region"
      aria-label="Audio Telemetry Controls"
      className="shrink-0 border-b border-cyan-300/18 bg-[#050711]/78 px-3 py-2"
    >
      {/* Row 1: Source buttons + Next Round + Stop + Open Audio */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={!audio.webAudioOk}
          onClick={() => void audio.startSynth()}
          title="Start backend-locked EEG wave-round synth"
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300 ${
            audio.source === 'SYNTH'
              ? 'border-cyan-300/65 bg-cyan-400/20 text-cyan-100'
              : 'border-slate-400/22 bg-[#0C1322] text-slate-200 hover:border-cyan-300/45 hover:text-cyan-200'
          }`}
        >
          <AudioWaveform className="h-3 w-3" />
          Synth
          <Lock className="h-2.5 w-2.5 opacity-80" />
        </button>

        <button
          type="button"
          disabled={!audio.webAudioOk || !audio.micOk}
          onClick={() => void audio.startMic()}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#00FF9D] ${
            audio.source === 'MIC'
              ? 'border-[#00FF9D]/65 bg-[#00FF9D]/18 text-[#00FF9D]'
              : 'border-slate-400/22 bg-[#0C1322] text-slate-200 hover:border-[#00FF9D]/45 hover:text-[#00FF9D]'
          }`}
        >
          <Mic className="h-3 w-3" />
          Mic
        </button>

        <button
          type="button"
          disabled={!audio.webAudioOk}
          onClick={() => fileInputRef.current?.click()}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer disabled:opacity-40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-400 ${
            audio.source === 'FILE'
              ? 'border-violet-400/65 bg-violet-500/20 text-violet-100'
              : 'border-slate-400/22 bg-[#0C1322] text-slate-200 hover:border-violet-400/45 hover:text-violet-200'
          }`}
        >
          <FileAudio className="h-3 w-3" />
          File
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={handleFileChange}
        />

        <button
          type="button"
          disabled={audio.probeStatus !== 'LIVE' && audio.probeStatus !== 'LOCAL'}
          onClick={() => void audio.advanceProbeRound()}
          title="Advance backend wave-round combination"
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-400/22 bg-[#0C1322] px-2 py-1 text-[10px] font-semibold text-slate-200 hover:border-cyan-300/45 hover:text-cyan-200 disabled:opacity-40 cursor-pointer"
        >
          <SkipForward className="h-2.5 w-2.5" />
          Next
        </button>

        <button
          type="button"
          disabled={audio.probeStatus !== 'LIVE' && audio.probeStatus !== 'LOCAL'}
          onClick={() =>
            void audio.setProbeMode(probe?.probeMode === 'SLEEP' ? 'DELIBERATE' : 'SLEEP')
          }
          title={
            probe?.probeMode === 'SLEEP'
              ? 'Overnight Sleep active — click to switch to Deliberate Focus'
              : 'Deliberate Focus active — click to switch to gentle Overnight Sleep'
          }
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer disabled:opacity-40 ${
            probe?.probeMode === 'SLEEP'
              ? 'border-violet-400/65 bg-violet-500/20 text-violet-100'
              : 'border-cyan-300/35 bg-[#0C1322] text-cyan-200 hover:border-cyan-300/60'
          }`}
        >
          {probe?.probeMode === 'SLEEP' ? (
            <>
              <Moon className="h-2.5 w-2.5" />
              Sleep
            </>
          ) : (
            <>
              <Eye className="h-2.5 w-2.5" />
              Deliberate
            </>
          )}
        </button>

        {audio.source !== 'OFF' && (
          <button
            type="button"
            onClick={audio.stop}
            aria-label="Stop audio telemetry"
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#FF0055]/55 bg-[#FF0055]/15 px-2 py-1 text-[10px] font-semibold text-[#FF0055] transition hover:bg-[#FF0055]/25 cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop
          </button>
        )}

        <button
          type="button"
          onClick={audio.toggleAvSync}
          title={
            audio.avSyncPrefs.enabled
              ? 'Visual lane sync active — click to pause audio-to-visual reaction'
              : 'Enable audio-to-visual lane reaction'
          }
          className={`ml-auto flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
            audio.avSyncPrefs.enabled
              ? 'border-[#00FF9D]/55 bg-[#00FF9D]/14 text-[#00FF9D]'
              : 'border-slate-400/20 bg-transparent text-slate-400 hover:border-cyan-300/40 hover:text-cyan-200'
          }`}
        >
          <span
            ref={avPulseDotRef}
            className="h-1.5 w-1.5 rounded-full bg-current will-change-transform"
            aria-hidden="true"
          />
          <Sparkles className="h-2.5 w-2.5" />
          AV Sync
        </button>

        <button
          type="button"
          onClick={onOpenAudioTab}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
            isAudioTabActive
              ? 'border-cyan-300/45 bg-cyan-400/12 text-cyan-200'
              : 'border-slate-400/20 bg-transparent text-slate-300 hover:border-cyan-300/40 hover:text-cyan-200'
          }`}
        >
          {isAudioTabActive ? 'Audio Open' : 'Open Audio'}
        </button>
      </div>

      {/* Row 2: Mute/Audio On + Volume slider + Live RMS Meter */}
      <div className="mt-1.5 flex items-center gap-2">
        <button
          type="button"
          disabled={isMic}
          onClick={audio.toggleMonitor}
          title={
            isMic
              ? 'Microphone monitor is auto-muted to prevent speaker feedback'
              : audio.monitorEnabled
                ? 'Mute speaker monitor (telemetry continues)'
                : 'Enable speaker monitor output'
          }
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-65 ${
            !effectiveMuted
              ? 'border-[#00FF9D]/55 bg-[#00FF9D]/15 text-[#00FF9D]'
              : 'border-slate-400/22 bg-[#0C1322] text-slate-300 hover:border-cyan-300/40'
          }`}
        >
          {!effectiveMuted ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
          {isMic ? 'Auto-Muted' : !effectiveMuted ? 'Audio On' : 'Muted'}
        </button>

        <div className="flex w-20 shrink-0 items-center gap-1.5" title={`Monitor volume ${volPct}%`}>
          <input
            type="range"
            aria-label="Audio monitor volume"
            min={0}
            max={0.45}
            step={0.01}
            disabled={isMic}
            value={audio.monitorGain}
            onChange={(e) => {
              const next = Number(e.target.value);
              audio.setMonitorGain(next);
              if (next > 0 && !audio.monitorEnabled && !isMic) {
                audio.setMonitorEnabled(true);
              }
            }}
            className={!effectiveMuted ? 'axiom-slider green' : 'axiom-slider'}
          />
        </div>

        <div
          className="relative h-2 min-w-[56px] flex-1 overflow-hidden rounded-full border border-slate-400/18 bg-[#0C1322]"
          aria-label="Live RMS audio level meter"
        >
          <div
            ref={meterFillRef}
            className="h-full w-full origin-left rounded-full will-change-transform"
            style={{ transform: 'scaleX(0)', backgroundColor: '#67E8F9' }}
          />
        </div>

        <span
          ref={meterDbRef}
          className="w-9 shrink-0 text-right font-mono-tech text-[10px] font-bold tabular-nums text-slate-500"
        >
          OFF
        </span>
      </div>

      {/* Compact single-line Backend Wave-Round Probe sync readout */}
      <div className="mt-1 flex items-center justify-between gap-2 text-[9px] font-mono-tech text-[#94A3B8]">
        <span className="truncate">
          {probe ? (
            <>
              <span className={audio.probeStatus === 'LIVE' ? 'text-[#00FF9D]' : 'text-[#FFAA00]'}>
                {audio.probeStatus === 'LIVE' || audio.probeStatus === 'LOCAL'
                  ? `${audio.probeStatus === 'LOCAL' ? 'PROBE LOCAL' : 'PROBE LIVE'}${probe.running ? '' : ' · PAUSED'}`
                  : audio.probeStatus}
              </span>
              {' · '}
              <span
                className={
                  probe.target.listening.crystalState === 'LOCKED'
                    ? 'text-[#00FF9D] tabular-nums'
                    : probe.target.listening.crystalState === 'CONVERGING'
                      ? 'text-cyan-200 tabular-nums'
                      : 'text-[#FFAA00] tabular-nums'
                }
              >
                {probe.target.listening.crystalState} {Math.round(probe.target.listening.crystallizationPct)}%
              </span>
              {' · '}
              <span className={probe.probeMode === 'SLEEP' ? 'text-violet-300' : 'text-cyan-200'}>
                {getProbeModeSpec(probe.probeMode).shortLabel.toUpperCase()}
              </span>
              {' · '}
              {getListeningProfileSpec(probe.listeningProfile).label}
              {' · '}
              <span className="text-cyan-200 tabular-nums">
                {(probe.target.carrierHz + audio.trimOffsetHz).toFixed(1)} Hz
              </span>
              {audio.syncCalibration.enabled &&
                (audio.syncCalibration.stage === 'PHASE1_QUIESCE' || audio.syncCalibration.stage === 'PHASE2_LOCK') && (
                  <>
                    {' · '}
                    <span
                      className={
                        audio.syncCalibration.stage === 'PHASE1_QUIESCE'
                          ? 'text-[#FFAA00] tabular-nums'
                          : 'text-cyan-300 tabular-nums'
                      }
                    >
                      {audio.syncCalibration.stage === 'PHASE1_QUIESCE' ? 'P1 CAL' : 'P2 LOCK'}{' '}
                      {Math.round(audio.syncCalibration.overallPct)}%
                    </span>
                  </>
                )}
            </>
          ) : (
            <span className="text-[#FFAA00]">
              {audio.probeStatus === 'CONNECTING' ? 'Connecting to backend wave probe…' : 'Backend wave probe offline'}
            </span>
          )}
        </span>
        {probe && (
          <span className="shrink-0 text-slate-400 tabular-nums">
            C{probe.cycleIndex}·R{probe.roundIndex + 1}/
            {getProbeModeSpec(probe.probeMode).allowedRoundIds.length}
          </span>
        )}
      </div>

      {audio.errorMsg && (
        <div className="mt-1.5 flex items-start justify-between gap-2 rounded-lg border border-[#FFAA00]/45 bg-[#FFAA00]/12 px-2.5 py-1.5 text-[10px] text-[#FDE68A]">
          <span className="leading-snug">{audio.errorMsg}</span>
          <button
            type="button"
            onClick={audio.clearError}
            aria-label="Dismiss audio notice"
            className="shrink-0 text-[#FDE68A]/80 hover:text-[#FDE68A] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
    </div>
  );
};
