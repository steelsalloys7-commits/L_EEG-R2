import React, { useState } from 'react';
import { Check, Clock, Copy, ShieldAlert, Smartphone } from 'lucide-react';
import {
  ANDROID_API_TARGETS,
  ANDROID_COMPAT_MATRIX,
  ANDROID_VERIFY_COMMAND,
  CompatPriority,
  CompatStatusKind,
} from '../services/androidCompatibility';
import { HudCard, SectionHeader } from './HudPrimitives';

type FilterGroup = 'ALL' | 'P0' | 'P1' | 'DEFERRED';

const STATUS_META: Record<CompatStatusKind, { label: string; color: string }> = {
  SCAFFOLDED: { label: 'CI Pending', color: '#67E8F9' },
  SIMULATED: { label: 'Browser Sim', color: '#FFAA00' },
  DEFERRED: { label: 'Deferred', color: '#94A3B8' },
};

interface AndroidCompatibilityPanelProps {
  onToast: (msg: string) => void;
}

export const AndroidCompatibilityPanel: React.FC<AndroidCompatibilityPanelProps> = ({
  onToast,
}) => {
  const [filter, setFilter] = useState<FilterGroup>('ALL');
  const [copied, setCopied] = useState(false);

  const filteredRows = ANDROID_COMPAT_MATRIX.filter((item) => {
    if (filter === 'ALL') return true;
    if (filter === 'DEFERRED') {
      return item.priority === 'P2' || item.priority === 'P3' || item.priority === 'P4';
    }
    return item.priority === (filter as CompatPriority);
  });

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(ANDROID_VERIFY_COMMAND);
      setCopied(true);
      onToast('Copied Android verification command');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  return (
    <HudCard accent="cyan">
      <SectionHeader
        title="Android Compatibility Matrix (API 29–36)"
        subtitle="Dual-track status · React web root vs. native Kotlin :app foundation"
        rightText={`${filteredRows.length} items`}
        rightColor="#67E8F9"
      />

      {/* Honest security boundary note */}
      <div className="mb-3 flex items-start gap-2 border-b border-slate-400/14 pb-2.5 text-[11px] leading-snug text-slate-300">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FFAA00]" />
        <p>
          Web preview binds <span className="font-mono-tech text-slate-100">0.0.0.0:3000</span> and stores data in{' '}
          <span className="font-mono-tech text-[#FFAA00]">localStorage</span> — distinct from the native Android loopback ODM client (
          <span className="font-mono-tech text-cyan-200">127.0.0.1:8420</span>) and future Room/Keystore protection.
        </p>
      </div>

      {/* API level target strip (unboxed typographic columns) */}
      <div className="mb-3 grid grid-cols-2 gap-x-3 gap-y-2 border-b border-slate-400/14 pb-3 text-[10px] sm:grid-cols-4">
        {ANDROID_API_TARGETS.map((t) => (
          <div key={t.api} className="min-w-0">
            <div className="flex items-center gap-1 font-mono-tech font-bold text-slate-100">
              <Smartphone className="h-3 w-3 shrink-0 text-cyan-300" />
              <span>{t.api}</span>
            </div>
            <div className="truncate text-slate-400">{t.label} · {t.role}</div>
            <div className="mt-0.5 flex items-center gap-1 font-mono-tech text-[9px] text-[#FFAA00]">
              <Clock className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">{t.verified ? 'Verified' : t.status}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Segmented filter controls + Copy CI command */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-[#050711] p-0.5">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'P0', label: 'P0' },
              { id: 'P1', label: 'P1' },
              { id: 'DEFERRED', label: 'P2–P4' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`whitespace-nowrap shrink-0 rounded-md px-2.5 py-1 font-mono-tech text-[10px] font-semibold transition ${
                filter === opt.id
                  ? 'bg-cyan-400/15 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleCopyCommand}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-400/20 bg-slate-700/30 px-2.5 py-1 font-mono-tech text-[10px] font-medium text-slate-200 transition hover:border-cyan-300/40 hover:text-cyan-200"
        >
          {copied ? <Check className="h-3 w-3 text-[#00FF9D]" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : ANDROID_VERIFY_COMMAND}
        </button>
      </div>

      {/* Read-only matrix table (tabular-nums, hairline rows, zero nested cards) */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[440px] border-collapse text-left text-[10px]">
          <thead>
            <tr className="border-b border-slate-400/14 font-mono-tech text-[#94A3B8]">
              <th className="py-1.5 pr-2 font-medium">Pri</th>
              <th className="py-1.5 pr-2 font-medium">Component</th>
              <th className="py-1.5 pr-2 font-medium">Web Root</th>
              <th className="py-1.5 pr-2 font-medium">Native :app</th>
              <th className="py-1.5 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => {
              const meta = STATUS_META[row.statusKind];
              return (
                <tr key={row.id} className="border-b border-slate-400/10 last:border-0 hover:bg-slate-400/5">
                  <td className="py-2 pr-2 align-top font-mono-tech font-bold text-slate-200">
                    {row.priority}
                  </td>
                  <td className="py-2 pr-2 align-top">
                    <div className="font-medium text-slate-100">{row.component}</div>
                    <div className="mt-0.5 text-[9px] text-slate-400">Test: {row.acceptanceTest}</div>
                  </td>
                  <td className="py-2 pr-2 align-top text-slate-300">{row.webStatus}</td>
                  <td className="py-2 pr-2 align-top text-slate-300">{row.androidStatus}</td>
                  <td
                    className="py-2 align-top whitespace-nowrap text-right font-mono-tech font-semibold"
                    style={{ color: meta.color }}
                  >
                    {meta.label}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-2.5 text-[10px] text-slate-400">
        Native APK build, JUnit tests, real SHA-256 verification, and API 30 / 36 emulator checks execute in GitHub Actions or a local Android SDK environment (not inside this browser preview).
      </p>
    </HudCard>
  );
};
