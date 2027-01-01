import assert from 'node:assert/strict';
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
  DEFAULT_PROBE_PERSONALIZATION,
  sanitizeProbePersonalization,
} from '../shared/waveProbeContract.ts';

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

console.log('ALL_PASS3_ADVERSARIAL_CHECKS_OK');
