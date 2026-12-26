import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Play, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import {
  AXIOM_MATRIX_ROWS,
  BLOCKER_TRACKER_ROWS,
  CODEBASE_TOPOLOGY_ROWS,
  DEFAULT_INPUT_A,
  DEFAULT_INPUT_B,
  PERSONA_ENTRIES,
  PIPELINE_STAGES,
  PLACEHOLDER_AUDIT_ROWS,
  PROMPT_DIRECTIVE_GROUPS,
  PROVIDER_REGISTRY_ROWS,
  PipelineStageId,
} from '../services/controlRoomService';
import { computeRegister0x200f } from '../services/opsUpdateService';
import { loadWorkbenchPrefs, saveWorkbenchPrefs } from '../services/storageService';
import { HudCard, SectionHeader } from './HudPrimitives';
import { ProcessingOverlayStatus } from './LatticeProcessingOverlay';

interface ControlTabProps {
  onToast: (msg: string) => void;
  presetEpoch?: number;
  onProcessingChange?: (status: ProcessingOverlayStatus | null) => void;
}

function nowTimeStr(): string {
  return new Date().toTimeString().slice(0, 8);
}

export const ControlTab: React.FC<ControlTabProps> = ({
  onToast,
  presetEpoch = 0,
  onProcessingChange,
}) => {
  const initialPrefs = useRef(loadWorkbenchPrefs());
  const [inputA, setInputA] = useState(initialPrefs.current.inputA ?? DEFAULT_INPUT_A);
  const [inputB, setInputB] = useState(initialPrefs.current.inputB ?? DEFAULT_INPUT_B);
  const [activeStage, setActiveStage] = useState<PipelineStageId>('FLUID');
  const [stageBadges, setStageBadges] = useState<Record<PipelineStageId, string>>({
    FLUID: 'ACTIVE',
    STRING_STATIC: 'IDLE',
    STATIC_MIND1: 'IDLE',
    DEEP_FLUID: 'IDLE',
    DEEP_MIND2: 'IDLE',
    DEFENSE: 'IDLE',
    SIGN_OUTPUT: 'IDLE',
    LOOP_CYCLE: 'INTACT',
  });
  const [healedMode, setHealedMode] = useState(initialPrefs.current.healedMode ?? false);
  const [axiomFilter, setAxiomFilter] = useState<'ALL' | 'CORE' | 'SYNAPSE'>('ALL');
  const [activePersona, setActivePersona] = useState(initialPrefs.current.activePersona ?? 'index.html');
  const [timestamp, setTimestamp] = useState(nowTimeStr());
  const [copiedQuote, setCopiedQuote] = useState<string | null>(null);
  const [pipelineRunning, setPipelineRunning] = useState(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    saveWorkbenchPrefs({ inputA, inputB, healedMode, activePersona });
  }, [inputA, inputB, healedMode, activePersona]);

  useEffect(() => {
    if (presetEpoch === 0) return;
    const wb = loadWorkbenchPrefs();
    if (wb.inputA !== undefined) setInputA(wb.inputA);
    if (wb.inputB !== undefined) setInputB(wb.inputB);
    if (wb.healedMode !== undefined) setHealedMode(wb.healedMode);
    if (wb.activePersona !== undefined) setActivePersona(wb.activePersona);
  }, [presetEpoch]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const inputBLen = inputB.trim().length;
  const rule001Pass = inputBLen >= 50;
  const currentStageObj = PIPELINE_STAGES.find((s) => s.id === activeStage) ?? PIPELINE_STAGES[0];
  const filteredAxioms = AXIOM_MATRIX_ROWS.filter((r) => axiomFilter === 'ALL' || r.group === axiomFilter);
  const reg = computeRegister0x200f(0x0700);

  const selectStage = (id: PipelineStageId, label?: string) => {
    setActiveStage(id);
    setTimestamp(nowTimeStr());
    setStageBadges((prev) => ({ ...prev, [id]: label ?? 'ACTIVE' }));
  };

  const runFullPipeline = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    if (!rule001Pass) {
      selectStage('LOOP_CYCLE', 'RULE_001');
      onToast('RULE_001: INPUT_B requires at least 50 characters — rerouted to LOOP_CYCLE');
      return;
    }
    setPipelineRunning(true);
    const order: PipelineStageId[] = [
      'FLUID',
      'STRING_STATIC',
      'STATIC_MIND1',
      'DEEP_FLUID',
      'DEEP_MIND2',
      'DEFENSE',
      'SIGN_OUTPUT',
    ];
    onProcessingChange?.({
      mode: 'processing',
      title: 'Lex Forensica Pipeline',
      subtitle: 'Move to bend · Click / tap to pulse',
      statusText: `Stage 1/${order.length} · FLUID`,
      progress: 1 / order.length,
    });
    order.forEach((st, idx) => {
      const tid = window.setTimeout(() => {
        selectStage(st, idx === order.length - 1 ? 'SIGNED' : 'VERIFIED');
        onProcessingChange?.({
          mode: 'processing',
          title: 'Lex Forensica Pipeline',
          subtitle: 'Move to bend · Click / tap to pulse',
          statusText: `Stage ${idx + 1}/${order.length} · ${st}`,
          progress: (idx + 1) / order.length,
        });
        if (idx === order.length - 1) {
          const closeTid = window.setTimeout(() => {
            setPipelineRunning(false);
            onProcessingChange?.(null);
            onToast('Pipeline complete: AnalyticalNode.sign() sealed');
          }, 260);
          timersRef.current.push(closeTid);
        }
      }, idx * 240);
      timersRef.current.push(tid);
    });
  };

  const handleCopyQuote = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuote(text);
      onToast('Prompt directive copied to clipboard');
      window.setTimeout(() => setCopiedQuote(null), 1600);
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  const toggleHeal = (nextVal?: boolean) => {
    const val = typeof nextVal === 'boolean' ? nextVal : !healedMode;
    setHealedMode(val);
    onToast(val ? 'A7–A13 synapses connected & placeholders synced (100%)' : 'Reverted to baseline audit state (40% / 46%)');
  };

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Executive State Summary */}
      <HudCard accent={healedMode ? 'green' : 'amber'}>
        <SectionHeader
          title="Lex Forensica Control Room v8.0"
          subtitle="Celoprůmyslová Vizualizace · AI-Forensica · Inlined Release Bundle v1.0.1-6924ff1"
          rightText={healedMode ? 'SYNC 100%' : 'SYNC 40% / 46%'}
          rightColor={healedMode ? '#00FF9D' : '#FFAA00'}
        />
        <div className="grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
          <div className="border-t border-[#1E293B] pt-2">
            <div className="text-[10px] text-[#94A3B8]">Current State</div>
            <div className="mt-0.5 font-mono-tech font-semibold text-[#E2E8F0]">
              {healedMode ? '13/13 Synapses' : '6/13 Synapses'}
            </div>
            <div className="text-[10px] text-[#64748B]">Hash c8d9e0f1</div>
          </div>
          <div className="border-t border-[#1E293B] pt-2">
            <div className="text-[10px] text-[#94A3B8]">Framework</div>
            <div className="mt-0.5 font-mono-tech font-semibold text-[#00F3FF]">ECHR / CRPD</div>
            <div className="text-[10px] text-[#64748B]">GDPR · MiCA · PSD2</div>
          </div>
          <div className="border-t border-[#1E293B] pt-2">
            <div className="text-[10px] text-[#94A3B8]">Register Guard</div>
            <div className="mt-0.5 font-mono-tech font-semibold text-[#00FF9D]">{reg.enforcedHex}</div>
            <div className="text-[10px] text-[#64748B]">b15 parity = {reg.b15Parity}</div>
          </div>
          <div className="border-t border-[#1E293B] pt-2">
            <div className="text-[10px] text-[#94A3B8]">Blockers Open</div>
            <div className="mt-0.5 font-mono-tech font-semibold" style={{ color: healedMode ? '#00FF9D' : '#FF0055' }}>
              {healedMode ? '0 / 6' : '6 / 6'}
            </div>
            <div className="text-[10px] text-[#64748B]">SSOT refactor</div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => toggleHeal()}
            className="flex items-center gap-1.5 rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 px-3 py-1.5 text-[11px] font-semibold text-[#00FF9D] transition hover:bg-[#00FF9D]/20"
          >
            <Wrench className="h-3.5 w-3.5" />
            {healedMode ? 'Revert to Baseline Audit' : 'Connect A7–A13 & Sync 100%'}
          </button>
          <span className="text-[10px] text-[#94A3B8]">
            {healedMode
              ? 'All 13 axiom constraints active in LOOP_CYCLE; placeholder bindings unified.'
              : 'MIND1 & DEEP_1 active; A7–A13 awaiting LOOP_CYCLE binding.'}
          </span>
        </div>
      </HudCard>

      {/* Dual Input A + B + Merge Pipeline Trigger */}
      <HudCard accent="cyan">
        <SectionHeader
          title="Dual Input Ingestion (INPUT_A + INPUT_B)"
          subtitle="RULE_001 enforces axiomatic parity: Hlas Subjektu requires at least 50 characters"
          rightText={`${inputBLen} chars ${rule001Pass ? 'PASS' : 'MIN 50'}`}
          rightColor={rule001Pass ? '#00FF9D' : '#FF0055'}
        />
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono-tech font-semibold text-[#00F3FF]">INPUT_A · Institutional Record</span>
              <button
                type="button"
                onClick={() => {
                  selectStage('FLUID', 'INPUT_A');
                  onToast('INPUT_A ingested into FLUID stage');
                }}
                className="text-[10px] font-medium text-[#00F3FF] underline-offset-2 hover:underline"
              >
                Ingest to FLUID
              </button>
            </div>
            <textarea
              value={inputA}
              onChange={(e) => setInputA(e.target.value)}
              rows={3}
              aria-label="INPUT_A Institutional Record"
              className="w-full rounded-lg border border-[#1E293B] bg-[#05070B] p-2 font-mono-tech text-[11px] leading-relaxed text-[#E2E8F0] focus:border-[#00F3FF]/60 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono-tech font-semibold text-[#00FF9D]">INPUT_B · Hlas Subjektu</span>
              <button
                type="button"
                onClick={() => {
                  selectStage('FLUID', rule001Pass ? 'INPUT_B' : 'RULE_001');
                  onToast(rule001Pass ? `INPUT_B verified (${inputBLen} chars)` : 'INPUT_B below 50 chars');
                }}
                className="text-[10px] font-medium text-[#00FF9D] underline-offset-2 hover:underline"
              >
                Ingest to FLUID
              </button>
            </div>
            <textarea
              value={inputB}
              onChange={(e) => setInputB(e.target.value)}
              rows={3}
              aria-label="INPUT_B Hlas Subjektu"
              className={`w-full rounded-lg border bg-[#05070B] p-2 font-mono-tech text-[11px] leading-relaxed text-[#E2E8F0] focus:outline-none ${
                rule001Pass ? 'border-[#1E293B] focus:border-[#00FF9D]/60' : 'border-[#FF0055]/70'
              }`}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={runFullPipeline}
          disabled={pipelineRunning}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/12 px-4 py-2 text-xs font-semibold text-[#00F3FF] transition hover:bg-[#00F3FF]/20 disabled:opacity-60"
        >
          {pipelineRunning ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
          {pipelineRunning ? 'Running 8-Stage Pipeline...' : 'Merge & Run Full 8-Stage Pipeline'}
        </button>
      </HudCard>

      {/* 8-Stage Pipeline Map */}
      <HudCard>
        <SectionHeader
          title="Pipeline Topology (8 Stages)"
          subtitle="Select any stage to inspect its symbolic decoding stream · Ω > Δ > ◈"
          rightText={activeStage}
          rightColor="#00F3FF"
        />
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {PIPELINE_STAGES.map((st) => {
            const isActive = st.id === activeStage;
            const badge = stageBadges[st.id];
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => selectStage(st.id)}
                className={`rounded-lg border p-2 text-left transition ${
                  isActive
                    ? st.isLoop
                      ? 'border-[#FFAA00]/80 bg-[#FFAA00]/10'
                      : 'border-[#00F3FF]/75 bg-[#00F3FF]/10'
                    : st.isLoop
                      ? 'border-[#FFAA00]/35 bg-[#05070B]/70 hover:border-[#FFAA00]/65'
                      : 'border-[#1E293B] bg-[#05070B]/70 hover:border-[#334155]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 font-mono-tech text-[9px]">
                  <span className="truncate text-[#94A3B8]">{st.orderLabel}</span>
                  <span
                    className="font-bold"
                    style={{
                      color:
                        badge === 'SIGNED' || badge === 'VERIFIED'
                          ? '#00FF9D'
                          : st.isLoop
                            ? '#FFAA00'
                            : isActive
                              ? '#00F3FF'
                              : '#64748B',
                    }}
                  >
                    {badge}
                  </span>
                </div>
                <div className="mt-1 truncate font-display text-[11px] font-bold text-[#E2E8F0]">
                  {st.title}
                </div>
                <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[#94A3B8]">
                  {st.subtitle}
                </div>
              </button>
            );
          })}
        </div>

        {/* Symbolic Stream Readout */}
        <div className="mt-2.5">
          <div className="mb-1 flex items-center justify-between text-[10px] text-[#94A3B8]">
            <span className="font-semibold text-[#00F3FF]">Symbolic Stream — {currentStageObj.title}</span>
            <span className="font-mono-tech tabular-nums">{timestamp}</span>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5 font-mono-tech text-[10px] leading-relaxed text-[#CBD5E1]">
            {currentStageObj.streamLines.join('\n')}
          </pre>
        </div>

        {/* Provider Registry Reference Table */}
        <div className="mt-2.5 overflow-x-auto">
          <table className="w-full border-collapse text-left font-mono-tech text-[10px]">
            <thead>
              <tr className="border-b border-[#1E293B] text-[#64748B]">
                <th className="py-1.5 pr-2 font-medium">Slot</th>
                <th className="py-1.5 pr-2 font-medium">Reference Provider</th>
                <th className="py-1.5 font-medium">Parameters</th>
              </tr>
            </thead>
            <tbody>
              {PROVIDER_REGISTRY_ROWS.map((r) => (
                <tr key={r.slot} className="border-b border-[#1E293B]/60 last:border-0">
                  <td className="py-1.5 pr-2 font-bold" style={{ color: r.color }}>
                    {r.slot}
                  </td>
                  <td className="py-1.5 pr-2 text-[#E2E8F0]">{r.provider}</td>
                  <td className="py-1.5 text-[#94A3B8]">{r.params}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </HudCard>

      {/* Axiom Matrix A1-A13 + Filter */}
      <HudCard>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Axiom Matrix (A1–A13 · Tripartite · RULE_001)
            </h3>
            <p className="text-[10px] text-[#94A3B8]">Immutable constraints governing pipeline reasoning</p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#05070B] p-0.5">
            {(['ALL', 'CORE', 'SYNAPSE'] as const).map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setAxiomFilter(grp)}
                className={`whitespace-nowrap rounded-md px-2 py-1 font-mono-tech text-[10px] font-semibold transition ${
                  axiomFilter === grp
                    ? 'bg-[#1E293B] text-[#00F3FF]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {grp === 'ALL' ? 'All' : grp === 'CORE' ? 'A1–A6' : 'A7–A13'}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-72 overflow-auto">
          <table className="w-full min-w-[420px] border-collapse text-left font-mono-tech text-[10px]">
            <thead>
              <tr className="border-b border-[#1E293B] text-[#64748B]">
                <th className="py-1.5 pr-2 font-medium">Constraint</th>
                <th className="py-1.5 pr-2 font-medium">Sev</th>
                <th className="py-1.5 pr-2 font-medium">Anchor</th>
                <th className="py-1.5 font-medium">PARAFRAME</th>
              </tr>
            </thead>
            <tbody>
              {filteredAxioms.map((row) => {
                const sevColor =
                  row.severity === 'CRIT' ? '#FF0055' : row.severity === 'HIGH' ? '#FFAA00' : '#00F3FF';
                return (
                  <tr key={row.id} className="border-b border-[#1E293B]/60 hover:bg-[#1E293B]/25">
                    <td className="py-1.5 pr-2">
                      <div
                        className="font-semibold"
                        style={{ color: row.group === 'SYNAPSE' ? '#00FF9D' : '#E2E8F0' }}
                      >
                        {row.label}
                      </div>
                      <div className="text-[9px] text-[#64748B]">{row.mapping}</div>
                    </td>
                    <td className="py-1.5 pr-2 font-bold" style={{ color: sevColor }}>
                      {row.severity}
                    </td>
                    <td className="py-1.5 pr-2 text-[#CBD5E1]">{row.legalAnchor}</td>
                    <td className="py-1.5 whitespace-nowrap text-[#94A3B8]">{row.paraframe}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </HudCard>

      {/* Schema Placeholder Audit & Blocker Tracker */}
      <HudCard accent={healedMode ? 'green' : 'slate'}>
        <SectionHeader
          title="Schema Placeholder Audit & Blocker Tracker"
          subtitle="prompts.ts ↔ gemini.ts runtime binding verification"
          rightText={healedMode ? '10/10 SYNCED' : '4/10 MATCH'}
          rightColor={healedMode ? '#00FF9D' : '#FFAA00'}
        />

        <div className="grid grid-cols-3 gap-2 pb-2.5 text-center font-mono-tech text-[10px] tabular-nums">
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="text-[9px] text-[#94A3B8]">Placeholders</div>
            <div className="mt-0.5 font-bold" style={{ color: healedMode ? '#00FF9D' : '#FFAA00' }}>
              {healedMode ? '10/10 (100%)' : '4/10 (40%)'}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="text-[9px] text-[#94A3B8]">LOOP_CYCLE</div>
            <div className="mt-0.5 font-bold" style={{ color: healedMode ? '#00FF9D' : '#FFAA00' }}>
              {healedMode ? '13/13 (100%)' : '6/13 (46%)'}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
            <div className="text-[9px] text-[#94A3B8]">Guards</div>
            <div className="mt-0.5 font-bold text-[#00FF9D]">
              {healedMode ? '4/4 Active' : '0 → 4 Ready'}
            </div>
          </div>
        </div>

        <div className="max-h-48 overflow-auto">
          <table className="w-full border-collapse text-left font-mono-tech text-[10px]">
            <thead>
              <tr className="border-b border-[#1E293B] text-[#64748B]">
                <th className="py-1 pr-2 font-medium">Placeholder</th>
                <th className="py-1 pr-2 font-medium">Runtime Binding</th>
                <th className="py-1 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {PLACEHOLDER_AUDIT_ROWS.map((row) => {
                const isOk = healedMode || row.statusOpen === 'MATCH';
                return (
                  <tr key={row.key} className="border-b border-[#1E293B]/50">
                    <td className="py-1 pr-2 text-[#E2E8F0]">{`{{${row.key}}}`}</td>
                    <td className="py-1 pr-2 text-[#94A3B8]">
                      {healedMode ? `→ {{${row.key}}} (SSOT)` : row.runtimeOpen}
                    </td>
                    <td
                      className="py-1 whitespace-nowrap font-semibold"
                      style={{ color: isOk ? '#00FF9D' : row.statusOpen === 'KEY MISMATCH' ? '#FF0055' : '#FFAA00' }}
                    >
                      {healedMode ? (row.statusOpen === 'MATCH' ? 'MATCH' : 'SYNCED') : row.statusOpen}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-3 border-t border-[#1E293B] pt-2.5">
          <div className="mb-1.5 text-[10px] font-semibold text-[#CBD5E1]">Blocker Tracker</div>
          <div className="space-y-1">
            {BLOCKER_TRACKER_ROWS.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between gap-2 border-b border-[#1E293B]/40 py-1 text-[10px] last:border-0"
              >
                <div className="min-w-0 truncate text-[#CBD5E1]">
                  <span
                    className="mr-1.5 font-mono-tech font-bold"
                    style={{
                      color: healedMode ? '#00FF9D' : b.severity === 'CRIT' ? '#FF0055' : '#FFAA00',
                    }}
                  >
                    {b.severity}
                  </span>
                  {b.label}
                </div>
                <span
                  className="shrink-0 whitespace-nowrap font-mono-tech text-[9px] font-semibold"
                  style={{ color: healedMode ? '#00FF9D' : '#94A3B8' }}
                >
                  {healedMode ? b.healedStatus : b.openStatus}
                </span>
              </div>
            ))}
          </div>
        </div>
      </HudCard>

      {/* Prompt Architecture Directives (Click to Copy) */}
      <HudCard>
        <SectionHeader
          title="Prompt Architecture Directives"
          subtitle="Click any directive to copy it to your clipboard"
        />
        <div className="space-y-2.5">
          {PROMPT_DIRECTIVE_GROUPS.map((group) => (
            <div key={group.id}>
              <div className="mb-1 font-mono-tech text-[10px] font-bold" style={{ color: group.color }}>
                {group.title}
              </div>
              <div className="space-y-1">
                {group.quotes.map((q) => {
                  const isCopied = copiedQuote === q.text;
                  return (
                    <button
                      key={q.text}
                      type="button"
                      onClick={() => handleCopyQuote(q.text)}
                      className="flex w-full items-start justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/70 px-2.5 py-1.5 text-left transition hover:border-[#334155]"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#E2E8F0]">"{q.text}"</div>
                        <div className="font-mono-tech text-[9px] text-[#64748B]">{q.src}</div>
                      </div>
                      {isCopied ? (
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00FF9D]" />
                      ) : (
                        <Copy className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </HudCard>

      {/* Visual Network 4 Persona Entry Points & Codebase Topology */}
      <HudCard>
        <SectionHeader
          title="Visual Network Persona States"
          subtitle="Switch active persona context across the 4 reference surfaces"
          rightText={activePersona}
          rightColor="#00F3FF"
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {PERSONA_ENTRIES.map((p) => {
            const active = activePersona === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActivePersona(p.id);
                  onToast(`Connected persona context: ${p.title}`);
                }}
                className={`rounded-lg border p-2.5 text-left transition ${
                  active ? 'bg-[#05070B]' : 'border-[#1E293B] bg-[#05070B]/60 hover:border-[#334155]'
                }`}
                style={active ? { borderColor: p.color } : undefined}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tech text-[10px] font-bold" style={{ color: p.color }}>
                    {p.tag}
                  </span>
                  {active && <ShieldCheck className="h-3.5 w-3.5" style={{ color: p.color }} />}
                </div>
                <div className="mt-0.5 text-[11px] font-semibold text-[#E2E8F0]">{p.title}</div>
                <div className="mt-0.5 text-[10px] text-[#94A3B8]">{p.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 border-t border-[#1E293B] pt-2.5">
          <div className="mb-1.5 text-[10px] font-semibold text-[#CBD5E1]">Reference Codebase Modules</div>
          <div className="max-h-40 space-y-1 overflow-auto font-mono-tech text-[10px]">
            {CODEBASE_TOPOLOGY_ROWS.map((row) => (
              <div
                key={row.file}
                className="flex items-start justify-between gap-2 border-b border-[#1E293B]/40 py-1 last:border-0"
              >
                <div className="min-w-0">
                  <span className="text-[#00F3FF]">{row.file}</span>
                  <span className="ml-1.5 text-[#64748B]">{row.role}</span>
                </div>
                <span className="shrink-0 tabular-nums text-[#94A3B8]">{row.loc}</span>
              </div>
            ))}
          </div>
        </div>
      </HudCard>
    </div>
  );
};
