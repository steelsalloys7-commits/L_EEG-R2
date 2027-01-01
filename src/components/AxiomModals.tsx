import React, { useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Gauge,
  KeyRound,
  Play,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { PROTOCOL_O_FUNCTIONS } from '../services/codexDataService';
import { VS_SOURCE, getShaderSourceForPreset } from '../shaders/axiomShaders';
import { SCREEN_FILTER_MODES, SHADER_PRESETS } from '../types/axiom';
import { SliderRow } from './HudPrimitives';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({
  title,
  subtitle,
  onClose,
  maxWidthClass = 'max-w-3xl',
  children,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-[#05070B]/80 p-3 md:p-6 backdrop-blur-sm"
    onClick={onClose}
  >
    <div
      className={`flex max-h-[90vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl border border-[#1E293B] bg-[#0C1322] shadow-2xl`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#1E293B] px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-bold tracking-wider text-[#E2E8F0]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[11px] text-[#94A3B8]">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="rounded-lg border border-[#1E293B] bg-[#05070B] p-1.5 text-[#94A3B8] hover:border-[#00F3FF]/50 hover:text-[#E2E8F0]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
    </div>
  </div>
);

export const GlslSourceModal: React.FC<{
  state: AxiomState;
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({ state, onClose, onToast }) => {
  const [copied, setCopied] = useState(false);
  const preset = SHADER_PRESETS.find((p) => p.key === state.activeShader);
  const fullSource = `// === VERTEX SHADER ===\n${VS_SOURCE.trim()}\n\n// === FRAGMENT SHADER (${preset?.title ?? state.activeShader}) ===\n${getShaderSourceForPreset(state.activeShader).trim()}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullSource);
      setCopied(true);
      onToast('GLSL shader source copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  return (
    <ModalShell
      title={`GLSL Source · ${preset?.title ?? state.activeShader}`}
      subtitle={preset?.description}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
          <Code2 className="h-4 w-4 text-[#00F3FF]" />
          <span>WebGL ES 2.0 · {preset?.complexityTag}</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1.5 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/10 px-3 py-1.5 text-xs font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy Source'}
        </button>
      </div>
      <pre className="max-h-[60vh] overflow-auto rounded-xl border border-[#1E293B] bg-[#05070B] p-4 font-mono-tech text-[11px] leading-relaxed text-[#CBD5E1]">
        {fullSource}
      </pre>
    </ModalShell>
  );
};

export const BenchmarkReportModal: React.FC<{
  state: AxiomState;
  onClose: () => void;
}> = ({ state, onClose }) => {
  const report = state.benchmarkReport;
  if (!report) return null;

  const metrics = [
    { label: 'Compute Score', value: String(report.computeScore), color: '#00F3FF' },
    { label: 'Avg FPS', value: report.avgFps.toFixed(1), color: '#00FF9D' },
    { label: 'p50 Latency', value: `${report.p50Ms.toFixed(1)} ms`, color: '#E2E8F0' },
    { label: 'p95 Latency', value: `${report.p95Ms.toFixed(1)} ms`, color: '#FFAA00' },
    { label: 'p99 Latency', value: `${report.p99Ms.toFixed(1)} ms`, color: '#FF0055' },
    { label: 'Integrity Restored', value: `${report.integrityRestoredPct}%`, color: '#00FF9D' },
    { label: 'Total Frames', value: String(report.totalFrames), color: '#E2E8F0' },
    { label: 'Dropped Frames', value: `${report.droppedFrames} (${report.droppedPercent}%)`, color: report.droppedFrames > 10 ? '#FFAA00' : '#00FF9D' },
  ];

  return (
    <ModalShell
      title="10s WebGL Raymarch Benchmark Report"
      subtitle={`${report.architecture} · ${report.resolutionLabel}`}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="mb-3 flex items-center gap-2 text-xs text-[#94A3B8]">
        <Gauge className="h-4 w-4 text-[#00F3FF]" />
        <span>Automated fracture injection at 3.5s & self-heal wave at 4.7s</span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {metrics.map((m) => (
          <div key={m.label} className="rounded-xl border border-[#1E293B] bg-[#05070B] p-3">
            <div className="text-[10px] uppercase tracking-wider text-[#94A3B8]">{m.label}</div>
            <div className="mt-1 font-mono-tech text-sm font-bold" style={{ color: m.color }}>
              {m.value}
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
};

export const EmbeddedProfilerModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <ModalShell
    title="WebGL Stress Tester & GLSL Profiler"
    subtitle="Local offline profiler asset (/assets/webgl_stress_tester_glsl_profiler_time_c9677a6f.html)"
    onClose={onClose}
    maxWidthClass="max-w-5xl"
  >
    <div className="h-[68vh] w-full overflow-hidden rounded-xl border border-[#1E293B] bg-[#05070B]">
      <iframe
        title="WebGL Stress Tester & GLSL Profiler"
        src="/assets/webgl_stress_tester_glsl_profiler_time_c9677a6f.html"
        sandbox="allow-scripts"
        className="h-full w-full border-0"
      />
    </div>
  </ModalShell>
);

export const ProtocolOModal: React.FC<{
  state: AxiomState;
  probeState?: {
    roundLabel: string;
    cycleIndex: number;
    roundIndex: number;
    digestSha256: string;
    target: { carrierHz: number; beatHz: number; waveform: string };
  } | null;
  onGenerateCert: () => void;
  onClose: () => void;
}> = ({ state, probeState, onGenerateCert, onClose }) => {
  const [results, setResults] = useState<Record<string, string>>({});

  const runProbe = (fnId: string) => {
    const s = state;
    const probeNote = probeState
      ? `Wave Probe LIVE · ${probeState.roundLabel} (C${probeState.cycleIndex}·R${probeState.roundIndex + 1}) · ${probeState.target.carrierHz}Hz/${probeState.target.beatHz}Hz ${probeState.target.waveform} · SHA ${probeState.digestSha256}`
      : 'Wave Probe offline (start Express server.ts)';
    const outputMap: Record<string, string> = {
      probe: `ODM GATE=${s.atlasOdmState.odmGateOn ? 'ON' : 'OFF'} · 5/5 domains air-gapped · Reg 0x200F nominal · spine SHA ${s.atlasOdmState.spineSealSha256}`,
      semanticAnalyze: `RGB=${s.rgbMode} · Dominant ${s.dominantFrequencyHz.toFixed(1)} Hz · Coherence ${s.phaseCoherencePct}% · lieFlag=${s.atlasOdmState.orIfLieDetected}`,
      multiTranslate: `Sonic Swap=${s.atlasOdmState.sonicSwapMode} (#${s.atlasOdmState.sonicSwapCount}) · 7-band POT-FFT active · CS/EN/DE/LAT lexicon ready`,
      visualAudit: `Shader=${s.activeShader} · Entropy=${s.perturbation.toFixed(2)} · GLSL Gate=${s.glslGateTrue} · Unicritic=${s.unicriticEvaluation.consensusScore}%`,
      bodyScanner: `6-Path Bus Health=${s.spectSensorHealthPct}% · Packets=${s.spectSensorPackets} · Sim Stability=${s.hardwareTelemetry.somaticStabilityPct}%`,
      networkProbe: `Shield-Lowstack check:pass:true_only=${s.localInterconnectState.checkPassTrueOnly} · External egress blocked (offline mode)`,
      voiceBriefing: `Peak sim band=${s.atlasOdmState.fftBands.reduce((best, b) => (b.value > best.value ? b : best), { label: 'MID', value: 0 }).label} · ${probeNote}`,
    };
    setResults((prev) => ({ ...prev, [fnId]: outputMap[fnId] ?? 'OK' }));
  };

  return (
    <ModalShell
      title="Protocol O · Integrity Core Probes"
      subtitle="Zero-secret deterministic local diagnostics (no external network calls)"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="mb-4 rounded-xl border border-[#00FF9D]/35 bg-[#05070B] p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#00FF9D]" />
            <span className="font-display text-xs font-bold tracking-wider text-[#E2E8F0]">
              Volatile Session Certificate
            </span>
          </div>
          <button
            type="button"
            onClick={onGenerateCert}
            className="rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/15 px-3 py-1.5 text-[11px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/25"
          >
            Issue In-Memory Cert
          </button>
        </div>
        <div className="mt-2 break-all font-mono-tech text-[11px] text-[#94A3B8]">
          {state.protocolOCertDigest
            ? `SHA-256: ${state.protocolOCertDigest}`
            : 'No volatile certificate issued in this session. Stored in RAM only and cleared on refresh.'}
        </div>
      </div>

      <div className="space-y-2">
        {PROTOCOL_O_FUNCTIONS.map((fn) => (
          <div key={fn.id} className="rounded-xl border border-[#1E293B] bg-[#05070B]/80 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E2E8F0]">
                  <span className="font-mono-tech text-[10px] text-[#00F3FF]">[{fn.code}]</span>
                  <span>{fn.title}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#94A3B8]">{fn.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => runProbe(fn.id)}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-[#00F3FF]/45 bg-[#00F3FF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
              >
                <Play className="h-3 w-3" />
                Run
              </button>
            </div>
            {results[fn.id] && (
              <div className="mt-2 rounded-lg border border-[#00FF9D]/25 bg-[#00FF9D]/5 px-2.5 py-1.5 font-mono-tech text-[10px] text-[#00FF9D]">
                {results[fn.id]}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-2 text-[11px] text-[#64748B]">
        <Shield className="h-3.5 w-3.5 shrink-0 text-[#00F3FF]" />
        <span>Air-gapped safe mode: no API keys, remote telemetry, or secret storage are used.</span>
      </div>
    </ModalShell>
  );
};

export const FilterStudioModal: React.FC<{
  state: AxiomState;
  onUpdateField: <K extends keyof AxiomState>(key: K, value: AxiomState[K]) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}> = ({ state, onUpdateField, onClose, onToast }) => {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const generateProceduralLattice = () => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#03060C';
    ctx.fillRect(0, 0, size, size);

    const r = 34;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);

    for (let row = -1; row < size / dy + 2; row++) {
      for (let col = -1; col < size / dx + 2; col++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy / 2);
        const dist = Math.hypot(cx - size / 2, cy - size / 2) / (size * 0.65);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const ang = (Math.PI / 3) * i;
          const x = cx + Math.cos(ang) * (r - 2);
          const y = cy + Math.sin(ang) * (r - 2);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = dist < 0.55 ? 'rgba(0,243,255,0.62)' : 'rgba(0,255,157,0.34)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        if ((row + col) % 3 === 0) {
          ctx.fillStyle = 'rgba(184,41,255,0.16)';
          ctx.fill();
        }
      }
    }

    onUpdateField('screenFilterOverlayImageUrl', canvas.toDataURL('image/png'));
    onToast('Generated 512×512 procedural hex lattice overlay');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateField('screenFilterOverlayImageUrl', reader.result);
        onToast(`Loaded local overlay: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <ModalShell
      title="Screen Filter Ant Studio"
      subtitle="Procedural lattice overlays & local image projection"
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
            Active Optical Filter Mode
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {SCREEN_FILTER_MODES.map((m) => {
              const active = state.screenFilterAntMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onUpdateField('screenFilterAntMode', m.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? 'bg-[#05070B]'
                      : 'border-[#1E293B] bg-[#05070B]/60 hover:border-[#334155]'
                  }`}
                  style={active ? { borderColor: m.tint } : undefined}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs font-bold" style={{ color: active ? m.tint : '#E2E8F0' }}>
                      {m.title}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[#94A3B8]">{m.badge}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#94A3B8]">{m.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-[#1E293B] bg-[#05070B]/80 p-3.5">
          <SliderRow
            label="Filter Intensity"
            valueText={`${Math.round(state.screenFilterAntIntensity * 100)}%`}
            value={state.screenFilterAntIntensity}
            min={0.1}
            max={1}
            step={0.02}
            onChange={(v) => onUpdateField('screenFilterAntIntensity', v)}
            colorClass="green"
          />
          <SliderRow
            label="Ant Swarm Density"
            valueText={`${state.screenFilterAntSwarmDensity} agents`}
            value={state.screenFilterAntSwarmDensity}
            min={6}
            max={80}
            step={2}
            onChange={(v) => onUpdateField('screenFilterAntSwarmDensity', v)}
          />
          <SliderRow
            label="Texture Overlay Opacity"
            valueText={`${Math.round(state.screenFilterOverlayAlpha * 100)}%`}
            value={state.screenFilterOverlayAlpha}
            min={0.05}
            max={1}
            step={0.05}
            onChange={(v) => onUpdateField('screenFilterOverlayAlpha', v)}
            colorClass="purple"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={generateProceduralLattice}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/10 px-3 py-2 text-xs font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Generate 512px Lattice
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#B829FF]/50 bg-[#B829FF]/10 px-3 py-2 text-xs font-semibold text-[#B829FF] hover:bg-[#B829FF]/20"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload Local Image
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          {state.screenFilterOverlayImageUrl && (
            <button
              type="button"
              onClick={() => {
                onUpdateField('screenFilterOverlayImageUrl', null);
                onToast('Cleared projected overlay texture');
              }}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#FF0055]/45 bg-[#FF0055]/10 px-3 py-2 text-xs font-semibold text-[#FF0055] hover:bg-[#FF0055]/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {state.screenFilterOverlayImageUrl && (
          <div className="overflow-hidden rounded-xl border border-[#1E293B] bg-[#05070B]">
            <img
              src={state.screenFilterOverlayImageUrl}
              alt="Active overlay preview"
              className="h-36 w-full object-cover opacity-90"
            />
          </div>
        )}
      </div>
    </ModalShell>
  );
};
