import { useEffect, useState, type ReactNode } from 'react';

/** True on phone-width screens, so charts can use a narrower drawing size (larger text). */
export function useNarrow(px = 620) {
  const q = `(max-width: ${px}px)`;
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [q]);
  return narrow;
}
import type { Band } from '../model/forecast';

/** P10–P90 minutes, one decimal (crossings are interpolated, so tenths are meaningful). */
export function fmtRange(b: Band): string {
  if (!isFinite(b.lo)) return '>240 min';
  if (b.lo <= 0) return 'now';
  const f = (x: number) => x.toFixed(1);
  if (!isFinite(b.hi)) return `${f(b.lo)}–>240 min`.replace('–>240', '+');
  return f(b.lo) === f(b.hi) ? `${f(b.lo)} min` : `${f(b.lo)}–${f(b.hi)} min`;
}

export type Urgency = 'calm' | 'watch' | 'act';
export function urgencyOf(impairLo: number, frostLo: number): Urgency {
  if (frostLo <= 15 || impairLo <= 3) return 'act';
  if (frostLo <= 45 || impairLo <= 12) return 'watch';
  return 'calm';
}

export function Flake({ className = 'flake' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      {[0, 60, 120].map((a) => (
        <g key={a} transform={`rotate(${a} 24 24)`}>
          <path d="M24 3v42" />
          <path d="M24 10l-5-5M24 10l5-5M24 38l-5 5M24 38l5 5" />
          <path d="M24 17l-3.5-3.5M24 17l3.5-3.5M24 31l-3.5 3.5M24 31l3.5 3.5" />
        </g>
      ))}
    </svg>
  );
}

const paths: Record<string, ReactNode> = {
  forecast: <><path d="M3 12h4l3-7 4 14 3-7h4" /></>,
  stats: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  hand: <><path d="M7 11V5.5a1.5 1.5 0 013 0V11M10 10V4a1.5 1.5 0 013 0v6M13 10V5a1.5 1.5 0 013 0v7M16 9.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-1a6 6 0 01-5-2.7L4 14.5a1.6 1.6 0 012.5-2L8 14" /></>,
  shield: <><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" /></>,
  speak: <><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" /></>,
  share: <><path d="M12 3v12M7 8l5-5 5 5" /><path d="M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" /></>,
  locate: <><circle cx="12" cy="12" r="4" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></>,
  play: <><path d="M7 4l13 8-13 8z" /></>,
  stop: <><rect x="6" y="6" width="12" height="12" rx="2" /></>,
  door: <><path d="M14 3H6v18h8M10 12h10M17 9l3 3-3 3" /></>,
  drop: <><path d="M12 3c3.5 4.5 6 7.8 6 11a6 6 0 0 1-12 0c0-3.2 2.5-6.5 6-11z" /></>,
  plan: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M7 14h3M7 17h6" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  x: <><path d="M6 6l12 12M18 6L6 18" /></>,
};

export function Icon({ name }: { name: keyof typeof paths | string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: Record<T, string>; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {(Object.keys(options) as T[]).map((k) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{options[k]}</button>
      ))}
    </div>
  );
}

export function Switch({ label, desc, checked, onChange }: { label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch">
      <span>
        <span className="lbl-text">{label}</span>
        {desc && <><br /><span className="desc">{desc}</span></>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
