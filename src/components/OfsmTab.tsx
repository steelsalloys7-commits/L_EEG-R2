import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, Play, RotateCcw, ShieldAlert, Cpu } from 'lucide-react';
import {
  FullVerificationReport,
  OFSM_CMDS,
  OFSM_PERMUTATIONS,
  OfsmCmd,
  OfsmPermutation,
  OfsmPolicy,
  OfsmRestoreMode,
  OfsmTraceStep,
  computeAll24Scenarios,
  formatStateCode,
  runFullOfsmVerification,
  simulateCustomTrace,
  simulateTrace,
} from '../services/ofsmEngine';
import { loadWorkbenchPrefs, saveWorkbenchPrefs } from '../services/storageService';
import { HudCard, SectionHeader } from './HudPrimitives';
import { ProcessingOverlayStatus } from './LatticeProcessingOverlay';

interface OfsmTabProps {
  onToast: (msg: string) => void;
  presetEpoch?: number;
  onProcessingChange?: (status: ProcessingOverlayStatus | null) => void;
}

const PHASE_COLOR: Record<string, { bg: string; text: string; border: string }> = {
  A: { bg: 'rgba(148,163,184,0.14)', text: '#CBD5E1', border: '#334155' },
  P: { bg: 'rgba(255,170,0,0.18)', text: '#FFAA00', border: 'rgba(255,170,0,0.55)' },
  E: { bg: 'rgba(0,255,157,0.18)', text: '#00FF9D', border: 'rgba(0,255,157,0.55)' },
  D: { bg: 'rgba(255,0,85,0.2)', text: '#FF0055', border: 'rgba(255,0,85,0.6)' },
};

export const OfsmTab: React.FC<OfsmTabProps> = ({
  onToast,
  presetEpoch = 0,
  onProcessingChange,
}) => {
  const initialPrefs = useRef(loadWorkbenchPrefs());
  const [perm, setPerm] = useState<OfsmPermutation>(
    (OFSM_PERMUTATIONS.includes(initialPrefs.current.ofsmPerm as OfsmPermutation)
      ? initialPrefs.current.ofsmPerm
      : 'ABC') as OfsmPermutation
  );
  const [policy, setPolicy] = useState<OfsmPolicy>(initialPrefs.current.ofsmPolicy ?? 'barrier');
  const [restoreMode, setRestoreMode] = useState<OfsmRestoreMode>(initialPrefs.current.ofsmRestore ?? 'correct');
  const [customInputs, setCustomInputs] = useState<
    { cmdA: OfsmCmd; cmdB: OfsmCmd; cmdC: OfsmCmd; u: number; isReset?: boolean }[] | null
  >(null);
  const [nextCmds, setNextCmds] = useState<[OfsmCmd, OfsmCmd, OfsmCmd]>(['K', 'G', 'G']);
  const [nextU, setNextU] = useState<number>(0);
  const [selectedTick, setSelectedTick] = useState<number>(4);
  const [bfsReport, setBfsReport] = useState<FullVerificationReport | null>(null);
  const [bfsRunning, setBfsRunning] = useState(false);

  useEffect(() => {
    if (presetEpoch === 0) return;
    const wb = loadWorkbenchPrefs();
    if (wb.ofsmPerm && OFSM_PERMUTATIONS.includes(wb.ofsmPerm as OfsmPermutation)) {
      setPerm(wb.ofsmPerm as OfsmPermutation);
    }
    if (wb.ofsmPolicy) setPolicy(wb.ofsmPolicy);
    if (wb.ofsmRestore) setRestoreMode(wb.ofsmRestore);
    setCustomInputs(null);
    setSelectedTick(4);
  }, [presetEpoch]);

  const scenarios24 = useMemo(() => computeAll24Scenarios(), []);

  const trace: OfsmTraceStep[] = useMemo(() => {
    if (customInputs) return simulateCustomTrace(customInputs, policy, restoreMode);
    return simulateTrace(perm, policy, restoreMode);
  }, [customInputs, perm, policy, restoreMode]);

  const activeStep = trace[Math.min(selectedTick, trace.length - 1)] ?? trace[0];

  const selectScenario = (p: OfsmPermutation, pol: OfsmPolicy, res: OfsmRestoreMode) => {
    setPerm(p);
    setPolicy(pol);
    setRestoreMode(res);
    setCustomInputs(null);
    setSelectedTick(4);
    saveWorkbenchPrefs({ ofsmPerm: p, ofsmPolicy: pol, ofsmRestore: res });
  };

  const handleStepCustom = () => {
    const baseInputs =
      customInputs ??
      trace
        .slice(1)
        .map((st) => ({
          cmdA: (st.cmdLabel[0] as OfsmCmd) || 'W',
          cmdB: (st.cmdLabel[1] as OfsmCmd) || 'W',
          cmdC: (st.cmdLabel[2] as OfsmCmd) || 'W',
          u: st.u ?? 0,
        }));
    const next = [...baseInputs, { cmdA: nextCmds[0], cmdB: nextCmds[1], cmdC: nextCmds[2], u: nextU }];
    setCustomInputs(next);
    setSelectedTick(next.length);
  };

  const handlePushReset = () => {
    const baseInputs = customInputs ?? [];
    const next = [...baseInputs, { cmdA: 'W' as OfsmCmd, cmdB: 'W' as OfsmCmd, cmdC: 'W' as OfsmCmd, u: 0, isReset: true }];
    setCustomInputs(next);
    setSelectedTick(next.length);
    onToast('Inserted synchronous RST → AAA:010');
  };

  const handleRunBfs = () => {
    setBfsRunning(true);
    onProcessingChange?.({
      mode: 'processing',
      title: 'Three-OFSM BFS Verifier',
      subtitle: 'Move to bend · Click / tap to pulse',
      statusText: 'Traversing 564,504 labeled edges...',
    });
    window.setTimeout(() => {
      const report = runFullOfsmVerification();
      setBfsReport(report);
      onProcessingChange?.({
        mode: 'processing',
        title: 'Three-OFSM BFS Verifier',
        subtitle: 'Move to bend · Click / tap to pulse',
        statusText: `Verified ${report.totalStatePairs.toLocaleString()} state pairs`,
        progress: 1,
      });
      window.setTimeout(() => {
        setBfsRunning(false);
        onProcessingChange?.(null);
        onToast(`BFS complete: ${report.totalStatePairs.toLocaleString()} state pairs verified in ${report.durationMs}ms`);
      }, 320);
    }, 180);
  };

  const handleExportTrace = (format: 'json' | 'csv') => {
    let content = '';
    let mime = 'application/json';
    if (format === 'json') {
      content = JSON.stringify({ perm, policy, restoreMode, customMode: Boolean(customInputs), trace, bfsReport }, null, 2);
    } else {
      mime = 'text/csv';
      const header = 'tick,label,cmd,u,state,cA,cB,cC,a,b,c,y,refY,mismatchNow,mismatchEver';
      const lines = trace.map(
        (s) =>
          `${s.tick},${s.label},${s.cmdLabel},${s.u ?? ''},${formatStateCode(s.state)},${s.state.cA},${s.state.cB},${s.state.cC},${s.state.a},${s.state.b},${s.state.c},${s.y},${s.refY ?? ''},${s.mismatchNow},${s.mismatchEver}`
      );
      content = [header, ...lines].join('\n');
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tri-ofsm-${perm}-${policy}-${restoreMode}.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast(`Exported OFSM trace (${format.toUpperCase()})`);
  };

  const lastStep = trace[trace.length - 1];
  const scenarioPassed = !lastStep.mismatchEver;

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Header & Configuration */}
      <HudCard accent={scenarioPassed ? 'green' : 'pink'}>
        <SectionHeader
          title="Three-OFSM Formal Model (Tři OFSM)"
          subtitle="Společná bariéra · S=(cA,cB,cC,a,b,c) · 2,048 formal states · y = a + 4b + 16c"
          rightText={scenarioPassed ? 'MATCH ✓' : 'MISMATCH ≠'}
          rightColor={scenarioPassed ? '#00FF9D' : '#FF0055'}
        />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono-tech text-[10px] text-[#94A3B8]">Order:</span>
            {OFSM_PERMUTATIONS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => selectScenario(p, policy, restoreMode)}
                className={`rounded-md border px-2 py-1 font-mono-tech text-[10px] font-bold transition ${
                  perm === p && !customInputs
                    ? 'border-[#00F3FF]/75 bg-[#00F3FF]/15 text-[#00F3FF]'
                    : 'border-[#1E293B] bg-[#05070B]/70 text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-[#05070B] p-0.5">
              {(['barrier', 'local'] as OfsmPolicy[]).map((pol) => (
                <button
                  key={pol}
                  type="button"
                  onClick={() => selectScenario(perm, pol, restoreMode)}
                  className={`rounded-md px-2.5 py-1 font-mono-tech text-[10px] font-semibold transition ${
                    policy === pol ? 'bg-[#1E293B] text-[#00F3FF]' : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {pol === 'barrier' ? 'barrier (PPP+GGG)' : 'local (per-FSM)'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-[#05070B] p-0.5">
              {(['correct', 'wrong'] as OfsmRestoreMode[]).map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => selectScenario(perm, policy, res)}
                  className={`rounded-md px-2.5 py-1 font-mono-tech text-[10px] font-semibold transition ${
                    restoreMode === res
                      ? res === 'correct'
                        ? 'bg-[#00FF9D]/20 text-[#00FF9D]'
                        : 'bg-[#FF0055]/20 text-[#FF0055]'
                      : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {res === 'correct' ? 'correct I=(0,1,0)' : 'wrong J=(1,0,1)'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Active Tick Detail Readout */}
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#1E293B] pt-2.5 font-mono-tech text-[10px] tabular-nums sm:grid-cols-4">
          <div>
            <div className="text-[9px] text-[#94A3B8]">Tick / Cmd</div>
            <div className="font-bold text-[#E2E8F0]">
              {activeStep.label} · {activeStep.cmdLabel} {activeStep.u !== null ? `(u=${activeStep.u})` : ''}
            </div>
          </div>
          <div>
            <div className="text-[9px] text-[#94A3B8]">State</div>
            <div className="font-bold text-[#00F3FF]">{formatStateCode(activeStep.state)}</div>
          </div>
          <div>
            <div className="text-[9px] text-[#94A3B8]">y vs y_ref</div>
            <div className="font-bold" style={{ color: activeStep.mismatchNow ? '#FF0055' : activeStep.isEEE ? '#00FF9D' : '#CBD5E1' }}>
              {activeStep.y} {activeStep.refY !== null ? `/ ref ${activeStep.refY}` : '(pre-EEE)'}
            </div>
          </div>
          <div>
            <div className="text-[9px] text-[#94A3B8]">Mismatch Latch</div>
            <div className="font-bold" style={{ color: activeStep.mismatchEver ? '#FF0055' : '#00FF9D' }}>
              {activeStep.mismatchEver ? 'LATCHED ≠' : 'CLEAN ✓'}
            </div>
          </div>
        </div>
      </HudCard>

      {/* Timing Phase Diagram (A/P/E/D per controller across trace ticks) */}
      <HudCard>
        <SectionHeader
          title="Timing Phase Diagram"
          subtitle="Click any tick column to inspect phases (A wait · P restore · E active · D deny)"
          rightText={customInputs ? 'CUSTOM TRACE' : `${perm} · ${policy} · ${restoreMode}`}
          rightColor="#00F3FF"
        />
        <div className="overflow-x-auto pb-1">
          <div className="min-w-[440px]">
            {/* Header row */}
            <div className="grid gap-1 font-mono-tech text-[9px] text-[#64748B]" style={{ gridTemplateColumns: `36px repeat(${trace.length}, minmax(30px, 1fr))` }}>
              <div />
              {trace.map((st) => (
                <button
                  key={st.tick}
                  type="button"
                  onClick={() => setSelectedTick(st.tick)}
                  className={`rounded py-0.5 text-center transition ${
                    selectedTick === st.tick ? 'bg-[#00F3FF]/20 font-bold text-[#00F3FF]' : 'hover:bg-[#1E293B]'
                  }`}
                >
                  <div>{st.label}</div>
                  <div className="text-[8px]">{st.cmdLabel}</div>
                </button>
              ))}
            </div>

            {(['A', 'B', 'C'] as const).map((ctrl) => (
              <div
                key={ctrl}
                className="mt-1 grid items-center gap-1 font-mono-tech text-[10px]"
                style={{ gridTemplateColumns: `36px repeat(${trace.length}, minmax(30px, 1fr))` }}
              >
                <div className="font-bold text-[#94A3B8]">FSM {ctrl}</div>
                {trace.map((st) => {
                  const ph = ctrl === 'A' ? st.state.cA : ctrl === 'B' ? st.state.cB : st.state.cC;
                  const c = PHASE_COLOR[ph];
                  return (
                    <button
                      key={st.tick}
                      type="button"
                      onClick={() => setSelectedTick(st.tick)}
                      className="rounded border py-1 text-center font-bold transition"
                      style={{
                        backgroundColor: c.bg,
                        color: c.text,
                        borderColor: selectedTick === st.tick ? '#00F3FF' : c.border,
                      }}
                    >
                      {ph}
                    </button>
                  );
                })}
              </div>
            ))}

            {/* Output y vs y_ref row */}
            <div
              className="mt-1.5 grid items-center gap-1 border-t border-[#1E293B] pt-1 font-mono-tech text-[9px] tabular-nums"
              style={{ gridTemplateColumns: `36px repeat(${trace.length}, minmax(30px, 1fr))` }}
            >
              <div className="text-[#94A3B8]">y/ref</div>
              {trace.map((st) => (
                <div
                  key={st.tick}
                  className="text-center"
                  style={{
                    color: st.mismatchNow ? '#FF0055' : st.isEEE ? '#00FF9D' : '#64748B',
                  }}
                >
                  <div className="font-bold">{st.y}</div>
                  <div className="text-[8px]">{st.refY !== null ? st.refY : '·'}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-2 text-[10px] text-[#94A3B8]">
          Reference outputs for <span className="font-mono-tech text-[#E2E8F0]">t4–t10</span>:{' '}
          <span className="font-mono-tech text-[#00FF9D]">4, 26, 2, 7, 22, 29, 25</span>
        </div>
      </HudCard>

      {/* Interactive Custom Step Controls */}
      <HudCard>
        <SectionHeader
          title="Interactive Custom Stepper"
          subtitle="Send arbitrary (cmdA, cmdB, cmdC, u) or RST edges to the active policy"
        />
        <div className="flex flex-wrap items-center gap-2">
          {([0, 1, 2] as const).map((idx) => (
            <div key={idx} className="flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#05070B] px-2 py-1">
              <span className="font-mono-tech text-[10px] text-[#94A3B8]">{['A', 'B', 'C'][idx]}</span>
              <select
                value={nextCmds[idx]}
                onChange={(e) => {
                  const copy: [OfsmCmd, OfsmCmd, OfsmCmd] = [...nextCmds];
                  copy[idx] = e.target.value as OfsmCmd;
                  setNextCmds(copy);
                }}
                aria-label={`Command for controller ${['A', 'B', 'C'][idx]}`}
                className="bg-transparent font-mono-tech text-[11px] font-bold text-[#00F3FF] focus:outline-none"
              >
                {OFSM_CMDS.map((c) => (
                  <option key={c} value={c} className="bg-[#0C1322] text-[#E2E8F0]">
                    {c}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setNextU((u) => (u === 0 ? 1 : 0))}
            className="rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 font-mono-tech text-[11px] font-bold text-[#FFAA00]"
          >
            u={nextU}
          </button>
          <button
            type="button"
            onClick={handleStepCustom}
            className="flex items-center gap-1 rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 px-3 py-1.5 text-[11px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/20"
          >
            <Play className="h-3 w-3" />
            Step Tick
          </button>
          <button
            type="button"
            onClick={handlePushReset}
            className="flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 text-[11px] text-[#CBD5E1] hover:border-[#FFAA00]/60"
          >
            <RotateCcw className="h-3 w-3" />
            RST
          </button>
          {customInputs && (
            <button
              type="button"
              onClick={() => {
                setCustomInputs(null);
                setSelectedTick(4);
              }}
              className="text-[10px] font-medium text-[#00F3FF] underline-offset-2 hover:underline"
            >
              Restore {perm}
            </button>
          )}
        </div>
        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            onClick={() => handleExportTrace('csv')}
            className="flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1 text-[10px] font-medium text-[#CBD5E1] hover:border-[#00F3FF]/50"
          >
            <Download className="h-3 w-3" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExportTrace('json')}
            className="flex items-center gap-1 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1 text-[10px] font-medium text-[#CBD5E1] hover:border-[#00F3FF]/50"
          >
            <Download className="h-3 w-3" />
            Export JSON
          </button>
        </div>
      </HudCard>

      {/* 24-Scenario Matrix (Click any cell to inspect) */}
      <HudCard>
        <SectionHeader
          title="24-Scenario Matrix (t4 Start Output)"
          subtitle="Click any cell to load its trace · Reference at t4 is 4 (✓ = all t4–t10 match)"
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[380px] border-collapse text-center font-mono-tech text-[10px] tabular-nums">
            <thead>
              <tr className="border-b border-[#1E293B] text-[#64748B]">
                <th className="py-1.5 text-left font-medium">Order</th>
                <th className="py-1.5 font-medium">barrier / correct</th>
                <th className="py-1.5 font-medium">barrier / wrong</th>
                <th className="py-1.5 font-medium">local / correct</th>
                <th className="py-1.5 font-medium">local / wrong</th>
              </tr>
            </thead>
            <tbody>
              {OFSM_PERMUTATIONS.map((p) => {
                const rowCells = scenarios24.filter((sc) => sc.perm === p);
                return (
                  <tr key={p} className="border-b border-[#1E293B]/60 last:border-0">
                    <td className="py-1.5 text-left font-bold text-[#E2E8F0]">{p}</td>
                    {rowCells.map((sc) => {
                      const active = !customInputs && perm === sc.perm && policy === sc.policy && restoreMode === sc.restoreMode;
                      return (
                        <td key={`${sc.policy}-${sc.restoreMode}`} className="p-0.5">
                          <button
                            type="button"
                            onClick={() => selectScenario(sc.perm, sc.policy, sc.restoreMode)}
                            className={`w-full rounded border py-1 font-bold transition ${
                              active ? 'border-[#00F3FF] bg-[#00F3FF]/15' : 'border-transparent hover:border-[#334155]'
                            }`}
                            style={{ color: sc.allMatched ? '#00FF9D' : '#FF0055' }}
                          >
                            {sc.t4Y} {sc.allMatched ? '✓' : '≠'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[10px] text-[#94A3B8]">
          Note: <span className="font-mono-tech text-[#E2E8F0]">CAB local / correct</span> reaches <span className="font-mono-tech text-[#00FF9D]">EEE:010</span> by coincidence at t4; only <span className="font-mono-tech text-[#00FF9D]">barrier / correct</span> guarantees agreement across all 6 orders.
        </p>
      </HudCard>

      {/* Real Client-Side Full BFS Reachability & Self-Test Suite */}
      <HudCard accent="cyan">
        <SectionHeader
          title="Full BFS Reachability & Verification Suite"
          subtitle="Computes all 2,048 formal states × 4 configs × 129 edges live in browser"
          rightText={bfsReport ? `${bfsReport.durationMs} ms` : 'READY'}
          rightColor="#00F3FF"
        />
        <button
          type="button"
          onClick={handleRunBfs}
          disabled={bfsRunning}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#00F3FF]/50 bg-[#00F3FF]/12 px-4 py-2 text-xs font-semibold text-[#00F3FF] transition hover:bg-[#00F3FF]/20 disabled:opacity-60"
        >
          <Cpu className="h-3.5 w-3.5" />
          {bfsRunning ? 'Computing Full BFS (564,504 edges)...' : 'Run Full BFS & 1M+ Scalar Spec Checks'}
        </button>

        {bfsReport && (
          <div className="mt-3 space-y-2.5">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] border-collapse text-right font-mono-tech text-[10px] tabular-nums">
                <thead>
                  <tr className="border-b border-[#1E293B] text-[#64748B]">
                    <th className="py-1 text-left font-medium">Config</th>
                    <th className="py-1 font-medium">States</th>
                    <th className="py-1 font-medium">Edges</th>
                    <th className="py-1 font-medium">Depth</th>
                    <th className="py-1 font-medium">EEE=I</th>
                    <th className="py-1 font-medium">EEE≠I</th>
                  </tr>
                </thead>
                <tbody>
                  {bfsReport.bfsConfigs.map((r) => (
                    <tr key={`${r.policy}-${r.restoreMode}`} className="border-b border-[#1E293B]/60">
                      <td className="py-1 text-left font-semibold text-[#E2E8F0]">
                        {r.policy}/{r.restoreMode}
                      </td>
                      <td className="py-1 text-[#00F3FF]">{r.reachableStates.toLocaleString()}</td>
                      <td className="py-1 text-[#CBD5E1]">{r.labeledEdges.toLocaleString()}</td>
                      <td className="py-1 text-[#94A3B8]">{r.maxMinDistance}</td>
                      <td className="py-1 text-[#00FF9D]">{r.firstEeeWithI.toLocaleString()}</td>
                      <td className="py-1" style={{ color: r.firstEeeWithoutI > 0 ? '#FF0055' : '#00FF9D' }}>
                        {r.firstEeeWithoutI.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-1.5 font-mono-tech text-[10px] sm:grid-cols-3">
              <div className="flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5">
                {bfsReport.scalarSpecPassed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00FF9D]" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FF0055]" />
                )}
                <span>{bfsReport.scalarSpecChecks.toLocaleString()} spec checks</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5">
                {bfsReport.sixTickContinuationsPassed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00FF9D]" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FF0055]" />
                )}
                <span>{bfsReport.sixTickContinuationsTested.toLocaleString()} 6-tick words</span>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5">
                {bfsReport.rejectionChecksPassed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#00FF9D]" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#FF0055]" />
                )}
                <span>{bfsReport.rejectionChecksTested} X-reject checks</span>
              </div>
            </div>
            <div className="font-mono-tech text-[9px] text-[#64748B]">
              Total: {bfsReport.totalStatePairs.toLocaleString()} (config, state) pairs ·{' '}
              {bfsReport.totalLabeledEdges.toLocaleString()} labeled edges · Synthetic functional model (single clock domain).
            </div>
          </div>
        )}
      </HudCard>
    </div>
  );
};
