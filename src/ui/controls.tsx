import { useState } from 'react';
import type { ReactNode, CSSProperties } from 'react';
import { Check, ChevronDown } from 'lucide-react';

const LS_SEC_PREFIX = 'framelab.sec.';

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const [open, setOpen] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem(LS_SEC_PREFIX + title);
      return v == null ? true : v === '1';
    } catch (_) {
      return true;
    }
  });
  const toggle = () => {
    setOpen((o) => {
      const n = !o;
      try {
        localStorage.setItem(LS_SEC_PREFIX + title, n ? '1' : '0');
      } catch (_) {}
      return n;
    });
  };
  return (
    <section className={`sec ${open ? '' : 'is-collapsed'}`}>
      <button type="button" className="sec-head" onClick={toggle} aria-expanded={open} title={open ? '点击收起' : '点击展开'}>
        <h3>{title}</h3>
        <span className="sec-head-right">
          {hint ? <span className="sec-hint">{hint}</span> : null}
          <ChevronDown size={14} className="sec-chev" />
        </span>
      </button>
      {open ? <div className="sec-body">{children}</div> : null}
    </section>
  );
}

export function Row({ label, hint, children }: { label?: string; hint?: string; children: ReactNode }) {
  return (
    <div className="row">
      {label ? (
        <div className="row-label">
          <span>{label}</span>
          {hint ? <em>{hint}</em> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  display,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  display?: string;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return (
    <div className="slider">
      <div className="slider-top">
        <span className="slider-label">{label}</span>
        <span className="slider-val">{display ?? value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${pct}%` } as CSSProperties}
      />
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className = '',
}: {
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={`segmented ${className}`} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          className={`seg-btn ${value === o.value ? 'is-active' : ''}`}
          onClick={() => onChange(o.value)}
        >
          {o.icon}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-dot" />
    </button>
  );
}

export function FieldInput({
  value,
  placeholder,
  onChange,
  mono,
}: {
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
  mono?: boolean;
}) {
  return (
    <input
      className={`txt ${mono ? 'mono' : ''}`}
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      spellCheck={false}
    />
  );
}

export function ColorSwatches({
  presets,
  value,
  onChange,
}: {
  presets: { name: string; color: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const isPreset = presets.some((p) => p.color.toLowerCase() === value.toLowerCase());
  return (
    <div className="swatches">
      {presets.map((p) => {
        const active = p.color.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={p.color}
            type="button"
            className={`swatch ${active ? 'is-active' : ''}`}
            title={p.name}
            style={{ background: p.color }}
            onClick={() => onChange(p.color)}
          >
            {active ? <Check size={13} strokeWidth={3} /> : null}
          </button>
        );
      })}
      <label className={`swatch swatch-custom ${!isPreset ? 'is-active' : ''}`} title="自定义颜色">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}

export function ColorInline({ value, onChange, label }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="color-inline">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label || value}</span>
    </label>
  );
}
