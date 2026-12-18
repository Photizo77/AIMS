// src/components/dashboard/ExecVisuals.tsx
// Visual building blocks for the ED / CD dashboards.
// Palette rule: shades step from deep green to pale mint as you go down
// (or across) a set. Text on the darker greens is always white; on the two
// palest shades white would be unreadable, so they carry deep-green text.
// Headings are bold, subheadings semibold and one size smaller.

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// 5C palette: one solid green, then mints. Charcoal ink on everything but the solid green.
export const STEP_GREENS = ['#0F6B3E', '#3FAE72', '#7CCB9E', '#BFE3CF', '#E1F2E8'] as const;
const INK = '#0F172A';
const DONUT = ['#0F6B3E', '#7CCB9E', '#CBD5E1', '#BFE3CF', '#94A3B8', '#3FAE72'];
const donutFill = (i: number) => DONUT[i % DONUT.length];
export const stepFill = (i: number) => STEP_GREENS[Math.min(i, STEP_GREENS.length - 1)];
export const stepInk = (i: number) => (i === 0 ? '#FFFFFF' : INK);

/** White content card: bold title, semibold smaller subtitle, optional right-hand pill/action */
export function VisualCard({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('bg-white rounded-2xl border border-slate-200 p-5 shadow-sm min-w-0', className)}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-slate-900 leading-tight">{title}</h3>
          {subtitle && <p className="text-xs font-semibold text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

/** Small green pill (white text) for card headers */
export function GreenPill({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 text-[11px] font-semibold text-white bg-[#0F6B3E] rounded-full px-3 py-1 hover:bg-[#0B5A33] transition-colors">
      {children}
    </button>
  );
}

export interface KpiTileProps { label: string; value: string | number; sub?: string; icon: string; onClick?: () => void }

/** A row of KPI tiles — each a step lighter left → right, so the row reads as one set */
export function KpiTiles({ tiles }: { tiles: KpiTileProps[] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {tiles.map((t) => (
          <button key={t.label} type="button" onClick={t.onClick} className="bg-white border border-slate-200 rounded-2xl p-4 text-left shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight text-slate-700">{t.label}</p>
              <p className="text-2xl font-extrabold mt-1 leading-none text-slate-900">{t.value}</p>
              {t.sub && <p className="text-[11px] font-semibold mt-1.5 truncate text-slate-500">{t.sub}</p>}
            </div>
            <span className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 bg-[#E6F4EC] text-[#0F6B3E]">
              <span className="material-symbols-outlined text-[22px]">{t.icon}</span>
            </span>
          </button>
        ))}
    </div>
  );
}

export interface FunnelStage { label: string; count: number; detail?: string }

/** Cone-shaped funnel: oval opening on top, curved bands narrowing downwards */
export function FunnelChart({ stages, onStage }: { stages: FunnelStage[]; onStage?: (label: string) => void }) {
  const cx = 140, y0 = 22, h = 34, gap = 5, ry = 9;
  const widths = [250, 200, 156, 118, 86, 64, 48];
  const height = y0 + stages.length * (h + gap) + 6;
  return (
    <svg viewBox={`0 0 480 ${height}`} className="w-full" role="img" aria-label="Pipeline funnel">
      {stages.map((s, i) => {
        const yt = y0 + i * (h + gap), yb = yt + h;
        const wt = widths[i] / 2, wb = widths[i + 1] / 2;
        const ly = yt + h / 2 + 6;
        return (
          <g key={s.label} onClick={() => onStage?.(s.label)} className={onStage ? 'cursor-pointer' : undefined}>
            <path d={`M${cx - wt},${yt} A${wt},${ry} 0 0 0 ${cx + wt},${yt} L${cx + wb},${yb} A${wb},${ry * 0.85} 0 0 1 ${cx - wb},${yb} Z`} fill={stepFill(i)} />
            {i === 0 && (<><ellipse cx={cx} cy={yt} rx={wt} ry={ry} fill="#3FAE72" /><ellipse cx={cx} cy={yt} rx={wt - 10} ry={ry - 3} fill="#0B4D2E" /></>)}
            <text x={cx} y={yt + h / 2 + 8} textAnchor="middle" fontSize="14" fontWeight="700" fill={stepInk(i)}>{s.count}</text>
            <line x1={cx + (wt + wb) / 2 + 6} y1={ly - 4} x2={300} y2={ly - 4} stroke="#cbd5e1" strokeDasharray="2 3" />
            <circle cx={306} cy={ly - 4} r={4} fill={stepFill(i)} />
            <text x={318} y={ly} fontSize="13" fontWeight="700" fill="#0f172a">{s.count}</text>
            <text x={346} y={ly} fontSize="12" fontWeight="600" fill="#64748b">{s.label}</text>
            {s.detail && <text x={476} y={ly} textAnchor="end" fontSize="11" fill="#94a3b8">{s.detail}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export interface DonutSlice { label: string; value: number }

/** Donut with stepped greens and a centre total */
export function GreenDonut({ slices, centerLabel, empty, format }: { slices: DonutSlice[]; centerLabel: string; empty: string; format?: (n: number) => string }) {
  const fmt = format ?? ((n: number) => String(n));
  const total = slices.reduce((s, d) => s + d.value, 0);
  const r = 36, c = 2 * Math.PI * r;
  let offset = 0;
  if (total === 0) return <EmptyVisual text={empty} />;
  return (
    <div className="flex items-center gap-5 flex-wrap">
      <svg viewBox="0 0 100 100" className="w-32 h-32 shrink-0" role="img" aria-label={centerLabel}>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#eef2f5" strokeWidth="16" />
        <g transform="rotate(-90 50 50)">
          {slices.map((s, i) => {
            const len = (s.value / total) * c;
            const el = <circle key={s.label} cx="50" cy="50" r={r} fill="none" stroke={donutFill(i)} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
            offset += len;
            return el;
          })}
        </g>
        <text x="50" y="50" textAnchor="middle" fontSize="18" fontWeight="800" fill="#0f172a">{fmt(total)}</text>
        <text x="50" y="63" textAnchor="middle" fontSize="7" fontWeight="600" fill="#64748b">{centerLabel}</text>
      </svg>
      <ul className="space-y-1.5 min-w-0">
        {slices.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2 text-xs">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: donutFill(i) }} />
            <span className="font-semibold text-slate-600 truncate">{s.label}</span>
            <span className="font-bold text-slate-900 ml-auto pl-2">{fmt(s.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface BarDatum { label: string; value: number; display?: string }

/** Rounded vertical bars, stepping lighter left → right */
export function GreenBars({ data, empty, height = 160 }: { data: BarDatum[]; empty: string; height?: number }) {
  const max = Math.max(...data.map((d) => d.value), 0);
  if (data.length === 0 || max === 0) return <EmptyVisual text={empty} />;
  return (
    <div>
      <div className="flex items-end gap-3" style={{ height }}>
        {data.map((d) => (
          <div key={d.label} className="flex-1 h-full flex flex-col items-center justify-end gap-1 min-w-0">
            <span className="text-[11px] font-bold text-slate-700">{d.display ?? d.value}</span>
            <div className="w-full max-w-[56px] rounded-t-xl" style={{ height: `${Math.max(4, (d.value / max) * 100)}%`, background: d.value === max ? '#0F6B3E' : '#7CCB9E' }} title={`${d.label}: ${d.display ?? d.value}`} />
          </div>
        ))}
      </div>
      <div className="flex gap-3 mt-2 border-t border-slate-100 pt-2">
        {data.map((d) => <p key={d.label} className="flex-1 text-[11px] font-semibold text-slate-500 text-center truncate">{d.label}</p>)}
      </div>
    </div>
  );
}

/** Weekday × hour heatmap of check-ins (darker = more people) */
export function CheckInHeatmap({ checkIns, empty }: { checkIns: { date: string; time: string }[]; empty: string }) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const hours = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  const grid = days.map(() => hours.map(() => 0));
  checkIns.forEach(({ date, time }) => {
    const d = new Date(`${date}T00:00:00`).getDay(); // 1..5 = Mon..Fri
    const hr = Number((time || '').split(':')[0]);
    const di = d - 1, hi = hours.indexOf(hr);
    if (di >= 0 && di < 5 && hi >= 0) grid[di][hi] += 1;
  });
  const max = Math.max(...grid.flat(), 0);
  if (max === 0) return <EmptyVisual text={empty} />;
  const shade = (v: number) => (v === 0 ? '#EEF4F0' : STEP_GREENS[4 - Math.min(4, Math.floor((v / max) * 4.999))]);
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `34px repeat(${hours.length}, minmax(0, 1fr))` }}>
      <span />
      {hours.map((h) => <span key={h} className="text-[10px] font-semibold text-slate-400 text-center">{h}</span>)}
      {days.map((d, di) => (
        <div key={d} className="contents">
          <span className="text-[11px] font-semibold text-slate-500 self-center">{d}</span>
          {hours.map((h, hi) => <span key={h} title={`${d} ${h}:00 — ${grid[di][hi]} check-in(s)`} className="h-5 rounded" style={{ background: shade(grid[di][hi]) }} />)}
        </div>
      ))}
    </div>
  );
}

/** Calm placeholder shown until real data exists */
export function EmptyVisual({ text }: { text: string }) {
  return (
    <div className="h-32 rounded-xl bg-slate-50 border border-dashed border-slate-200 flex flex-col items-center justify-center gap-1 text-center px-4">
      <span className="material-symbols-outlined text-[26px] text-slate-300">insights</span>
      <p className="text-xs font-semibold text-slate-400">{text}</p>
    </div>
  );
}
