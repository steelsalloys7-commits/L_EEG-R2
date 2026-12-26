import { sha256Hex } from './cryptoService';

export interface CorporateDecayMetrics {
  initialBondUnits: number;
  decayLambda: number;
  decayEpoch: number;
  currentBondRemainder: number;
  commonsSubsidyUnits: number;
  corpGreedDecayPct: number;
  recurringFeeUsd: number;
  formulaExpression: string;
}

export function evaluateCorporateDecay(
  initialBondUnits = 1000,
  decayLambda = 0.42,
  decayEpoch = 4
): CorporateDecayMetrics {
  const b0 = Math.max(100, initialBondUnits);
  const lam = Math.min(1.5, Math.max(0.05, decayLambda));
  const t = Math.max(1, Math.round(decayEpoch));
  const remainder = Math.min(b0, Math.max(0, b0 * Math.exp(-lam * t)));
  const subsidy = Math.max(0, b0 - remainder);
  const pct = Math.min(100, Math.max(1, Math.round((subsidy / b0) * 100)));
  return {
    initialBondUnits: b0,
    decayLambda: lam,
    decayEpoch: t,
    currentBondRemainder: remainder,
    commonsSubsidyUnits: subsidy,
    corpGreedDecayPct: pct,
    recurringFeeUsd: 0,
    formulaExpression: `B(${t}) = ${b0.toFixed(0)} · e^(-${lam.toFixed(2)} × ${t}) = ${remainder.toFixed(2)} · ${pct}% decayed to commons`,
  };
}

export interface MetallurgiaPreset {
  id: string;
  badge: string;
  designation: string;
  muR: number;
  antiMagPulse: number;
  magPressure: number;
  hexScale: number;
  vectorLabel: string;
  note: string;
}

export const METALLURGIA_PRESETS: MetallurgiaPreset[] = [
  {
    id: 'austenite_316l_antimag',
    badge: '316L Austenite',
    designation: 'AISI 316L Low-Mu Austenitic Steel (Cr17-Ni12-Mo2)',
    muR: 1.003,
    antiMagPulse: 1.45,
    magPressure: 0.65,
    hexScale: 1.95,
    vectorLabel: 'POS[0.00, 0.00, +1.00] · Zero-Flux Null',
    note: 'Paramagnetic FCC crystal lattice locks anti-magnetic position at mu_r=1.003; eliminates Eddy-current phase lag.',
  },
  {
    id: 'mumetal_shield_antimag',
    badge: 'Mu-Metal Cage',
    designation: 'ASTM A753 Alloy 4 (Ni77-Fe16-Cu5-Cr2)',
    muR: 1.001,
    antiMagPulse: 1.75,
    magPressure: 0.42,
    hexScale: 2.2,
    vectorLabel: 'POS[-0.12, +0.08, +1.00] · Shunt Vector',
    note: 'Redirects external geomagnetic and RF stray fields around the Osa A-X-00..09 neuro-telemetry core.',
  },
  {
    id: 'inconel_718_cryo',
    badge: 'Inconel 718',
    designation: 'UNS N07718 Superalloy (Ni53-Cr19-Nb5-Mo3)',
    muR: 1.001,
    antiMagPulse: 1.6,
    magPressure: 0.55,
    hexScale: 2.05,
    vectorLabel: 'POS[+0.04, -0.04, +1.00] · Cryo-Isolation',
    note: 'High-tensile non-magnetic superalloy stability under sustained high-throughput raymarching loads.',
  },
  {
    id: 'nitronic_50_antimag',
    badge: 'Nitronic 50',
    designation: 'XM-19 Nitrogen-Strengthened Austenitic (Cr22-Ni13-Mn5)',
    muR: 1.002,
    antiMagPulse: 1.3,
    magPressure: 0.78,
    hexScale: 1.85,
    vectorLabel: 'POS[0.00, +0.02, +1.00] · Torsion Lock',
    note: 'Remains strictly non-magnetic even after cold-working and high-perturbation fracture recovery.',
  },
];

export interface WhitepaperComparisonRow {
  axisCode: string;
  title: string;
  micaBaseline: string;
  personalDevNow: string;
  path: string;
}

export function buildWhitepaperRows(micaDWaveDelta: number, decayPct: number, checkPass: boolean): WhitepaperComparisonRow[] {
  const dw = micaDWaveDelta.toFixed(3);
  return [
    {
      axisCode: 'WP-AXIS-I',
      title: 'Statutory Foundation vs. Sovereign Origin',
      micaBaseline: `MiCA (EU) 2023/1114 Art. 2(1)-(4) & Recital 22 non-CASP exemption + [D~=${dw}] clamp floor.`,
      personalDevNow: '[Personal account:DEV] sovereign origin mounted at 1+ /Own/Dev/Logic_States with zero intermediary.',
      path: '/Own/Dev/Logic_States/MICA_FLOOR_STATE.state',
    },
    {
      axisCode: 'WP-AXIS-II',
      title: 'Economic Contract [PaidvsFREE] Decay',
      micaBaseline: 'S:OpenSource(nosubs!-asis)Contract! prohibiting custodial fee extraction & recurring rent.',
      personalDevNow: `Recurring = $0.00 forever; institutional bond (${decayPct}% decayed) funds commons.`,
      path: '/Own/Dev/Logic_States/NOSUBS_DECAY_STATE.state',
    },
    {
      axisCode: 'WP-AXIS-III',
      title: 'Remembered Relay Topology & Egress Gate',
      micaBaseline: 'PDF-05 4-Axis Legal Relay spec + DORA (EU) 2022/2554 Art. 11 ICT continuity rules.',
      personalDevNow: `DEST-1..4 + NODE-5 [Vault] + NODE-6 [Assets] bridged under ${checkPass ? 'check:pass:true_only' : 'BLOCKED'}.`,
      path: '/Own/Dev/Logic_States/REMEMBERED_RELAY_STATE.state',
    },
    {
      axisCode: 'WP-AXIS-IV',
      title: 'Neuro-Somatic & Cryptographic Execution',
      micaBaseline: 'Pre-compliance SHA-256 script verification + EPISTULA / SATIS / LITTERAE state machine.',
      personalDevNow: 'Live as[core] RGB stream + 6-Path SPECT Sensor Bus sealed locally with SHA-256.',
      path: '/Own/Dev/Logic_States/PERSONAL_DEV_SOVEREIGN.state',
    },
  ];
}

export interface LicensingClause {
  id: string;
  code: string;
  title: string;
  canonicalRule: string;
  driftedRule: string;
  isCompliant: boolean;
}

export const INITIAL_LICENSING_CLAUSES: LicensingClause[] = [
  {
    id: 'lic-1',
    code: 'TC-01',
    title: 'Zero Recurring Subscriptions',
    canonicalRule: 'Recurring fee locked to $0.00 forever under S:OpenSource(nosubs!-asis)Contract!',
    driftedRule: 'DRIFT: Hidden monthly SaaS tier detected in manifest.',
    isCompliant: true,
  },
  {
    id: 'lic-2',
    code: 'TC-02',
    title: 'Air-Gapped Zero-Secret Execution',
    canonicalRule: 'No hardcoded API keys, no remote telemetry, outbound egress disabled by default.',
    driftedRule: 'DRIFT: Inbound api_key extra present without strip guard.',
    isCompliant: true,
  },
  {
    id: 'lic-3',
    code: 'TC-03',
    title: 'As-Is Open-Source Safe Harbor',
    canonicalRule: 'Local deterministic artifacts with reproducible SHA-256 digests and provenance logs.',
    driftedRule: 'DRIFT: Unhashed binary payload detected.',
    isCompliant: true,
  },
  {
    id: 'lic-4',
    code: 'TC-04',
    title: 'Non-Custodial Sovereignty',
    canonicalRule: 'All user telemetry remains exclusively in browser localStorage on-device.',
    driftedRule: 'DRIFT: External database write target detected.',
    isCompliant: true,
  },
];

export const IC_CAMOUFLAGE_BENCHMARKS = [
  { name: 'Dummy Contact', area: '4.0×', delay: '1.6×', power: '5.5×', verdict: 'High overhead; vulnerable to SEM delamination.', proposed: false },
  { name: 'Threshold Voltage', area: '7.3×', delay: '6.6×', power: '9.2×', verdict: 'Severe delay and power penalty.', proposed: false },
  { name: 'Covert Gates + K-Gate Lock', area: '≤ 1.67×', delay: '≤ 1.82×', power: '< Inverter', verdict: 'Channel doping < 10% (SEM undetectable), O(2^(m+n)) SAT resistance.', proposed: true },
];

export const WWWH_MATRIX = [
  { dim: 'WHAT', slot: 'Service of decision, history of execution', scope: 'Dual-track: System A (Adversarial Verification) + System B (Perceptual Signal) via λ_agree.' },
  { dim: 'WHEN', slot: 'OX (Pre-Merits Execution Phase)', scope: 'Synchronous procedural and temporal gating before state mutation (t_submit ≤ t_deadline).' },
  { dim: 'WHY', slot: 'Accountable review & zero drift', scope: 'Eliminates contract drift, unverified egress, and RAM retention of key material.' },
  { dim: 'HOW', slot: 'Verify service trail before merits', scope: 'Offline locked builds, zeroize-on-drop memory guards, and SHA-256 chain-of-custody.' },
];

export const IXO_TENSOR = [
  { code: 'I', title: 'Intake', scope: 'Raw frames, preflight SHA-256 (mind1OutputHash), static schema AST', seal: sha256Hex('IXO_I').slice(0, 16) },
  { code: 'X', title: 'Transform', scope: 'Custody logs, DAFSA transitions, volatile write barriers', seal: sha256Hex('IXO_X').slice(0, 16) },
  { code: 'O', title: 'Outcome', scope: 'Sealed Forensic Data Objects (AES-256-GCM) and checksums', seal: sha256Hex('IXO_O').slice(0, 16) },
];

export interface ProtocolOFunctionSpec {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  endpointNote: string;
}

export const PROTOCOL_O_FUNCTIONS: ProtocolOFunctionSpec[] = [
  { id: 'probe', code: '01', title: '_fn.probe', subtitle: 'ODM DOM-01..05 & Register 0x200F Integrity Probe', endpointNote: 'Local deterministic' },
  { id: 'semanticAnalyze', code: '02', title: '_fn.semanticAnalyze', subtitle: 'SY4-EEG + as[core] RGB + <or if lie> Semantic Audit', endpointNote: 'Local deterministic' },
  { id: 'multiTranslate', code: '03', title: '_fn.multiTranslate', subtitle: 'Sonic "translate" 7-Band ⇄ CS / EN / DE / LAT Relay', endpointNote: 'Local deterministic' },
  { id: 'visualAudit', code: '04', title: '_fn.visualAudit', subtitle: 'Multimodal Frame & Lattice Symmetry Audit', endpointNote: 'Air-gapped safe stub' },
  { id: 'bodyScanner', code: '05', title: '_fn.bodyScanner', subtitle: '6-Path SPECT Room Sensor & Somatic Coherence Scanner', endpointNote: 'Local telemetry' },
  { id: 'networkProbe', code: '06', title: '_fn.networkProbe [C]', subtitle: 'Allowlist Egress Validator (OFFLINE / LAN / AUDIUS)', endpointNote: 'Policy simulation' },
  { id: 'voiceBriefing', code: '07', title: '_fn.voiceBriefing', subtitle: 'Needle 7-Band POT-FFT & Audio Stream Briefing', endpointNote: 'Local synthesis' },
];
