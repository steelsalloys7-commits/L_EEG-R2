import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  WAVE_PROBE_LOCK_BOUNDS,
  WAVE_ROUND_PRESETS,
  getListeningProfileSpec,
  getProbeModeSpec,
  isListeningProfileId,
  isProbeModeId,
  isWaveRoundId,
  type ListeningProfileId,
  type ProbeModeId,
  type WaveBandKey,
  type WaveBandWeights,
  type WaveProbeHistoryEntry,
  type WaveProbeListeningParams,
  type WaveProbeSnapshot,
  type WaveRoundId,
} from './shared/waveProbeContract.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Opt-in cross-origin allowlist for /api/wave-probe (comma-separated origins). Empty = same-origin only.
const PROBE_CORS_ORIGINS = new Set(
  (process.env.PROBE_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

// ---------------------------------------------------------------------------
// Async Backend Wave-Round Probe Daemon (Autonomous Crystallized Sync)
// ---------------------------------------------------------------------------

const TICK_MS = 250;
const MAX_HISTORY = 16;

interface ProbeState {
  running: boolean;
  autonomousSync: boolean;
  probeMode: ProbeModeId;
  listeningProfile: ListeningProfileId;
  startedAtMs: number;
  roundStartedAtMs: number;
  cycleIndex: number;
  roundIndex: number;
  phaseRad: number;
  history: WaveProbeHistoryEntry[];
  clients: Set<Response>;
  timer: NodeJS.Timeout | null;
}

const probe: ProbeState = {
  running: true,
  autonomousSync: true,
  probeMode: 'DELIBERATE',
  listeningProfile: 'CRYSTAL_AUTONOMOUS',
  startedAtMs: Date.now(),
  roundStartedAtMs: Date.now(),
  cycleIndex: 1,
  roundIndex: 0,
  phaseRad: 0,
  history: [],
  clients: new Set<Response>(),
  timer: null,
};

function computeDigest(payload: string): string {
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

function normalizeWeights(w: WaveBandWeights): WaveBandWeights {
  const sum = w.delta + w.theta + w.alpha + w.beta + w.gamma || 1;
  return {
    delta: Number((w.delta / sum).toFixed(4)),
    theta: Number((w.theta / sum).toFixed(4)),
    alpha: Number((w.alpha / sum).toFixed(4)),
    beta: Number((w.beta / sum).toFixed(4)),
    gamma: Number((w.gamma / sum).toFixed(4)),
  };
}

function findDominantBand(w: WaveBandWeights): WaveBandKey {
  const entries: Array<[WaveBandKey, number]> = [
    ['delta', w.delta],
    ['theta', w.theta],
    ['alpha', w.alpha],
    ['beta', w.beta],
    ['gamma', w.gamma],
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0][0];
}

function computeListeningParams(
  carrierHz: number,
  beatHz: number,
  breathed: WaveBandWeights,
  phase: number,
  progress: number,
  baseCutoffHz: number,
  baseFilterQ: number,
  modulationDepth: number,
  waveform: 'sine' | 'triangle' | 'sawtooth',
  profileId: ListeningProfileId,
  modeId: ProbeModeId
): WaveProbeListeningParams {
  const spec = getListeningProfileSpec(profileId);
  const mode = getProbeModeSpec(modeId);

  // Autonomous crystallization curve: eases rapidly into harmonic lock during each round
  const eased = 1 - Math.pow(1 - Math.min(1, progress * 1.45), 2.4);
  const microRipple = Math.sin(phase * 1.2) * (1 - eased) * (modeId === 'SLEEP' ? 1.8 : 4.5);
  const rawCrystal = probe.autonomousSync
    ? 44 + eased * 55.4 - Math.abs(microRipple)
    : 88 + Math.sin(phase * 0.4) * 3.5;
  const crystallizationPct = Number(Math.max(0, Math.min(99.8, rawCrystal)).toFixed(1));
  const crystalState: WaveProbeListeningParams['crystalState'] = !probe.autonomousSync
    ? 'HOLDING'
    : crystallizationPct >= 88
      ? 'LOCKED'
      : 'CONVERGING';

  // Stereo binaural split scaled by active listening profile & probe mode
  const binauralSplitHz = Number((beatHz * spec.binauralFactor * mode.binauralScale).toFixed(2));
  const leftHz = Number(Math.max(55, carrierHz - binauralSplitHz / 2).toFixed(2));
  const rightHz = Number(Math.min(1200, carrierHz + binauralSplitHz / 2).toFixed(2));

  // Warmth low-pass filter breathes smoothly with alpha/gamma energy without harsh buzz
  const energyLift = breathed.gamma * 420 + breathed.beta * 180 - breathed.delta * 140;
  const cutoffBreath = Math.sin(phase * 0.55) * (modeId === 'SLEEP' ? 32 : 95);
  const filterCutoffHz = Math.round(
    Math.max(
      220,
      Math.min(mode.maxCutoffHz, (baseCutoffHz + energyLift + cutoffBreath) * spec.filterScale * mode.cutoffScale)
    )
  );
  const filterQ = Number(
    Math.max(
      0.55,
      Math.min(3.8, (baseFilterQ + (crystallizationPct / 100) * 0.65 + Math.cos(phase * 0.5) * 0.18) * mode.filterQScale)
    ).toFixed(2)
  );

  // Warm grounding sub-octave + airy crystalline fifth shimmer
  const subAnchorGain = Number(
    Math.max(0.05, Math.min(0.4, (0.14 + breathed.delta * 0.14 + breathed.theta * 0.08) * spec.subScale * mode.subScale)).toFixed(3)
  );
  const shimmerMix = Number(
    Math.max(0.02, Math.min(0.34, (0.10 + breathed.alpha * 0.12 + breathed.gamma * 0.09) * spec.shimmerScale * mode.shimmerScale)).toFixed(3)
  );

  // Stereo width & slow pan drift for comfortable spatial movement
  const stereoWidth = Number(
    Math.max(0, Math.min(1, (spec.stereoWidthBase + Math.sin(phase * 0.35) * 0.06) * mode.widthScale)).toFixed(2)
  );
  const panRateHz = Number(
    Math.max(0.025, Math.min(0.24, (0.06 + (breathed.beta + breathed.gamma) * 0.14) * mode.panRateScale)).toFixed(3)
  );

  // Equal-loudness attenuation + extra overnight attenuation in Sleep mode
  const waveTrimDb = waveform === 'sawtooth' ? -3.8 : waveform === 'triangle' ? -1.4 : 0;
  const pitchTrimDb = -Math.max(0, (carrierHz - 140) / 140) * 1.4;
  const perceptualTrimDb = Number(Math.max(-14.0, Math.min(0, waveTrimDb + pitchTrimDb + mode.modeTrimDb)).toFixed(2));

  // Smooth isochronic pulse depth scaled for speakers vs headphones & Sleep gentleness
  const isochronicPulseDepth = Number(
    Math.max(0.02, Math.min(0.42, modulationDepth * spec.pulseScale * mode.pulseScale)).toFixed(3)
  );

  return {
    leftHz,
    rightHz,
    binauralSplitHz,
    filterCutoffHz,
    filterQ,
    subAnchorGain,
    shimmerMix,
    stereoWidth,
    panRateHz,
    perceptualTrimDb,
    isochronicPulseDepth,
    crystallizationPct,
    crystalState,
  };
}

function getEffectiveRoundDurationMs(presetDurationMs: number, modeId: ProbeModeId): number {
  return Math.round(presetDurationMs * getProbeModeSpec(modeId).durationMultiplier);
}

function buildSnapshot(nowMs = Date.now()): WaveProbeSnapshot {
  const mode = getProbeModeSpec(probe.probeMode);
  const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
  const roundDurationMs = getEffectiveRoundDurationMs(preset.durationMs, probe.probeMode);
  const elapsedInRound = Math.max(0, nowMs - probe.roundStartedAtMs);
  const progress = Math.min(1, elapsedInRound / roundDurationMs);
  const phase = probe.phaseRad;

  const breathed = normalizeWeights({
    delta: Math.max(0.01, preset.weights.delta + Math.sin(phase * 0.5) * 0.03),
    theta: Math.max(0.01, preset.weights.theta + Math.sin(phase * 0.8 + 0.9) * 0.035),
    alpha: Math.max(0.01, preset.weights.alpha + Math.sin(phase * 1.1 + 1.8) * 0.04),
    beta: Math.max(0.01, preset.weights.beta + Math.sin(phase * 1.4 + 2.7) * 0.035),
    gamma: Math.max(0.01, preset.weights.gamma + Math.sin(phase * 1.9 + 3.6) * 0.03),
  });

  const dominantBand = findDominantBand(breathed);
  const waveform = mode.forceSineWaveform ? 'sine' : preset.waveform;

  // Authoritative carrier & beat frequency computed solely by the backend daemon
  const carrierDriftHz =
    Math.sin(phase) * (preset.baseCarrierHz * (probe.probeMode === 'SLEEP' ? 0.008 : 0.018)) +
    (breathed.gamma - breathed.delta) * (probe.probeMode === 'SLEEP' ? 5.0 : 14.0);
  const carrierHz = Number(Math.max(96, Math.min(mode.maxCarrierHz, preset.baseCarrierHz + carrierDriftHz)).toFixed(2));
  const beatDriftHz = Math.cos(phase * 0.7) * (probe.probeMode === 'SLEEP' ? 0.2 : 0.45) + (breathed.beta + breathed.gamma) * (probe.probeMode === 'SLEEP' ? 0.4 : 1.2);
  const rawBeatHz = preset.baseBeatHz + beatDriftHz;
  const beatHz = Number(Math.max(1.5, Math.min(probe.probeMode === 'SLEEP' ? 8.0 : 44.0, rawBeatHz)).toFixed(2));
  const harmonicMix = Number(
    Math.max(0.06, Math.min(0.72, preset.baseHarmonicMix + Math.sin(phase * 0.6) * 0.06) * (probe.probeMode === 'SLEEP' ? 0.45 : 1.0)).toFixed(3)
  );
  const modulationDepth = Number(
    Math.max(0.04, Math.min(0.4, preset.modulationDepth + Math.cos(phase * 0.9) * 0.03)).toFixed(3)
  );

  const listening = computeListeningParams(
    carrierHz,
    beatHz,
    breathed,
    phase,
    progress,
    preset.baseCutoffHz,
    preset.baseFilterQ,
    modulationDepth,
    waveform,
    probe.listeningProfile,
    probe.probeMode
  );

  const bandFrequenciesHz: WaveBandWeights = {
    delta: Number((1.5 + breathed.delta * 2.5).toFixed(2)),
    theta: Number((4.0 + breathed.theta * 4.0).toFixed(2)),
    alpha: Number((8.0 + breathed.alpha * 5.0).toFixed(2)),
    beta: Number((13.0 + breathed.beta * 17.0).toFixed(2)),
    gamma: Number((30.0 + breathed.gamma * 15.0).toFixed(2)),
  };

  const updatedAtIso = new Date(nowMs).toISOString();
  const digestSha256 = computeDigest(
    `${probe.cycleIndex}|${probe.roundIndex}|${preset.id}|${probe.probeMode}|${probe.listeningProfile}|${carrierHz}|${beatHz}|${listening.filterCutoffHz}|${listening.crystallizationPct}`
  );

  return {
    running: probe.running,
    autonomousSync: probe.autonomousSync,
    probeMode: probe.probeMode,
    listeningProfile: probe.listeningProfile,
    cycleIndex: probe.cycleIndex,
    roundIndex: probe.roundIndex,
    roundId: preset.id,
    roundLabel: preset.label,
    roundDescription: preset.description,
    dominantBand,
    phaseRad: Number(phase.toFixed(4)),
    roundProgressPct: Number((progress * 100).toFixed(1)),
    roundDurationMs,
    updatedAtIso,
    uptimeMs: nowMs - probe.startedAtMs,
    digestSha256,
    weights: breathed,
    target: {
      carrierHz,
      beatHz,
      harmonicMix,
      waveform,
      modulationDepth,
      synthGlideSec: mode.synthGlideSec,
      bandFrequenciesHz,
      listening,
    },
    bounds: WAVE_PROBE_LOCK_BOUNDS,
    history: probe.history,
  };
}

function recordRoundHistory(snapshot: WaveProbeSnapshot) {
  const latest = probe.history[0];
  if (
    latest &&
    latest.cycleIndex === snapshot.cycleIndex &&
    latest.roundIndex === snapshot.roundIndex &&
    latest.digestSha256 === snapshot.digestSha256
  ) {
    return;
  }
  probe.history.unshift({
    cycleIndex: snapshot.cycleIndex,
    roundIndex: snapshot.roundIndex,
    roundId: snapshot.roundId,
    roundLabel: snapshot.roundLabel,
    dominantBand: snapshot.dominantBand,
    carrierHz: snapshot.target.carrierHz,
    beatHz: snapshot.target.beatHz,
    waveform: snapshot.target.waveform,
    crystallizationPct: snapshot.target.listening.crystallizationPct,
    probeMode: snapshot.probeMode,
    listeningProfile: snapshot.listeningProfile,
    timestampIso: snapshot.updatedAtIso,
    digestSha256: snapshot.digestSha256,
  });
  if (probe.history.length > MAX_HISTORY) {
    probe.history.length = MAX_HISTORY;
  }
}

const MAX_CLIENT_BACKLOG_BYTES = 64 * 1024;

function broadcastSnapshot(snapshot: WaveProbeSnapshot) {
  if (probe.clients.size === 0) return;
  const frame = `event: wave_round\ndata: ${JSON.stringify(snapshot)}\n\n`;
  for (const res of probe.clients) {
    if (res.writableEnded || res.destroyed) {
      probe.clients.delete(res);
      continue;
    }
    if (res.writableLength > MAX_CLIENT_BACKLOG_BYTES) {
      probe.clients.delete(res);
      res.destroy();
      continue;
    }
    if (res.writableNeedDrain) continue;
    try {
      res.write(frame);
    } catch {
      probe.clients.delete(res);
    }
  }
}

function advanceRound(targetRoundId?: WaveRoundId, nowMs = Date.now()) {
  const mode = getProbeModeSpec(probe.probeMode);
  const closingSnap = buildSnapshot(nowMs);
  recordRoundHistory(closingSnap);

  if (targetRoundId) {
    const idx = WAVE_ROUND_PRESETS.findIndex((p) => p.id === targetRoundId);
    if (idx >= 0) {
      probe.roundIndex = idx;
    }
  } else {
    // Advance only through rounds permitted by the active probe mode (Sleep keeps delta/theta)
    const allowedIndices = mode.allowedRoundIds
      .map((id) => WAVE_ROUND_PRESETS.findIndex((p) => p.id === id))
      .filter((i) => i >= 0);
    const pos = allowedIndices.indexOf(probe.roundIndex);
    const nextPos = pos >= 0 ? (pos + 1) % allowedIndices.length : 0;
    probe.roundIndex = allowedIndices[nextPos] ?? 0;
    if (nextPos === 0) {
      probe.cycleIndex += 1;
    }
  }
  probe.roundStartedAtMs = nowMs;
  const nextSnap = buildSnapshot(nowMs);
  broadcastSnapshot(nextSnap);
  return nextSnap;
}

function startProbeLoop() {
  if (probe.timer) return;
  recordRoundHistory(buildSnapshot());

  probe.timer = setInterval(() => {
    if (!probe.running) return;
    const nowMs = Date.now();
    const mode = getProbeModeSpec(probe.probeMode);
    const preset = WAVE_ROUND_PRESETS[probe.roundIndex] ?? WAVE_ROUND_PRESETS[0];
    const effectiveDurationMs = getEffectiveRoundDurationMs(preset.durationMs, probe.probeMode);
    probe.phaseRad = (probe.phaseRad + mode.phaseStepRad) % (Math.PI * 2000);

    // Advance automatically across mode-permitted wave rounds when autonomousSync is enabled
    if (probe.autonomousSync && nowMs - probe.roundStartedAtMs >= effectiveDurationMs) {
      advanceRound(undefined, nowMs);
      return;
    }

    broadcastSnapshot(buildSnapshot(nowMs));
  }, TICK_MS);
  probe.timer.unref?.();
}

// ---------------------------------------------------------------------------
// Express App & Vite Integration
// ---------------------------------------------------------------------------

async function createServer() {
  startProbeLoop();
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.use('/api/wave-probe', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && PROBE_CORS_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.headers['access-control-request-private-network'] === 'true') {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
      }
      if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
      }
    }
    next();
  });

  app.get('/api/wave-probe/health', (_req: Request, res: Response) => {
    const snap = buildSnapshot();
    res.json({
      ok: true,
      running: snap.running,
      autonomousSync: snap.autonomousSync,
      probeMode: snap.probeMode,
      listeningProfile: snap.listeningProfile,
      cycleIndex: snap.cycleIndex,
      roundId: snap.roundId,
      carrierHz: snap.target.carrierHz,
      beatHz: snap.target.beatHz,
      filterCutoffHz: snap.target.listening.filterCutoffHz,
      perceptualTrimDb: snap.target.listening.perceptualTrimDb,
      crystallizationPct: snap.target.listening.crystallizationPct,
      digestSha256: snap.digestSha256,
      connectedClients: probe.clients.size,
    });
  });

  app.get('/api/wave-probe/state', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildSnapshot());
  });

  app.get('/api/wave-probe/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write('retry: 2500\n\n');
    probe.clients.add(res);
    res.write(`event: wave_round\ndata: ${JSON.stringify(buildSnapshot())}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 15000);
    keepAlive.unref?.();

    req.on('close', () => {
      clearInterval(keepAlive);
      probe.clients.delete(res);
    });
  });

  app.post('/api/wave-probe/cycle', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      action?: unknown;
      roundId?: unknown;
      listeningProfile?: unknown;
      probeMode?: unknown;
    };
    const action = typeof body.action === 'string' ? body.action : 'advance';

    if (action === 'select') {
      if (typeof body.roundId !== 'string' || !isWaveRoundId(body.roundId)) {
        res.status(400).json({
          error: 'Invalid roundId. Only server-defined wave-round combinations are permitted.',
        });
        return;
      }
      const mode = getProbeModeSpec(probe.probeMode);
      if (!mode.allowedRoundIds.includes(body.roundId)) {
        res.status(400).json({
          error: `Round ${body.roundId} is unavailable in ${mode.label} mode. Switch to Deliberate Focus to use higher-frequency bands.`,
        });
        return;
      }
      const next = advanceRound(body.roundId);
      res.json(next);
      return;
    }

    if (action === 'set_mode') {
      if (typeof body.probeMode !== 'string' || !isProbeModeId(body.probeMode)) {
        res.status(400).json({
          error: 'Invalid probeMode. Allowed: DELIBERATE, SLEEP.',
        });
        return;
      }
      const closingSnap = buildSnapshot();
      recordRoundHistory(closingSnap);
      probe.probeMode = body.probeMode;
      const mode = getProbeModeSpec(probe.probeMode);
      const currentRound = WAVE_ROUND_PRESETS[probe.roundIndex];
      if (!currentRound || !mode.allowedRoundIds.includes(currentRound.id)) {
        const fallbackIdx = WAVE_ROUND_PRESETS.findIndex((p) => p.id === mode.allowedRoundIds[0]);
        probe.roundIndex = fallbackIdx >= 0 ? fallbackIdx : 0;
      }
      probe.roundStartedAtMs = Date.now();
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'set_listening_profile') {
      if (typeof body.listeningProfile !== 'string' || !isListeningProfileId(body.listeningProfile)) {
        res.status(400).json({
          error: 'Invalid listeningProfile. Allowed: CRYSTAL_AUTONOMOUS, HEADPHONE_BINAURAL, SPEAKER_ISOCRON, SOFT_AMBIENT.',
        });
        return;
      }
      probe.listeningProfile = body.listeningProfile;
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'toggle_autonomous') {
      probe.autonomousSync = !probe.autonomousSync;
      if (probe.autonomousSync) {
        probe.roundStartedAtMs = Date.now();
      }
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    if (action === 'advance') {
      const next = advanceRound();
      res.json(next);
      return;
    }

    if (action === 'toggle_running') {
      probe.running = !probe.running;
      if (probe.running) {
        probe.roundStartedAtMs = Date.now();
      }
      const next = buildSnapshot();
      broadcastSnapshot(next);
      res.json(next);
      return;
    }

    res.status(400).json({
      error: 'Unsupported action. Allowed: advance, select, set_mode, toggle_running, toggle_autonomous, set_listening_profile.',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[wave-probe] Server listening on http://0.0.0.0:${PORT} (mode=${IS_PROD ? 'prod' : 'dev'})`);
  });
}

createServer().catch((err) => {
  console.error('[wave-probe] Failed to start server:', err);
  process.exit(1);
});
