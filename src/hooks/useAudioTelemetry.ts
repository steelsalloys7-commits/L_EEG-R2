import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampTrimOffsetHz,
  type ListeningProfileId,
  type ProbeModeId,
  type WaveProbeSnapshot,
  type WaveRoundId,
} from '../../shared/waveProbeContract';
import {
  AudioSourceMode,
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
import { probeUrl } from '../services/probeEndpoint';

export const MAX_AUDIO_HISTORY_SAMPLES = 180;

export type ProbeConnectionStatus = 'CONNECTING' | 'LIVE' | 'OFFLINE';

type FrameListener = (frame: AudioTelemetryFrame) => void;

export interface AudioTelemetryController {
  source: AudioSourceMode;
  frame: AudioTelemetryFrame;
  errorMsg: string | null;
  sampleCount: number;
  // Backend Wave-Round Probe (authoritative synth clock)
  probeStatus: ProbeConnectionStatus;
  probeState: WaveProbeSnapshot | null;
  probeError: string | null;
  trimOffsetHz: number; // clamped strictly to [-8, +8] Hz
  // User-permitted monitor & micro-trim controls
  monitorEnabled: boolean;
  monitorGain: number;
  fileName: string | null;
  filePlaying: boolean;
  webAudioOk: boolean;
  micOk: boolean;
  setTrimOffsetHz: (hz: number) => void;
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

  const [source, setSource] = useState<AudioSourceMode>('OFF');
  const [frame, setFrame] = useState<AudioTelemetryFrame>(EMPTY_TELEMETRY_FRAME);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sampleCount, setSampleCount] = useState<number>(0);

  // Backend Wave-Round Probe live state
  const [probeStatus, setProbeStatus] = useState<ProbeConnectionStatus>('CONNECTING');
  const [probeState, setProbeState] = useState<WaveProbeSnapshot | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);

  // Strictly bounded user trim + monitor state (synth starts silently muted)
  const [trimOffsetHz, setTrimOffsetHzState] = useState<number>(0);
  const [monitorEnabled, setMonitorEnabled] = useState<boolean>(false);
  const [monitorGain, setMonitorGain] = useState<number>(0.12);

  // File state
  const [fileName, setFileName] = useState<string | null>(null);
  const [filePlaying, setFilePlaying] = useState<boolean>(false);

  const webAudioOk = isWebAudioSupported();
  const micOk = isMicCaptureSupported();

  // Keep latest values accessible inside SSE handler without tearing down EventSource
  const sourceRef = useRef<AudioSourceMode>('OFF');
  const trimRef = useRef<number>(0);
  const monitorEnabledRef = useRef<boolean>(false);
  const monitorGainRef = useRef<number>(0.12);

  sourceRef.current = source;
  trimRef.current = trimOffsetHz;
  monitorEnabledRef.current = monitorEnabled;
  monitorGainRef.current = monitorGain;

  const setTrimOffsetHz = useCallback((hz: number) => {
    setTrimOffsetHzState(clampTrimOffsetHz(hz));
  }, []);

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

  // Latest probe snapshot ref so hidden tabs skip React re-renders while keeping audio locked
  const latestProbeSnapRef = useRef<WaveProbeSnapshot | null>(null);

  // Subscribe asynchronously to backend Wave-Round Probe via SSE (+ bootstrap fetch)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let disposed = false;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let connected = false;
    let lastEventAt = Date.now();
    const STALE_MS = 5000; // 20 server ticks at 250 ms
    const WATCHDOG_MS = 2000;

    const applySnapshot = (snap: WaveProbeSnapshot) => {
      if (disposed) return;
      // Drop out-of-order or stale backlog frames (e.g. burst after screen-off)
      const prev = latestProbeSnapRef.current;
      if (prev && Date.parse(snap.updatedAtIso) < Date.parse(prev.updatedAtIso)) return;
      lastEventAt = Date.now();
      latestProbeSnapRef.current = snap;
      connected = true;

      // Always push live DSP updates straight to the native Web Audio thread — even when hidden
      if (sourceRef.current === 'SYNTH' && engineRef.current) {
        engineRef.current.applyProbeTarget({
          target: snap.target,
          trimOffsetHz: trimRef.current,
          monitorEnabled: monitorEnabledRef.current,
          monitorGain: monitorGainRef.current,
        });
      }

      // Skip unnecessary React reconciliation while tab/screen is hidden to save battery overnight
      if (!document.hidden) {
        setProbeState(snap);
        setProbeStatus('LIVE');
        setProbeError(null);
      }
    };

    const connect = () => {
      if (disposed) return;
      lastEventAt = Date.now();
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      es?.close();
      es = null;
      setProbeStatus((prev) => (prev === 'LIVE' ? 'LIVE' : 'CONNECTING'));

      fetch(probeUrl('/api/wave-probe/state'), { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as WaveProbeSnapshot;
        })
        .then(applySnapshot)
        .catch(() => {
          if (!disposed) {
            connected = false;
            setProbeStatus('OFFLINE');
            setProbeError(`Backend wave probe unreachable (${probeUrl('/api/wave-probe/state')}).`);
          }
        });

      try {
        es = new EventSource(probeUrl('/api/wave-probe/stream'));
        es.addEventListener('wave_round', (ev) => {
          try {
            const snap = JSON.parse((ev as MessageEvent<string>).data) as WaveProbeSnapshot;
            applySnapshot(snap);
          } catch {
            // Ignore malformed SSE tick
          }
        });
        es.onerror = () => {
          if (disposed) return;
          connected = false;
          setProbeStatus('OFFLINE');
          setProbeError('Backend wave probe SSE stream disconnected — retrying…');
          es?.close();
          es = null;
          if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(connect, 2500);
        };
      } catch {
        setProbeStatus('OFFLINE');
        setProbeError('SSE unavailable in this browser context.');
      }
    };

    // Zombie-stream guard: EventSource may stay "open" after screen-off or a network switch
    // without firing onerror. If no snapshot arrives for STALE_MS, force a reconnect.
    const checkStale = () => {
      if (disposed) return;
      // The server sends no snapshots while paused, so silence is expected then.
      if (latestProbeSnapRef.current?.running === false) {
        lastEventAt = Date.now();
        return;
      }
      if (Date.now() - lastEventAt > STALE_MS) {
        connected = false;
        setProbeStatus('OFFLINE');
        setProbeError('Wave probe stream went quiet — reconnecting…');
        connect();
      }
    };

    const handleVisibilityOrFocus = () => {
      if (disposed) return;
      if (sourceRef.current !== 'OFF') {
        void engineRef.current?.ensureRunning();
      }
      if (!document.hidden) {
        checkStale();
        if (latestProbeSnapRef.current) {
          setProbeState(latestProbeSnapRef.current);
          if (connected) {
            setProbeStatus('LIVE');
            setProbeError(null);
          }
        }
        if (!connected || !es) {
          connect();
        }
      }
    };

    const handleOnline = () => {
      if (!disposed && !connected) connect();
    };

    connect();
    const watchdogId = window.setInterval(checkStale, WATCHDOG_MS);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('pageshow', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      es?.close();
      window.clearInterval(watchdogId);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('pageshow', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Re-apply bounded micro-trim & monitor settings immediately when user adjusts them
  useEffect(() => {
    if (source === 'SYNTH' && probeState && engineRef.current) {
      engineRef.current.applyProbeTarget({
        target: probeState.target,
        trimOffsetHz,
        monitorEnabled,
        monitorGain,
      });
    }
  }, [source, probeState, trimOffsetHz, monitorEnabled, monitorGain]);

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

  // Visibility-aware 60 FPS sampler: automatically pauses canvas/FFT work when tab is hidden
  // while leaving the native Web Audio thread playing smoothly in the background.
  useEffect(() => {
    if (source === 'OFF') {
      listenersRef.current.forEach((fn) => fn(EMPTY_TELEMETRY_FRAME));
      return;
    }

    const startLoop = () => {
      if (rafRef.current !== null || document.hidden) return;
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
      const engine = engineRef.current;
      if (!engine) return;
      const next = engine.sample();

      listenersRef.current.forEach((fn) => fn(next));

      if (now - lastUiPushRef.current >= 85) {
        lastUiPushRef.current = now;
        setFrame(next);
        if (next.source === 'FILE') {
          setFilePlaying(engine.getFileState().playing);
        }
      }

      if (next.active && now - lastHistoryPushRef.current >= 250) {
        lastHistoryPushRef.current = now;
        historyRef.current.push(frameToSnapshot(next));
        if (historyRef.current.length > MAX_AUDIO_HISTORY_SAMPLES) {
          historyRef.current.shift();
        }
        setSampleCount(historyRef.current.length);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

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

    // Fetch authoritative target strictly from backend before starting locked synth oscillators
    let activeSnap = probeState;
    if (!activeSnap) {
      try {
        const res = await fetch(probeUrl('/api/wave-probe/state'), { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        activeSnap = (await res.json()) as WaveProbeSnapshot;
        setProbeState(activeSnap);
        setProbeStatus('LIVE');
        setProbeError(null);
      } catch {
        setProbeStatus('OFFLINE');
        setErrorMsg(`Cannot start locked Synth: backend wave probe (${probeUrl('/api/wave-probe/state')}) is offline.`);
        return;
      }
    }

    try {
      await engineRef.current.startSynth({
        target: activeSnap.target,
        trimOffsetHz,
        monitorEnabled,
        monitorGain,
      });
      setSource('SYNTH');
      setFileName(null);
      setFilePlaying(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start backend-locked Synth.');
    }
  }, [probeState, trimOffsetHz, monitorEnabled, monitorGain]);

  const postProbeCycle = useCallback(async (body: Record<string, string>) => {
    setProbeError(null);
    try {
      const res = await fetch(probeUrl('/api/wave-probe/cycle'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `HTTP ${res.status}`);
      }
      const next = (await res.json()) as WaveProbeSnapshot;
      setProbeState(next);
      setProbeStatus('LIVE');
      if (sourceRef.current === 'SYNTH' && engineRef.current) {
        engineRef.current.applyProbeTarget({
          target: next.target,
          trimOffsetHz: trimRef.current,
          monitorEnabled: monitorEnabledRef.current,
          monitorGain: monitorGainRef.current,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Wave probe request failed.';
      setProbeError(message);
    }
  }, []);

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

  const startMic = useCallback(async () => {
    setErrorMsg(null);
    if (!engineRef.current) return;
    try {
      await engineRef.current.startMic();
      setSource('MIC');
      setFileName(null);
      setFilePlaying(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access microphone.');
    }
  }, []);

  const startFile = useCallback(
    async (file: File) => {
      if (!engineRef.current) return;
      setErrorMsg(null);
      try {
        const info = await engineRef.current.startFile(file, monitorEnabled, monitorGain);
        setSource('FILE');
        setFileName(info.name);
        setFilePlaying(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to decode selected audio file.');
      }
    },
    [monitorEnabled, monitorGain]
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
    engineRef.current?.stop();
    setSource('OFF');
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
    trimOffsetHz,
    monitorEnabled,
    monitorGain,
    fileName,
    filePlaying,
    webAudioOk,
    micOk,
    setTrimOffsetHz,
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
  };
}
