import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { AudioVisualDrive } from '../services/audioVisualSync';

export interface SubThresholdLatticeHandle {
  pulse: (strength?: number) => void;
  savePng: (filename?: string) => boolean;
}

interface SubThresholdLatticeCanvasProps {
  showMoire?: boolean;
  paused?: boolean;
  tension?: number;
  className?: string;
  compact?: boolean;
  interactive?: boolean;
  ariaLabel?: string;
  audioDriveRef?: React.MutableRefObject<AudioVisualDrive>;
}

interface LatticeNode {
  bx: number;
  by: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  isHub: boolean;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  speed: number;
  strength: number;
}

/**
 * Interactive damped-harmonic triangular lattice with moiré rings and radial shockwaves,
 * styled on an obsidian #050711 ground with luminous cyan-to-violet filament shifts.
 */
export const SubThresholdLatticeCanvas = React.forwardRef<
  SubThresholdLatticeHandle,
  SubThresholdLatticeCanvasProps
>(
  (
    {
      showMoire = true,
      paused = false,
      tension = 0.065,
      className = '',
      compact = false,
      interactive = true,
      ariaLabel = 'Interactive generative lattice mesh',
      audioDriveRef,
    },
    ref
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const showMoireRef = useRef(showMoire);
    const pausedRef = useRef(paused);
    const tensionRef = useRef(tension);
    const audioRef = useRef(audioDriveRef);
    const lastAudioShockMsRef = useRef(0);
    const sizeRef = useRef({ width: 0, height: 0 });
    const shocksRef = useRef<Shockwave[]>([]);

    showMoireRef.current = showMoire;
    pausedRef.current = paused;
    tensionRef.current = tension;
    audioRef.current = audioDriveRef;

    const spawnShock = (x: number, y: number, strength = 7.5) => {
      const { width, height } = sizeRef.current;
      shocksRef.current.push({
        x,
        y,
        radius: compact ? 4 : 8,
        maxRadius: Math.hypot(width || 400, height || 300) * 0.65,
        speed: compact ? 4.2 : 6.5,
        strength,
      });
    };

    useImperativeHandle(ref, () => ({
      pulse: (strength = 11.5) => {
        const { width, height } = sizeRef.current;
        spawnShock(width * 0.5, height * 0.5, strength);
      },
      savePng: (filename) => {
        const canvas = canvasRef.current;
        if (!canvas) return false;
        try {
          const link = document.createElement('a');
          link.download = filename ?? `sub-threshold-lattice-${Date.now()}.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
          return true;
        } catch {
          return false;
        }
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) return;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let width = 0;
      let height = 0;
      let dpr = 1;
      let cols = 0;
      let rows = 0;
      let spacing = compact ? 22 : 36;
      let nodes: LatticeNode[] = [];
      let time = 0;
      let rafId = 0;

      const pointer = {
        x: -9999,
        y: -9999,
        down: false,
        active: false,
      };

      const rebuildLattice = () => {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = canvas.clientWidth || window.innerWidth;
        height = canvas.clientHeight || window.innerHeight;
        sizeRef.current = { width, height };

        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const diag = Math.hypot(width, height);
        spacing = compact
          ? Math.max(18, Math.min(28, diag / 18))
          : Math.max(26, Math.min(48, diag / 34));

        cols = Math.ceil(width / spacing) + 3;
        rows = Math.ceil(height / (spacing * 0.866)) + 3;
        nodes = [];

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const bx = (c - 1) * spacing + (r % 2 ? spacing * 0.5 : 0);
            const by = (r - 1) * spacing * 0.866;
            const hash = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
            const frac = hash - Math.floor(hash);
            nodes.push({
              bx,
              by,
              x: bx,
              y: by,
              vx: 0,
              vy: 0,
              phase: r * 0.34 + c * 0.58,
              isHub: frac > 0.91,
            });
          }
        }

        ctx.fillStyle = '#050711';
        ctx.fillRect(0, 0, width, height);
      };

      const drawMoireLayer = (bassBoost: number, midBoost: number, orbitAngle: number) => {
        const cx = width * 0.5;
        const cy = height * 0.5;
        const maxR = Math.hypot(width, height) * (0.58 + bassBoost * 0.08);
        const rings = compact ? 10 : 20;
        const angleBase = time * 0.08 + orbitAngle * 0.25;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.lineWidth = 0.65 + bassBoost * 0.6;

        for (let i = 1; i <= rings; i++) {
          const r = (i / rings) * maxR;
          const drift = Math.sin(time * 0.45 + i * 0.35) * ((compact ? 4 : 8) + bassBoost * 8);
          ctx.beginPath();
          const steps = compact ? 42 : 64;
          for (let s = 0; s <= steps; s++) {
            const a = (s / steps) * Math.PI * 2 + angleBase * (i % 2 === 0 ? 1 : -1);
            const harmonic = Math.sin(a * 6 + time * 0.6 + i * 0.25) * ((compact ? 3.5 : 7) + midBoost * 6);
            const px = Math.cos(a) * (r + drift + harmonic);
            const py = Math.sin(a) * (r + drift - harmonic);
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          const alpha = 0.045 + (i / rings) * (0.035 + bassBoost * 0.055);
          ctx.strokeStyle =
            i % 3 === 0 ? `rgba(139, 92, 246, ${alpha})` : `rgba(56, 189, 248, ${alpha})`;
          ctx.stroke();
        }
        ctx.restore();
      };

      const drawFrame = () => {
        const drive = audioRef.current?.current;
        const avOn = Boolean(drive && drive.active);
        const bass = avOn && drive ? drive.bass : 0;
        const mid = avOn && drive ? drive.mid : 0;
        const high = avOn && drive ? drive.high : 0;
        const onset = avOn && drive ? drive.onset : 0;
        const orbitAng = avOn && drive ? drive.orbitAzimuthRad : 0;

        // Auto-spawn subtle antipodal shockwaves on audio transient onsets
        if (avOn && drive && onset > 0.38) {
          const nowMs = performance.now();
          if (nowMs - lastAudioShockMsRef.current > 280) {
            lastAudioShockMsRef.current = nowMs;
            const ringR = Math.min(width, height) * 0.26 * (0.4 + drive.orbitSpreadNorm * 0.6);
            spawnShock(width * 0.5 + drive.leftX * ringR, height * 0.5 + drive.leftZ * ringR, (compact ? 3.8 : 6.2) * onset + 2.2);
            spawnShock(width * 0.5 + drive.rightX * ringR, height * 0.5 + drive.rightZ * ringR, (compact ? 3.8 : 6.2) * onset + 2.2);
          }
        }

        ctx.fillStyle = 'rgba(5, 7, 17, 0.24)';
        ctx.fillRect(0, 0, width, height);

        if (showMoireRef.current) {
          drawMoireLayer(bass, mid, orbitAng);
        }

        const shocks = shocksRef.current;
        for (let i = shocks.length - 1; i >= 0; i--) {
          const s = shocks[i];
          s.radius += s.speed;
          s.strength *= 0.965;
          if (s.radius > s.maxRadius || s.strength < 0.05) {
            shocks.splice(i, 1);
          }
        }

        const pointerRad = Math.min(width, height) * (compact ? 0.38 : 0.23);
        const stiffness = tensionRef.current;

        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          const waveScale = (compact ? 0.55 : 1.0) * (1 + bass * 0.85 + mid * 0.35);
          const waveX =
            (Math.sin(time * 0.9 + n.phase) * 4.5 + Math.cos(time * 0.35 + n.by * 0.012) * 3.0) *
            waveScale;
          const waveY =
            (Math.cos(time * 0.78 - n.phase * 0.8) * 4.5 +
              Math.sin(time * 0.4 + n.bx * 0.012) * 3.0) *
            waveScale;
          const tx = n.bx + waveX;
          const ty = n.by + waveY;

          if (pointer.active && interactive) {
            const dx = n.x - pointer.x;
            const dy = n.y - pointer.y;
            const dist = Math.hypot(dx, dy) || 1;
            if (dist < pointerRad) {
              const factor = 1 - dist / pointerRad;
              const push = factor * factor * (pointer.down ? -3.2 : 1.45);
              n.vx += (dx / dist) * push;
              n.vy += (dy / dist) * push;
            }
          }

          for (let k = 0; k < shocks.length; k++) {
            const s = shocks[k];
            const dx = n.x - s.x;
            const dy = n.y - s.y;
            const dist = Math.hypot(dx, dy) || 1;
            const band = Math.abs(dist - s.radius);
            const bandWidth = compact ? 30 : 48;
            if (band < bandWidth) {
              const env = (1 - band / bandWidth) * s.strength * 0.28;
              n.vx += (dx / dist) * env;
              n.vy += (dy / dist) * env;
            }
          }

          n.vx = (n.vx + (tx - n.x) * stiffness) * 0.855;
          n.vy = (n.vy + (ty - n.y) * stiffness) * 0.855;
          n.x += n.vx;
          n.y += n.vy;
        }

        ctx.lineWidth = compact ? 0.75 : 0.85;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c;
            const a = nodes[idx];

            const neighborCoords = [
              c + 1 < cols ? idx + 1 : -1,
              r + 1 < rows ? idx + cols : -1,
              r + 1 < rows && c + (r % 2 ? 1 : -1) >= 0 && c + (r % 2 ? 1 : -1) < cols
                ? idx + cols + (r % 2 ? 1 : -1)
                : -1,
            ];

            for (let j = 0; j < neighborCoords.length; j++) {
              const nIdx = neighborCoords[j];
              if (nIdx < 0) continue;
              const b = nodes[nIdx];

              const stretch = Math.hypot(a.vx - b.vx, a.vy - b.vy);
              const hubBoost = a.isHub || b.isHub ? 0.14 : 0;
              const alpha = Math.min(0.88, 0.11 + stretch * 0.085 + hubBoost + mid * 0.16 + bass * 0.08);

              let hue = 192 + stretch * 18 + high * 42;
              if (hue > 305) hue = 305 + (hue - 305) * 0.35;
              if (hue > 360) hue -= 360;

              ctx.strokeStyle = `hsla(${hue.toFixed(1)}, 86%, 68%, ${alpha.toFixed(3)})`;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }

            if (a.isHub) {
              const speed = Math.hypot(a.vx, a.vy);
              const pulse = 0.35 + 0.25 * Math.sin(time * 2.2 + a.phase);
              const radius = Math.min(5.0, (compact ? 1.0 : 1.35) + speed * 0.28 + pulse * 0.6 + high * 1.4);
              ctx.fillStyle = `rgba(125, 211, 252, ${Math.min(0.98, 0.28 + speed * 0.12 + pulse * 0.2 + high * 0.28)})`;
              ctx.beginPath();
              ctx.arc(a.x, a.y, radius, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      };

      const render = () => {
        if (!pausedRef.current && !prefersReducedMotion) {
          time += 0.013;
          drawFrame();
        }
        rafId = requestAnimationFrame(render);
      };

      const toLocal = (e: PointerEvent) => {
        const rect = canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!interactive) return;
        const p = toLocal(e);
        pointer.x = p.x;
        pointer.y = p.y;
        pointer.active = true;
      };

      const onPointerDown = (e: PointerEvent) => {
        if (!interactive) return;
        const p = toLocal(e);
        pointer.down = true;
        pointer.x = p.x;
        pointer.y = p.y;
        pointer.active = true;
        spawnShock(p.x, p.y, compact ? 6.5 : 9.0);
      };

      const onPointerUp = () => {
        pointer.down = false;
      };

      const onPointerLeave = () => {
        pointer.active = false;
        pointer.down = false;
      };

      const ro = new ResizeObserver(rebuildLattice);
      ro.observe(canvas);
      rebuildLattice();
      drawFrame();
      if (!prefersReducedMotion) {
        spawnShock(width * 0.5, height * 0.5, compact ? 6.5 : 8.5);
      }

      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointerleave', onPointerLeave);

      rafId = requestAnimationFrame(render);

      return () => {
        cancelAnimationFrame(rafId);
        ro.disconnect();
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointerleave', onPointerLeave);
      };
    }, [compact, interactive]);

    return (
      <canvas
        ref={canvasRef}
        aria-label={ariaLabel}
        className={`block h-full w-full touch-none ${interactive ? 'cursor-crosshair' : 'pointer-events-none'} ${className}`}
      />
    );
  }
);

SubThresholdLatticeCanvas.displayName = 'SubThresholdLatticeCanvas';
