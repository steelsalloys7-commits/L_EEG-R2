import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  SubThresholdLatticeCanvas,
  SubThresholdLatticeHandle,
} from './SubThresholdLatticeCanvas';
import { AudioVisualDrive } from '../services/audioVisualSync';

export interface ProcessingOverlayStatus {
  title: string;
  subtitle?: string;
  statusText?: string;
  /** 0..1 when determinate, undefined when indeterminate shimmer */
  progress?: number;
  mode: 'boot' | 'processing' | 'ambient';
}

interface LatticeProcessingOverlayProps {
  status: ProcessingOverlayStatus;
  onDismiss: () => void;
  onToast?: (msg: string) => void;
  audioDriveRef?: React.MutableRefObject<AudioVisualDrive>;
}

/**
 * Full-screen Sub-Threshold Lattice II loading, processing, and ambient visualization overlay.
 * Features the minimal top-left title overlay and bottom floating frosted-glass control bar.
 */
export const LatticeProcessingOverlay: React.FC<LatticeProcessingOverlayProps> = ({
  status,
  onDismiss,
  onToast,
  audioDriveRef,
}) => {
  const latticeRef = useRef<SubThresholdLatticeHandle | null>(null);
  const [showMoire, setShowMoire] = useState(true);
  const [paused, setPaused] = useState(false);
  const [tension, setTension] = useState(0.065);

  // Trigger a soft radial shockwave when status text advances
  useEffect(() => {
    if (status.mode === 'processing') {
      latticeRef.current?.pulse(8.5);
    }
  }, [status.mode, status.statusText]);

  const handleSave = () => {
    const ok = latticeRef.current?.savePng();
    onToast?.(ok ? 'Lattice snapshot saved' : 'Unable to export snapshot');
  };

  const pct =
    typeof status.progress === 'number'
      ? Math.max(0, Math.min(100, Math.round(status.progress * 100)))
      : null;

  return (
    <div
      role={status.mode === 'ambient' ? 'dialog' : 'status'}
      aria-live="polite"
      aria-label={status.title}
      className="lattice-fade-in fixed inset-0 z-50 h-dvh w-full overflow-hidden bg-[#050711] select-none"
    >
      {/* Full-bleed interactive Sub-Threshold Lattice II mesh */}
      <SubThresholdLatticeCanvas
        ref={latticeRef}
        showMoire={showMoire}
        paused={paused}
        tension={tension}
        ariaLabel={status.title}
        audioDriveRef={audioDriveRef}
      />

      {/* Minimal top-left title & progress readout */}
      <header className="pointer-events-none fixed left-4 top-4 z-10 flex max-w-md flex-col gap-1.5 sm:left-6 sm:top-6">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full bg-cyan-300 ${status.mode !== 'ambient' ? 'animate-pulse' : ''}`}
            aria-hidden="true"
          />
          <h2 className="text-sm font-medium uppercase tracking-wider text-slate-100/95 sm:text-base">
            {status.title}
          </h2>
        </div>
        <p className="font-mono-tech text-[10px] text-slate-400/85 sm:text-xs">
          {status.subtitle ?? 'Move to bend · Click / tap to pulse'}
        </p>

        {status.mode !== 'ambient' && (
          <div className="mt-1.5 w-64 max-w-[75vw] space-y-1.5">
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-slate-400/15">
              {pct !== null ? (
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-300 via-sky-400 to-violet-400 transition-[width] duration-200"
                  style={{ width: `${pct}%` }}
                />
              ) : (
                <div className="lattice-indeterminate h-full w-2/5 rounded-full bg-gradient-to-r from-transparent via-cyan-300 to-transparent" />
              )}
            </div>
            {(status.statusText || pct !== null) && (
              <div className="flex items-center justify-between font-mono-tech text-[10px] tabular-nums text-cyan-200/85">
                <span className="truncate pr-2">{status.statusText ?? 'Synchronizing...'}</span>
                {pct !== null && <span>{pct}%</span>}
              </div>
            )}
          </div>
        )}
      </header>

      {/* Top-right dismiss action for ambient & boot modes */}
      <button
        type="button"
        onClick={onDismiss}
        aria-label={status.mode === 'boot' ? 'Skip loading animation' : 'Close lattice overlay'}
        className="glass-panel fixed right-4 top-4 z-10 flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono-tech text-[11px] font-medium text-slate-200 transition hover:border-cyan-300/40 hover:text-cyan-200 active:scale-95 sm:right-6 sm:top-6"
      >
        <span>{status.mode === 'boot' ? 'Skip' : status.mode === 'processing' ? 'Hide' : 'Close'}</span>
        <X className="h-3.5 w-3.5" />
      </button>

      {/* Minimal bottom floating frosted-glass control bar */}
      <div className="fixed bottom-4 left-1/2 z-10 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2">
        <div className="glass-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2.5 sm:gap-4 sm:px-5 sm:py-3">
          {/* Action buttons */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => latticeRef.current?.pulse(11.5)}
              className="whitespace-nowrap rounded-xl border border-cyan-300/25 bg-cyan-400/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-400/25 active:scale-95"
            >
              Pulse
            </button>
            <button
              type="button"
              onClick={() => setShowMoire((m) => !m)}
              className="whitespace-nowrap rounded-xl border border-slate-400/20 bg-slate-700/35 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-600/45 active:scale-95"
            >
              {showMoire ? 'Moiré: On' : 'Moiré: Off'}
            </button>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="whitespace-nowrap rounded-xl border border-slate-400/20 bg-slate-700/35 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-600/45 active:scale-95"
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>

          {/* Tension slider */}
          <div className="flex min-w-[140px] max-w-[210px] flex-1 items-center gap-2">
            <label
              htmlFor="latticeTensionRange"
              className="shrink-0 whitespace-nowrap font-mono-tech text-[10px] uppercase tracking-wider text-slate-400"
            >
              Tension
            </label>
            <input
              id="latticeTensionRange"
              type="range"
              min={0.02}
              max={0.14}
              step={0.005}
              value={tension}
              onChange={(e) => setTension(parseFloat(e.target.value))}
              className="axiom-slider"
            />
            <span className="w-10 shrink-0 text-right font-mono-tech text-[10px] tabular-nums text-cyan-200">
              {tension.toFixed(3)}
            </span>
          </div>

          {/* Snapshot button */}
          <button
            type="button"
            onClick={handleSave}
            className="whitespace-nowrap rounded-xl border border-violet-400/25 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/25 active:scale-95"
          >
            Save PNG
          </button>
        </div>
      </div>
    </div>
  );
};
