import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyLocalProbeAction,
  buildLocalProbeSnapshot,
  createLocalProbeState,
  tickLocalProbe,
  type LocalProbeState,
} from '../services/localWaveProbe';
import {
  clampTrimOffsetHz,
  DEFAULT_PROBE_PERSONALIZATION,
  DEFAULT_TWO_PHASE_SYNC,
  evaluateTwoPhaseCalibration,
  sanitizeProbePersonalization,
  startTwoPhaseCalibration,
  type ListeningProfileId,
  type ProbeContinuityState,
  type ProbeModeId,
  type ProbePersonalization,
  type TwoPhaseSyncCalibration,
  type WaveProbeSnapshot,
  type WaveRoundId,
} from '../../shared/waveProbeContract';
import {
  shouldQuarantineTelemetryFrame,
  shouldResetSeqForNewBoot,
  type DeviceLease,
  type LeaseState,
  type ProbeLifecycleState,
} from '../../shared/probeLeaseDsp';
import {
  AudioSourceMode,
  AudioEngineDiagnostics,
  AudioTelemetryEngine,
  AudioTelemetryFrame,
  AudioTelemetrySnapshot,
  createAudioTelemetryEngine,
  downloadAudioTelemetryCsv,
  downloadAudioTelemetryJson,
  EMPTY_TELEMETRY_FRAME,
  frameToSnapshot,
  isMicCaptureSupported,
  isWebAudioSupported,
} from '../services/audioTelemetryService';
import {
  createAudioVisualInternalState,
  createEmptyAudioVisualDrive,
  DEFAULT_AV_SYNC_PREFS,
  sanitizeAvSyncPrefs,
  stepAudioVisualDrive,
  type AudioVisualDrive,
  type AudioVisualSyncPrefs,
} from '../services/audioVisualSync';

export const MAX_AUDIO_HISTORY_SAMPLES = 180;
const PERSONALIZATION_STORAGE_KEY = 'sy4-probe-personalization-v1';
const AV_SYNC_STORAGE_KEY = 'sy4-av-sync-v1';

/** LOCAL = backend unreachable; the in-browser probe engine is driving the synth. */
export type ProbeConnectionStatus = 'CONNECTING' | 'LIVE' | 'LOCAL' | 'OFFLINE';

type FrameListener = (frame: AudioTelemetryFrame) => void;
type VisualDriveListener = (drive: AudioVisualDrive) => void;

export interface AudioTelemetryController {
  source: AudioSourceMode;
  frame: AudioTelemetryFrame;
  errorMsg: string | null;
  sampleCount: number;
  // Backend Wave-Round Probe (authoritative synth clock)
  probeStatus: ProbeConnectionStatus;
  probeState: WaveProbeSnapshot | null;
  probeError: string | null;
  // Additive three-state lease & lifecycle separation (zero breaking renames)
  assignedDeviceId: string | null;
  leaseState: LeaseState;
  probeLifecycleState: ProbeLifecycleState;
  continuityState: ProbeContinuityState;
  quarantinedFrames: number;
  trimOffsetHz: number; // clamped strictly to [-8, +8] Hz
  personalization: ProbePersonalization;
  // User-permitted monitor & micro-trim controls
  monitorEnabled: boolean;
  monitorGain: number;
  fileName: string | null;
  filePlaying: boolean;
  webAudioOk: boolean;
  micOk: boolean;
  getDiagnostics: () => AudioEngineDiagnostics | null;
  setTrimOffsetHz: (hz: number) => void;
  setPersonalization: (patch: Partial<ProbePersonalization>) => void;
  resetPersonalization: () => void;
  setMonitorEnabled: (enabled: boolean) => void;
  toggleMonitor: () => void;
  setMonitorGain: (gain: number) => void;
  startSynth: () => Promise<void>;
  startMic: () => Promise<void>;
  startFile: (file: File) => Promise<void>;
  toggleFilePlay: () => Promise<void>;
  stop: () => void;
  advanceProbeRound: () => Promise<void>;
  selectProbeRound: (roundId: WaveRoundId) => Promise<void>;
  toggleProbeRunning: () => Promise<void>;
  setProbeMode: (modeId: ProbeModeId) => Promise<void>;
  setListeningProfile: (profileId: ListeningProfileId) => Promise<void>;
  toggleAutonomousSync: () => Promise<void>;
  clearError: () => void;
  clearLog: () => void;
  exportCsv: () => void;
  exportJson: () => void;
  subscribeFrame: (listener: FrameListener) => () => void;
  // Additive Audio-Visual lane sync bridge (zero re-render 60 FPS drive)
  avSyncPrefs: AudioVisualSyncPrefs;
  setAvSyncPrefs: (patch: Partial<AudioVisualSyncPrefs>) => void;
  toggleAvSync: () => void;
  visualDriveRef: React.MutableRefObject<AudioVisualDrive>;
  subscribeVisualDrive: (listener: VisualDriveListener) => () => void;
  // Additive 2-phase audio sync calibration across modality/settings transitions
  syncCalibration: TwoPhaseSyncCalibration;
  recalibrateAudioSync: () => Promise<void>;
  toggleTwoPhaseSync: () => Promise<void>;
}

/**
 * Single shared Web Audio telemetry controller interconnected directly with the Express
 * async Wave-Round Probe (/api/wave-probe/stream SSE + /api/wave-probe/state + /cycle).
 *
 * Synth frequency, waveform, harmonic mix, and beat modulation are locked to the backend
 * probe — users cannot freely override them, only apply bounded micro-trim (+/-8 Hz),
 * switch/advance server-defined wave rounds, or control monitor mute/volume.
 */
export function useAudioTelemetry(): AudioTelemetryController {
  const engineRef = useRef<AudioTelemetryEngine | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastUiPushRef = useRef<number>(0);
  const lastHistoryPushRef = useRef<number>(0);
  const historyRef = useRef<AudioTelemetrySnapshot[]>([]);
  const listenersRef = useRef<Set<FrameListener>>(new Set());
  const visualListenersRef = useRef<Set<VisualDriveListener>>(new Set());
  const visualDriveRef = useRef<AudioVisualDrive>(createEmptyAudioVisualDrive());
  const visualInternalRef = useRef(createAudioVisualInternalState());
  const lastDriveStepMsRef = useRef<number>(0);

  const [source, setSource] = useState<AudioSourceMode>('OFF');
  const [frame, setFrame] = useState<AudioTelemetryFrame>(EMPTY_TELEMETRY_FRAME);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(0);

  // Backend Wave-Round Probe live state
  const [probeStatus, setProbeStatus] = useState<ProbeConnectionStatus>('CONNECTING');
  const [probeState, setProbeState] = useState<WaveProbeSnapshot | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [assignedDeviceId, setAssignedDeviceId] = useState<string | null>(null);
  const [leaseState, setLeaseState] = useState<LeaseState>('idle');
  const [probeLifecycleState, setProbeLifecycleState] = useState<ProbeLifecycleState>('stopped');
  const [continuityState, setContinuityState] = useState<ProbeContinuityState>('HOLDING');
  const [quarantinedFrames, setQuarantinedFrames] = useState<number>(0);
  const [syncCalibration, setSyncCalibration] = useState<TwoPhaseSyncCalibration>({
    ...DEFAULT_TWO_PHASE_SYNC,
  });

  const lastSeqRef = useRef<number>(0);
  const lastBootIdRef = useRef<string | null>(null);
  const lastFrameAtMsRef = useRef<number>(0);
  const activeLeaseRef = useRef<DeviceLease | null>(null);
  const syncCalibrationRef = useRef<TwoPhaseSyncCalibration>({ ...DEFAULT_TWO_PHASE_SYNC });
  syncCalibrationRef.current = syncCalibration;

  // Strictly bounded user trim + personalization + monitor state (synth starts silently muted)
  const [trimOffsetHz, setTrimOffsetHzState] = useState<number>(0);
  const [personalization, setPersonalizationState] = useState<ProbePersonalization>(() => {
    if (typeof window === 'undefined') return { ...DEFAULT_PROBE_PERSONALIZATION };
    try {
      const raw = window.localStorage.getItem(PERSONALIZATION_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PROBE_PERSONALIZATION };
      return sanitizeProbePersonalization(JSON.parse(raw) as Partial<ProbePersonalization>);
    } catch {
      return { ...DEFAULT_PROBE_PERSONALIZATION };
    }
  });
  const [monitorEnabled, setMonitorEnabled] = useState<boolean>(false);
  const [monitorGain, setMonitorGain] = useState<number>(0.12);
  const [avSyncPrefs, setAvSyncPrefsState] = useState<AudioVisualSyncPrefs>(() => {
    if (typeof window === 'undefined') return { ...DEFAULT_AV_SYNC_PREFS };
    try {
      const raw = window.localStorage.getItem(AV_SYNC_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_AV_SYNC_PREFS };
      return sanitizeAvSyncPrefs(JSON.parse(raw) as Partial<AudioVisualSyncPrefs>);
    } catch {
      return { ...DEFAULT_AV_SYNC_PREFS };
    }
  });

  // File state
  const [fileName, setFileName] = useState<string | null>(null);
  const [filePlaying, setFilePlaying] = useState<boolean>(false);

  const webAudioOk = isWebAudioSupported();
  const micOk = isMicCaptureSupported();

  // Keep latest values accessible inside SSE handler without tearing down EventSource
  const sourceRef = useRef<AudioSourceMode>('OFF');
  const trimRef = useRef<number>(0);
  const personalizationRef = useRef<ProbePersonalization>(personalization);
  const personalizationTimerRef = useRef<number | null>(null);
  const monitorEnabledRef = useRef<boolean>(false);
  const monitorGainRef = useRef<number>(0.12);
  const avSyncPrefsRef = useRef<AudioVisualSyncPrefs>(avSyncPrefs);

  sourceRef.current = source;
  trimRef.current = trimOffsetHz;
  personalizationRef.current = personalization;
  monitorEnabledRef.current = monitorEnabled;
  monitorGainRef.current = monitorGain;
  avSyncPrefsRef.current = avSyncPrefs;

  const localProbeRef = useRef<LocalProbeState | null>(null);
  const localTimerRef = useRef<number | null>(null);

  const publishLocalProbe = useCallback(() => {
    const current = localProbeRef.current;
    if (!current) return null;
    const now = Date.now();
    const next = tickLocalProbe(current, now);
    localProbeRef.current = next;
    const snap = buildLocalProbeSnapshot(next, now);
    const cal = evaluateTwoPhaseCalibration(syncCalibrationRef.current, now);
    syncCalibrationRef.current = cal;
    latestProbeSnapRef.current = snap;
    lastFrameAtMsRef.current = now;
    if (sourceRef.current === 'SYNTH' && engineRef.current) {
      engineRef.current.applyProbeTarget({
        target: snap.target,
        trimOffsetHz: trimRef.current,
        monitorEnabled: monitorEnabledRef.current,
        monitorGain: monitorGainRef.current,
        probeMode: snap.probeMode,
        syncCalibration: cal,
      });
    }
    setProbeState(snap);
    setSyncCalibration(cal);
    setProbeStatus('LOCAL');
    setContinuityState('LOCKED');
    setProbeError('Backend wave probe offline — running on the local probe engine.');
    return snap;
  }, []);

  const enterLocalProbe = useCallback(() => {
    if (!localProbeRef.current) {
      const last = latestProbeSnapRef.current;
      localProbeRef.current = createLocalProbeState(Date.now(), {
        probeMode: last?.probeMode,
        listeningProfile: last?.listeningProfile,
        personalization: personalizationRef.current,
        autonomousSync: last?.autonomousSync,
      });
    }
    if (localTimerRef.current === null) {
      localTimerRef.current = window.setInterval(publishLocalProbe, 250);
    }
    return publishLocalProbe();
  }, [publishLocalProbe]);

  const exitLocalProbe = useCallback(() => {
    localProbeRef.current = null;
    if (localTimerRef.current !== null) {
      window.clearInterval(localTimerRef.current);
      localTimerRef.current = null;
    }
  }, []);

  useEffect(() => exitLocalProbe, [exitLocalProbe]);

  const setTrimOffsetHz = useCallback((hz: number) => {
    setTrimOffsetHzState(clampTrimOffsetHz(hz));
  }, []);

  const setAvSyncPrefs = useCallback((patch: Partial<AudioVisualSyncPrefs>) => {
    setAvSyncPrefsState((prev) => {
      const next = sanitizeAvSyncPrefs(patch, prev);
      avSyncPrefsRef.current = next;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(AV_SYNC_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  }, []);

  const toggleAvSync = useCallback(() => {
    setAvSyncPrefs({ enabled: !avSyncPrefsRef.current.enabled });
  }, [setAvSyncPrefs]);

  // Create Web Audio engine once & dispose cleanly on app unmount
  useEffect(() => {
    const engine = createAudioTelemetryEngine(2048);
    engineRef.current = engine;
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const nativeProbeActiveRef = useRef<boolean>(false);

  // Bridge live frames from the native Android foreground ProbeCaptureService when present.
  // Regular browsers (no window.AndroidProbe) skip this path completely.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bridge = (window as unknown as {
      AndroidProbe?: {
        latestFrame?: () => string;
        isRunning?: () => boolean;
      };
    }).AndroidProbe;
    if (!bridge || typeof bridge.latestFrame !== 'function') return;

    const handleNativeFrame = (ev: Event) => {
      const detail = (ev as CustomEvent<AudioTelemetryFrame>).detail;
      if (!detail || !Array.isArray(detail.bands) || detail.bands.length !== 7) return;
      // Do not overwrite active Web Audio SYNTH/FILE playback if user explicitly selected one.
      if (sourceRef.current === 'SYNTH' || sourceRef.current === 'FILE') return;
      nativeProbeActiveRef.current = true;
      if (sourceRef.current !== 'MIC') {
        setSource('MIC');
      }
      listenersRef.current.forEach((fn) => fn(detail));
      setFrame(detail);
      const now = performance.now();
      if (detail.active && now - lastHistoryPushRef.current >= 250) {
        lastHistoryPushRef.current = now;
        historyRef.current.push(frameToSnapshot(detail));
        if (historyRef.current.length > MAX_AUDIO_HISTORY_SAMPLES) {
          historyRef.current.shift();
        }
        setSampleCount(historyRef.current.length);
      }
      const drive = stepAudioVisualDrive(
        visualDriveRef.current,
        visualInternalRef.current,
        detail,
        latestProbeSnapRef.current,
        0.08,
        now,
        avSyncPrefsRef.current
      );
      visualListenersRef.current.forEach((fn) => fn(drive));
    };

    const handleNativeStatus = (ev: Event) => {
      const detail = (ev as CustomEvent<{ running?: boolean; state?: string; statusMessage?: string }>).detail;
      if (!detail) return;
      if (detail.state === 'error' && detail.statusMessage) {
        nativeProbeActiveRef.current = false;
        setErrorMsg(detail.statusMessage);
      } else if (!detail.running && (nativeProbeActiveRef.current || sourceRef.current === 'MIC')) {
        nativeProbeActiveRef.current = false;
        setSource('OFF');
        setFrame(EMPTY_TELEMETRY_FRAME);
      }
    };

    window.addEventListener('android-probe-frame', handleNativeFrame);
    window.addEventListener('android-probe-status', handleNativeStatus);
    return () => {
      window.removeEventListener('android-probe-frame', handleNativeFrame);
      window.removeEventListener('android-probe-status', handleNativeStatus);
    };
  }, []);

  // Latest probe snapshot ref so hidden tabs skip React re-renders while keeping audio locked
  const latestProbeSnapRef = useRef<WaveProbeSnapshot | null>(null);

  // Subscribe asynchronously to backend Wave-Round Probe via SSE (+ bootstrap fetch)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let disposed = false;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let connected = false;

    const applySnapshot = (snap: WaveProbeSnapshot, fromBootstrapFetch = false) => {
      if (disposed) return;

      // On server restart (distinct bootId), reset seq/lease tracking cleanly without
      // weakening replay/duplicate quarantine within the same server boot.
      if (fromBootstrapFetch && shouldResetSeqForNewBoot(lastBootIdRef.current, snap.bootId)) {
        lastSeqRef.current = 0;
        activeLeaseRef.current = null;
      }

      // Quarantine frames with missing leaseId, non-monotonic seq, or stale epoch/device
      if (snap.telemetryFrame) {
        const verdict = shouldQuarantineTelemetryFrame(
          lastSeqRef.current,
          activeLeaseRef.current,
          snap.telemetryFrame
        );
        if (verdict.quarantined) {
          setQuarantinedFrames((prev) => prev + 1);
          if (verdict.reason === 'LEASE_EPOCH_MISMATCH' || verdict.reason === 'LEASE_DEVICE_MISMATCH') {
            setLeaseState('stale');
            setContinuityState('DEGRADED');
          }
          return;
        }
        lastSeqRef.current = snap.telemetryFrame.seq;
      }

      if (snap.bootId) {
        lastBootIdRef.current = snap.bootId;
      }
      lastFrameAtMsRef.current = Date.now();

      if (snap.lease) {
        const prevLease = activeLeaseRef.current;
        if (!prevLease || snap.lease.sessionEpoch >= prevLease.sessionEpoch) {
          activeLeaseRef.current = snap.lease;
          setAssignedDeviceId(snap.lease.deviceId || null);
          if (!snap.lease.active) {
            setLeaseState('revoked');
            setProbeLifecycleState('stopped');
            setContinuityState('REVOKED');
            engineRef.current?.revokeLease?.('lease_revoked');
          } else {
            setLeaseState('bound');
            engineRef.current?.bindLease?.(snap.lease);
            const cond = snap.cursor?.condition;
            setProbeLifecycleState(
              !snap.running
                ? 'stopped'
                : cond === 'raw_silence'
                  ? 'silence_gate'
                  : cond === 'pink_mix'
                    ? 'pink_mix'
                    : snap.calibration && !snap.calibration.valid
                      ? 'calibrating'
                      : 'armed'
            );
            setContinuityState(snap.continuityState ?? 'LOCKED');
          }
        }
      } else if (snap.continuityState) {
        setContinuityState(snap.continuityState);
      }

      exitLocalProbe();
      latestProbeSnapRef.current = snap;
      connected = true;

      const resolvedCal = snap.syncCalibration
        ? evaluateTwoPhaseCalibration(snap.syncCalibration, Date.now())
        : syncCalibrationRef.current;
      // Preserve active local source_switch calibration until it completes
      const localActive =
        syncCalibrationRef.current.reason === 'source_switch' &&
        (syncCalibrationRef.current.stage === 'PHASE1_QUIESCE' || syncCalibrationRef.current.stage === 'PHASE2_LOCK');
      const activeCal = localActive
        ? evaluateTwoPhaseCalibration(syncCalibrationRef.current, Date.now())
        : resolvedCal;
      syncCalibrationRef.current = activeCal;

      // Push live DSP updates straight to Web Audio only while lease is active (fail-closed)
      const leaseAllowsAudio = !snap.lease || snap.lease.active;
      if (sourceRef.current === 'SYNTH' && engineRef.current && leaseAllowsAudio) {
        engineRef.current.applyProbeTarget({
          target: snap.target,
          trimOffsetHz: trimRef.current,
          monitorEnabled: monitorEnabledRef.current,
          monitorGain: monitorGainRef.current,
          probeMode: snap.probeMode,
          syncCalibration: activeCal,
        });
      }

      // Skip unnecessary React reconciliation while tab/screen is hidden to save battery overnight
      if (!document.hidden) {
        setProbeState(snap);
        setSyncCalibration(activeCal);
        setProbeStatus('LIVE');
        setProbeError(null);
      }
    };

    const connect = () => {
      if (disposed) return;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      es?.close();
      es = null;
      setProbeStatus((prev) => (prev === 'LIVE' || prev === 'LOCAL' ? prev : 'CONNECTING'));

      fetch('/api/wave-probe/state', { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as WaveProbeSnapshot;
        })
        .then((snap) => applySnapshot(snap, true))
        .catch(() => {
          if (!disposed) {
            connected = false;
            enterLocalProbe();
          }
        });

      try {
        es = new EventSource('/api/wave-probe/stream');
        es.addEventListener('wave_round', (ev) => {
          try {
            const snap = JSON.parse((ev as MessageEvent<string>).data) as WaveProbeSnapshot;
            applySnapshot(snap, false);
          } catch {
            // Ignore malformed SSE tick
          }
        });
        es.onerror = () => {
          if (disposed) return;
          connected = false;
          enterLocalProbe();
          es?.close();
          es = null;
          if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(connect, 2500);
        };
      } catch {
        setProbeStatus('OFFLINE');
        setContinuityState('DEGRADED');
        setProbeError('SSE unavailable in this browser context.');
      }
    };

    const checkFreshness = () => {
      if (disposed) return;
      const staleMs = Date.now() - lastFrameAtMsRef.current;
      if (!connected || !es || (lastFrameAtMsRef.current > 0 && staleMs > 5000)) {
        connect();
      }
    };

    const handleVisibilityOrFocus = () => {
      if (disposed) return;
      if (sourceRef.current !== 'OFF') {
        void engineRef.current?.ensureRunning();
      }
      if (!document.hidden) {
        if (latestProbeSnapRef.current) {
          setProbeState(latestProbeSnapRef.current);
          if (connected) {
            setProbeStatus('LIVE');
            setProbeError(null);
          }
        }
        checkFreshness();
      }
    };

    const handleOnline = () => {
      if (!disposed) checkFreshness();
    };

    // Detect silent half-open SSE sockets after browser sleep/wake
    const watchdog = window.setInterval(() => {
      if (!document.hidden) {
        checkFreshness();
      }
    }, 4000);

    connect();
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      es?.close();
      window.clearInterval(watchdog);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, [enterLocalProbe, exitLocalProbe]);

  // Re-apply bounded micro-trim & monitor settings immediately when user adjusts them
  // (strictly gated on active non-revoked lease so revoked sessions cannot resume audio)
  useEffect(() => {
    const leaseActive = leaseState !== 'revoked' && (!probeState?.lease || probeState.lease.active);
    if (source === 'SYNTH' && probeState && engineRef.current && leaseActive) {
      engineRef.current.applyProbeTarget({
        target: probeState.target,
        trimOffsetHz,
        monitorEnabled,
        monitorGain,
        probeMode: probeState.probeMode,
        syncCalibration: syncCalibrationRef.current,
      });
    }
  }, [source, probeState, trimOffsetHz, monitorEnabled, monitorGain, leaseState]);

  // Push monitor changes for local audio file playback (mic stays auto-muted)
  useEffect(() => {
    if (source === 'FILE' && engineRef.current) {
      engineRef.current.setMonitor(monitorEnabled, monitorGain);
    }
  }, [source, monitorEnabled, monitorGain]);

  const subscribeFrame = useCallback((listener: FrameListener) => {
    listenersRef.current.add(listener);
    if (engineRef.current) {
      listener(engineRef.current.sample());
    }
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const subscribeVisualDrive = useCallback((listener: VisualDriveListener) => {
    visualListenersRef.current.add(listener);
    listener(visualDriveRef.current);
    return () => {
      visualListenersRef.current.delete(listener);
    };
  }, []);

  // Visibility-aware 60 FPS sampler & Audio-Visual Drive stepper: pauses canvas/FFT work
  // when tab is hidden while leaving the native Web Audio thread playing smoothly.
  useEffect(() => {
    const startLoop = () => {
      if (rafRef.current !== null || document.hidden) return;
      lastDriveStepMsRef.current = performance.now();
      rafRef.current = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const tick = (now: number) => {
      if (document.hidden) {
        rafRef.current = null;
        return;
      }
      const dtSec = lastDriveStepMsRef.current > 0 ? (now - lastDriveStepMsRef.current) / 1000 : 0.016;
      lastDriveStepMsRef.current = now;

      const engine = engineRef.current;
      let activeFrame: AudioTelemetryFrame = EMPTY_TELEMETRY_FRAME;
      if (sourceRef.current !== 'OFF' && engine && !nativeProbeActiveRef.current) {
        activeFrame = engine.sample();
        listenersRef.current.forEach((fn) => fn(activeFrame));

        if (now - lastUiPushRef.current >= 85) {
          lastUiPushRef.current = now;
          setFrame(activeFrame);
          if (activeFrame.source === 'FILE') {
            setFilePlaying(engine.getFileState().playing);
          }
        }

        if (activeFrame.active && now - lastHistoryPushRef.current >= 250) {
          lastHistoryPushRef.current = now;
          historyRef.current.push(frameToSnapshot(activeFrame));
          if (historyRef.current.length > MAX_AUDIO_HISTORY_SAMPLES) {
            historyRef.current.shift();
          }
          setSampleCount(historyRef.current.length);
        }
      }

      // Keep 2-phase sync calibration smoothly time-indexed between SSE ticks
      const calSnap = syncCalibrationRef.current;
      let liveCal = calSnap;
      if (calSnap.enabled && (calSnap.stage === 'PHASE1_QUIESCE' || calSnap.stage === 'PHASE2_LOCK')) {
        liveCal = evaluateTwoPhaseCalibration(calSnap, Date.now());
        syncCalibrationRef.current = liveCal;
        if (sourceRef.current === 'SYNTH' && engine && latestProbeSnapRef.current) {
          engine.applyProbeTarget({
            target: latestProbeSnapRef.current.target,
            trimOffsetHz: trimRef.current,
            monitorEnabled: monitorEnabledRef.current,
            monitorGain: monitorGainRef.current,
            probeMode: latestProbeSnapRef.current.probeMode,
            syncCalibration: liveCal,
          });
        }
        if (now - lastUiPushRef.current >= 65 || liveCal.stage === 'SYNCED') {
          lastUiPushRef.current = now;
          setSyncCalibration(liveCal);
        }
      }

      const probeWithLiveCal =
        latestProbeSnapRef.current && liveCal !== latestProbeSnapRef.current.syncCalibration
          ? { ...latestProbeSnapRef.current, syncCalibration: liveCal }
          : latestProbeSnapRef.current;

      const drive = stepAudioVisualDrive(
        visualDriveRef.current,
        visualInternalRef.current,
        sourceRef.current !== 'OFF' ? activeFrame : null,
        probeWithLiveCal,
        dtSec,
        now,
        avSyncPrefsRef.current
      );
      visualListenersRef.current.forEach((fn) => fn(drive));

      rafRef.current = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    if (source === 'OFF') {
      listenersRef.current.forEach((fn) => fn(EMPTY_TELEMETRY_FRAME));
    }

    startLoop();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [source]);

  const startSynth = useCallback(async () => {
    setErrorMsg(null);
    if (!engineRef.current) return;

    // Fetch authoritative target strictly from backend if missing, stale (>5s), or revoked
    const isStale = lastFrameAtMsRef.current === 0 || Date.now() - lastFrameAtMsRef.current > 5000;
    let activeSnap = latestProbeSnapRef.current ?? probeState;
    if (!activeSnap || isStale || (activeSnap.lease && !activeSnap.lease.active)) {
      try {
        const res = await fetch('/api/wave-probe/state', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        activeSnap = (await res.json()) as WaveProbeSnapshot;
        if (shouldResetSeqForNewBoot(lastBootIdRef.current, activeSnap.bootId)) {
          lastSeqRef.current = 0;
          activeLeaseRef.current = null;
        }
        if (activeSnap.bootId) lastBootIdRef.current = activeSnap.bootId;
        lastFrameAtMsRef.current = Date.now();
        setProbeState(activeSnap);
        setProbeStatus('LIVE');
        setProbeError(null);
      } catch {
        // Backend unreachable: run the synth locally from the shared preset contract.
        const localSnap = enterLocalProbe();
        if (!localSnap) return;
        activeSnap = localSnap;
      }
    }

    if (activeSnap.lease && !activeSnap.lease.active) {
      setLeaseState('revoked');
      setContinuityState('REVOKED');
      setErrorMsg('Cannot start locked Synth: device lease is revoked.');
      return;
    }

    const prevSource = sourceRef.current;
    const cal = startTwoPhaseCalibration(syncCalibrationRef.current, {
      reason: 'source_switch',
      fromLabel: prevSource,
      toLabel: 'SYNTH',
      modeId: activeSnap.probeMode,
      adaptationRatePct: personalizationRef.current.adaptationRatePct,
      freqErrorHz: 0,
      loudnessDeltaDb: 0,
      nowMs: Date.now(),
    });
    syncCalibrationRef.current = cal;
    setSyncCalibration(cal);

    try {
      nativeProbeActiveRef.current = false;
      await engineRef.current.startSynth({
        target: activeSnap.target,
        trimOffsetHz,
        monitorEnabled,
        monitorGain,
        probeMode: activeSnap.probeMode,
        syncCalibration: cal,
      });
      setSource('SYNTH');
      setFileName(null);
      setFilePlaying(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start backend-locked Synth.');
    }
  }, [probeState, trimOffsetHz, monitorEnabled, monitorGain, enterLocalProbe]);

  const postProbeCycle = useCallback(async (body: Record<string, unknown>) => {
    if (localProbeRef.current) {
      try {
        localProbeRef.current = applyLocalProbeAction(localProbeRef.current, body, Date.now());
        publishLocalProbe();
      } catch (err) {
        setProbeError(err instanceof Error ? err.message : 'Local probe action failed.');
      }
      return;
    }
    setProbeError(null);
    try {
      const res = await fetch('/api/wave-probe/cycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      const next = (await res.json()) as WaveProbeSnapshot;
      if (next.telemetryFrame && next.telemetryFrame.seq > lastSeqRef.current) {
        lastSeqRef.current = next.telemetryFrame.seq;
      }
      if (next.bootId) lastBootIdRef.current = next.bootId;
      lastFrameAtMsRef.current = Date.now();
      setProbeState(next);
      setProbeStatus('LIVE');
      if (next.syncCalibration) {
        const evalCal = evaluateTwoPhaseCalibration(next.syncCalibration, Date.now());
        syncCalibrationRef.current = evalCal;
        setSyncCalibration(evalCal);
      }
      if (next.continuityState) setContinuityState(next.continuityState);
      if (sourceRef.current === 'SYNTH' && engineRef.current && (!next.lease || next.lease.active)) {
        engineRef.current.applyProbeTarget({
          target: next.target,
          trimOffsetHz: trimRef.current,
          monitorEnabled: monitorEnabledRef.current,
          monitorGain: monitorGainRef.current,
          probeMode: next.probeMode,
          syncCalibration: next.syncCalibration ?? syncCalibrationRef.current,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Wave probe request failed.';
      setProbeError(message);
    }
  }, [publishLocalProbe]);

  const syncPersonalizationDebounced = useCallback(
    (next: ProbePersonalization) => {
      if (typeof window === 'undefined') return;
      try {
        window.localStorage.setItem(PERSONALIZATION_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors in restricted browser contexts
      }
      if (personalizationTimerRef.current !== null) {
        window.clearTimeout(personalizationTimerRef.current);
      }
      personalizationTimerRef.current = window.setTimeout(() => {
        personalizationTimerRef.current = null;
        void postProbeCycle({ action: 'set_personalization', personalization: next });
      }, 90);
    },
    [postProbeCycle]
  );

  const setPersonalization = useCallback(
    (patch: Partial<ProbePersonalization>) => {
      setPersonalizationState((prev) => {
        const next = sanitizeProbePersonalization(patch, prev);
        personalizationRef.current = next;
        syncPersonalizationDebounced(next);
        return next;
      });
    },
    [syncPersonalizationDebounced]
  );

  const resetPersonalization = useCallback(() => {
    const next = { ...DEFAULT_PROBE_PERSONALIZATION };
    personalizationRef.current = next;
    setPersonalizationState(next);
    syncPersonalizationDebounced(next);
  }, [syncPersonalizationDebounced]);

  useEffect(() => {
    // Hydrate server with saved local personalization once probe becomes LIVE
    if (probeStatus !== 'LIVE') return;
    void postProbeCycle({
      action: 'set_personalization',
      personalization: personalizationRef.current,
    });
    return () => {
      if (personalizationTimerRef.current !== null) {
        window.clearTimeout(personalizationTimerRef.current);
        personalizationTimerRef.current = null;
      }
    };
  }, [probeStatus, postProbeCycle]);

  const advanceProbeRound = useCallback(
    () => postProbeCycle({ action: 'advance' }),
    [postProbeCycle]
  );

  const selectProbeRound = useCallback(
    (roundId: WaveRoundId) => postProbeCycle({ action: 'select', roundId }),
    [postProbeCycle]
  );

  const toggleProbeRunning = useCallback(
    () => postProbeCycle({ action: 'toggle_running' }),
    [postProbeCycle]
  );

  const setProbeMode = useCallback(
    (modeId: ProbeModeId) => postProbeCycle({ action: 'set_mode', probeMode: modeId }),
    [postProbeCycle]
  );

  const setListeningProfile = useCallback(
    (profileId: ListeningProfileId) =>
      postProbeCycle({ action: 'set_listening_profile', listeningProfile: profileId }),
    [postProbeCycle]
  );

  const toggleAutonomousSync = useCallback(
    () => postProbeCycle({ action: 'toggle_autonomous' }),
    [postProbeCycle]
  );

  const recalibrateAudioSync = useCallback(async () => {
    if (probeStatus === 'LIVE') {
      await postProbeCycle({ action: 'recalibrate_sync' });
      return;
    }
    const cal = startTwoPhaseCalibration(syncCalibrationRef.current, {
      reason: 'manual_recal',
      fromLabel: sourceRef.current,
      toLabel: 'Locked Sync',
      modeId: probeState?.probeMode ?? 'DELIBERATE',
      adaptationRatePct: personalizationRef.current.adaptationRatePct,
      nowMs: Date.now(),
    });
    syncCalibrationRef.current = cal;
    setSyncCalibration(cal);
  }, [postProbeCycle, probeStatus, probeState?.probeMode]);

  const toggleTwoPhaseSync = useCallback(async () => {
    const nextEnabled = !syncCalibrationRef.current.enabled;
    const optimistic: TwoPhaseSyncCalibration = {
      ...syncCalibrationRef.current,
      enabled: nextEnabled,
      stage: nextEnabled ? syncCalibrationRef.current.stage : 'IDLE',
      overallPct: nextEnabled ? syncCalibrationRef.current.overallPct : 100,
      phase1Pct: nextEnabled ? syncCalibrationRef.current.phase1Pct : 100,
      phase2Pct: nextEnabled ? syncCalibrationRef.current.phase2Pct : 100,
      envelopeGain: 1,
      cutoffDamp: 1,
      spatialBlend: 1,
    };
    syncCalibrationRef.current = optimistic;
    setSyncCalibration(optimistic);
    if (probeStatus === 'LIVE') {
      await postProbeCycle({ action: 'set_two_phase_sync', enabled: nextEnabled });
    }
  }, [postProbeCycle, probeStatus]);

  const startMic = useCallback(async () => {
    setErrorMsg(null);
    if (!engineRef.current) return;
    const prevSource = sourceRef.current;
    try {
      nativeProbeActiveRef.current = false;
      await engineRef.current.startMic();
      const cal = startTwoPhaseCalibration(syncCalibrationRef.current, {
        reason: 'source_switch',
        fromLabel: prevSource,
        toLabel: 'MIC',
        modeId: probeState?.probeMode ?? 'DELIBERATE',
        adaptationRatePct: personalizationRef.current.adaptationRatePct,
        nowMs: Date.now(),
      });
      syncCalibrationRef.current = cal;
      setSyncCalibration(cal);
      setSource('MIC');
      setFileName(null);
      setFilePlaying(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access microphone.');
    }
  }, [probeState?.probeMode]);

  const startFile = useCallback(
    async (file: File) => {
      if (!engineRef.current) return;
      setErrorMsg(null);
      const prevSource = sourceRef.current;
      try {
        nativeProbeActiveRef.current = false;
        const info = await engineRef.current.startFile(file, monitorEnabled, monitorGain);
        const cal = startTwoPhaseCalibration(syncCalibrationRef.current, {
          reason: 'source_switch',
          fromLabel: prevSource,
          toLabel: 'FILE',
          modeId: probeState?.probeMode ?? 'DELIBERATE',
          adaptationRatePct: personalizationRef.current.adaptationRatePct,
          nowMs: Date.now(),
        });
        syncCalibrationRef.current = cal;
        setSyncCalibration(cal);
        setSource('FILE');
        setFileName(info.name);
        setFilePlaying(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to decode selected audio file.');
      }
    },
    [monitorEnabled, monitorGain, probeState?.probeMode]
  );

  const toggleFilePlay = useCallback(async () => {
    if (!engineRef.current || source !== 'FILE') return;
    try {
      const playing = await engineRef.current.toggleFilePlayback();
      setFilePlaying(playing);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Playback interrupted.');
    }
  }, [source]);

  const stop = useCallback(() => {
    nativeProbeActiveRef.current = false;
    engineRef.current?.stop();
    setSource('OFF');
    setProbeLifecycleState('stopped');
    setFrame(EMPTY_TELEMETRY_FRAME);
    setFileName(null);
    setFilePlaying(false);
    setErrorMsg(null);
  }, []);

  const toggleMonitor = useCallback(() => {
    setMonitorEnabled((prev) => !prev);
  }, []);

  const clearError = useCallback(() => setErrorMsg(null), []);

  const clearLog = useCallback(() => {
    historyRef.current = [];
    setSampleCount(0);
  }, []);

  const exportCsv = useCallback(() => {
    const payload = historyRef.current.length > 0 ? historyRef.current : [frameToSnapshot(frame)];
    downloadAudioTelemetryCsv(payload);
  }, [frame]);

  const exportJson = useCallback(() => {
    const payload = historyRef.current.length > 0 ? historyRef.current : [frameToSnapshot(frame)];
    downloadAudioTelemetryJson(payload);
  }, [frame]);

  // Register OS Media Session controls so background/lock-screen playback stays alive cleanly
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (source === 'OFF' || source === 'MIC') {
      ms.playbackState = 'none';
      try {
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('stop', null);
        ms.setActionHandler('nexttrack', null);
      } catch {
        // Ignore unsupported action handler clear
      }
      return;
    }

    const modeTitle =
      source === 'FILE'
        ? fileName || 'Local Audio File'
        : probeState?.probeMode === 'SLEEP'
          ? 'Overnight Sleep · Gentle Binaural'
          : 'Deliberate Focus · Binaural Probe';
    const artist =
      source === 'FILE'
        ? 'SY4-EEG Audio Telemetry'
        : probeState
          ? `${probeState.roundLabel} · ${probeState.target.carrierHz.toFixed(1)} Hz`
          : 'SY4-EEG Wave-Round Probe';

    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: modeTitle,
        artist,
        album: 'L_EEG-R2 Audio Engine',
      });
    }
    ms.playbackState = source === 'FILE' ? (filePlaying ? 'playing' : 'paused') : monitorEnabled ? 'playing' : 'paused';

    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported MediaSessionAction in this browser
      }
    };

    safeSet('play', () => {
      void engineRef.current?.ensureRunning();
      if (source === 'FILE') {
        void toggleFilePlay();
      } else {
        setMonitorEnabled(true);
      }
    });
    safeSet('pause', () => {
      if (source === 'FILE') {
        void toggleFilePlay();
      } else {
        setMonitorEnabled(false);
      }
    });
    safeSet('stop', () => stop());
    safeSet('nexttrack', source === 'SYNTH' ? () => void advanceProbeRound() : null);
  }, [source, fileName, filePlaying, monitorEnabled, probeState?.probeMode, probeState?.roundLabel, probeState?.target.carrierHz, toggleFilePlay, stop, advanceProbeRound]);

  return {
    source,
    frame,
    errorMsg,
    sampleCount,
    probeStatus,
    probeState,
    probeError,
    assignedDeviceId,
    leaseState,
    probeLifecycleState,
    continuityState,
    quarantinedFrames,
    trimOffsetHz,
    personalization,
    monitorEnabled,
    monitorGain,
    fileName,
    filePlaying,
    webAudioOk,
    micOk,
    getDiagnostics: () => engineRef.current?.getDiagnostics() ?? null,
    setTrimOffsetHz,
    setPersonalization,
    resetPersonalization,
    setMonitorEnabled,
    toggleMonitor,
    setMonitorGain,
    startSynth,
    startMic,
    startFile,
    toggleFilePlay,
    stop,
    advanceProbeRound,
    selectProbeRound,
    toggleProbeRunning,
    setProbeMode,
    setListeningProfile,
    toggleAutonomousSync,
    clearError,
    clearLog,
    exportCsv,
    exportJson,
    subscribeFrame,
    avSyncPrefs,
    setAvSyncPrefs,
    toggleAvSync,
    visualDriveRef,
    subscribeVisualDrive,
    syncCalibration,
    recalibrateAudioSync,
    toggleTwoPhaseSync,
  };
}
