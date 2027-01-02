import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  advanceWindowCursor,
  calibratePinkGain,
  convergeValue,
  createBandLimitFilter,
  createDeviceLease,
  createProbeScratch,
  createSeededPinkGenerator,
  createWindowCursor,
  getCalibrationBandForMode,
  mixBlockWithLease,
  resetProbeState,
  revokeDeviceLease,
  shouldQuarantineTelemetryFrame,
  shouldResetSeqForNewBoot,
} from '../shared/probeLeaseDsp.ts';
import {
  clampTargetToModeBounds,
  computeFocusBuildupCurve,
  computeSpatialOrbitPositions,
  computeTwoPhaseDurations,
  DEFAULT_PROBE_PERSONALIZATION,
  DEFAULT_TWO_PHASE_SYNC,
  evaluateTwoPhaseCalibration,
  sanitizeProbePersonalization,
  startTwoPhaseCalibration,
} from '../shared/waveProbeContract.ts';
import {
  createAudioVisualInternalState,
  createEmptyAudioVisualDrive,
  DEFAULT_AV_SYNC_PREFS,
  hasSpatialOrbitState,
  sanitizeAvSyncPrefs,
  stepAudioVisualDrive,
} from '../src/services/audioVisualSync.ts';
import { isAudioSourceActive } from '../src/services/audioTelemetryService.ts';

function fillTone(buf, sampleRate, freqHz, amp = 0.4) {
  for (let i = 0; i < buf.length; i += 1) {
    buf[i] = Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amp;
  }
}

function rms(buf) {
  let acc = 0;
  for (let i = 0; i < buf.length; i += 1) acc += buf[i] * buf[i];
  return Math.sqrt(acc / Math.max(1, buf.length));
}

function allZero(arr) {
  for (let i = 0; i < arr.length; i += 1) {
    if (arr[i] !== 0) return false;
  }
  return true;
}

const SAMPLE_RATE = 256;
const BLOCK = 256;
const WINDOW_LEN = 256;
const RAMP = 32;

{
  assert.equal(isAudioSourceActive('SYNTH', 'running', false), true);
  assert.equal(isAudioSourceActive('SYNTH', 'suspended', false), false);
  assert.equal(isAudioSourceActive('MIC', 'closed', false), false);
  assert.equal(isAudioSourceActive('FILE', 'running', false), false);
  assert.equal(isAudioSourceActive('FILE', 'running', true), true);
  assert.equal(isAudioSourceActive('OFF', 'running', true), false);
  console.log('[PASS] Audio source activity follows context and file playback state');
}

{
  const stationary = { azimuthDeg: 0, elevationDeg: 0, spread360Pct: 68, orbitRadiusM: 1.8, transitionMorphPct: 100 };
  assert.equal(hasSpatialOrbitState(null), false);
  assert.equal(hasSpatialOrbitState({}), false);
  assert.equal(hasSpatialOrbitState({ ...stationary, azimuthDeg: NaN }), false);
  assert.equal(hasSpatialOrbitState(stationary), true);
  assert.equal(hasSpatialOrbitState({ ...stationary, azimuthDeg: 359 }), true);
  console.log('[PASS] Missing spatial state is distinct from valid stationary or moving targets');
}

{
  const tmp = mkdtempSync(join(tmpdir(), 'android-assets-test-'));
  try {
    const source = join(tmp, 'source');
    const target = join(tmp, 'target');
    for (const dir of [source, target]) {
      mkdirSync(join(dir, 'assets'), { recursive: true });
      writeFileSync(join(dir, 'index.html'), '<script type="module" src="./assets/app.js"></script><link rel="stylesheet" href="./assets/app.css">');
      writeFileSync(join(dir, 'assets/app.js'), 'export {};');
      writeFileSync(join(dir, 'assets/app.css'), 'body {}');
    }
    const verify = () => spawnSync(process.execPath, ['scripts/verify_android_assets.mjs', source, target]);
    assert.equal(verify().status, 0);
    writeFileSync(join(target, 'assets/app.js'), 'stale');
    assert.notEqual(verify().status, 0);
    for (const dir of [source, target]) rmSync(join(dir, 'assets/app.css'));
    writeFileSync(join(target, 'assets/app.js'), 'export {};');
    assert.notEqual(verify().status, 0);
    console.log('[PASS] Android assets reject stale files and missing referenced styles');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// 1. Mismatch test: wrong deviceId or sessionEpoch - 1 -> zeroed output + LEASE_EPOCH_MISMATCH
{
  const lease = createDeviceLease('eeg-dev-A', 'ble', 1, 1);
  const scratch = createProbeScratch(BLOCK);
  const pink = createSeededPinkGenerator(1337);
  const raw = new Float32Array(BLOCK);
  fillTone(raw, SAMPLE_RATE, 10, 0.35);

  const cal = calibratePinkGain(raw, scratch, lease, SAMPLE_RATE, 1, 40, 12, 0, pink, 0.95);
  assert.equal(cal.valid, true);

  const wrongDevice = mixBlockWithLease(
    raw,
    scratch,
    { ...lease, deviceId: 'eeg-dev-B' },
    cal,
    'pink_mix',
    0,
    WINDOW_LEN,
    RAMP,
    pink
  );
  assert.equal(wrongDevice.reason, 'LEASE_EPOCH_MISMATCH');
  assert.equal(wrongDevice.clipped, false);
  assert.equal(allZero(wrongDevice.samples), true);

  const wrongEpoch = mixBlockWithLease(
    raw,
    scratch,
    { ...lease, sessionEpoch: lease.sessionEpoch - 1 },
    cal,
    'pink_mix',
    0,
    WINDOW_LEN,
    RAMP,
    pink
  );
  assert.equal(wrongEpoch.reason, 'LEASE_EPOCH_MISMATCH');
  assert.equal(wrongEpoch.clipped, false);
  assert.equal(allZero(wrongEpoch.samples), true);
  console.log('[PASS] 1. Mismatch zeroing (wrong deviceId & epoch - 1)');
}

// 2. Unbound / uncalibrated fail-closed guard
{
  const lease = createDeviceLease('eeg-dev-A', 'ble', 1, 0);
  const scratch = createProbeScratch(BLOCK);
  const pink = createSeededPinkGenerator(42);
  const raw = new Float32Array(BLOCK);
  fillTone(raw, SAMPLE_RATE, 10, 0.3);
  const cal = calibratePinkGain(raw, scratch, lease, SAMPLE_RATE, 1, 40, 12, 0, pink, 0.95);

  const inactive = mixBlockWithLease(raw, scratch, { ...lease, active: false }, cal, 'pink_mix', 0, WINDOW_LEN, RAMP, pink);
  assert.equal(inactive.reason, 'UNBOUND_OR_UNCALIBRATED');
  assert.equal(allZero(inactive.samples), true);

  const invalidCal = mixBlockWithLease(raw, scratch, lease, { ...cal, valid: false }, 'unmixed', 0, WINDOW_LEN, RAMP, pink);
  assert.equal(invalidCal.reason, 'UNBOUND_OR_UNCALIBRATED');
  assert.equal(allZero(invalidCal.samples), true);
  console.log('[PASS] 2. Unbound & uncalibrated fail-closed guard');
}

// 3. Disconnect mid-ramp teardown test -> zeroed b[0..6], filter taps, scratch & envelope_closed marker
{
  let lease = createDeviceLease('eeg-dev-A', 'sse-loopback', 10, 0);
  let cursor = createWindowCursor(64, 256, 32, 'pink_mix');
  const scratch = createProbeScratch(64);
  const pink = createSeededPinkGenerator(0xbeef);
  const filter = createBandLimitFilter(SAMPLE_RATE, 1, 40);
  const raw = new Float32Array(64);
  fillTone(raw, SAMPLE_RATE, 10, 0.35);
  const cal = calibratePinkGain(raw, scratch, lease, SAMPLE_RATE, 1, 40, 12, 0, pink, 0.95);

  // Run mid-ramp into pink_mix and push samples through band filter
  for (let i = 0; i < 64; i += 1) filter.process(raw[i]);
  const beforeReset = mixBlockWithLease(raw, scratch, lease, cal, 'pink_mix', 16, 256, 32, pink);
  assert.equal(beforeReset.reason, undefined);
  assert.equal(allZero(beforeReset.samples), false);
  assert.equal(allZero(pink.getTaps()), false);
  assert.equal(allZero(filter.getTaps()), false);

  // Revoke mid-ramp
  const resetOut = resetProbeState(scratch, pink, filter, cursor, lease, 'lease_revoked', 11);
  lease = revokeDeviceLease(lease);
  cursor = resetOut.cursor;

  assert.equal(resetOut.marker.marker, 'envelope_closed');
  assert.equal(resetOut.marker.reason, 'lease_revoked');
  assert.equal(cursor.sampleIdx, 0);
  assert.equal(allZero(pink.getTaps()), true);
  assert.equal(allZero(filter.getTaps()), true);
  assert.equal(allZero(scratch.out), true);
  assert.equal(allZero(scratch.pinkWork), true);
  assert.equal(allZero(scratch.bandWork), true);

  // Subsequent block after revoke must emit zero trailing pink samples
  const afterRevoke = mixBlockWithLease(raw, scratch, lease, cal, 'pink_mix', 16, 256, 32, pink);
  assert.equal(afterRevoke.reason, 'UNBOUND_OR_UNCALIBRATED');
  assert.equal(allZero(afterRevoke.samples), true);
  console.log('[PASS] 3. Mid-ramp disconnect reset & envelope_closed marker');
}

// 4. Spectral & clipping proof across both DELIBERATE (1-40 Hz) and SLEEP (0.5-8 Hz) modes
{
  for (const mode of ['DELIBERATE', 'SLEEP']) {
    const band = getCalibrationBandForMode(mode);
    const lease = createDeviceLease(`dev-${mode}`, 'sse-loopback', 1, 0);
    const scratch = createProbeScratch(BLOCK);
    const pink = createSeededPinkGenerator(mode === 'SLEEP' ? 777 : 999);
    const raw = new Float32Array(BLOCK);
    fillTone(raw, SAMPLE_RATE, mode === 'SLEEP' ? 3.2 : 10.5, mode === 'SLEEP' ? 0.34 : 0.42);
    const targetSnr = mode === 'SLEEP' ? 16 : 12;

    const cal = calibratePinkGain(raw, scratch, lease, SAMPLE_RATE, band.lowHz, band.highHz, targetSnr, 0, pink, 0.95);
    assert.equal(cal.valid, true);
    assert.equal(cal.bandLowHz, band.lowHz);
    assert.equal(cal.bandHighHz, band.highHz);

    const silenceRes = mixBlockWithLease(raw, scratch, lease, cal, 'raw_silence', 0, WINDOW_LEN, RAMP, pink);
    const silenceRms = rms(silenceRes.samples);
    assert.equal(silenceRes.clipped, false);

    const unmixedRes = mixBlockWithLease(raw, scratch, lease, cal, 'unmixed', 0, WINDOW_LEN, RAMP, pink);
    const unmixedRms = rms(unmixedRes.samples);
    assert.equal(unmixedRes.clipped, false);

    const pinkRes = mixBlockWithLease(raw, scratch, lease, cal, 'pink_mix', 0, WINDOW_LEN, RAMP, pink);
    assert.equal(pinkRes.clipped, false);
    assert.equal(pinkRes.samples.buffer, scratch.out.buffer); // Zero-alloc scratch view

    assert.ok(
      silenceRms < unmixedRms * 0.35,
      `Expected silence RMS (${silenceRms}) << unmixed RMS (${unmixedRms}) in ${mode}`
    );
  }
  console.log('[PASS] 4. Per-mode band-limited spectral/clip proof & zero-alloc view');
}

// 5. Extreme SNR headroom test -> clipLimited: true and pre-attenuation (no hard clipping)
{
  const lease = createDeviceLease('eeg-dev-clip', 'ble', 1, 0);
  const scratch = createProbeScratch(BLOCK);
  const pink = createSeededPinkGenerator(2027);
  const raw = new Float32Array(BLOCK);
  fillTone(raw, SAMPLE_RATE, 10, 0.72);
  const cal = calibratePinkGain(raw, scratch, lease, SAMPLE_RATE, 1, 40, -30, 0, pink, 0.95);
  assert.equal(cal.valid, true);
  assert.equal(cal.clipLimited, true);
  assert.ok(cal.achievedSnrDb > cal.targetSnrDb);
  console.log('[PASS] 5. Headroom pre-attenuation sets clipLimited: true');
}

// 6. Monotonic seq & lease quarantine test
{
  const active = createDeviceLease('eeg-dev-1', 'sse-loopback', 1, 1);
  const baseFrame = {
    seq: 10,
    leaseId: active.leaseId,
    deviceId: active.deviceId,
    sessionEpoch: active.sessionEpoch,
    trialIndex: 0,
    condition: 'pink_mix',
    seed: 123,
    targetSnrDb: 12,
    achievedSnrDb: 12,
    clipLimited: false,
    clipped: false,
  };

  assert.equal(shouldQuarantineTelemetryFrame(9, active, baseFrame).quarantined, false);
  assert.equal(shouldQuarantineTelemetryFrame(10, active, baseFrame).reason, 'NON_MONOTONIC_SEQ');
  assert.equal(shouldQuarantineTelemetryFrame(11, active, baseFrame).reason, 'NON_MONOTONIC_SEQ');
  assert.equal(shouldQuarantineTelemetryFrame(9, active, { ...baseFrame, leaseId: '' }).reason, 'MISSING_LEASE_ID');
  assert.equal(
    shouldQuarantineTelemetryFrame(9, active, { ...baseFrame, sessionEpoch: active.sessionEpoch - 1 }).reason,
    'LEASE_EPOCH_MISMATCH'
  );
  assert.equal(
    shouldQuarantineTelemetryFrame(9, active, { ...baseFrame, deviceId: 'rogue-dev' }).reason,
    'LEASE_DEVICE_MISMATCH'
  );
  console.log('[PASS] 6. Monotonic seq & lease/epoch quarantine');
}

// 7. Sample-indexed WindowCursor boundary advancement
{
  let c = createWindowCursor(64, 256, 32, 'raw_silence');
  c = advanceWindowCursor(c, 64);
  assert.equal(c.trialIndex, 0);
  assert.equal(c.condition, 'raw_silence');
  c = advanceWindowCursor(c, 128);
  assert.equal(c.trialIndex, 0);
  assert.equal(c.sampleIdx, 192);
  c = advanceWindowCursor(c, 64);
  assert.equal(c.trialIndex, 1);
  assert.equal(c.sampleIdx, 0);
  assert.equal(c.condition, 'unmixed');
  console.log('[PASS] 7. Sample-boundary WindowCursor advancement');
}

// 8. Single-source-of-truth clampTargetToModeBounds() enforces SLEEP limits & symmetric binaural split
{
  const outOfBoundTarget = {
    carrierHz: 260,
    beatHz: 22,
    harmonicMix: 0.4,
    waveform: 'sawtooth',
    modulationDepth: 0.2,
    synthGlideSec: 0.5,
    bandFrequenciesHz: { delta: 2, theta: 6, alpha: 10, beta: 20, gamma: 40 },
    listening: {
      leftHz: 249,
      rightHz: 271,
      binauralSplitHz: 22,
      filterCutoffHz: 2200,
      filterQ: 5.5,
      subAnchorGain: 0.15,
      shimmerMix: 0.1,
      stereoWidth: 0.5,
      panRateHz: 0.08,
      perceptualTrimDb: 2.5,
      isochronicPulseDepth: 0.1,
      crystallizationPct: 90,
      crystalState: 'LOCKED',
    },
  };

  const sleepReport = clampTargetToModeBounds(outOfBoundTarget, 'SLEEP', 8);
  assert.equal(sleepReport.wasClamped, true);
  assert.ok(sleepReport.carrierHz <= 186, `SLEEP carrier must be <= 186, got ${sleepReport.carrierHz}`);
  assert.ok(sleepReport.rightHz <= 186, `SLEEP rightHz must be <= 186, got ${sleepReport.rightHz}`);
  assert.ok(sleepReport.leftHz >= 55, `SLEEP leftHz must be >= 55, got ${sleepReport.leftHz}`);
  assert.ok(sleepReport.beatHz <= 8, `SLEEP beatHz must be <= 8, got ${sleepReport.beatHz}`);
  assert.ok(sleepReport.filterCutoffHz <= 440, `SLEEP cutoff must be <= 440, got ${sleepReport.filterCutoffHz}`);
  assert.equal(sleepReport.waveform, 'sine');
  assert.ok(sleepReport.perceptualTrimDb <= 0, `SLEEP trimDb must be <= 0, got ${sleepReport.perceptualTrimDb}`);
  assert.ok(
    Math.abs((sleepReport.rightHz - sleepReport.leftHz) - sleepReport.binauralSplitHz) <= 0.05,
    'Binaural split must remain symmetric after ceiling clamp'
  );
  console.log('[PASS] 8. clampTargetToModeBounds() SLEEP bounds, +8Hz trim & symmetric binaural split');
}

// 9. Monotonic overshoot-free convergeValue() clamped strictly inside [min, max]
{
  let cur = 240;
  const target = 148;
  for (let i = 0; i < 40; i += 1) {
    const next = convergeValue(cur, target, 0.28, 96, 186);
    assert.ok(next >= 96 && next <= 186, `convergeValue escaped bounds: ${next}`);
    assert.ok(next <= cur + 1e-9, `convergeValue did not decrease monotonically: ${cur} -> ${next}`);
    assert.ok(next >= target - 1e-9, `convergeValue overshot target: ${next} < ${target}`);
    cur = next;
  }
  assert.ok(Math.abs(cur - target) < 0.01, `Expected convergence to ${target}, got ${cur}`);

  // Check NaN/Infinity fallback stays safe inside bounds
  assert.equal(convergeValue(Number.NaN, 300, 0.5, 96, 186), 186);
  assert.equal(convergeValue(120, Number.NaN, 0.5, 96, 186), 120);
  console.log('[PASS] 9. convergeValue() monotonic overshoot-free bounded convergence');
}

// 10. shouldResetSeqForNewBoot() resets only on genuinely new bootId; same boot quarantines regressed seq
{
  assert.equal(shouldResetSeqForNewBoot(null, 'boot-aaa'), false);
  assert.equal(shouldResetSeqForNewBoot('boot-aaa', 'boot-aaa'), false);
  assert.equal(shouldResetSeqForNewBoot('boot-aaa', ''), false);
  assert.equal(shouldResetSeqForNewBoot('boot-aaa', undefined), false);
  assert.equal(shouldResetSeqForNewBoot('boot-aaa', 'boot-bbb'), true);

  const active = createDeviceLease('eeg-dev-1', 'sse-loopback', 1, 1);
  const frameAfterSameBootRestart = {
    seq: 1,
    leaseId: active.leaseId,
    deviceId: active.deviceId,
    sessionEpoch: active.sessionEpoch,
    trialIndex: 0,
    condition: 'raw_silence',
    seed: 123,
    targetSnrDb: 12,
    achievedSnrDb: 12,
    clipLimited: false,
    clipped: false,
  };
  assert.equal(shouldResetSeqForNewBoot('boot-aaa', 'boot-aaa'), false);
  assert.equal(shouldQuarantineTelemetryFrame(420, active, frameAfterSameBootRestart).reason, 'NON_MONOTONIC_SEQ');
  console.log('[PASS] 10. shouldResetSeqForNewBoot() bootId continuity & same-boot quarantine');
}

// 11. sanitizeProbePersonalization() clamps out-of-range & non-finite inputs safely
{
  const sanitized = sanitizeProbePersonalization({
    complexityPct: 180,
    goalDiversionPct: -25,
    diversionBiasPct: Number.NaN,
    adaptationRatePct: 99.6,
  });
  assert.equal(sanitized.complexityPct, 100);
  assert.equal(sanitized.goalDiversionPct, 0);
  assert.equal(sanitized.diversionBiasPct, DEFAULT_PROBE_PERSONALIZATION.diversionBiasPct);
  assert.equal(sanitized.adaptationRatePct, 100);

  const partial = sanitizeProbePersonalization(
    { goalDiversionPct: 62 },
    { complexityPct: 70, goalDiversionPct: 10, diversionBiasPct: -40, adaptationRatePct: 30 }
  );
  assert.deepEqual(partial, {
    complexityPct: 70,
    goalDiversionPct: 62,
    diversionBiasPct: -40,
    adaptationRatePct: 30,
    spatialSpreadPct: DEFAULT_PROBE_PERSONALIZATION.spatialSpreadPct,
    orbitSpeedPct: DEFAULT_PROBE_PERSONALIZATION.orbitSpeedPct,
    tensionDensityPct: DEFAULT_PROBE_PERSONALIZATION.tensionDensityPct,
    focusBuildupPct: DEFAULT_PROBE_PERSONALIZATION.focusBuildupPct,
  });
  console.log('[PASS] 11. sanitizeProbePersonalization() clamps bounds & merges partials');
}

// 12. Extreme complexity + goal diversion stays strictly inside SLEEP bounds
{
  const extremeSleepTarget = {
    carrierHz: 174 * 1.18,
    beatHz: 7.4 * 1.35,
    harmonicMix: 0.72,
    waveform: 'triangle',
    modulationDepth: 0.42,
    synthGlideSec: 0.75,
    bandFrequenciesHz: { delta: 2, theta: 6, alpha: 10, beta: 20, gamma: 40 },
    listening: {
      leftHz: 200,
      rightHz: 210,
      binauralSplitHz: 10,
      filterCutoffHz: 920,
      filterQ: 2.6,
      subAnchorGain: 0.4,
      shimmerMix: 0.38,
      stereoWidth: 1,
      panRateHz: 0.36,
      perceptualTrimDb: -5.5,
      isochronicPulseDepth: 0.44,
      crystallizationPct: 60,
      crystalState: 'CONVERGING',
    },
  };
  const bounded = clampTargetToModeBounds(extremeSleepTarget, 'SLEEP', 8);
  assert.ok(bounded.carrierHz <= 186);
  assert.ok(bounded.rightHz <= 186);
  assert.ok(bounded.beatHz <= 8);
  assert.ok(bounded.filterCutoffHz <= 440);
  assert.equal(bounded.waveform, 'sine');
  assert.equal(bounded.wasClamped, true);
  console.log('[PASS] 12. Extreme personalization stays strictly inside SLEEP bounds');
}

// 13. computeSpatialOrbitPositions() keeps L/R antipodal around 360° and collapses mono-safe at 0% spread
{
  const mono = computeSpatialOrbitPositions(145, 22, 0, 2.2);
  assert.equal(mono.left.x, 0);
  assert.equal(mono.right.x, 0);
  assert.equal(mono.left.z, -1);
  assert.equal(mono.right.z, -1);

  for (const az of [0, 45, 90, 180, 270, 330]) {
    const orbit = computeSpatialOrbitPositions(az, 18, 100, 2.0);
    // Exact antipodal symmetry keeps combined binaural pair balanced around listener head
    assert.ok(Math.abs(orbit.left.x + orbit.right.x) < 0.01, `X not antipodal at ${az}°`);
    assert.ok(Math.abs(orbit.left.y + orbit.right.y) < 0.01, `Y not antipodal at ${az}°`);
    assert.ok(Math.abs(orbit.left.z + orbit.right.z) < 0.01, `Z not antipodal at ${az}°`);
    assert.ok(orbit.shimmer.y > 0.1, `Shimmer should stay elevated above carrier plane at ${az}°`);
  }
  console.log('[PASS] 13. 360° HRTF orbit antipodal symmetry & mono-safe collapse');
}

// 14. spatialSpreadPct & orbitSpeedPct sanitization clamps cleanly inside [0, 100]
{
  const sp = sanitizeProbePersonalization({ spatialSpreadPct: 145, orbitSpeedPct: -12 });
  assert.equal(sp.spatialSpreadPct, 100);
  assert.equal(sp.orbitSpeedPct, 0);
  const def = sanitizeProbePersonalization({});
  assert.equal(def.spatialSpreadPct, DEFAULT_PROBE_PERSONALIZATION.spatialSpreadPct);
  assert.equal(def.orbitSpeedPct, DEFAULT_PROBE_PERSONALIZATION.orbitSpeedPct);
  console.log('[PASS] 14. spatialSpreadPct & orbitSpeedPct sanitization bounds');
}

// 15. sanitizeAvSyncPrefs() clamps intensity & preserves valid booleans
{
  const s = sanitizeAvSyncPrefs({ intensityPct: 185, orbitCameraLock: false, laneOverlayEnabled: 'yes' });
  assert.equal(s.intensityPct, 100);
  assert.equal(s.orbitCameraLock, false);
  assert.equal(s.laneOverlayEnabled, DEFAULT_AV_SYNC_PREFS.laneOverlayEnabled);
  console.log('[PASS] 15. sanitizeAvSyncPrefs() clamps bounds & ignores invalid types');
}

// 16. stepAudioVisualDrive() tracks antipodal L/R poles, detects onsets, and damps safely in SLEEP mode
{
  const drive = createEmptyAudioVisualDrive();
  const internal = createAudioVisualInternalState();
  const makeProbe = (probeMode, az = 90) => ({
    running: true,
    probeMode,
    weights: { delta: 0.35, theta: 0.25, alpha: 0.2, beta: 0.12, gamma: 0.08 },
    target: {
      beatHz: 6.0,
      listening: {
        azimuthDeg: az,
        elevationDeg: 10,
        spread360Pct: 100,
        orbitRadiusM: 2.0,
        transitionMorphPct: 80,
      },
    },
  });
  const loudFrame = {
    source: 'SYNTH',
    active: true,
    rmsDb: -10,
    clipping: false,
    bands: [
      { value: 0.92 }, { value: 0.88 }, { value: 0.6 },
      { value: 0.55 }, { value: 0.48 }, { value: 0.44 }, { value: 0.38 },
    ],
  };

  for (let i = 0; i < 20; i += 1) {
    stepAudioVisualDrive(drive, internal, loudFrame, makeProbe('DELIBERATE', 90), 0.016, 1000 + i * 16, DEFAULT_AV_SYNC_PREFS);
  }
  assert.equal(drive.active, true);
  assert.ok(drive.bass > 0.4, `Expected strong bass drive, got ${drive.bass}`);
  assert.ok(drive.onset > 0.05, `Expected transient onset detection, got ${drive.onset}`);
  assert.ok(Math.abs(drive.leftX + drive.rightX) < 0.02, 'Projected L/R X must stay antipodal');
  assert.ok(Math.abs(drive.leftZ + drive.rightZ) < 0.02, 'Projected L/R Z must stay antipodal');

  const deliberateGain = drive.gain;
  for (let i = 0; i < 60; i += 1) {
    stepAudioVisualDrive(drive, internal, loudFrame, makeProbe('SLEEP', 90), 0.016, 2000 + i * 16, DEFAULT_AV_SYNC_PREFS);
  }
  assert.ok(drive.gain < deliberateGain, 'SLEEP mode must softly damp visual lane gain');
  console.log('[PASS] 16. stepAudioVisualDrive() onset trigger, antipodal projection & SLEEP damping');
}

// 17. 2-phase audio sync calibration transitions cleanly PHASE1_QUIESCE -> PHASE2_LOCK -> SYNCED
{
  const delibDur = computeTwoPhaseDurations('mode_switch', 'DELIBERATE', 50);
  const sleepDur = computeTwoPhaseDurations('mode_switch', 'SLEEP', 50);
  assert.ok(sleepDur.phase1Ms > delibDur.phase1Ms, 'SLEEP Phase 1 must be gentler/longer than DELIBERATE');
  assert.ok(sleepDur.phase2Ms > delibDur.phase2Ms, 'SLEEP Phase 2 must be gentler/longer than DELIBERATE');

  const t0 = 10000;
  const started = startTwoPhaseCalibration(DEFAULT_TWO_PHASE_SYNC, {
    reason: 'mode_switch',
    fromLabel: 'Deliberate',
    toLabel: 'Sleep',
    modeId: 'SLEEP',
    adaptationRatePct: 50,
    freqErrorHz: 112.5,
    loudnessDeltaDb: 5.5,
    nowMs: t0,
  });
  assert.equal(started.stage, 'PHASE1_QUIESCE');
  assert.equal(started.phase1Committed, false);
  assert.equal(started.phase2Verified, false);

  const p1Mid = evaluateTwoPhaseCalibration(started, t0 + started.phase1DurationMs * 0.5, 80);
  const p1End = evaluateTwoPhaseCalibration(started, t0 + started.phase1DurationMs * 0.98, 70);
  assert.equal(p1Mid.stage, 'PHASE1_QUIESCE');
  assert.equal(p1Mid.phase1Committed, false);
  assert.ok(p1Mid.envelopeGain < 1 && p1Mid.envelopeGain >= 0.68, `Expected P1 dip in [0.68, 1), got ${p1Mid.envelopeGain}`);
  assert.ok(p1End.envelopeGain < p1Mid.envelopeGain, `Expected P1 to descend toward valley: ${p1Mid.envelopeGain} -> ${p1End.envelopeGain}`);
  assert.ok(p1Mid.cutoffDamp < 1 && p1Mid.cutoffDamp >= 0.66, `Expected P1 cutoff damp in [0.66, 1), got ${p1Mid.cutoffDamp}`);
  assert.ok(p1Mid.spatialBlend < 1 && p1Mid.spatialBlend >= 0.5, `Expected P1 spatial blend in [0.5, 1), got ${p1Mid.spatialBlend}`);

  const p2Mid = evaluateTwoPhaseCalibration(started, t0 + started.phase1DurationMs + started.phase2DurationMs * 0.5, 22);
  assert.equal(p2Mid.stage, 'PHASE2_LOCK');
  assert.equal(p2Mid.phase1Committed, true);
  assert.equal(p2Mid.phase2Verified, false);
  assert.ok(p2Mid.envelopeGain > p1End.envelopeGain && p2Mid.envelopeGain <= 1, 'P2 must bloom smoothly upward from P1 valley');

  const synced = evaluateTwoPhaseCalibration(started, t0 + started.phase1DurationMs + started.phase2DurationMs + 25, 0.2);
  assert.equal(synced.stage, 'SYNCED');
  assert.equal(synced.phase1Committed, true);
  assert.equal(synced.phase2Verified, true);
  assert.equal(synced.envelopeGain, 1);
  assert.equal(synced.cutoffDamp, 1);
  assert.equal(synced.spatialBlend, 1);
  assert.equal(synced.overallPct, 100);
  assert.equal(synced.completedCount, 1);

  // Re-evaluating a completed SYNCED state must not double-increment completedCount
  const syncedAgain = evaluateTwoPhaseCalibration(synced, t0 + 99999, 0);
  assert.equal(syncedAgain.completedCount, 1);

  // Bypass when enabled: false
  const bypassed = startTwoPhaseCalibration(
    { ...DEFAULT_TWO_PHASE_SYNC, enabled: false },
    { reason: 'profile_switch', fromLabel: 'Headphones', toLabel: 'Speakers', modeId: 'DELIBERATE', nowMs: t0 }
  );
  assert.equal(bypassed.stage, 'IDLE');
  assert.equal(bypassed.envelopeGain, 1);
  console.log('[PASS] 17. 2-phase audio sync calibration quintic P1->P2->SYNCED, SLEEP scaling & bypass');
}

// 18. stepAudioVisualDrive() suppresses onset flashes during PHASE1_QUIESCE and blooms cleanly in P2
{
  const drive = createEmptyAudioVisualDrive();
  const internal = createAudioVisualInternalState();
  const loudFrame = {
    source: 'SYNTH',
    active: true,
    rmsDb: -8,
    clipping: false,
    bands: [
      { value: 0.95 }, { value: 0.92 }, { value: 0.7 },
      { value: 0.65 }, { value: 0.6 }, { value: 0.55 }, { value: 0.5 },
    ],
  };
  const p1Probe = {
    running: true,
    probeMode: 'DELIBERATE',
    weights: { delta: 0.2, theta: 0.2, alpha: 0.3, beta: 0.2, gamma: 0.1 },
    target: {
      beatHz: 10.5,
      listening: { azimuthDeg: 45, elevationDeg: 8, spread360Pct: 80, orbitRadiusM: 1.8, transitionMorphPct: 72 },
    },
    syncCalibration: {
      ...DEFAULT_TWO_PHASE_SYNC,
      stage: 'PHASE1_QUIESCE',
      overallPct: 24,
      envelopeGain: 0.72,
      cutoffDamp: 0.68,
    },
  };
  for (let i = 0; i < 15; i += 1) {
    stepAudioVisualDrive(drive, internal, loudFrame, p1Probe, 0.016, 3000 + i * 16, DEFAULT_AV_SYNC_PREFS);
  }
  assert.equal(drive.syncCalPhase, 1);
  assert.equal(drive.onset, 0, 'PHASE1_QUIESCE must suppress transient onset flashes');

  const p2Probe = {
    ...p1Probe,
    syncCalibration: {
      ...DEFAULT_TWO_PHASE_SYNC,
      stage: 'PHASE2_LOCK',
      overallPct: 76,
      envelopeGain: 0.92,
      cutoffDamp: 0.9,
    },
  };
  stepAudioVisualDrive(drive, internal, loudFrame, p2Probe, 0.016, 3600, DEFAULT_AV_SYNC_PREFS);
  assert.equal(drive.syncCalPhase, 2);
  console.log('[PASS] 18. stepAudioVisualDrive() P1 onset suppression & P2 phase tracking');
}

// 19. computeFocusBuildupCurve() smooths round bloom, tapers exit, clamps SLEEP <= 0.34, and bounds tension/buildup inputs
{
  const bounds = sanitizeProbePersonalization({ tensionDensityPct: 160, focusBuildupPct: -15 });
  assert.equal(bounds.tensionDensityPct, 100);
  assert.equal(bounds.focusBuildupPct, 0);

  const bStart = computeFocusBuildupCurve(0.0, 90, 75, 'DELIBERATE');
  const bMid = computeFocusBuildupCurve(0.42, 90, 75, 'DELIBERATE');
  const bPeak = computeFocusBuildupCurve(0.84, 90, 75, 'DELIBERATE');
  const bExit = computeFocusBuildupCurve(0.99, 90, 75, 'DELIBERATE');
  assert.ok(
    bStart.focusBuildupNorm < bMid.focusBuildupNorm && bMid.focusBuildupNorm < bPeak.focusBuildupNorm,
    `Expected monotonic rise in DELIBERATE: ${bStart.focusBuildupNorm} -> ${bMid.focusBuildupNorm} -> ${bPeak.focusBuildupNorm}`
  );
  assert.ok(
    bExit.focusBuildupNorm < bPeak.focusBuildupNorm,
    `Expected exit taper before boundary: ${bPeak.focusBuildupNorm} -> ${bExit.focusBuildupNorm}`
  );
  assert.ok(
    bStart.tensionDensityNorm < bPeak.tensionDensityNorm,
    `Expected tension density to swell with buildup: ${bStart.tensionDensityNorm} -> ${bPeak.tensionDensityNorm}`
  );

  const sleepPeak = computeFocusBuildupCurve(0.84, 100, 100, 'SLEEP');
  assert.ok(sleepPeak.tensionDensityNorm <= 0.34, `SLEEP tensionDensityNorm must stay <= 0.34, got ${sleepPeak.tensionDensityNorm}`);
  assert.ok(sleepPeak.focusBuildupNorm <= 0.55, `SLEEP focusBuildupNorm must stay <= 0.55, got ${sleepPeak.focusBuildupNorm}`);

  const zeroTension = computeFocusBuildupCurve(0.5, 0, 0, 'DELIBERATE');
  assert.equal(zeroTension.tensionDensityNorm, 0, '0% tensionDensityPct must yield 0 tensionDensityNorm');
  console.log('[PASS] 19. computeFocusBuildupCurve() monotonic rise, exit taper & SLEEP ceiling');
}

// 20. TTS adapter safe fallback contract when no AndroidTts bridge / speechSynthesis exists
{
  const { hasAndroidTtsBridge, getNativeTtsStatus, listLocalTtsVoices, stopLocalTts } = await import('../src/services/localAssistantEngine.ts');
  assert.equal(hasAndroidTtsBridge(), false);
  assert.equal(getNativeTtsStatus(), null);
  assert.deepEqual(listLocalTtsVoices(), []);
  assert.doesNotThrow(() => stopLocalTts());
  console.log('[PASS] 20. TTS bridge adapter safe fallback without window.AndroidTts');
}

console.log('ALL_PASS3_ADVERSARIAL_CHECKS_OK');
