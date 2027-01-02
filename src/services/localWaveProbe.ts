import {
  DEFAULT_PROBE_PERSONALIZATION,
  WAVE_PROBE_LOCK_BOUNDS,
  WAVE_ROUND_PRESETS,
  computeFocusBuildupCurve,
  getListeningProfileSpec,
  getProbeModeSpec,
  isListeningProfileId,
  isProbeModeId,
  isWaveRoundId,
  sanitizeProbePersonalization,
  type ListeningProfileId,
  type ProbeModeId,
  type ProbePersonalization,
  type WaveBandWeights,
  type WaveProbeHistoryEntry,
  type WaveProbeSnapshot,
} from '../../shared/waveProbeContract';

/**
 * Backend-free wave probe. Mirrors the server's control surface (advance / select / mode /
 * listening profile / personalization / run / autonomous) so the UI keeps working when
 * /api/wave-probe is unreachable (Android WebView shell, static Pages deploy). Targets come from
 * the shared preset contract, so the synth stays inside the same locked bounds. No lease or
 * telemetry frame exists locally; those require the authoritative server.
 */
export interface LocalProbeState {
  probeMode: ProbeModeId;
  listeningProfile: ListeningProfileId;
  roundIndex: number;
  cycleIndex: number;
  running: boolean;
  autonomousSync: boolean;
  roundStartedAtMs: number;
  bootAtMs: number;
  personalization: ProbePersonalization;
  history: WaveProbeHistoryEntry[];
}

const HISTORY_LIMIT = 12;

function allowedIndices(mode: ProbeModeId): number[] {
  const allowed = getProbeModeSpec(mode).allowedRoundIds;
  const idx = WAVE_ROUND_PRESETS.map((p, i) => (allowed.includes(p.id) ? i : -1)).filter((i) => i >= 0);
  return idx.length > 0 ? idx : [0];
}

export function createLocalProbeState(
  nowMs: number,
  seed?: {
    probeMode?: ProbeModeId;
    listeningProfile?: ListeningProfileId;
    personalization?: ProbePersonalization;
    autonomousSync?: boolean;
  },
): LocalProbeState {
  const probeMode = seed?.probeMode ?? 'DELIBERATE';
  return {
    probeMode,
    listeningProfile: seed?.listeningProfile ?? 'CRYSTAL_AUTONOMOUS',
    roundIndex: allowedIndices(probeMode)[0],
    cycleIndex: 0,
    running: true,
    autonomousSync: seed?.autonomousSync ?? true,
    roundStartedAtMs: nowMs,
    bootAtMs: nowMs,
    personalization: sanitizeProbePersonalization(seed?.personalization, DEFAULT_PROBE_PERSONALIZATION),
    history: [],
  };
}

function roundDurationMs(state: LocalProbeState): number {
  const preset = WAVE_ROUND_PRESETS[state.roundIndex];
  return Math.max(1000, preset.durationMs * getProbeModeSpec(state.probeMode).durationMultiplier);
}

function closeRound(state: LocalProbeState, nowMs: number): WaveProbeHistoryEntry[] {
  const preset = WAVE_ROUND_PRESETS[state.roundIndex];
  const entry: WaveProbeHistoryEntry = {
    cycleIndex: state.cycleIndex,
    roundIndex: state.roundIndex,
    roundId: preset.id,
    roundLabel: preset.label,
    dominantBand: preset.dominantBand,
    carrierHz: preset.baseCarrierHz,
    beatHz: preset.baseBeatHz,
    waveform: preset.waveform,
    crystallizationPct: state.autonomousSync ? 100 : 0,
    probeMode: state.probeMode,
    listeningProfile: state.listeningProfile,
    timestampIso: new Date(nowMs).toISOString(),
    digestSha256: 'local',
  };
  return [entry, ...state.history].slice(0, HISTORY_LIMIT);
}

function moveToRound(state: LocalProbeState, index: number, nowMs: number): LocalProbeState {
  const order = allowedIndices(state.probeMode);
  const wrapped = order.indexOf(index) <= order.indexOf(state.roundIndex) && index !== state.roundIndex;
  return {
    ...state,
    history: closeRound(state, nowMs),
    roundIndex: index,
    cycleIndex: wrapped ? state.cycleIndex + 1 : state.cycleIndex,
    roundStartedAtMs: nowMs,
  };
}

function advance(state: LocalProbeState, nowMs: number): LocalProbeState {
  const order = allowedIndices(state.probeMode);
  const pos = order.indexOf(state.roundIndex);
  return moveToRound(state, order[(pos + 1) % order.length], nowMs);
}

/** Applies a /cycle-style action. Throws an Error with a user-facing message on invalid input. */
export function applyLocalProbeAction(
  state: LocalProbeState,
  body: Record<string, unknown>,
  nowMs: number,
): LocalProbeState {
  const action = typeof body.action === 'string' ? body.action : 'advance';
  switch (action) {
    case 'advance':
      return advance(state, nowMs);
    case 'select': {
      if (typeof body.roundId !== 'string' || !isWaveRoundId(body.roundId)) {
        throw new Error('Invalid roundId.');
      }
      const roundId = body.roundId;
      if (!getProbeModeSpec(state.probeMode).allowedRoundIds.includes(roundId)) {
        throw new Error('That round is unavailable in the current mode.');
      }
      return moveToRound(state, WAVE_ROUND_PRESETS.findIndex((p) => p.id === roundId), nowMs);
    }
    case 'toggle_running':
      return { ...state, running: !state.running, roundStartedAtMs: nowMs };
    case 'toggle_autonomous':
      return { ...state, autonomousSync: !state.autonomousSync };
    case 'set_mode': {
      if (typeof body.probeMode !== 'string' || !isProbeModeId(body.probeMode)) {
        throw new Error('Invalid probeMode.');
      }
      const order = allowedIndices(body.probeMode);
      return {
        ...state,
        history: closeRound(state, nowMs),
        probeMode: body.probeMode,
        roundIndex: order.includes(state.roundIndex) ? state.roundIndex : order[0],
        roundStartedAtMs: nowMs,
      };
    }
    case 'set_listening_profile': {
      if (typeof body.listeningProfile !== 'string' || !isListeningProfileId(body.listeningProfile)) {
        throw new Error('Invalid listeningProfile.');
      }
      return { ...state, listeningProfile: body.listeningProfile };
    }
    case 'set_personalization': {
      const incoming = body.personalization;
      if (!incoming || typeof incoming !== 'object') throw new Error('Invalid personalization payload.');
      return {
        ...state,
        personalization: sanitizeProbePersonalization(
          incoming as Partial<Record<keyof ProbePersonalization, unknown>>,
          state.personalization,
        ),
      };
    }
    default:
      return state;
  }
}

/** Advances rounds automatically when the current round's duration has elapsed. */
export function tickLocalProbe(state: LocalProbeState, nowMs: number): LocalProbeState {
  if (!state.running) return state;
  return nowMs - state.roundStartedAtMs >= roundDurationMs(state) ? advance(state, nowMs) : state;
}

function breathedWeights(base: WaveBandWeights, phase: number): WaveBandWeights {
  const w = {
    delta: base.delta * (1 + 0.12 * Math.sin(phase)),
    theta: base.theta * (1 + 0.12 * Math.sin(phase + 1.3)),
    alpha: base.alpha * (1 + 0.12 * Math.sin(phase + 2.6)),
    beta: base.beta * (1 + 0.12 * Math.sin(phase + 3.9)),
    gamma: base.gamma * (1 + 0.12 * Math.sin(phase + 5.2)),
  };
  const sum = w.delta + w.theta + w.alpha + w.beta + w.gamma || 1;
  return {
    delta: w.delta / sum,
    theta: w.theta / sum,
    alpha: w.alpha / sum,
    beta: w.beta / sum,
    gamma: w.gamma / sum,
  };
}

export function buildLocalProbeSnapshot(state: LocalProbeState, nowMs: number): WaveProbeSnapshot {
  const mode = getProbeModeSpec(state.probeMode);
  const profile = getListeningProfileSpec(state.listeningProfile);
  const preset = WAVE_ROUND_PRESETS[state.roundIndex];
  const sleep = state.probeMode === 'SLEEP';
  const p = state.personalization;

  const durationMs = roundDurationMs(state);
  const progress = state.running ? Math.min(1, (nowMs - state.roundStartedAtMs) / durationMs) : 0;
  const uptimeMs = nowMs - state.bootAtMs;
  const phaseRad = ((uptimeMs / 1000) * mode.phaseStepRad * 3.5) % (Math.PI * 2);
  const weights = breathedWeights(preset.weights, phaseRad);

  const complexity = p.complexityPct / 100;
  const diversion = p.goalDiversionPct / 100;
  const bias = p.diversionBiasPct / 100;
  const divDir = Math.abs(bias) > 0.05 ? bias : Math.sin(phaseRad * 0.38);
  const complexityMult = 0.75 + complexity * 0.75;

  const carrierHz = Math.max(
    96,
    Math.min(
      mode.maxCarrierHz,
      preset.baseCarrierHz +
        (Math.sin(phaseRad) * preset.baseCarrierHz * (sleep ? 0.008 : 0.018) +
          (weights.gamma - weights.delta) * (sleep ? 5 : 14)) * complexityMult +
        preset.baseCarrierHz * diversion * (sleep ? 0.08 : 0.18) * divDir,
    ),
  );
  const maxBeatHz = sleep ? 8 : 44;
  const beatHz = Math.max(
    1.5,
    Math.min(
      maxBeatHz,
      preset.baseBeatHz +
        (Math.cos(phaseRad * 0.7) * (sleep ? 0.2 : 0.45) + (weights.beta + weights.gamma) * (sleep ? 0.4 : 1.2)) *
          complexityMult +
        preset.baseBeatHz * diversion * (sleep ? 0.2 : 0.35) * divDir,
    ),
  );
  const cutoffHz = Math.max(
    220,
    Math.min(
      mode.maxCutoffHz,
      preset.baseCutoffHz * mode.cutoffScale * profile.filterScale +
        preset.baseCutoffHz * diversion * (sleep ? 0.16 : 0.28) * divDir,
    ),
  );

  const binauralSplitHz = Math.min(beatHz, beatHz * profile.binauralFactor * mode.binauralScale);
  const spread = (p.spatialSpreadPct ?? 68) / 100;

  // Mirrors server.ts computeListeningParams orbit math (server phase advances once per 250 ms tick)
  const orbitPhase = (uptimeMs / 250) * mode.phaseStepRad;
  const orbitSpeedNorm = (p.orbitSpeedPct ?? 36) / 100;
  const maxModeSpread = sleep ? 72 : 100;
  const spread360Pct = profile.binauralFactor <= 0.005
    ? 0
    : Number(Math.max(0, Math.min(maxModeSpread, (0.28 + spread * 0.72) * profile.stereoWidthBase * mode.widthScale * 115)).toFixed(1));
  const orbitRateFactor = (sleep ? 0.28 : 0.75) + orbitSpeedNorm * (sleep ? 0.65 : 1.85);
  const azimuthDeg = Number(((((orbitPhase * orbitRateFactor * 180) / Math.PI) % 360) + 360) % 360).toFixed(1);
  const elevationDeg = Number((Math.sin(orbitPhase * 0.43) * (sleep ? 14 : 34) * (spread360Pct / 100)).toFixed(1));
  const orbitRadiusM = Number(
    Math.max(1.05, Math.min(3.1, 1.15 + (spread360Pct / 100) * 1.45 + (weights.alpha - weights.delta) * 0.35)).toFixed(2),
  );
  const smoother = (x: number) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * t * (t * (t * 6 - 15) + 10);
  };
  const edge = 0.26;
  const morphNorm = progress < edge
    ? 0.78 + 0.22 * smoother(progress / edge)
    : progress > 1 - edge
      ? 0.8 + 0.2 * smoother((1 - progress) / edge)
      : 1;
  const focusCurve = computeFocusBuildupCurve(progress, p.focusBuildupPct ?? 40, p.tensionDensityPct ?? 28, state.probeMode);
  const crystallizationPct = state.autonomousSync ? Math.round(progress * 100) : 0;

  return {
    running: state.running,
    autonomousSync: state.autonomousSync,
    probeMode: state.probeMode,
    listeningProfile: state.listeningProfile,
    cycleIndex: state.cycleIndex,
    roundIndex: state.roundIndex,
    roundId: preset.id,
    roundLabel: preset.label,
    roundDescription: preset.description,
    dominantBand: preset.dominantBand,
    phaseRad,
    roundProgressPct: Math.round(progress * 100),
    roundDurationMs: durationMs,
    updatedAtIso: new Date(nowMs).toISOString(),
    uptimeMs,
    digestSha256: 'local-offline',
    weights,
    target: {
      carrierHz,
      beatHz,
      harmonicMix: Math.min(0.9, preset.baseHarmonicMix * complexityMult),
      waveform: mode.forceSineWaveform ? 'sine' : preset.waveform,
      modulationDepth: Math.min(1, preset.modulationDepth * complexityMult),
      synthGlideSec: mode.synthGlideSec,
      bandFrequenciesHz: { delta: 2, theta: 6, alpha: 10.5, beta: 20, gamma: 38 },
      listening: {
        leftHz: carrierHz - binauralSplitHz / 2,
        rightHz: carrierHz + binauralSplitHz / 2,
        binauralSplitHz,
        filterCutoffHz: cutoffHz,
        filterQ: Math.min(2.6, Math.max(0.5, preset.baseFilterQ * mode.filterQScale * complexityMult)),
        subAnchorGain: 0.12 * mode.subScale * profile.subScale,
        shimmerMix: 0.1 * mode.shimmerScale * profile.shimmerScale,
        stereoWidth: Math.min(1, profile.stereoWidthBase * mode.widthScale * (0.6 + spread * 0.6)),
        panRateHz: 0.05 * mode.panRateScale * (0.5 + (p.orbitSpeedPct ?? 36) / 50),
        perceptualTrimDb: Math.max(-14, Math.min(0, mode.modeTrimDb - 2)),
        isochronicPulseDepth: Math.min(1, preset.modulationDepth * profile.pulseScale * mode.pulseScale),
        crystallizationPct,
        azimuthDeg: Number(azimuthDeg),
        elevationDeg,
        spread360Pct,
        orbitRadiusM,
        transitionMorphPct: Number((morphNorm * 100).toFixed(1)),
        tensionDensityNorm: focusCurve.tensionDensityNorm,
        focusBuildupNorm: focusCurve.focusBuildupNorm,
        crystalState: !state.autonomousSync ? 'HOLDING' : crystallizationPct >= 100 ? 'LOCKED' : 'CONVERGING',
      },
    },
    bounds: WAVE_PROBE_LOCK_BOUNDS,
    history: state.history,
    personalization: p,
  };
}
