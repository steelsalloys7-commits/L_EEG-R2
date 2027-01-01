import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert, Sparkles } from 'lucide-react';
import { AxiomState } from '../hooks/useAxiomEngine';
import { AudioVisualDrive, AudioVisualSyncPrefs } from '../services/audioVisualSync';
import { VS_SOURCE, getShaderSourceForPreset } from '../shaders/axiomShaders';

interface GlslViewportProps {
  state: AxiomState;
  onFrameTelemetry: (frameMs: number, rendererName: string) => void;
  onOrbitalTouch: (yawNorm: number, pitchNorm: number) => void;
  audioDriveRef?: React.MutableRefObject<AudioVisualDrive>;
  avSyncPrefs?: AudioVisualSyncPrefs;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

export const GlslViewport: React.FC<GlslViewportProps> = ({
  state,
  onFrameTelemetry,
  onOrbitalTouch,
  audioDriveRef,
  avSyncPrefs,
}) => {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const filterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const telemetryCbRef = useRef(onFrameTelemetry);
  telemetryCbRef.current = onFrameTelemetry;
  const avPrefsRef = useRef(avSyncPrefs);
  avPrefsRef.current = avSyncPrefs;
  const avDrivePropRef = useRef(audioDriveRef);
  avDrivePropRef.current = audioDriveRef;
  const [webglError, setWebglError] = useState<string | null>(null);
  const draggingRef = useRef(false);

  // WebGL fragment shader loop
  useEffect(() => {
    const canvas = glCanvasRef.current;
    if (!canvas) return;
    const gl =
      (canvas.getContext('webgl', { antialias: false, powerPreference: 'high-performance' }) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl') as WebGLRenderingContext | null);

    if (!gl) {
      setWebglError('WebGL unavailable — running 2D Canvas lattice fallback.');
      return;
    }

    const posBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const programs: Partial<Record<string, WebGLProgram>> = {};
    const getProg = (presetKey: AxiomState['activeShader']) => {
      if (!programs[presetKey]) {
        const prog = createProgram(gl, VS_SOURCE, getShaderSourceForPreset(presetKey));
        if (prog) programs[presetKey] = prog;
      }
      return programs[presetKey] ?? null;
    };

    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererLabel = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)).slice(0, 34)
      : 'WebGL ES 2.0 Pipe';

    let rafId = 0;
    let lastTs = performance.now();
    let frameCount = 0;
    let accMs = 0;

    const render = (now: number) => {
      rafId = requestAnimationFrame(render);
      const dt = Math.min(120, Math.max(4, now - lastTs));
      lastTs = now;
      frameCount += 1;
      accMs += dt;
      if (accMs >= 320) {
        telemetryCbRef.current(accMs / frameCount, rendererLabel);
        accMs = 0;
        frameCount = 0;
      }

      const s = stateRef.current;
      const scale = Math.min(1.0, Math.max(0.45, s.renderScale));
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(120, Math.round(rect.width * scale));
      const targetH = Math.max(120, Math.round(rect.height * scale));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);

      if (!s.glslGateTrue) {
        gl.clearColor(0.02, 0.028, 0.045, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }

      const prog = getProg(s.activeShader);
      if (!prog) return;
      gl.useProgram(prog);

      const posLoc = gl.getAttribLocation(prog, 'a_position');
      gl.enableVertexAttribArray(posLoc);
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

      const drive = avDrivePropRef.current?.current;
      const syncOn = Boolean(drive && drive.active && avPrefsRef.current?.enabled !== false);
      const orbitLock = Boolean(syncOn && avPrefsRef.current?.orbitCameraLock !== false);

      const orbitYawOff = orbitLock && drive ? Math.sin(drive.orbitAzimuthRad) * 0.08 * drive.orbitSpreadNorm * drive.gain : 0;
      const orbitPitchOff = orbitLock && drive ? Math.sin(drive.orbitElevationRad) * 0.07 * drive.gain : 0;

      gl.uniform2f(gl.getUniformLocation(prog, 'u_resolution'), canvas.width, canvas.height);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_time'), s.simTime);
      gl.uniform2f(
        gl.getUniformLocation(prog, 'u_mouse'),
        (Math.max(-1, Math.min(1, s.orbitalYawNorm + orbitYawOff)) * 0.5 + 0.5) * canvas.width,
        (Math.max(-1, Math.min(1, s.orbitalPitchNorm + orbitPitchOff)) * 0.5 + 0.5) * canvas.height
      );
      gl.uniform1i(gl.getUniformLocation(prog, 'u_max_steps'), Math.round(s.maxSteps));
      gl.uniform1f(gl.getUniformLocation(prog, 'u_hex_scale'), s.hexScale);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_reflex_density'), s.reflexDensity);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_mag_pressure'), s.magPressure);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_antimag_pulse'), s.antiMagPulse);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_perturbation'), s.perturbation);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_heal_wave'), s.healWave);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_fxaa'), s.fxaaEnabled ? 1 : 0);
      gl.uniform3f(
        gl.getUniformLocation(prog, 'u_rgb_tint'),
        s.effectiveRgbTint[0],
        s.effectiveRgbTint[1],
        s.effectiveRgbTint[2]
      );
      gl.uniform1f(gl.getUniformLocation(prog, 'u_unicritic_drift'), s.effectiveUnicriticDrift);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_rot_freq'), s.effectiveRotatingFrequencyHz);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_rot_phase'), s.rotationPhaseRad + (orbitLock && drive ? drive.orbitAzimuthRad * 0.35 * drive.orbitSpreadNorm : 0));

      gl.uniform1f(gl.getUniformLocation(prog, 'u_audio_bass'), syncOn && drive ? drive.bass : 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_audio_mid'), syncOn && drive ? drive.mid : 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_audio_high'), syncOn && drive ? drive.high : 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_audio_onset'), syncOn && drive ? drive.onset : 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_audio_beat'), syncOn && drive ? drive.beatPulse : 0);
      gl.uniform2f(gl.getUniformLocation(prog, 'u_orbit_left'), drive ? drive.leftX : -0.68, drive ? drive.leftZ : 0);
      gl.uniform2f(gl.getUniformLocation(prog, 'u_orbit_right'), drive ? drive.rightX : 0.68, drive ? drive.rightZ : 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_orbit_spread'), syncOn && drive ? drive.orbitSpreadNorm : 0);
      gl.uniform1f(gl.getUniformLocation(prog, 'u_transition_morph'), syncOn && drive ? drive.transitionMorph : 1.0);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      Object.values(programs).forEach((p) => p && gl.deleteProgram(p));
      if (posBuffer) gl.deleteBuffer(posBuffer);
    };
  }, []);

  // Screen Filter Ant 2D Canvas Overlay
  useEffect(() => {
    const canvas = filterCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const draw = () => {
      rafId = requestAnimationFrame(draw);
      const s = stateRef.current;
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      const drive = avDrivePropRef.current?.current;
      const syncOn = Boolean(drive && drive.active && avPrefsRef.current?.enabled !== false);
      const laneOn = Boolean(syncOn && avPrefsRef.current?.laneOverlayEnabled !== false);
      const bass = syncOn && drive ? drive.bass : 0;
      const mid = syncOn && drive ? drive.mid : 0;
      const high = syncOn && drive ? drive.high : 0;
      const onset = syncOn && drive ? drive.onset : 0;

      if (s.screenFilterAntMode !== 'off') {
        const alpha = s.screenFilterAntIntensity;

        if (s.screenFilterAntMode === 'ant_grid') {
          ctx.strokeStyle = `rgba(0, 255, 157, ${Math.min(0.65, alpha * (0.22 + bass * 0.24))})`;
          ctx.lineWidth = 1;
          const step = 48;
          for (let x = 0; x < w; x += step) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = 0; y < h; y += step) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }
          const count = s.screenFilterAntSwarmDensity;
          for (let i = 0; i < count; i++) {
            const ang = s.simTime * (0.4 + (i % 5) * 0.14) + i * 2.13 + (syncOn && drive ? drive.orbitAzimuthRad * 0.25 : 0);
            const spreadBoost = 1 + bass * 0.18 + onset * 0.12;
            const rx = w * 0.5 + Math.cos(ang) * (w * (0.14 + (i % 7) * 0.05) * spreadBoost);
            const ry = h * 0.5 + Math.sin(ang * 1.3 + i) * (h * (0.12 + (i % 6) * 0.06) * spreadBoost);
            ctx.fillStyle = `rgba(0, 255, 157, ${Math.min(1, alpha * (0.85 + high * 0.25))})`;
            ctx.beginPath();
            ctx.arc(rx, ry, 2.2 + high * 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (s.screenFilterAntMode === 'cyber_shield') {
          ctx.fillStyle = `rgba(0, 243, 255, ${Math.min(0.42, alpha * (0.1 + mid * 0.14 + onset * 0.12))})`;
          for (let y = 0; y < h; y += 6) {
            ctx.fillRect(0, y, w, 1.5);
          }
        } else if (s.screenFilterAntMode === 'amber_block') {
          ctx.fillStyle = `rgba(255, 150, 20, ${Math.min(0.45, alpha * (0.24 + bass * 0.1))})`;
          ctx.fillRect(0, 0, w, h);
        } else if (s.screenFilterAntMode === 'argon_halo') {
          const innerR = Math.min(w, h) * (0.1 + bass * 0.08);
          const grad = ctx.createRadialGradient(w / 2, h / 2, innerR, w / 2, h / 2, Math.max(w, h) * 0.65);
          grad.addColorStop(0, 'rgba(184, 41, 255, 0)');
          grad.addColorStop(1, `rgba(184, 41, 255, ${Math.min(0.75, alpha * (0.42 + high * 0.25))})`);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);
        }
      }

      // Synchronized 360° Orbital Lane & 7-Band Audio Micro-Arc
      if (laneOn && drive) {
        const cx = w * 0.5;
        const cy = h * 0.5;
        const baseR = Math.min(w, h) * 0.31;
        const ringR = baseR * (0.94 + bass * 0.1 + onset * 0.08);

        ctx.save();
        ctx.translate(cx, cy);

        // Outer hairline orbital horizon ring
        ctx.strokeStyle = `rgba(103, 232, 249, ${(0.14 + mid * 0.22 + onset * 0.18).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Onset shock ring
        if (onset > 0.04) {
          const pulseR = ringR * (1 + (1 - onset) * 0.42);
          ctx.strokeStyle = `rgba(0, 255, 157, ${(onset * 0.48).toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
          ctx.stroke();
        }

        // 7-band radial micro-bars around lower hemisphere synced to FFT bands
        const bandColors = ['#FF0055', '#FF6B00', '#FFAA00', '#00FF9D', '#00F3FF', '#60A5FA', '#B829FF'];
        const arcSpan = Math.PI * 0.68;
        const startA = Math.PI * 0.5 - arcSpan * 0.5 + Math.sin(drive.orbitAzimuthRad) * 0.14;
        for (let i = 0; i < 7; i++) {
          const val = drive.bands[i] ?? 0;
          const a = startA + (i / 6) * arcSpan;
          const inner = ringR + 4;
          const outer = inner + 3 + val * (14 + Math.min(w, h) * 0.04);
          ctx.strokeStyle = bandColors[i];
          ctx.globalAlpha = 0.28 + val * 0.65;
          ctx.lineWidth = 2.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
          ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // Antipodal L (cyan) & R (violet) binaural markers tethered through listener axis
        const lx = drive.leftX * ringR;
        const ly = drive.leftZ * ringR;
        const rx = drive.rightX * ringR;
        const ry = drive.rightZ * ringR;
        const sx = drive.shimmerX * ringR * 0.86;
        const sy = drive.shimmerZ * ringR * 0.86;

        ctx.strokeStyle = `rgba(103, 232, 249, ${(0.18 + drive.orbitSpreadNorm * 0.2).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(rx, ry);
        ctx.stroke();

        // Shimmer halo marker
        ctx.fillStyle = `rgba(0, 255, 157, ${(0.45 + high * 0.5).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.8 + high * 2.6, 0, Math.PI * 2);
        ctx.fill();

        // L marker
        ctx.fillStyle = '#67E8F9';
        ctx.beginPath();
        ctx.arc(lx, ly, 3.6 + bass * 3.0, 0, Math.PI * 2);
        ctx.fill();

        // R marker
        ctx.fillStyle = '#A78BFA';
        ctx.beginPath();
        ctx.arc(rx, ry, 3.6 + mid * 2.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const updatePointer = (clientX: number, clientY: number) => {
    const rect = glCanvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const yaw = ((clientX - rect.left) / rect.width - 0.5) * 2;
    const pitch = ((clientY - rect.top) / rect.height - 0.5) * 2;
    onOrbitalTouch(Math.max(-1, Math.min(1, yaw)), Math.max(-1, Math.min(1, pitch)));
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#05070B] select-none touch-none cursor-grab active:cursor-grabbing"
      onPointerDown={(e) => {
        draggingRef.current = true;
        updatePointer(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        updatePointer(e.clientX, e.clientY);
      }}
      onPointerUp={() => {
        draggingRef.current = false;
      }}
      onPointerLeave={() => {
        draggingRef.current = false;
      }}
    >
      <canvas ref={glCanvasRef} className="h-full w-full block" />

      {state.screenFilterOverlayImageUrl && (
        <img
          src={state.screenFilterOverlayImageUrl}
          alt="Projected local filter texture"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover mix-blend-screen"
          style={{ opacity: state.screenFilterOverlayAlpha }}
        />
      )}

      <canvas ref={filterCanvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />

      {state.effectiveUnicriticDrift > 0.28 && (
        <div
          className="pointer-events-none absolute inset-0 redline-overlay"
          style={{ opacity: Math.min(0.85, state.effectiveUnicriticDrift) }}
        />
      )}

      {!state.glslGateTrue && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#05070B]/85 p-6">
          <div className="max-w-md rounded-xl border border-[#FFAA00]/60 bg-[#0C1322]/95 p-6 text-center">
            <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-[#FFAA00]" />
            <h2 className="font-display text-base font-bold tracking-wider text-[#FFAA00]">
              Celestial Sanctuary Fallback
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
              GLSL gate evaluated FALSE. Raymarching paused safely in fail-closed sanctuary mode. Restore the GLSL gate from the Tunnel tab to resume live shaders.
            </p>
          </div>
        </div>
      )}

      {webglError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#05070B] p-6">
          <div className="max-w-sm rounded-xl border border-[#00F3FF]/40 bg-[#0C1322] p-5 text-center">
            <Sparkles className="mx-auto mb-2 h-8 w-8 text-[#00F3FF]" />
            <p className="text-xs text-[#E2E8F0]">{webglError}</p>
          </div>
        </div>
      )}

      {/* Subtle corner hint for orbital drag */}
      <div className="pointer-events-none absolute bottom-3 left-3 hidden max-w-[calc(100%-1.5rem)] items-center gap-3 overflow-hidden whitespace-nowrap rounded-lg border border-[#1E293B] bg-[#05070B]/75 px-3 py-1.5 text-[11px] text-[#94A3B8] backdrop-blur-sm lg:flex">
        <span className="font-display font-semibold tracking-wider text-[#00F3FF]">
          {state.activeShader.replace('_', ' ').toUpperCase()}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tech">{state.currentFps} FPS</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tech">{state.currentFrameMs.toFixed(1)} ms</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono-tech">{state.effectiveRotatingFrequencyHz.toFixed(2)} Hz rot</span>
        {avSyncPrefs?.enabled && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tech text-[#00FF9D]">AV SYNC {avSyncPrefs.intensityPct}%</span>
          </>
        )}
        <span aria-hidden="true">·</span>
        <span>Drag to orbit</span>
      </div>
    </div>
  );
};
