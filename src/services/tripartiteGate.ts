export type AuthorityTier = 'OMEGA' | 'DELTA' | 'DIAMOND';

export const AUTHORITY_TIER_META: Record<AuthorityTier, { tierNumber: number; symbol: string; domain: string }> = {
  OMEGA: { tierNumber: 1, symbol: 'Ω', domain: 'Moral Standard' },
  DELTA: { tierNumber: 2, symbol: 'Δ', domain: 'Press/Media' },
  DIAMOND: { tierNumber: 3, symbol: '◈', domain: 'Government/Institutional' },
};

export type PipelineStage =
  | 'FLUID'
  | 'STRING_STATIC'
  | 'STATIC_MIND1'
  | 'DEEP_FLUID'
  | 'DEEP_MIND2'
  | 'DEFENSE'
  | 'ANALYTICAL_SIGN';

export type TripartiteGateAction = 'ALLOW_SIGN' | 'REROUTE_TO_FLUID' | 'FORCE_DENY';

export interface TripartiteGateInput {
  moralStandardValid: boolean;
  semanticIntegrityValid: boolean;
  institutionalAuditValid: boolean;
  emotionsBlockstateInvalid?: boolean;
  inputBPresent?: boolean;
  loopCycleCount?: number;
  humanCheckApproved?: boolean;
  staticVetoActive?: boolean;
}

export interface TripartiteGateResult {
  action: TripartiteGateAction;
  nextStage: PipelineStage;
  nextLoopCycleCount: number;
  blockingTier: AuthorityTier | null;
  reason: string;
}

export interface IntercyclePhase {
  step: number;
  id: 'THESIS' | 'ELENCHUS' | 'ANTITHESIS' | 'SYNTHESIS';
  label: string;
}

export const INTERCYCLE_PHASES: IntercyclePhase[] = [
  { step: 1, id: 'THESIS', label: 'THESIS: Ω > Δ > ◈' },
  { step: 2, id: 'ELENCHUS', label: 'ELENCHUS: Q1(Ω) → Q2(Δ) → Q3(◈)' },
  { step: 3, id: 'ANTITHESIS', label: 'ANTITHESIS: Tier Comparison' },
  { step: 4, id: 'SYNTHESIS', label: 'SYNTHESIS: 4th Human Check, Static Veto & Re-entry' },
];

export interface IntercycleProbeOutcome {
  tier: AuthorityTier;
  questionId: 'Q1' | 'Q2' | 'Q3';
  passed: boolean;
  detail: string;
}

export interface DeepIntercycleResult {
  phasesCompleted: IntercyclePhase[];
  elenchusProbes: IntercycleProbeOutcome[];
  contradictionFound: boolean;
  prevailingTier: AuthorityTier;
  retainedAnnotatedRecord: boolean;
  gateResult: TripartiteGateResult;
  auditLogEntry: string;
}

export const MAX_LOOP_CYCLES = 2;

export function resolvePrecedence(
  omegaClaim?: string | null,
  deltaClaim?: string | null,
  diamondClaim?: string | null
): { tier: AuthorityTier; claim: string } | null {
  if (omegaClaim && omegaClaim.trim().length > 0) return { tier: 'OMEGA', claim: omegaClaim };
  if (deltaClaim && deltaClaim.trim().length > 0) return { tier: 'DELTA', claim: deltaClaim };
  if (diamondClaim && diamondClaim.trim().length > 0) return { tier: 'DIAMOND', claim: diamondClaim };
  return null;
}

export function evaluateTripartiteGate(input: TripartiteGateInput): TripartiteGateResult {
  const emotionsInvalid = input.emotionsBlockstateInvalid ?? false;
  const inputBPresent = input.inputBPresent ?? true;
  const loopCycleCount = input.loopCycleCount ?? 0;
  const humanCheckApproved = input.humanCheckApproved ?? true;
  const staticVetoActive = input.staticVetoActive ?? false;

  if (staticVetoActive) {
    return {
      action: 'FORCE_DENY',
      nextStage: 'DEFENSE',
      nextLoopCycleCount: loopCycleCount,
      blockingTier: 'OMEGA',
      reason: 'STATIC_VETO active — fail-closed',
    };
  }

  const blockingTier: AuthorityTier | null = !input.moralStandardValid
    ? 'OMEGA'
    : !input.semanticIntegrityValid
      ? 'DELTA'
      : !input.institutionalAuditValid
        ? 'DIAMOND'
        : null;

  const reason = !input.moralStandardValid
    ? 'TIER 1 [Ω] Moral Standard violation'
    : emotionsInvalid
      ? 'emotions-blockstate-invalid'
      : !inputBPresent
        ? 'RULE_001: INPUT_B subject voice missing'
        : !input.semanticIntegrityValid
          ? 'TIER 2 [Δ] Press/Media semantic integrity failure'
          : !input.institutionalAuditValid
            ? 'TIER 3 [◈] Institutional audit failure'
            : !humanCheckApproved
              ? '4th-phase human check required'
              : 'Ω > Δ > ◈ satisfied';

  if (blockingTier === null && !emotionsInvalid && inputBPresent && humanCheckApproved) {
    return {
      action: 'ALLOW_SIGN',
      nextStage: 'ANALYTICAL_SIGN',
      nextLoopCycleCount: loopCycleCount,
      blockingTier: null,
      reason,
    };
  }

  if (!humanCheckApproved && blockingTier === null && !emotionsInvalid && inputBPresent) {
    return {
      action: 'FORCE_DENY',
      nextStage: 'DEFENSE',
      nextLoopCycleCount: loopCycleCount,
      blockingTier: 'OMEGA',
      reason,
    };
  }

  if (loopCycleCount < MAX_LOOP_CYCLES) {
    return {
      action: 'REROUTE_TO_FLUID',
      nextStage: 'FLUID',
      nextLoopCycleCount: loopCycleCount + 1,
      blockingTier,
      reason,
    };
  }

  return {
    action: 'FORCE_DENY',
    nextStage: 'DEFENSE',
    nextLoopCycleCount: loopCycleCount,
    blockingTier,
    reason: `${reason} (max LOOP_CYCLE=${MAX_LOOP_CYCLES} reached)`,
  };
}

export function runFourPhaseIntercycle(
  input: TripartiteGateInput,
  omegaCounterClaim?: string,
  deltaCounterClaim?: string,
  diamondCounterClaim?: string
): DeepIntercycleResult {
  const emotionsInvalid = input.emotionsBlockstateInvalid ?? false;
  const inputBPresent = input.inputBPresent ?? true;
  const humanCheckApproved = input.humanCheckApproved ?? true;
  const staticVetoActive = input.staticVetoActive ?? false;

  const q1Passed = input.moralStandardValid && !emotionsInvalid && inputBPresent;
  const q2Passed = input.semanticIntegrityValid;
  const q3Passed = input.institutionalAuditValid;

  const probes: IntercycleProbeOutcome[] = [
    {
      tier: 'OMEGA',
      questionId: 'Q1',
      passed: q1Passed,
      detail: q1Passed
        ? 'Subject consent informed and truthful'
        : 'Ω contradiction: consent, dignity, or subject voice failed',
    },
    {
      tier: 'DELTA',
      questionId: 'Q2',
      passed: q2Passed,
      detail: q2Passed
        ? 'Media framing preserves patient voice without stigma'
        : 'Δ contradiction: semantic framing distorts or stigmatizes',
    },
    {
      tier: 'DIAMOND',
      questionId: 'Q3',
      passed: q3Passed,
      detail: q3Passed
        ? 'Chain-of-custody intact and chronologically consistent'
        : '◈ contradiction: chronological or chain-of-custody gap',
    },
  ];

  const gateResult = evaluateTripartiteGate(input);
  const contradictionFound =
    probes.some((p) => !p.passed) ||
    staticVetoActive ||
    !humanCheckApproved ||
    Boolean(omegaCounterClaim?.trim()) ||
    Boolean(deltaCounterClaim?.trim()) ||
    Boolean(diamondCounterClaim?.trim());

  if (!contradictionFound) {
    return {
      phasesCompleted: INTERCYCLE_PHASES,
      elenchusProbes: probes,
      contradictionFound: false,
      prevailingTier: 'OMEGA',
      retainedAnnotatedRecord: false,
      gateResult,
      auditLogEntry: 'SYNTHESIS[4/4] ALLOW_SIGN: Ω > Δ > ◈ verified without contradiction.',
    };
  }

  const antithesis = resolvePrecedence(omegaCounterClaim, deltaCounterClaim, diamondCounterClaim);
  const omegaInvolved = !q1Passed || antithesis?.tier === 'OMEGA';
  const deltaInvolved = !q2Passed || antithesis?.tier === 'DELTA';
  const deltaVsDiamond = !omegaInvolved && deltaInvolved;

  const prevailingTier: AuthorityTier = omegaInvolved ? 'OMEGA' : deltaVsDiamond ? 'DELTA' : 'DIAMOND';
  const overrideNote = omegaInvolved
    ? 'Ω prevails: preserve dignity, consent and identity'
    : deltaVsDiamond
      ? 'Δ prevails on meaning; ◈ kept as annotated record'
      : '◈ record audit requires verification';

  return {
    phasesCompleted: INTERCYCLE_PHASES,
    elenchusProbes: probes,
    contradictionFound: true,
    prevailingTier,
    retainedAnnotatedRecord: deltaVsDiamond,
    gateResult,
    auditLogEntry: `SYNTHESIS[4/4] ${gateResult.action} (cycle=${gateResult.nextLoopCycleCount}): ${overrideNote} — ${gateResult.reason}`,
  };
}
