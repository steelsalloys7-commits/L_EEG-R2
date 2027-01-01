import React from 'react';

export const HudCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  accent?: 'cyan' | 'green' | 'amber' | 'pink' | 'purple' | 'slate';
}> = ({ children, className = '', accent = 'slate' }) => {
  const borderClass =
    accent === 'cyan'
      ? 'border-cyan-300/25'
      : accent === 'green'
        ? 'border-[#00FF9D]/30'
        : accent === 'amber'
          ? 'border-[#FFAA00]/35'
          : accent === 'pink'
            ? 'border-[#FF0055]/40'
            : accent === 'purple'
              ? 'border-violet-400/30'
              : 'border-slate-400/14';

  return (
    <section
      className={`glass-card rounded-2xl border ${borderClass} p-3.5 transition-colors ${className}`}
    >
      {children}
    </section>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  rightText?: string;
  rightColor?: string;
}> = ({ title, subtitle, rightText, rightColor = '#00F3FF' }) => (
  <div className="mb-2.5 flex items-start justify-between gap-2">
    <div className="min-w-0">
      <h3 className="font-display text-[12px] font-bold tracking-wider text-[#E2E8F0] truncate">
        {title}
      </h3>
      {subtitle && <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">{subtitle}</p>}
    </div>
    {rightText && (
      <span
        className="shrink-0 whitespace-nowrap font-mono-tech text-[11px] font-bold"
        style={{ color: rightColor }}
      >
        {rightText}
      </span>
    )}
  </div>
);

export const SliderRow: React.FC<{
  label: string;
  valueText: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
  colorClass?: '' | 'pink' | 'green' | 'amber' | 'purple';
}> = ({ label, valueText, value, min, max, step, onChange, colorClass = '' }) => {
  const inputId = React.useId();
  const safeVal = Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
  return (
    <div className="min-w-0 space-y-0.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <label htmlFor={inputId} className="truncate text-[#94A3B8]">
          {label}
        </label>
        <span className="shrink-0 whitespace-nowrap font-mono-tech font-semibold tabular-nums text-[#E2E8F0]">
          {valueText}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={safeVal}
        onChange={(e) => {
          const parsed = parseFloat(e.target.value);
          if (Number.isFinite(parsed)) {
            onChange(Math.max(min, Math.min(max, parsed)));
          }
        }}
        className={colorClass ? `axiom-slider ${colorClass}` : 'axiom-slider'}
      />
    </div>
  );
};

export const Sparkline: React.FC<{
  values: number[];
  min?: number;
  max?: number;
  color: string;
  height?: number;
}> = ({ values, min = 0, max = 100, color, height = 38 }) => {
  const w = 240;
  const range = Math.max(0.001, max - min);
  const pts = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * w;
      const y = height - ((Math.min(max, Math.max(min, v)) - min) / range) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const fillPts = `0,${height} ${pts} ${w},${height}`;

  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full overflow-visible" style={{ height }}>
      <polygon points={fillPts} fill={color} fillOpacity={0.12} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
};
