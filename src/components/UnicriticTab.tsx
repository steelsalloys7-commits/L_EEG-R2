import React, { useState } from 'react';
import { CheckCircle2, Shield, ShieldAlert, Trash2, Wrench } from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { evaluateDualSecured } from '../services/shieldLowstackPolicy';
import { runFourPhaseIntercycle } from '../services/tripartiteGate';
import { UNICRITIC_LEVEL_META, UnicriticVerdictRecord } from '../types/axiom';
import { HudCard, SectionHeader } from './HudPrimitives';

interface UnicriticTabProps {
  state: AxiomState;
  verdicts: UnicriticVerdictRecord[];
  onInjectDrift: () => void;
  onExecuteRemediation: () => void;
  onRemediateSingleAxis: (actionKey: string) => void;
  onToggleDistortion: (enabled: boolean) => void;
  onSimulateContinuity: () => void;
  onLogManualVerdict: () => void;
  onDeleteVerdict: (id: number) => void;
}

export const UnicriticTab: React.FC<UnicriticTabProps> = ({
  state,
  verdicts,
  onInjectDrift,
  onExecuteRemediation,
  onRemediateSingleAxis,
  onToggleDistortion,
  onSimulateContinuity,
  onLogManualVerdict,
  onDeleteVerdict,
}) => {
  const ev = state.unicriticEvaluation;
  const meta = UNICRITIC_LEVEL_META[ev.verdictLevel];

  // Interactive Tripartite Gate state
  const [moralValid, setMoralValid] = useState(true);
  const [semanticValid, setSemanticValid] = useState(true);
  const [auditValid, setAuditValid] = useState(true);
  const [inputBPresent, setInputBPresent] = useState(true);
  const [humanCheck, setHumanCheck] = useState(true);
  const [staticVeto, setStaticVeto] = useState(false);
  const [loopCycle, setLoopCycle] = useState(0);

  // Interactive Shield-Lowstack state
  const [localPathInput, setLocalPathInput] = useState('$HOME/.core-relay/core/PortfolioRelay-core.apk');
  const [allowOnline, setAllowOnline] = useState(false);
  const [onlineUrl, setOnlineUrl] = useState('https://discoveryprovider.audius.co/v1/tracks/trending');
  const [intentKeysRaw, setIntentKeysRaw] = useState('mode, preset');

  const gateResult = runFourPhaseIntercycle({
    moralStandardValid: moralValid,
    semanticIntegrityValid: semanticValid,
    institutionalAuditValid: auditValid,
    inputBPresent,
    humanCheckApproved: humanCheck,
    staticVetoActive: staticVeto,
    loopCycleCount: loopCycle,
  });

  const shieldVerdict = evaluateDualSecured({
    localPath: localPathInput,
    onlineUrl,
    allowOnlineEgress: allowOnline,
    intentExtrasKeys: intentKeysRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    gateInput: {
      moralStandardValid: moralValid,
      semanticIntegrityValid: semanticValid,
      institutionalAuditValid: auditValid,
      inputBPresent,
      humanCheckApproved: humanCheck,
      staticVetoActive: staticVeto,
      loopCycleCount: loopCycle,
    },
  });

  // Tri-Axis Radar SVG coordinates
  const cx = 110;
  const cy = 96;
  const R = 68;
  const pt = (angleDeg: number, pct: number) => {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    const r = (pct / 100) * R;
    return `${(cx + Math.cos(rad) * r).toFixed(1)},${(cy + Math.sin(rad) * r).toFixed(1)}`;
  };
  const outerTri = `${pt(0, 100)} ${pt(120, 100)} ${pt(240, 100)}`;
  const midTri = `${pt(0, 60)} ${pt(120, 60)} ${pt(240, 60)}`;
  const dataTri = `${pt(0, ev.glslAxisScore)} ${pt(120, ev.eegAxisScore)} ${pt(240, ev.codexAxisScore)}`;

  return (
    <div className="space-y-3 p-3 pb-6">
      {/* Verdict Hero Banner */}
      <HudCard accent={ev.verdictLevel === 'CRITICUS' ? 'pink' : ev.verdictLevel === 'ADMONITIO' ? 'amber' : 'green'}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-semibold tracking-wider text-[#94A3B8]">{meta.correlation}</div>
            <div className="font-display text-2xl font-bold tracking-wider" style={{ color: meta.color }}>
              {meta.title}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-[#94A3B8]">Consensus</div>
            <div className="font-mono-tech text-2xl font-bold" style={{ color: meta.color }}>
              {ev.consensusScore}%
            </div>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[#CBD5E1]">{meta.description}</p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={onInjectDrift}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#FF0055]/60 bg-[#FF0055]/15 px-3 py-2 text-[11px] font-semibold text-[#FF0055] cursor-pointer hover:bg-[#FF0055]/25"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Inject Critical Drift
          </button>
          <button
            onClick={onExecuteRemediation}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-[#00FF9D]/60 bg-[#00FF9D]/15 px-3 py-2 text-[11px] font-semibold text-[#00FF9D] cursor-pointer hover:bg-[#00FF9D]/25"
          >
            <Wrench className="h-3.5 w-3.5" />
            Execute Remediation
          </button>
        </div>

        <label className="mt-2.5 flex items-center gap-2 text-[11px] text-[#94A3B8] cursor-pointer">
          <input
            type="checkbox"
            checked={state.unicriticDistortionEnabled}
            onChange={(e) => onToggleDistortion(e.target.checked)}
            className="accent-[#FF0055]"
          />
          Enable viewport chromatic shear distortion on drift
        </label>
      </HudCard>

      {/* Tri-Axis Radar & Continuity */}
      <HudCard>
        <SectionHeader
          title="Tri-Axis Radar Breakdown"
          subtitle={`Drift intensity: ${(state.effectiveUnicriticDrift * 100).toFixed(0)}%`}
          rightText={`Chain #${state.continuityChainEpoch}`}
          rightColor="#00F3FF"
        />
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 220 185" className="h-36 w-40 shrink-0">
            <polygon points={outerTri} fill="rgba(0,243,255,0.03)" stroke="#1E293B" strokeWidth="1" />
            <polygon points={midTri} fill="none" stroke="#1E293B" strokeWidth="1" strokeDasharray="3 3" />
            <polygon points={dataTri} fill={`${meta.color}28`} stroke={meta.color} strokeWidth="2" />
            <text x={cx} y="16" textAnchor="middle" fill="#00F3FF" fontSize="10" fontWeight="700">
              GLSL {ev.glslAxisScore}%
            </text>
            <text x="178" y="152" textAnchor="middle" fill="#B829FF" fontSize="10" fontWeight="700">
              EEG {ev.eegAxisScore}%
            </text>
            <text x="42" y="152" textAnchor="middle" fill="#00FF9D" fontSize="10" fontWeight="700">
              SHA {ev.codexAxisScore}%
            </text>
          </svg>
          <div className="flex-1 space-y-2">
            {ev.findings.map((f, idx) => (
              <div key={idx} className="rounded-lg border border-[#1E293B] bg-[#05070B]/70 p-2 text-[10px]">
                <div className="font-semibold text-[#E2E8F0]">{f.title}</div>
                <p className="mt-0.5 text-[#94A3B8]">{f.detail}</p>
                {f.actionKey !== 'LOG_VERDICT' && (
                  <button
                    onClick={() => onRemediateSingleAxis(f.actionKey)}
                    className="mt-1 font-semibold text-[#00F3FF] hover:underline cursor-pointer"
                  >
                    Fix Axis
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
        <button
          onClick={onSimulateContinuity}
          className="mt-2.5 w-full rounded-lg border border-[#00FF9D]/50 bg-[#00FF9D]/10 py-1.5 text-[11px] font-semibold text-[#00FF9D] cursor-pointer hover:bg-[#00FF9D]/20"
        >
          Auto-Remediate OOB Uniforms & Lock SHA-256 Chain
        </button>
      </HudCard>

      {/* Tripartite Authority Gate Simulator */}
      <HudCard accent="purple">
        <SectionHeader
          title="Tripartite Authority Gate (Browser Sim)"
          subtitle="Ω Moral > Δ Press/Media > ◈ Institutional · native Kotlin port in :app"
          rightText={gateResult.gateResult.action}
          rightColor={
            gateResult.gateResult.action === 'ALLOW_SIGN'
              ? '#00FF9D'
              : gateResult.gateResult.action === 'REROUTE_TO_FLUID'
                ? '#FFAA00'
                : '#FF0055'
          }
        />
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          {[
            ['Ω Moral Standard', moralValid, setMoralValid],
            ['Δ Media Integrity', semanticValid, setSemanticValid],
            ['◈ Institutional Audit', auditValid, setAuditValid],
            ['INPUT_B Voice Present', inputBPresent, setInputBPresent],
            ['4th Human Check', humanCheck, setHumanCheck],
            ['STATIC_VETO Active', staticVeto, setStaticVeto],
          ].map(([label, val, setter]) => (
            <label
              key={label as string}
              className="flex items-center gap-2 rounded-md border border-[#1E293B] bg-[#05070B]/60 px-2 py-1.5 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={val as boolean}
                onChange={(e) => (setter as React.Dispatch<React.SetStateAction<boolean>>)(e.target.checked)}
                className="accent-[#00F3FF]"
              />
              <span className="truncate text-[10px] text-[#E2E8F0]">{label as string}</span>
            </label>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between text-[10px] text-[#94A3B8]">
          <span>Loop cycle count (max 2):</span>
          <div className="flex gap-1">
            {[0, 1, 2].map((n) => (
              <button
                key={n}
                onClick={() => setLoopCycle(n)}
                className={`rounded border px-2 py-0.5 font-mono-tech cursor-pointer ${
                  loopCycle === n
                    ? 'border-[#00F3FF] bg-[#00F3FF]/15 text-[#00F3FF]'
                    : 'border-[#1E293B] bg-[#05070B] text-[#94A3B8]'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 space-y-1">
          {gateResult.elenchusProbes.map((p) => (
            <div key={p.questionId} className="flex items-center justify-between text-[10px]">
              <span className="text-[#CBD5E1]">
                {p.questionId} ({p.tier}): {p.detail}
              </span>
              <span className="shrink-0 font-mono-tech font-bold" style={{ color: p.passed ? '#00FF9D' : '#FF0055' }}>
                {p.passed ? 'PASS' : 'FAIL'}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-2 rounded-lg border border-[#1E293B] bg-[#05070B]/80 p-2 font-mono-tech text-[10px] text-[#E2E8F0]">
          {gateResult.auditLogEntry}
        </div>
      </HudCard>

      {/* Shield-Lowstack Policy Tester */}
      <HudCard accent={shieldVerdict.dualSecured ? 'green' : 'amber'}>
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-[#00F3FF]" />
            <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">
              Shield-Lowstack Policy
            </h3>
          </div>
          <span
            className="font-mono-tech text-[10px] font-bold"
            style={{ color: shieldVerdict.dualSecured ? '#00FF9D' : '#FFAA00' }}
          >
            {shieldVerdict.dualSecured ? 'DUAL SECURED' : 'RESTRICTED'}
          </span>
        </div>
        <div className="space-y-2 text-[11px]">
          <div>
            <label className="text-[10px] text-[#94A3B8]">Local Path Plane</label>
            <input
              type="text"
              value={localPathInput}
              onChange={(e) => setLocalPathInput(e.target.value)}
              className="mt-0.5 w-full rounded border border-[#1E293B] bg-[#05070B] px-2 py-1 font-mono-tech text-[10px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
            />
          </div>
          <div>
            <label className="flex items-center gap-2 text-[10px] text-[#94A3B8] cursor-pointer">
              <input
                type="checkbox"
                checked={allowOnline}
                onChange={(e) => setAllowOnline(e.target.checked)}
                className="accent-[#00F3FF]"
              />
              Allow Online Egress (HTTPS Audius allowlist only)
            </label>
            {allowOnline && (
              <input
                type="text"
                value={onlineUrl}
                onChange={(e) => setOnlineUrl(e.target.value)}
                className="mt-1 w-full rounded border border-[#1E293B] bg-[#05070B] px-2 py-1 font-mono-tech text-[10px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
              />
            )}
          </div>
          <div>
            <label className="text-[10px] text-[#94A3B8]">Inbound Intent Extras Keys (comma-separated)</label>
            <input
              type="text"
              value={intentKeysRaw}
              onChange={(e) => setIntentKeysRaw(e.target.value)}
              placeholder="e.g. mode, api_key, token"
              className="mt-0.5 w-full rounded border border-[#1E293B] bg-[#05070B] px-2 py-1 font-mono-tech text-[10px] text-[#E2E8F0] outline-none focus:border-[#00F3FF]"
            />
          </div>
          <div className="rounded-md border border-[#1E293B] bg-[#05070B]/80 p-2 font-mono-tech text-[10px] text-[#00F3FF]">
            {shieldVerdict.summary}
            {shieldVerdict.sanitizedForbiddenKeys.length > 0 && (
              <div className="mt-1 text-[#FFAA00]">
                Stripped forbidden keys: {shieldVerdict.sanitizedForbiddenKeys.join(', ')}
              </div>
            )}
          </div>
        </div>
      </HudCard>

      {/* Persisted Verdict Ledger */}
      <HudCard>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0]">Verdict Ledger</h3>
          <button
            onClick={onLogManualVerdict}
            className="flex items-center gap-1 rounded border border-[#00F3FF]/50 bg-[#00F3FF]/12 px-2 py-1 text-[10px] font-semibold text-[#00F3FF] cursor-pointer"
          >
            <CheckCircle2 className="h-3 w-3" /> Log Snapshot
          </button>
        </div>
        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {verdicts.length === 0 ? (
            <p className="text-[11px] text-[#64748B]">No saved verdicts yet.</p>
          ) : (
            verdicts.map((v) => (
              <div
                key={v.id}
                className="flex items-start justify-between gap-2 rounded-md border border-[#1E293B] bg-[#05070B]/60 p-2 text-[10px]"
              >
                <div>
                  <div className="font-mono-tech font-bold" style={{ color: UNICRITIC_LEVEL_META[v.verdictLevel].color }}>
                    {v.verdictLevel} · {v.consensusScore}% (G:{v.glslAxisScore} E:{v.eegAxisScore} S:{v.codexAxisScore})
                  </div>
                  <div className="mt-0.5 text-[#94A3B8]">{v.primaryFinding}</div>
                </div>
                <button
                  onClick={() => onDeleteVerdict(v.id)}
                  className="text-[#64748B] hover:text-[#FF0055] cursor-pointer"
                  aria-label="Delete verdict"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </HudCard>
    </div>
  );
};
