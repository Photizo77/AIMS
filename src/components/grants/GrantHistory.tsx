// src/components/grants/GrantHistory.tsx
// Grants whose deadline has passed. They leave the active lists and pop-ups
// automatically and are kept here, marked Applied or Not applied.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { grantService, wasApplied } from '@/services/grantService';
import { GRANT_STAGES, type GrantRecord } from '@/data/grants';
import { cn } from '@/lib/utils';

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? dateStr : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function GrantHistory({ only }: { only?: (g: GrantRecord) => boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<'' | 'applied' | 'not_applied'>('');
  const [q, setQ] = useState('');

  const history = grantService.getGrantHistory().filter((g) => (only ? only(g) : true));
  const rows = useMemo(() => history.filter((g) => {
    if (outcome === 'applied' && !wasApplied(g)) return false;
    if (outcome === 'not_applied' && wasApplied(g)) return false;
    if (q.trim()) {
      const t = q.toLowerCase();
      if (!`${g.title} ${g.funder} ${g.pillar}`.toLowerCase().includes(t)) return false;
    }
    return true;
  }), [history, outcome, q]);

  const appliedCount = history.filter(wasApplied).length;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-3 text-left">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full flex items-center justify-center bg-slate-100 text-slate-600">
            <span className="material-symbols-outlined text-[20px]">history</span>
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Grant History</h3>
            <p className="text-xs font-semibold text-slate-500">
              {history.length} past deadline · {appliedCount} applied for · {history.length - appliedCount} not applied for
            </p>
          </div>
        </div>
        <span className="material-symbols-outlined text-slate-500">{open ? 'expand_less' : 'expand_more'}</span>
      </button>

      {open && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search title, funder or pillar"
              className="flex-1 min-w-[200px] text-xs border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-green/30"
            />
            <select value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)} className="text-xs border border-slate-200 rounded-lg px-3 py-2 bg-white">
              <option value="">All outcomes</option>
              <option value="applied">Applied for</option>
              <option value="not_applied">Not applied for</option>
            </select>
          </div>
          {rows.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">{history.length === 0 ? 'No grant deadlines have passed yet.' : 'No grants match these filters.'}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {rows.map((g) => {
                const applied = wasApplied(g);
                const stage = GRANT_STAGES.find((s) => s.key === g.stage)?.label ?? g.stage;
                return (
                  <button key={g.id} onClick={() => navigate(`/grants/${g.id}`)} className="w-full flex items-center justify-between gap-3 py-2.5 text-left hover:bg-slate-50 rounded-lg px-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">{g.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">{g.funder} · Deadline {formatDate(g.deadline)}{applied ? ` · ${stage}` : ''}</p>
                    </div>
                    <span className={cn('shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full', applied ? 'bg-aims-green/10 text-aims-green' : 'bg-slate-100 text-slate-600')}>
                      {applied ? 'Applied' : 'Not applied'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
