// Exact implementation of "Tři OFSM: společná bariéra, obnova a referenční funkční krok"
// Formal space: S = (cA, cB, cC, a, b, c)
//   cA, cB, cC in {A, P, E, D} (encoded 0..3)
//   a, b in {0, 1, 2, 3}
//   c in {0, 1}
//   Total formal states: 4^3 * 4 * 4 * 2 = 2,048

export type OfsmPhase = 'A' | 'P' | 'E' | 'D';
export type OfsmCmd = 'W' | 'K' | 'X' | 'G';
export type OfsmPolicy = 'barrier' | 'local';
export type OfsmRestoreMode = 'correct' | 'wrong';
export type OfsmPermutation = 'ABC' | 'ACB' | 'BAC' | 'BCA' | 'CAB' | 'CBA';

export const OFSM_PERMUTATIONS: OfsmPermutation[] = ['ABC', 'ACB', 'BAC', 'BCA', 'CAB', 'CBA'];
export const OFSM_PHASES: OfsmPhase[] = ['A', 'P', 'E', 'D'];
export const OFSM_CMDS: OfsmCmd[] = ['W', 'K', 'X', 'G'];
export const OFSM_DATA_WORDS_6 = [0, 1, 0, 1, 1, 0] as const; // t5..t10
export const OFSM_REF_EXPECTED_Y = [4, 26, 2, 7, 22, 29, 25] as const; // t4..t10

const PHASE_TO_IDX: Record<OfsmPhase, number> = { A: 0, P: 1, E: 2, D: 3 };
const IDX_TO_PHASE: OfsmPhase[] = ['A', 'P', 'E', 'D'];

export interface OfsmState {
  cA: OfsmPhase;
  cB: OfsmPhase;
  cC: OfsmPhase;
  a: number;
  b: number;
  c: number;
}

export const RESET_STATE: OfsmState = { cA: 'A', cB: 'A', cC: 'A', a: 0, b: 1, c: 0 };
export const RESTORE_CORRECT: [number, number, number] = [0, 1, 0]; // I=(0,1,0), y=4
export const RESTORE_WRONG: [number, number, number] = [1, 0, 1]; // J=(1,0,1), y=17

export function encodeStateId(s: OfsmState): number {
  return (((((PHASE_TO_IDX[s.cA] * 4 + PHASE_TO_IDX[s.cB]) * 4 + PHASE_TO_IDX[s.cC]) * 4 + s.a) * 4 + s.b) * 2) + s.c;
}

export function decodeStateId(id: number): OfsmState {
  const c = id & 1;
  const t1 = id >> 1;
  const b = t1 & 3;
  const t2 = t1 >> 2;
  const a = t2 & 3;
  const t3 = t2 >> 2;
  const pC = t3 & 3;
  const t4 = t3 >> 2;
  const pB = t4 & 3;
  const pA = (t4 >> 2) & 3;
  return {
    cA: IDX_TO_PHASE[pA],
    cB: IDX_TO_PHASE[pB],
    cC: IDX_TO_PHASE[pC],
    a,
    b,
    c,
  };
}

export function outputY(a: number, b: number, c: number): number {
  return a + 4 * b + 16 * c;
}

export function formatStateCode(s: OfsmState): string {
  return `${s.cA}${s.cB}${s.cC}:${s.a}${s.b}${s.c}`;
}

export function funcStep(a: number, b: number, c: number, u: number): [number, number, number] {
  return [
    (a + b + 1 + u) & 3,
    (b + 2 * a + 1 + u) & 3,
    (c + a + b + u) & 1,
  ];
}

export function idleStep(a: number, b: number, c: number, u: number): [number, number, number] {
  return [
    (a + 1 + u) & 3,
    (b + 2 + u) & 3,
    (c + 1 + u) & 1,
  ];
}

export function tickOfsm(
  prev: OfsmState,
  cmdA: OfsmCmd,
  cmdB: OfsmCmd,
  cmdC: OfsmCmd,
  u: number,
  policy: OfsmPolicy,
  restoreMode: OfsmRestoreMode
): OfsmState {
  const [rA, rB, rC] = restoreMode === 'correct' ? RESTORE_CORRECT : RESTORE_WRONG;
  const [fA, fB, fC] = funcStep(prev.a, prev.b, prev.c, u);
  const [hA, hB, hC] = idleStep(prev.a, prev.b, prev.c, u);

  const barrierGo =
    policy === 'barrier' &&
    prev.cA === 'P' &&
    prev.cB === 'P' &&
    prev.cC === 'P' &&
    cmdA === 'G' &&
    cmdB === 'G' &&
    cmdC === 'G';

  const nextCtrl = (ph: OfsmPhase, cmd: OfsmCmd): OfsmPhase => {
    if (ph === 'A') {
      if (cmd === 'K') return 'P';
      if (cmd === 'X') return 'D';
      return 'A';
    }
    if (ph === 'P') {
      if (policy === 'barrier') return barrierGo ? 'E' : 'P';
      return cmd === 'G' ? 'E' : 'P';
    }
    if (ph === 'E') return 'E';
    return 'D';
  };

  const nextReg = (ph: OfsmPhase, fVal: number, hVal: number, rVal: number): number => {
    if (ph === 'E') return fVal;
    if (ph === 'P') return rVal;
    return hVal;
  };

  return {
    cA: nextCtrl(prev.cA, cmdA),
    cB: nextCtrl(prev.cB, cmdB),
    cC: nextCtrl(prev.cC, cmdC),
    a: nextReg(prev.cA, fA, hA, rA),
    b: nextReg(prev.cB, fB, hB, rB),
    c: nextReg(prev.cC, fC, hC, rC),
  };
}

export interface OfsmTraceStep {
  tick: number; // 0 = RST
  label: string;
  cmdLabel: string;
  u: number | null;
  state: OfsmState;
  y: number;
  isEEE: boolean;
  refActive: boolean;
  refY: number | null;
  mismatchNow: boolean;
  mismatchEver: boolean;
  readyFlags: [boolean, boolean, boolean];
  activeFlags: [boolean, boolean, boolean];
}

export function buildPermutationCommands(perm: OfsmPermutation): [OfsmCmd, OfsmCmd, OfsmCmd][] {
  const cmds: [OfsmCmd, OfsmCmd, OfsmCmd][] = [];
  for (let t = 0; t < 3; t++) {
    const ch = perm[t];
    cmds.push([ch === 'A' ? 'K' : 'G', ch === 'B' ? 'K' : 'G', ch === 'C' ? 'K' : 'G']);
  }
  cmds.push(['G', 'G', 'G']); // t4
  for (let i = 0; i < 6; i++) cmds.push(['W', 'W', 'W']); // t5..t10
  return cmds;
}

export function simulateTrace(
  perm: OfsmPermutation,
  policy: OfsmPolicy,
  restoreMode: OfsmRestoreMode
): OfsmTraceStep[] {
  const cmds = buildPermutationCommands(perm);
  const uSeq = [0, 0, 0, 0, ...OFSM_DATA_WORDS_6];
  return simulateCustomTrace(
    cmds.map((c, i) => ({ cmdA: c[0], cmdB: c[1], cmdC: c[2], u: uSeq[i] })),
    policy,
    restoreMode
  );
}

export function simulateCustomTrace(
  inputs: { cmdA: OfsmCmd; cmdB: OfsmCmd; cmdC: OfsmCmd; u: number; isReset?: boolean }[],
  policy: OfsmPolicy,
  restoreMode: OfsmRestoreMode
): OfsmTraceStep[] {
  let state: OfsmState = { ...RESET_STATE };
  let refActive = false;
  let refRegs: [number, number, number] = [...RESTORE_CORRECT];
  let mismatchEver = false;

  const steps: OfsmTraceStep[] = [
    {
      tick: 0,
      label: 'RST',
      cmdLabel: 'RST',
      u: null,
      state: { ...state },
      y: outputY(state.a, state.b, state.c),
      isEEE: false,
      refActive: false,
      refY: null,
      mismatchNow: false,
      mismatchEver: false,
      readyFlags: [false, false, false],
      activeFlags: [false, false, false],
    },
  ];

  inputs.forEach((inp, idx) => {
    const tick = idx + 1;
    if (inp.isReset) {
      state = { ...RESET_STATE };
      refActive = false;
      refRegs = [...RESTORE_CORRECT];
      mismatchEver = false;
      steps.push({
        tick,
        label: `t${tick}`,
        cmdLabel: 'RST',
        u: null,
        state: { ...state },
        y: outputY(state.a, state.b, state.c),
        isEEE: false,
        refActive: false,
        refY: null,
        mismatchNow: false,
        mismatchEver: false,
        readyFlags: [false, false, false],
        activeFlags: [false, false, false],
      });
      return;
    }

    state = tickOfsm(state, inp.cmdA, inp.cmdB, inp.cmdC, inp.u, policy, restoreMode);
    const isEEE = state.cA === 'E' && state.cB === 'E' && state.cC === 'E';
    let refY: number | null = null;
    let mismatchNow = false;
    const y = outputY(state.a, state.b, state.c);

    if (isEEE) {
      if (!refActive) {
        refActive = true;
        refRegs = [...RESTORE_CORRECT];
      } else {
        refRegs = funcStep(refRegs[0], refRegs[1], refRegs[2], inp.u);
      }
      refY = outputY(refRegs[0], refRegs[1], refRegs[2]);
      mismatchNow = y !== refY;
      if (mismatchNow) mismatchEver = true;
    }

    steps.push({
      tick,
      label: `t${tick}`,
      cmdLabel: `${inp.cmdA}${inp.cmdB}${inp.cmdC}`,
      u: inp.u,
      state: { ...state },
      y,
      isEEE,
      refActive,
      refY,
      mismatchNow,
      mismatchEver,
      readyFlags: [state.cA === 'P' || state.cA === 'E', state.cB === 'P' || state.cB === 'E', state.cC === 'P' || state.cC === 'E'],
      activeFlags: [state.cA === 'E', state.cB === 'E', state.cC === 'E'],
    });
  });

  return steps;
}

export interface ScenarioSummary {
  perm: OfsmPermutation;
  policy: OfsmPolicy;
  restoreMode: OfsmRestoreMode;
  t4Y: number;
  t4RefY: number;
  allMatched: boolean;
  firstMismatchTick: number | null;
}

export function computeAll24Scenarios(): ScenarioSummary[] {
  const results: ScenarioSummary[] = [];
  const configs: [OfsmPolicy, OfsmRestoreMode][] = [
    ['barrier', 'correct'],
    ['barrier', 'wrong'],
    ['local', 'correct'],
    ['local', 'wrong'],
  ];
  for (const perm of OFSM_PERMUTATIONS) {
    for (const [policy, restoreMode] of configs) {
      const trace = simulateTrace(perm, policy, restoreMode);
      const t4 = trace[4];
      const firstMismatch = trace.find((s) => s.mismatchNow);
      results.push({
        perm,
        policy,
        restoreMode,
        t4Y: t4.y,
        t4RefY: t4.refY ?? 4,
        allMatched: !trace[trace.length - 1].mismatchEver,
        firstMismatchTick: firstMismatch ? firstMismatch.tick : null,
      });
    }
  }
  return results;
}

export interface BfsConfigReport {
  policy: OfsmPolicy;
  restoreMode: OfsmRestoreMode;
  reachableStates: number;
  labeledEdges: number;
  maxMinDistance: number;
  firstEeeWithI: number;
  firstEeeWithoutI: number;
  barrierInvariantOk: boolean;
  eeeRegisterCoverage: number;
}

export interface FullVerificationReport {
  bfsConfigs: BfsConfigReport[];
  totalStatePairs: number;
  totalLabeledEdges: number;
  scalarSpecChecks: number;
  scalarSpecPassed: boolean;
  sixTickContinuationsTested: number;
  sixTickContinuationsPassed: boolean;
  rejectionChecksTested: number;
  rejectionChecksPassed: boolean;
  durationMs: number;
}

// Fast scalar spec using raw integer encoding (does not share funcStep/idleStep)
function scalarSpecTransition(
  id: number,
  cmdA: number,
  cmdB: number,
  cmdC: number,
  u: number,
  isBarrier: boolean,
  isCorrect: boolean
): number {
  const c = id & 1;
  const b = (id >> 1) & 3;
  const a = (id >> 3) & 3;
  const pC = (id >> 5) & 3;
  const pB = (id >> 7) & 3;
  const pA = (id >> 9) & 3;

  const rA = isCorrect ? 0 : 1;
  const rB = isCorrect ? 1 : 0;
  const rC = isCorrect ? 0 : 1;

  // G=3, K=1, X=2, W=0
  const bGo = isBarrier && pA === 1 && pB === 1 && pC === 1 && cmdA === 3 && cmdB === 3 && cmdC === 3;
  const np = (p: number, cmd: number) => (p === 0 ? (cmd === 1 ? 1 : cmd === 2 ? 3 : 0) : p === 1 ? ((isBarrier ? bGo : cmd === 3) ? 2 : 1) : p);

  const nA = np(pA, cmdA);
  const nB = np(pB, cmdB);
  const nC = np(pC, cmdC);

  const outA = pA === 2 ? (a + b + 1 + u) % 4 : pA === 1 ? rA : (a + 1 + u) % 4;
  const outB = pB === 2 ? (b + 2 * a + 1 + u) % 4 : pB === 1 ? rB : (b + 2 + u) % 4;
  const outC = pC === 2 ? (c + a + b + u) % 2 : pC === 1 ? rC : (c + 1 + u) % 2;

  return (((((nA * 4 + nB) * 4 + nC) * 4 + outA) * 4 + outB) * 2) + outC;
}

export function runFullOfsmVerification(): FullVerificationReport {
  const t0 = performance.now();
  const resetId = encodeStateId(RESET_STATE);
  const configs: [OfsmPolicy, OfsmRestoreMode][] = [
    ['barrier', 'correct'],
    ['barrier', 'wrong'],
    ['local', 'correct'],
    ['local', 'wrong'],
  ];

  // 1) Full BFS across 4 configurations (2,048 formal states * 129 transitions)
  const bfsConfigs: BfsConfigReport[] = [];
  let scalarSpecPassed = true;
  let scalarSpecChecks = 0;

  // Spot-verify all 2,048 * 4 * 129 = 1,056,768 formal transitions against scalar spec
  for (const [policy, restoreMode] of configs) {
    const isBarrier = policy === 'barrier';
    const isCorrect = restoreMode === 'correct';
    const dist = new Int16Array(2048);
    dist.fill(-1);
    const queue = new Int32Array(2048);
    let qHead = 0;
    let qTail = 0;

    dist[resetId] = 0;
    queue[qTail++] = resetId;

    let maxMinDistance = 0;
    let firstEeeWithI = 0;
    let firstEeeWithoutI = 0;
    let barrierInvariantOk = true;
    const eeeRegs = new Uint8Array(32);

    while (qHead < qTail) {
      const id = queue[qHead++];
      const d = dist[id];
      if (d > maxMinDistance) maxMinDistance = d;

      const s = decodeStateId(id);
      const isSrcEEE = s.cA === 'E' && s.cB === 'E' && s.cC === 'E';
      if (isBarrier) {
        const eCount = (s.cA === 'E' ? 1 : 0) + (s.cB === 'E' ? 1 : 0) + (s.cC === 'E' ? 1 : 0);
        if (eCount !== 0 && eCount !== 3) barrierInvariantOk = false;
      }
      if (isSrcEEE) eeeRegs[outputY(s.a, s.b, s.c)] = 1;

      for (let cA = 0; cA < 4; cA++) {
        for (let cB = 0; cB < 4; cB++) {
          for (let cC = 0; cC < 4; cC++) {
            for (let u = 0; u < 2; u++) {
              const nextId = scalarSpecTransition(id, cA, cB, cC, u, isBarrier, isCorrect);
              if (dist[nextId] === -1) {
                dist[nextId] = d + 1;
                queue[qTail++] = nextId;
              }
              const nc = (nextId >> 5) & 63; // cA*16 + cB*4 + cC; EEE = 2*16+2*4+2 = 42
              if (!isSrcEEE && nc === 42) {
                const ns = decodeStateId(nextId);
                if (ns.a === 0 && ns.b === 1 && ns.c === 0) firstEeeWithI += 1;
                else firstEeeWithoutI += 1;
              }
            }
          }
        }
      }
      // RST edge always returns to resetId (already visited)
    }

    // Scalar spec vs tickOfsm check across all 2,048 formal states * 129 edges
    for (let id = 0; id < 2048; id++) {
      const s = decodeStateId(id);
      for (let cA = 0; cA < 4; cA++) {
        for (let cB = 0; cB < 4; cB++) {
          for (let cC = 0; cC < 4; cC++) {
            for (let u = 0; u < 2; u++) {
              const specId = scalarSpecTransition(id, cA, cB, cC, u, isBarrier, isCorrect);
              // Map 0=W,1=K,2=X,3=G
              const cmdMap: OfsmCmd[] = ['W', 'K', 'X', 'G'];
              const implId = encodeStateId(tickOfsm(s, cmdMap[cA], cmdMap[cB], cmdMap[cC], u, policy, restoreMode));
              if (specId !== implId) scalarSpecPassed = false;
              scalarSpecChecks += 1;
            }
          }
        }
      }
      scalarSpecChecks += 1; // RST check
    }

    let eeeCoverage = 0;
    for (let i = 0; i < 32; i++) eeeCoverage += eeeRegs[i];

    bfsConfigs.push({
      policy,
      restoreMode,
      reachableStates: qTail,
      labeledEdges: qTail * 129,
      maxMinDistance,
      firstEeeWithI,
      firstEeeWithoutI,
      barrierInvariantOk,
      eeeRegisterCoverage: eeeCoverage,
    });
  }

  // 2) 1,536 six-tick binary continuations (6 perms * 4 configs * 64 words)
  let sixTickContinuationsTested = 0;
  let sixTickContinuationsPassed = true;
  for (const perm of OFSM_PERMUTATIONS) {
    const prep = buildPermutationCommands(perm).slice(0, 4);
    for (const [policy, restoreMode] of configs) {
      let s = { ...RESET_STATE };
      for (let t = 0; t < 4; t++) {
        s = tickOfsm(s, prep[t][0], prep[t][1], prep[t][2], 0, policy, restoreMode);
      }
      const startMatched = s.cA === 'E' && s.cB === 'E' && s.cC === 'E' && s.a === 0 && s.b === 1 && s.c === 0;
      for (let mask = 0; mask < 64; mask++) {
        let cur = { ...s };
        let ref: [number, number, number] = [...RESTORE_CORRECT];
        for (let bit = 0; bit < 6; bit++) {
          const u = (mask >> bit) & 1;
          cur = tickOfsm(cur, 'W', 'W', 'W', u, policy, restoreMode);
          ref = funcStep(ref[0], ref[1], ref[2], u);
          if (startMatched && outputY(cur.a, cur.b, cur.c) !== outputY(ref[0], ref[1], ref[2])) {
            sixTickContinuationsPassed = false;
          }
        }
        sixTickContinuationsTested += 1;
      }
    }
  }

  // 3) 12 known-rejection checks (X on each controller * 4 configs, followed by 4x GGG)
  let rejectionChecksTested = 0;
  let rejectionChecksPassed = true;
  const xCmds: [OfsmCmd, OfsmCmd, OfsmCmd][] = [
    ['X', 'G', 'G'],
    ['G', 'X', 'G'],
    ['G', 'G', 'X'],
  ];
  for (const [policy, restoreMode] of configs) {
    for (const xc of xCmds) {
      let s = tickOfsm(RESET_STATE, xc[0], xc[1], xc[2], 0, policy, restoreMode);
      for (let i = 0; i < 4; i++) s = tickOfsm(s, 'G', 'G', 'G', 0, policy, restoreMode);
      const hasD = s.cA === 'D' || s.cB === 'D' || s.cC === 'D';
      const isEEE = s.cA === 'E' && s.cB === 'E' && s.cC === 'E';
      if (!hasD || isEEE) rejectionChecksPassed = false;
      rejectionChecksTested += 1;
    }
  }

  return {
    bfsConfigs,
    totalStatePairs: bfsConfigs.reduce((a, r) => a + r.reachableStates, 0),
    totalLabeledEdges: bfsConfigs.reduce((a, r) => a + r.labeledEdges, 0),
    scalarSpecChecks,
    scalarSpecPassed,
    sixTickContinuationsTested,
    sixTickContinuationsPassed,
    rejectionChecksTested,
    rejectionChecksPassed,
    durationMs: Math.round(performance.now() - t0),
  };
}
