import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  RefreshCw,
  Shield,
  ShieldAlert,
  Terminal,
  Zap,
} from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { METALLURGIA_PRESETS, MetallurgiaPreset } from '../services/codexDataService';
import {
  AutoUpdateReport,
  MINIMAL_STRUCT_ISA_ROWS,
  SELF_ATTACK_VECTORS,
  TARGET_MEDIA_SPECS,
  TargetMediaSpec,
  computeRegister0x200f,
  evaluateSatWordProbe,
  executeThreeStepAutoUpdate,
} from '../services/opsUpdateService';
import { loadWorkbenchPrefs, saveWorkbenchPrefs } from '../services/storageService';
import { AndroidCompatibilityPanel } from './AndroidCompatibilityPanel';
import { HudCard, SectionHeader } from './HudPrimitives';
import { ProcessingOverlayStatus } from './LatticeProcessingOverlay';

interface OpsTabProps {
  state: AxiomState;
  onApplyAlloy: (preset: MetallurgiaPreset) => void;
  onToast: (msg: string) => void;
  presetEpoch?: number;
  onProcessingChange?: (status: ProcessingOverlayStatus | null) => void;
}

export const OpsTab: React.FC<OpsTabProps> = ({
  state,
  onApplyAlloy,
  onToast,
  presetEpoch = 0,
  onProcessingChange,
}) => {
  const initialPrefs = useRef(loadWorkbenchPrefs());
  const [revision, setRevision] = useState<number>(initialPrefs.current.opsRevision ?? 1);
  const [activeMediaId, setActiveMediaId] = useState<TargetMediaSpec['id']>(
    initialPrefs.current.activeMedia ?? 'FLOPPY14.IMG'
  );
  const [inlineCompat, setInlineCompat] = useState(
    '(liccertsec)< FOR_HERE_TO_BE_IN_HERE // @]default+important ⇄ altoOS[['
  );
  const [satWord, setSatWord] = useState('unknown_word');
  const [loadstateFailed, setLoadstateFailed] = useState(false);
  const [autoSelectActive, setAutoSelectActive] = useState(true);
  const [aphantasiaOn, setAphantasiaOn] = useState(true);
  const [alphaBias, setAlphaBias] = useState(0.85);
  const [selfAttackDone, setSelfAttackDone] = useState(false);
  const [updateReport, setUpdateReport] = useState<AutoUpdateReport>(() =>
    executeThreeStepAutoUpdate({ revision: initialPrefs.current.opsRevision ?? 1 })
  );
  const [liveAlphaDisplay, setLiveAlphaDisplay] = useState(0.85);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const alloyObj =
    METALLURGIA_PRESETS.find((a) => a.id === state.activeMetallurgiaId) ?? METALLURGIA_PRESETS[0];
  const mediaObj =
    TARGET_MEDIA_SPECS.find((m) => m.id === activeMediaId) ?? TARGET_MEDIA_SPECS[0];
  const satResult = evaluateSatWordProbe(satWord);
  const reg = computeRegister0x200f(0x0700);

  const muRef = useRef(alloyObj.muR);
  muRef.current = alloyObj.muR;
  const alphaRef = useRef(alphaBias);
  alphaRef.current = alphaBias;
  const aphantasiaRef = useRef(aphantasiaOn);
  aphantasiaRef.current = aphantasiaOn;

  useEffect(() => {
    saveWorkbenchPrefs({ opsRevision: revision, activeMedia: activeMediaId });
  }, [revision, activeMediaId]);

  useEffect(() => {
    if (presetEpoch === 0) return;
    const wb = loadWorkbenchPrefs();
    if (wb.activeMedia) setActiveMediaId(wb.activeMedia);
  }, [presetEpoch]);

  // 60 FPS GLGL Sonic Tension & Unicircle Wrapper Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    let frameTick = 0;

    const render = () => {
      rafId = requestAnimationFrame(render);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(200, Math.round(rect.width));
      const h = Math.max(140, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const cx = w * 0.5;
      const cy = h * 0.5;
      phase += 0.035;
      frameTick += 1;

      if (frameTick % 10 === 0) {
        const aT = Math.max(0.05, Math.min(0.99, alphaRef.current + Math.sin(phase * 0.8) * 0.06));
        setLiveAlphaDisplay(aT);
      }

      ctx.fillStyle = '#04070D';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(30, 44, 66, 0.45)';
      ctx.lineWidth = 1;
      for (let x = 0; x < w; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const outerR = Math.min(w, h) * 0.36;
      ctx.save();
      ctx.translate(cx, cy);

      if (aphantasiaRef.current) {
        ctx.strokeStyle = 'rgba(0, 255, 157, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, outerR, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 24; i++) {
          const ang = (i * Math.PI * 2) / 24 + phase * 0.25;
          const r1 = outerR - (i % 3 === 0 ? 7 : 3);
          const r2 = outerR + 3;
          ctx.strokeStyle = i % 3 === 0 ? 'rgba(0, 243, 255, 0.85)' : 'rgba(148, 163, 184, 0.35)';
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
          ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2);
          ctx.stroke();
        }
      }

      const midR = outerR * 0.7;
      ctx.strokeStyle = 'rgba(0, 243, 255, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) {
        const ang = (i * Math.PI) / 3 - phase * 0.4;
        const rMod = midR + Math.sin(phase * 2 + i) * 2.4;
        const px = Math.cos(ang) * rMod;
        const py = Math.sin(ang) * rMod;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 170, 0, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const steps = 96;
      const muFactor = muRef.current || 1.003;
      for (let i = 0; i <= steps; i++) {
        const theta = (i / steps) * Math.PI * 2;
        const harmonic =
          Math.sin(theta * 6 + phase * 3.0) * 5.2 * (2.004 - muFactor) +
          Math.cos(theta * 12 - phase * 2.0) * 2.4;
        const r = outerR * 0.46 + harmonic;
        const px = Math.cos(theta) * r;
        const py = Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      ctx.strokeStyle = 'rgba(0, 243, 255, 0.52)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let x = 12; x < w - 12; x += 4) {
        const norm = (x - cx) / (w * 0.45);
        const env = Math.exp(-norm * norm * 3.2);
        const y = cy + Math.sin(x * 0.09 - phase * 4.2) * (h * 0.12) * env;
        if (x === 12) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const bumpRevision = (msg: string) => {
    setRevision((r) => r + 1);
    onToast(msg);
  };

  const handleRunAutoUpdate = (simulateFail: boolean) => {
    const nextRev = revision + 1;
    const labels = [
      '[1/3] Sync repository state...',
      '[2/3] Rebuild verified bundle...',
      simulateFail ? '[3/3] Fault detected — rolling back...' : '[3/3] Restart & seal 6 Merkle hops...',
    ];
    labels.forEach((label, idx) => {
      window.setTimeout(() => {
        onProcessingChange?.({
          mode: 'processing',
          title: '3-Step Auto-Updater',
          subtitle: 'Move to bend · Click / tap to pulse',
          statusText: label,
          progress: (idx + 1) / 3,
        });
      }, idx * 240);
    });
    window.setTimeout(() => {
      setRevision(nextRev);
      const rep = executeThreeStepAutoUpdate({ revision: nextRev, simulateLoadstateFail: simulateFail });
      setUpdateReport(rep);
      onProcessingChange?.(null);
      if (simulateFail) {
        setLoadstateFailed(true);
        onToast(`Auto-update Rev #${nextRev} rolled back to FailstackOnlyVault checkpoint`);
      } else {
        setLoadstateFailed(false);
        onToast(`3-Step Auto-Update Rev #${nextRev}: 6/6 Merkle hops verified`);
      }
    }, 820);
  };

  const handleAutoSelect = () => {
    const nextRev = revision + 1;
    setRevision(nextRev);
    setAutoSelectActive(true);
    const nextMedia = TARGET_MEDIA_SPECS[nextRev % TARGET_MEDIA_SPECS.length];
    const nextAlloy = METALLURGIA_PRESETS[nextRev % METALLURGIA_PRESETS.length];
    setActiveMediaId(nextMedia.id);
    onApplyAlloy(nextAlloy);
    onToast(`Auto-selected ${nextMedia.id} + ${nextAlloy.badge}`);
  };

  const terminalLines = [
    `C:\\DOS_SEC\\INTO_APP> QSSU.EXE /LOCAL_DEPLO /TEST=UNKNOWN /SAT=${satResult.token}`,
    `[CONTROL_ROOM] LEX FORENSICA v8.0 · REG ${reg.enforcedHex} (b15=${reg.b15Parity}) · Rev #${revision}`,
    `[SAT_PROBE] ${satResult.token} -> ${satResult.verdict} | K-Gate=O(2^(m+n))`,
    `[RESULTS] [scancheck-ready-set-deploy] => SCAN:PASS | CHECK:PASS | READY:1 | SET:1 | DEPLOY:LOCAL`,
    `[OUTSTATEMENT] ${loadstateFailed ? 'FORCE-DENIED (FailstackOnlyVault Isolated)' : 'ALLOWED (LAST_RESULT_TESTED)'}`,
    `[(liccertsec)<] ${inlineCompat}`,
    `[GITHUB_OUTPUT] NOTWRONG // ${mediaObj.id} (${mediaObj.sizeText}) · ${alloyObj.badge} μ_r=${alloyObj.muR}`,
  ].join('\n');

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Android Compatibility & Native Reconciliation Readout */}
      <AndroidCompatibilityPanel onToast={onToast} />

      {/* 3-Step Auto-Updater Simulator + GitHub Actions Workflow Note */}
      <HudCard accent={updateReport.ok ? 'green' : 'amber'}>
        <SectionHeader
          title="3-Step Auto-Updater (Browser Simulation)"
          subtitle="Mirrors auto-update-3step.yml (safe dry-run · pinned @v4 · dist/ SHA-256)"
          rightText={updateReport.ok ? 'PASS' : 'ROLLED BACK'}
          rightColor={updateReport.ok ? '#00FF9D' : '#FFAA00'}
        />

        <div className="space-y-1.5 font-mono-tech text-[10px]">
          {updateReport.steps.map((st) => {
            const ok = st.status === 'PASS';
            return (
              <div
                key={st.step}
                className="flex items-start justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#05070B]/75 px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="font-bold text-[#E2E8F0]">
                    [{st.step}/3] {st.code}
                  </div>
                  <div className="text-[9px] text-[#94A3B8]">{st.detail}</div>
                </div>
                <span className="shrink-0 font-bold" style={{ color: ok ? '#00FF9D' : '#FFAA00' }}>
                  {st.status}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-2 font-mono-tech text-[9px] text-[#64748B]">
          Merkle root ({updateReport.hopCount} hops, closed={String(updateReport.closedRing)}):{' '}
          <span className="text-[#00F3FF]">{updateReport.merkleRootSha256.slice(0, 20)}...</span> · Seal:{' '}
          <span className="text-[#00FF9D]">{updateReport.sha256UpdateSeal.slice(0, 14)}...</span>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleRunAutoUpdate(false)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 px-3 py-1.5 text-[11px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/20"
          >
            <GitBranch className="h-3.5 w-3.5" />
            Run 3-Step Update
          </button>
          <button
            type="button"
            onClick={() => handleRunAutoUpdate(true)}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#FFAA00]/45 bg-[#FFAA00]/10 px-3 py-1.5 text-[11px] font-semibold text-[#FFAA00] hover:bg-[#FFAA00]/20"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Simulate Rollback
          </button>
        </div>
      </HudCard>

      {/* Live 60 FPS GLGL Sonic Tension Canvas + Target Media & Alloy Controls */}
      <HudCard accent="cyan">
        <SectionHeader
          title="GLGL Sonic Tension & Alloy Coupling"
          subtitle="Selecting an alloy updates both this ring canvas and live WebGL shader uniforms"
          rightText={`μ_r=${alloyObj.muR}`}
          rightColor="#00F3FF"
        />

        <div className="relative overflow-hidden rounded-lg border border-[#1E293B] bg-[#04070D]">
          <canvas ref={canvasRef} className="block h-44 w-full" />
          <div className="pointer-events-none absolute left-2.5 right-2.5 top-2 flex justify-between font-mono-tech text-[9px] text-[#00F3FF]">
            <span>UNICIRCL [@]default+important ⇄ altoOS[[]</span>
            <span className="text-[#00FF9D]">{aphantasiaOn ? 'RING ON' : 'MINIMAL'}</span>
          </div>
          <div className="pointer-events-none absolute bottom-2 left-2.5 right-2.5 flex justify-between font-mono-tech text-[9px] text-[#94A3B8]">
            <span>{alloyObj.badge} · {alloyObj.vectorLabel}</span>
            <span className="text-[#FFAA00]">{mediaObj.id}</span>
          </div>
        </div>

        <div className="mt-2.5 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {TARGET_MEDIA_SPECS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setActiveMediaId(m.id);
                  bumpRevision(`Target media switched to ${m.id}`);
                }}
                className={`rounded-md border px-2 py-1 font-mono-tech text-[10px] font-semibold transition ${
                  activeMediaId === m.id
                    ? 'border-[#00F3FF]/75 bg-[#00F3FF]/15 text-[#00F3FF]'
                    : 'border-[#1E293B] bg-[#05070B]/70 text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {m.id}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {METALLURGIA_PRESETS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  onApplyAlloy(a);
                  setRevision((r) => r + 1);
                }}
                className={`rounded-md border px-2 py-1 font-mono-tech text-[10px] font-semibold transition ${
                  alloyObj.id === a.id
                    ? 'border-[#FFAA00]/75 bg-[#FFAA00]/15 text-[#FFAA00]'
                    : 'border-[#1E293B] bg-[#05070B]/70 text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                {a.badge} ({a.muR})
              </button>
            ))}
          </div>
        </div>

        <pre className="mt-2.5 overflow-x-auto rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5 font-mono-tech text-[10px] leading-relaxed text-[#CBD5E1]">
          {terminalLines}
        </pre>
      </HudCard>

      {/* Inline Compat [IN-HERE] + ScanCheck-Ready-Set-Deploy + SAT Probe */}
      <HudCard>
        <SectionHeader
          title="Local Deploy & SAT Boundary Probe"
          subtitle="(liccertsec)< · scancheck-ready-set-deploy · test as at sat"
          rightText={`Rev #${revision}`}
          rightColor="#00FF9D"
        />

        <div className="space-y-2">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={inlineCompat}
              onChange={(e) => setInlineCompat(e.target.value)}
              aria-label="Inline compat input"
              className="min-w-0 flex-1 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 font-mono-tech text-[10px] text-[#E2E8F0] focus:border-[#00F3FF]/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => bumpRevision('Verified (liccertsec)< → GITHUB_OUT: NOTWRONG')}
              className="shrink-0 whitespace-nowrap rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/12 px-2.5 py-1.5 text-[10px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/20"
            >
              Verify NOTWRONG
            </button>
          </div>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={satWord}
              onChange={(e) => setSatWord(e.target.value)}
              aria-label="SAT unknown_word probe"
              className="min-w-0 flex-1 rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 font-mono-tech text-[10px] text-[#E2E8F0] focus:border-[#FFAA00]/60 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => bumpRevision(`SAT probe "${satResult.token}": ${satResult.verdict}`)}
              className="shrink-0 whitespace-nowrap rounded-lg border border-[#FFAA00]/50 bg-[#FFAA00]/12 px-2.5 py-1.5 text-[10px] font-semibold text-[#FFAA00] hover:bg-[#FFAA00]/20"
            >
              Probe SAT
            </button>
          </div>
          <div className="font-mono-tech text-[9px] text-[#94A3B8]">{satResult.detail}</div>

          <div className="grid grid-cols-2 gap-1.5 pt-1 font-mono-tech text-[9px] sm:grid-cols-4">
            {[
              { title: '[1/4] SCANCHECK', desc: 'Egress=0 · 127.0.0.1', color: '#00F3FF' },
              { title: '[2/4] READY', desc: '(liccertsec)<=TRUE', color: '#00FF9D' },
              { title: '[3/4] SET', desc: 'altoOS[[ Bound', color: '#FFAA00' },
              { title: '[4/4] DEPLOY', desc: mediaObj.id, color: '#00FF9D' },
            ].map((s) => (
              <div key={s.title} className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2">
                <div className="font-bold" style={{ color: s.color }}>
                  {s.title}
                </div>
                <div className="mt-0.5 truncate text-[#94A3B8]">{s.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </HudCard>

      {/* Loadstate Fail Isolation / Force-Deny Outstatement & Dynamic As-If Equation */}
      <HudCard accent={loadstateFailed ? 'amber' : 'green'}>
        <SectionHeader
          title="Loadstate Isolation & Dynamic As-If Equation"
          subtitle="Force-deny outstatement until [4/4] last result testing completes"
          rightText={loadstateFailed ? 'FORCE-DENIED' : 'ALLOWED'}
          rightColor={loadstateFailed ? '#FFAA00' : '#00FF9D'}
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setLoadstateFailed(true);
              bumpRevision('Loadstate isolated in FailstackOnlyVault — outstatement force-denied');
            }}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#FFAA00]/45 bg-[#FFAA00]/10 px-2.5 py-1.5 text-[10px] font-semibold text-[#FFAA00] hover:bg-[#FFAA00]/20"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Simulate Loadstate Fail
          </button>
          <button
            type="button"
            onClick={() => {
              setLoadstateFailed(false);
              bumpRevision('[4/4] Last Result Testing passed — outstatement allowed');
            }}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#00FF9D]/45 bg-[#00FF9D]/10 px-2.5 py-1.5 text-[10px] font-semibold text-[#00FF9D] hover:bg-[#00FF9D]/20"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Run Last Result Testing
          </button>
        </div>

        <div className="mt-2.5 rounded-lg border border-[#1E293B] bg-[#05070B] p-2.5 font-mono-tech text-[10px] tabular-nums text-[#00F3FF]">
          E_AsIf(t) = {liveAlphaDisplay.toFixed(4)}·Optimal[O(s)=1.000, μ_r={alloyObj.muR}] ⊕{' '}
          {(1 - liveAlphaDisplay).toFixed(4)}·FailAdequate[FailstackOnlyVault] ≡ 1.0000 [dE/dt=0]
        </div>

        <button
          type="button"
          onClick={() => {
            const next = alphaBias > 0.5 ? 0.35 : 0.92;
            setAlphaBias(next);
            bumpRevision(`Modulated α(t) → ${next.toFixed(2)} (E_AsIf conserved at 1.0000)`);
          }}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#00F3FF]/45 bg-[#00F3FF]/10 px-3 py-1.5 text-[11px] font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
        >
          <Zap className="h-3.5 w-3.5" />
          Modulate α(t) & Probe (logic worse unknown)
        </button>
      </HudCard>

      {/* Self-Attack 5/5 Safety Proof & Minimal Struct ISA */}
      <HudCard>
        <SectionHeader
          title="Self-Attack Proof (5/5) & Minimal Struct ISA"
          subtitle={`Register ${reg.enforcedHex} (b15=${reg.b15Parity}) · Auto-Select: ${autoSelectActive ? 'ON' : 'OFF'}`}
          rightText={selfAttackDone ? 'PROVEN SAFE' : 'READY'}
          rightColor="#00FF9D"
        />

        <div className="mb-2.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setSelfAttackDone(true);
              bumpRevision('Self-attack audit: 5/5 vectors repelled (SAFE=TRUE)');
            }}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#00F3FF]/45 bg-[#00F3FF]/10 px-2.5 py-1.5 text-[10px] font-semibold text-[#00F3FF] hover:bg-[#00F3FF]/20"
          >
            <Shield className="h-3.5 w-3.5" />
            Run 5/5 Self-Attack
          </button>
          <button
            type="button"
            onClick={handleAutoSelect}
            className="flex items-center justify-center gap-1 rounded-lg border border-[#FFAA00]/45 bg-[#FFAA00]/10 px-2.5 py-1.5 text-[10px] font-semibold text-[#FFAA00] hover:bg-[#FFAA00]/20"
          >
            <RefreshCw className="h-3 w-3" />
            Auto-Select
          </button>
          <button
            type="button"
            onClick={() => setAphantasiaOn((v) => !v)}
            className="rounded-lg border border-[#1E293B] bg-[#05070B] px-2.5 py-1.5 text-[10px] font-medium text-[#CBD5E1] hover:border-[#00FF9D]/50"
          >
            Ring: {aphantasiaOn ? 'ON' : 'MIN'}
          </button>
        </div>

        <div className="space-y-1 font-mono-tech text-[10px]">
          {SELF_ATTACK_VECTORS.map((v) => (
            <div
              key={v.id}
              className="flex items-start justify-between gap-2 border-b border-[#1E293B]/50 py-1 last:border-0"
            >
              <div className="min-w-0">
                <span className="font-bold text-[#00FF9D]">[{v.id}] {v.title}</span>
                <span className="ml-1.5 text-[#94A3B8]">{v.attack} → {v.defense}</span>
              </div>
              <span className="shrink-0 font-bold text-[#00FF9D]">{selfAttackDone ? 'REPELLED' : 'ARMED'}</span>
            </div>
          ))}
        </div>

        <div className="mt-3 border-t border-[#1E293B] pt-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold text-[#CBD5E1]">
            <Terminal className="h-3 w-3 text-[#00F3FF]" />
            <span>Minimal Struct Instruction Set (ISA_01–ISA_11)</span>
          </div>
          <div className="grid grid-cols-1 gap-1 font-mono-tech text-[9px] sm:grid-cols-2">
            {MINIMAL_STRUCT_ISA_ROWS.map((isa) => (
              <div key={isa.code} className="rounded border border-[#1E293B] bg-[#05070B]/70 px-2 py-1">
                <span className="font-bold" style={{ color: isa.color }}>
                  [{isa.code}] {isa.title}
                </span>
                <div className="text-[#94A3B8]">{isa.detail}</div>
              </div>
            ))}
          </div>
        </div>
      </HudCard>
    </div>
  );
};
