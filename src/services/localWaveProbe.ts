import {
  WAVE_LISTENING_PROFILES,
  WAVE_PROBE_LOCK_BOUNDS,
  WAVE_ROUND_PRESETS,
  getListeningProfileSpec,
  getProbeModeSpec,
  type ListeningProfileId,
  type ProbeModeId,
  type WaveProbeSnapshot,
} from '../../shared/waveProbeContract';

/**
 * Self-contained, backend-free wave probe snapshot used when /api/wave-probe is unreachable
 * (e.g. the Android WebView shell or a static Pages deploy). Targets come straight from the
 * shared preset/mode/profile contract, so the synth stays inside the same locked bounds.
 * It carries no lease or telemetry frame: those only exist with the authoritative server.
 */
export function buildLocalProbeSnapshot(
  probeMode: ProbeModeId = 'DELIBERATE',
  listeningProfile: ListeningProfileId = WAVE_LISTENING_PROFILES[0].id,
  nowMs: number = Date.now(),
): WaveProbeSnapshot {
  const mode = getProbeModeSpec(probeMode);
  const profile = getListeningProfileSpec(listeningProfile);
  const allowed = WAVE_ROUND_PRESETS.filter((p) => mode.allowedRoundIds.includes(p.id));
  const roundIndex = Math.max(0, WAVE_ROUND_PRESETS.indexOf(allowed[0] ?? WAVE_ROUND_PRESETS[0]));
  const preset = WAVE_ROUND_PRESETS[roundIndex];

  const carrierHz = Math.min(mode.maxCarrierHz, preset.baseCarrierHz);
  const beatHz = Math.min(probeMode === 'SLEEP' ? 8 : 44, preset.baseBeatHz);
  const binauralSplitHz = beatHz * profile.binauralFactor * mode.binauralScale;
  const harmonicMix = preset.baseHarmonicMix;

  return {
    running: true,
    autonomousSync: false,
    probeMode,
    listeningProfile,
    cycleIndex: 0,
    roundIndex,
    roundId: preset.id,
    roundLabel: preset.label,
    roundDescription: preset.description,
    dominantBand: preset.dominantBand,
    phaseRad: 0,
    roundProgressPct: 0,
    roundDurationMs: preset.durationMs * mode.durationMultiplier,
    updatedAtIso: new Date(nowMs).toISOString(),
    uptimeMs: 0,
    digestSha256: 'local-offline',
    weights: preset.weights,
    target: {
      carrierHz,
      beatHz,
      harmonicMix,
      waveform: mode.forceSineWaveform ? 'sine' : preset.waveform,
      modulationDepth: preset.modulationDepth,
      synthGlideSec: mode.synthGlideSec,
      bandFrequenciesHz: { delta: 2, theta: 6, alpha: 10.5, beta: 20, gamma: 38 },
      listening: {
        leftHz: carrierHz - binauralSplitHz / 2,
        rightHz: carrierHz + binauralSplitHz / 2,
        binauralSplitHz,
        filterCutoffHz: Math.min(mode.maxCutoffHz, preset.baseCutoffHz * mode.cutoffScale * profile.filterScale),
        filterQ: preset.baseFilterQ * mode.filterQScale,
        subAnchorGain: 0.12 * mode.subScale * profile.subScale,
        shimmerMix: 0.1 * mode.shimmerScale * profile.shimmerScale,
        stereoWidth: Math.min(1, profile.stereoWidthBase * mode.widthScale),
        panRateHz: 0.05 * mode.panRateScale,
        perceptualTrimDb: Math.min(0, mode.modeTrimDb - 2),
        isochronicPulseDepth: Math.min(1, preset.modulationDepth * profile.pulseScale * mode.pulseScale),
        crystallizationPct: 0,
        crystalState: 'HOLDING',
      },
    },
    bounds: WAVE_PROBE_LOCK_BOUNDS,
    history: [],
  };
}
