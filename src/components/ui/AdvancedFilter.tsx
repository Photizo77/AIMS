// src/components/ui/AdvancedFilter.tsx
// One advanced filter bar for every list in AIMS: keyword search, date range,
// a dropdown per field (options come from the data), amount range, sort,
// saved presets (per page) and CSV export of exactly what is shown.
//
// Usage:
//   const { filtered, bar } = useAdvancedFilter(items, {
//     id: 'inventory',
//     search: (i) => `${i.name} ${i.code}`,
//     date: (i) => i.updatedAt,
//     fields: [{ key: 'category', label: 'Category', get: (i) => i.category }],
//     amount: { label: 'Value', get: (i) => i.value },
//     exportRow: (i) => ({ Name: i.name, Category: i.category }),
//   });
//   ...{bar}  {filtered.map(...)}
import { useMemo, useState, type ReactNode } from 'react';
import { exportCsv } from '@/lib/export';
import { cn } from '@/lib/utils';

export interface FilterField<T> {
  key: string;
  label: string;
  get: (row: T) => string | undefined | null;
}

export interface FilterConfig<T> {
  /** Unique per list; scopes saved presets */
  id: string;
  /** Text searched by the keyword box */
  search: (row: T) => string;
  /** ISO date (or anything Date can parse) used by the date filter */
  date?: (row: T) => string | undefined | null;
  dateLabel?: string;
  fields?: FilterField<T>[];
  amount?: { label: string; get: (row: T) => number | undefined | null };
  /** Row shape for CSV export; export is hidden when omitted */
  exportRow?: (row: T) => Record<string, unknown>;
  placeholder?: string;
}

type State = Record<string, string>;
interface Preset { id: string; name: string; state: State }

const presetsKey = (id: string) => `aims_filters_${id}`;

function loadPresets(id: string): Preset[] {
  try {
    const raw = localStorage.getItem(presetsKey(id));
    const parsed = raw ? (JSON.parse(raw) as Preset[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function startOfDay(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

function inDateRange(value: string | undefined | null, st: State): boolean {
  if (!st.date) return true;
  if (!value) return false;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return false;
  const now = new Date();
  const today = startOfDay(now).getTime();
  const day = 86400000;
  switch (st.date) {
    case 'today': return t >= today && t < today + day;
    case '7d': return t >= today - 6 * day;
    case '30d': return t >= today - 29 * day;
    case '90d': return t >= today - 89 * day;
    case 'year': return new Date(value).getFullYear() === now.getFullYear();
    case 'upcoming': return t >= today;
    case 'past': return t < today;
    case 'custom': {
      const from = st.from ? startOfDay(new Date(st.from)).getTime() : -Infinity;
      const to = st.to ? startOfDay(new Date(st.to)).getTime() + day : Infinity;
      return t >= from && t < to;
    }
    default: return true;
  }
}

export function useAdvancedFilter<T>(rows: T[], config: FilterConfig<T>): { filtered: T[]; bar: ReactNode; activeCount: number } {
  const [state, setState] = useState<State>({});
  const [open, setOpen] = useState(false);
  const [presets, setPresets] = useState<Preset[]>(() => loadPresets(config.id));
  const [presetName, setPresetName] = useState('');

  const set = (key: string, value: string) => setState((s) => {
    const next = { ...s, [key]: value };
    if (!value) delete next[key];
    return next;
  });

  // Dropdown options come from the data itself
  const options = useMemo(() => {
    const out: Record<string, string[]> = {};
    (config.fields ?? []).forEach((f) => {
      const seen = new Set<string>();
      rows.forEach((r) => { const v = f.get(r); if (v) seen.add(String(v)); });
      out[f.key] = Array.from(seen).sort((a, b) => a.localeCompare(b));
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const filtered = useMemo(() => {
    const kw = (state.q ?? '').trim().toLowerCase();
    const min = state.min ? Number(state.min) : null;
    const max = state.max ? Number(state.max) : null;
    const list = rows.filter((r) => {
      if (kw && !config.search(r).toLowerCase().includes(kw)) return false;
      if (config.date && !inDateRange(config.date(r), state)) return false;
      for (const f of config.fields ?? []) {
        const want = state[`f_${f.key}`];
        if (want && String(f.get(r) ?? '') !== want) return false;
      }
      if (config.amount && (min !== null || max !== null)) {
        const v = Number(config.amount.get(r) ?? NaN);
        if (Number.isNaN(v)) return false;
        if (min !== null && v < min) return false;
        if (max !== null && v > max) return false;
      }
      return true;
    });
    const sort = state.sort;
    if (sort) {
      const dir = sort.endsWith(':desc') ? -1 : 1;
      const key = sort.replace(/:(asc|desc)$/, '');
      const val = (r: T): string | number => {
        if (key === 'date' && config.date) return new Date(config.date(r) ?? 0).getTime() || 0;
        if (key === 'amount' && config.amount) return Number(config.amount.get(r) ?? 0);
        const f = (config.fields ?? []).find((x) => x.key === key);
        return f ? String(f.get(r) ?? '') : '';
      };
      list.sort((a, b) => {
        const x = val(a); const y = val(b);
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir;
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, state]);

  const activeCount = Object.keys(state).filter((k) => k !== 'sort' && k !== 'from' && k !== 'to').length;

  const savePreset = () => {
    const name = presetName.trim();
    if (!name || activeCount === 0) return;
    const next = [...presets.filter((p) => p.name !== name), { id: `p-${Date.now()}`, name, state }];
    setPresets(next);
    try { localStorage.setItem(presetsKey(config.id), JSON.stringify(next)); } catch { /* ignore */ }
    setPresetName('');
  };
  const removePreset = (id: string) => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    try { localStorage.setItem(presetsKey(config.id), JSON.stringify(next)); } catch { /* ignore */ }
  };

  const input = 'w-full text-xs border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-aims-green/30';
  const lbl = 'block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1';
  const hasAdvanced = Boolean(config.date || (config.fields ?? []).length || config.amount);

  const bar = (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <span className="material-symbols-outlined text-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2">search</span>
          <input
            value={state.q ?? ''}
            onChange={(e) => set('q', e.target.value)}
            placeholder={config.placeholder ?? 'Search…'}
            className="w-full text-xs border border-slate-200 rounded-full pl-9 pr-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-aims-green/30"
          />
        </div>
        {hasAdvanced && (
          <button
            onClick={() => setOpen((o) => !o)}
            className={cn('flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold transition-colors',
              open || activeCount > (state.q ? 1 : 0) ? 'bg-aims-green text-white' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50')}
          >
            <span className="material-symbols-outlined text-[16px]">tune</span>
            Filters{activeCount > 0 ? ` (${activeCount})` : ''}
          </button>
        )}
        <span className="text-[11px] font-semibold text-slate-500">{filtered.length} of {rows.length}</span>
        {config.exportRow && (
          <button
            onClick={() => exportCsv(`aims-${config.id}`, filtered.map(config.exportRow!))}
            disabled={filtered.length === 0}
            className="flex items-center gap-1 px-3 py-2 rounded-full text-xs font-bold text-aims-green hover:bg-aims-green/5 disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[16px]">download</span>CSV
          </button>
        )}
      </div>

      {open && hasAdvanced && (
        <div className="rounded-xl bg-slate-50 p-3 space-y-3">
          <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(160px,1fr))]">
            {config.date && (
              <div>
                <label className={lbl}>{config.dateLabel ?? 'Date'}</label>
                <select value={state.date ?? ''} onChange={(e) => set('date', e.target.value)} className={input}>
                  <option value="">Any time</option>
                  <option value="today">Today</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                  <option value="year">This year</option>
                  <option value="upcoming">Today or later</option>
                  <option value="past">Before today</option>
                  <option value="custom">Custom range…</option>
                </select>
              </div>
            )}
            {state.date === 'custom' && (
              <>
                <div><label className={lbl}>From</label><input type="date" value={state.from ?? ''} onChange={(e) => set('from', e.target.value)} className={input} /></div>
                <div><label className={lbl}>To</label><input type="date" value={state.to ?? ''} onChange={(e) => set('to', e.target.value)} className={input} /></div>
              </>
            )}
            {(config.fields ?? []).map((f) => (
              <div key={f.key}>
                <label className={lbl}>{f.label}</label>
                <select value={state[`f_${f.key}`] ?? ''} onChange={(e) => set(`f_${f.key}`, e.target.value)} className={input}>
                  <option value="">All</option>
                  {options[f.key]?.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              </div>
            ))}
            {config.amount && (
              <>
                <div><label className={lbl}>{config.amount.label} from</label><input type="number" inputMode="numeric" value={state.min ?? ''} onChange={(e) => set('min', e.target.value)} className={input} placeholder="0" /></div>
                <div><label className={lbl}>{config.amount.label} to</label><input type="number" inputMode="numeric" value={state.max ?? ''} onChange={(e) => set('max', e.target.value)} className={input} placeholder="No limit" /></div>
              </>
            )}
            <div>
              <label className={lbl}>Sort by</label>
              <select value={state.sort ?? ''} onChange={(e) => set('sort', e.target.value)} className={input}>
                <option value="">Default order</option>
                {config.date && <><option value="date:desc">{config.dateLabel ?? 'Date'} (newest)</option><option value="date:asc">{config.dateLabel ?? 'Date'} (oldest)</option></>}
                {config.amount && <><option value="amount:desc">{config.amount.label} (high to low)</option><option value="amount:asc">{config.amount.label} (low to high)</option></>}
                {(config.fields ?? []).map((f) => <option key={f.key} value={`${f.key}:asc`}>{f.label} (A–Z)</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeCount > 0 && (
              <button onClick={() => setState({})} className="text-[11px] font-bold text-red-600 hover:underline flex items-center gap-0.5">
                <span className="material-symbols-outlined text-[14px]">filter_alt_off</span>Clear all
              </button>
            )}
            {presets.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-white ring-1 ring-inset ring-slate-200 pl-3 pr-1 py-0.5">
                <button onClick={() => setState({ ...p.state })} className="text-[11px] font-semibold text-slate-700">{p.name}</button>
                <button onClick={() => removePreset(p.id)} className="text-slate-400 hover:text-red-500" aria-label={`Delete preset ${p.name}`}>
                  <span className="material-symbols-outlined text-[14px]">close</span>
                </button>
              </span>
            ))}
            <div className="ml-auto flex items-center gap-1">
              <input value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Save these filters as…" className="text-[11px] border border-slate-200 rounded-full px-3 py-1 w-44 bg-white focus:outline-none focus:ring-1 focus:ring-aims-green/30" />
              <button onClick={savePreset} disabled={!presetName.trim() || activeCount === 0} className="text-[11px] font-bold text-aims-green hover:underline disabled:opacity-40">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return { filtered, bar, activeCount };
}
