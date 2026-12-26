import React from 'react';
import { CheckCircle2, Copy, ExternalLink, Lock, Search, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import {
  IC_CAMOUFLAGE_BENCHMARKS,
  IXO_TENSOR,
  METALLURGIA_PRESETS,
  MetallurgiaPreset,
  WWWH_MATRIX,
  buildWhitepaperRows,
  evaluateCorporateDecay,
} from '../services/codexDataService';
import { CodexEntry, RUST_CODEX_CATALOG, ScriptVerificationRecord } from '../types/axiom';
import { HudCard, SectionHeader, SliderRow } from './HudPrimitives';

interface CodexTabProps {
  state: AxiomState;
  verifications: ScriptVerificationRecord[];
  onUpdateField: <K extends keyof AxiomState>(key: K, value: AxiomState[K]) => void;
  onLoadEntry: (entry: CodexEntry) => void;
  onExecuteCleanAndVerify: () => void;
  onApplyAlloy: (preset: MetallurgiaPreset) => void;
  onSimulateLicensingDrift: () => void;
  onSelfCorrectLicensing: () => void;
  onSealWhitepaper: () => void;
  onCopyToast: (msg: string) => void;
}

export const CodexTab: React.FC<CodexTabProps> = ({
  state,
  verifications,
  onUpdateField,
  onLoadEntry,
  onExecuteCleanAndVerify,
  onApplyAlloy,
  onSimulateLicensingDrift,
  onSelfCorrectLicensing,
  onSealWhitepaper,
  onCopyToast,
}) => {
  const filteredEntries = RUST_CODEX_CATALOG.filter((e) => {
    const q = state.codexSearchQuery.trim().toLowerCase();
    const matchesCat = state.selectedCodexCrateId === 'all' || e.id === state.selectedCodexCrateId;
    const matchesQ = !q || e.crateName.toLowerCase().includes(q) || e.summary.toLowerCase().includes(q) || e.categoryTag.toLowerCase().includes(q);
    return matchesCat && matchesQ;
  });

  const decay = evaluateCorporateDecay(1000, state.decayLambda, state.decayEpoch);
  const wpRows = buildWhitepaperRows(state.micaDWaveDelta, decay.corpGreedDecayPct, state.localInterconnectState.checkPassTrueOnly);
  const allLicCompliant = state.licensingClauses.every((c) => c.isCompliant);

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    onCopyToast(`Copied ${label}`);
  };

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* SHA-256 Script Verifier */}
      <HudCard accent={state.sha256Verified ? 'green' : 'pink'}>
        <SectionHeader
          title="SHA-256 Script Verifier"
          subtitle="Čištění skriptu SHA-256 · Deterministic sanitizer & local audit log"
          rightText={state.sha256Verified ? 'VERIFIED' : 'MISMATCH'}
          rightColor={state.sha256Verified ? '#00FF9D' : '#FF0055'}
        />
        <div className="space-y-2 text-[11px]">
          <input
            type="text"
            value={state.scriptTitleInput}
            onChange={(e) => onUpdateField('scriptTitleInput', e.target.value)}
            placeholder="Script title"
            className="w-full rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
          />
          <textarea
            value={state.rawScriptInput}
            onChange={(e) => onUpdateField('rawScriptInput', e.target.value)}
            rows={5}
            className="w-full rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5 font-mono-tech text-[10px] leading-relaxed text-[#CBD5E1] outline-none focus:border-[#00F3FF]"
          />
          <input
            type="text"
            value={state.expectedSha256Input}
            onChange={(e) => onUpdateField('expectedSha256Input', e.target.value)}
            placeholder="Optional expected SHA-256 digest to compare"
            className="w-full rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 font-mono-tech text-[10px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
          />
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/80 px-2.5 py-1.5">
            <span className="truncate font-mono-tech text-[10px] text-[#00F3FF]">
              {state.computedSha256}
            </span>
            <button
              onClick={() => copyText(state.computedSha256, 'SHA-256 digest')}
              className="shrink-0 text-[#94A3B8] hover:text-[#00F3FF] cursor-pointer"
              aria-label="Copy SHA-256 digest"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={onExecuteCleanAndVerify}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#00FF9D]/60 bg-[#00FF9D]/15 px-3 py-2 text-[11px] font-semibold text-[#00FF9D] cursor-pointer hover:bg-[#00FF9D]/25"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Clean & Verify SHA-256
            </button>
            <button
              onClick={() => onUpdateField('showProfilerModal', true)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/12 px-3 py-2 text-[11px] font-semibold text-[#00F3FF] cursor-pointer hover:bg-[#00F3FF]/22"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open GLSL Profiler
            </button>
          </div>
          <div className="text-[10px] text-[#94A3B8]">
            Saved audits: {verifications.length} · Clean length: {state.cleanedScriptPreview.length} chars
          </div>
        </div>
      </HudCard>

      {/* Unified [PaidvsFREE] Decay Whitepaper */}
      <HudCard accent="cyan">
        <SectionHeader
          title="Paid vs Free Decay Whitepaper"
          subtitle="S:OpenSource(nosubs!-asis)Contract! · Recurring fee = $0.00 forever"
          rightText={`${decay.corpGreedDecayPct}% Commons`}
          rightColor="#00FF9D"
        />
        <div className="mb-2 flex gap-1.5">
          <button
            onClick={() => onUpdateField('deployTierMode', 'personal_dev_free')}
            className={`flex-1 rounded-md border py-1.5 text-[10px] font-semibold cursor-pointer ${
              state.deployTierMode === 'personal_dev_free'
                ? 'border-[#00FF9D] bg-[#00FF9D]/15 text-[#00FF9D]'
                : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8]'
            }`}
          >
            Personal DEV ($0)
          </button>
          <button
            onClick={() => onUpdateField('deployTierMode', 'global_decay_bond')}
            className={`flex-1 rounded-md border py-1.5 text-[10px] font-semibold cursor-pointer ${
              state.deployTierMode === 'global_decay_bond'
                ? 'border-[#00F3FF] bg-[#00F3FF]/15 text-[#00F3FF]'
                : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8]'
            }`}
          >
            Global Decay Bond
          </button>
        </div>
        <div className="space-y-2">
          <SliderRow
            label="Decay Rate (λ)"
            valueText={state.decayLambda.toFixed(2)}
            value={state.decayLambda}
            min={0.05}
            max={1.2}
            step={0.05}
            onChange={(v) => onUpdateField('decayLambda', v)}
            colorClass="green"
          />
          <SliderRow
            label="Decay Epoch (t)"
            valueText={`Epoch ${state.decayEpoch}`}
            value={state.decayEpoch}
            min={1}
            max={12}
            step={1}
            onChange={(v) => onUpdateField('decayEpoch', v)}
          />
          <SliderRow
            label="MiCA D~ Wave Delta"
            valueText={state.micaDWaveDelta.toFixed(3)}
            value={state.micaDWaveDelta}
            min={0}
            max={0.5}
            step={0.01}
            onChange={(v) => onUpdateField('micaDWaveDelta', v)}
            colorClass="amber"
          />
        </div>
        <div className="mt-2 rounded-md border border-[#1E293B] bg-[#05070B]/80 p-2 font-mono-tech text-[10px] text-[#00FF9D]">
          {decay.formulaExpression}
        </div>
        <div className="mt-2 space-y-1.5">
          {wpRows.map((row) => (
            <div key={row.axisCode} className="rounded-md border border-[#1E293B] bg-[#05070B]/60 p-2 text-[10px]">
              <div className="font-semibold text-[#E2E8F0]">
                {row.axisCode} · {row.title}
              </div>
              <div className="mt-0.5 text-[#94A3B8]">{row.personalDevNow}</div>
            </div>
          ))}
        </div>
        <button
          onClick={onSealWhitepaper}
          className="mt-2.5 w-full rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/12 py-1.5 text-[11px] font-semibold text-[#00F3FF] cursor-pointer hover:bg-[#00F3FF]/22"
        >
          Load Whitepaper Seal Into Verifier
        </button>
      </HudCard>

      {/* Metallurgia Anti-Mag Steel Alloy Presets */}
      <HudCard>
        <SectionHeader title="Metallurgia Anti-Mag Alloys" subtitle="Tunes shader anti-mag pulse & lattice pressure" />
        <div className="grid grid-cols-2 gap-1.5">
          {METALLURGIA_PRESETS.map((alloy) => {
            const active = state.activeMetallurgiaId === alloy.id;
            return (
              <button
                key={alloy.id}
                onClick={() => onApplyAlloy(alloy)}
                className={`rounded-lg border p-2 text-left cursor-pointer ${
                  active ? 'border-[#FFD54F] bg-[#FFD54F]/12' : 'border-[#1E293B] bg-[#05070B]/60 hover:border-[#334155]'
                }`}
              >
                <div className="text-[11px] font-bold text-[#E2E8F0]">{alloy.badge}</div>
                <div className="font-mono-tech text-[9px] text-[#FFD54F]">μ_r = {alloy.muR}</div>
              </button>
            );
          })}
        </div>
      </HudCard>

      {/* Licensing Clauses & Drift Guard */}
      <HudCard accent={allLicCompliant ? 'green' : 'pink'}>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {allLicCompliant ? (
              <ShieldCheck className="h-3.5 w-3.5 text-[#00FF9D]" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-[#FF0055]" />
            )}
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Licensing & Terms Guard
            </h3>
          </div>
          <span className="font-mono-tech text-[10px] font-bold" style={{ color: allLicCompliant ? '#00FF9D' : '#FF0055' }}>
            {allLicCompliant ? 'COMPLIANT' : 'DRIFT'}
          </span>
        </div>
        <div className="space-y-1.5">
          {state.licensingClauses.map((c) => (
            <div key={c.id} className="rounded-md border border-[#1E293B] bg-[#05070B]/60 p-2 text-[10px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#E2E8F0]">
                  {c.code} · {c.title}
                </span>
                <span className="font-mono-tech font-bold" style={{ color: c.isCompliant ? '#00FF9D' : '#FF0055' }}>
                  {c.isCompliant ? 'OK' : 'DRIFT'}
                </span>
              </div>
              <p className="mt-0.5 text-[#94A3B8]">{c.isCompliant ? c.canonicalRule : c.driftedRule}</p>
            </div>
          ))}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            onClick={onSimulateLicensingDrift}
            className="rounded-lg border border-[#FFAA00]/50 bg-[#FFAA00]/12 py-1.5 text-[11px] font-semibold text-[#FFAA00] cursor-pointer"
          >
            Simulate Drift
          </button>
          <button
            onClick={onSelfCorrectLicensing}
            className="rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 py-1.5 text-[11px] font-semibold text-[#00FF9D] cursor-pointer"
          >
            Self-Correct All
          </button>
        </div>
      </HudCard>

      {/* Lex Forensica WWWH, I-X-O Tensor & IC Camouflage */}
      <HudCard>
        <SectionHeader title="Lex Forensica & IC Security" subtitle="WWWH matrix · I-X-O tensor · Covert Gates" />
        <div className="space-y-1.5 mb-2.5">
          {WWWH_MATRIX.map((row) => (
            <div key={row.dim} className="rounded-md border border-[#1E293B] bg-[#05070B]/60 p-2 text-[10px]">
              <span className="font-mono-tech font-bold text-[#00F3FF]">{row.dim}</span>{' '}
              <span className="font-semibold text-[#E2E8F0]">— {row.slot}</span>
              <p className="mt-0.5 text-[#94A3B8]">{row.scope}</p>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-1.5 mb-2.5">
          {IXO_TENSOR.map((ax) => (
            <div key={ax.code} className="rounded-md border border-[#1E293B] bg-[#05070B]/70 p-2 text-[10px]">
              <div className="font-display font-bold text-[#B829FF]">
                [{ax.code}] {ax.title}
              </div>
              <div className="mt-0.5 font-mono-tech text-[9px] text-[#64748B] truncate">{ax.seal}</div>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[10px]">
            <thead>
              <tr className="border-b border-[#1E293B] text-[#64748B]">
                <th className="py-1 pr-2">Technique</th>
                <th className="py-1 pr-2">Area</th>
                <th className="py-1 pr-2">Delay</th>
                <th className="py-1">Power</th>
              </tr>
            </thead>
            <tbody>
              {IC_CAMOUFLAGE_BENCHMARKS.map((b) => (
                <tr key={b.name} className="border-b border-[#1E293B]/60">
                  <td className="py-1.5 pr-2 font-semibold" style={{ color: b.proposed ? '#00FF9D' : '#CBD5E1' }}>
                    {b.name}
                  </td>
                  <td className="py-1.5 pr-2 font-mono-tech">{b.area}</td>
                  <td className="py-1.5 pr-2 font-mono-tech">{b.delay}</td>
                  <td className="py-1.5 font-mono-tech">{b.power}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </HudCard>

      {/* Rust / SQLx / OpenAPI Codex Catalog */}
      <HudCard>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#00F3FF]" />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Rust & OpenAPI Codex ({filteredEntries.length})
            </h3>
          </div>
        </div>
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={state.codexSearchQuery}
            onChange={(e) => onUpdateField('codexSearchQuery', e.target.value)}
            placeholder="Filter codex entries..."
            className="w-full rounded-lg border border-[#1E293B] bg-[#05070B] py-1.5 pl-8 pr-2.5 text-[11px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
          />
        </div>
        <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
          {filteredEntries.map((entry) => (
            <div key={entry.id} className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-display text-[11px] font-bold text-[#00F3FF]">{entry.crateName}</div>
                  <div className="text-[10px] text-[#94A3B8]">
                    {entry.categoryTag} · {entry.osaMapping}
                  </div>
                </div>
                <button
                  onClick={() => onLoadEntry(entry)}
                  className="shrink-0 rounded border border-[#00F3FF]/40 bg-[#00F3FF]/10 px-2 py-1 text-[10px] font-semibold text-[#00F3FF] cursor-pointer hover:bg-[#00F3FF]/20"
                >
                  Verify
                </button>
              </div>
              <p className="mt-1 text-[10px] leading-relaxed text-[#CBD5E1]">{entry.summary}</p>
            </div>
          ))}
        </div>
      </HudCard>
    </div>
  );
};
