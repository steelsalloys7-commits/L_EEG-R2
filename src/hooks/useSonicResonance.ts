import { useCallback, useEffect, useRef, useState } from 'react';
import type { AxiomState } from './useAxiomEngine';
import { SonicResonanceEngine } from '../services/sonicResonanceEngine';

export interface SonicResonanceApi {
  enabled: boolean;
  level: number;
  audioProbe: number[];
  toggle: () => Promise<boolean>;
  setLevel: (v: number) => void;
}

const EMPTY = Array(7).fill(0) as number[];
const clampLevel = (v: number) => Math.min(0.2, Math.max(0.01, v));

/**
 * Standalone audio hook. Reads AxiomState and never mutates it.
 * toggle() must be called from a user gesture; it resolves to the NEW enabled state.
 */
export function useSonicResonance(state: AxiomState): SonicResonanceApi {
  const engineRef = useRef(new SonicResonanceEngine());
  const stateRef = useRef(state);
  stateRef.current = state;
  const levelRef = useRef(0.1);
  const [enabled, setEnabled] = useState(false);
  const [level, setLevelState] = useState(0.1);
  const [audioProbe, setAudioProbe] = useState<number[]>(EMPTY);

  const toggle = useCallback(async (): Promise<boolean> => {
    const eng = engineRef.current;
    if (eng.running) {
      eng.stop();
      setEnabled(false);
      setAudioProbe(EMPTY);
      return false;
    }
    await eng.start(levelRef.current);
    setEnabled(true);
    return true;
  }, []);

  const setLevel = useCallback((v: number) => {
    const c = clampLevel(v);
    levelRef.current = c;
    setLevelState(c);
    engineRef.current.setLevel(c);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let last = performance.now();
    let tick = 0;
    let prevProbe = EMPTY;

    const id = window.setInterval(() => {
      if (document.hidden) {
        last = performance.now();
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.2, Math.max(0.016, (now - last) / 1000));
      last = now;
      const s = stateRef.current;
      const atlas = s.atlasOdmState;
      engineRef.current.update(
        {
          fft: atlas.fftBands.map((b) => b.value),
          mode: atlas.sonicSwapMode,
          dominantHz: s.dominantFrequencyHz,
          coherencePct: s.phaseCoherencePct,
          perturbation: s.perturbation,
          drift: s.effectiveUnicriticDrift,
          cogLoadPct: s.cognitiveLoadPct,
          rotationPhaseRad: s.rotationPhaseRad,
          gateOpen: atlas.odmGateOn && s.localInterconnectState.checkPassTrueOnly && !s.paused,
          redAlert: atlas.asAtlasRedActive,
        },
        dt
      );
      if (++tick % 3 === 0) {
        const p = engineRef.current.probe();
        if (p.some((v, i) => Math.abs(v - prevProbe[i]) > 0.02)) {
          prevProbe = p;
          setAudioProbe(p);
        }
      }
    }, 66);

    const onVisible = () => {
      if (!document.hidden) void engineRef.current.resume();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);

  useEffect(() => () => engineRef.current.stop(), []);

  return { enabled, level, audioProbe, toggle, setLevel };
}
