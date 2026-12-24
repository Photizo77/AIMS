// src/components/grants/SectionMap.tsx
// One row per proposal, one square per section. Clicking a proposal carries on
// where the person last worked; clicking a square opens that section.

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveData } from '@/lib/useLiveData';
import { daysUntil, type GrantRecord } from '@/data/grants';
import { PROPOSAL_SECTION_DEFS } from '@/services/proposalService';
import { proposalProgress, SECTION_SHORT, workLink } from '@/lib/sectionMap';
import { VisualCard, EmptyVisual } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

function whenText(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86400000);
  if (days <= 0) return `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  if (days < 7) return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const COLS = 'grid grid-cols-[minmax(150px,1.9fr)_repeat(6,minmax(64px,1fr))_72px] gap-2 items-center';

export function SectionMap({ grants, person }: { grants: GrantRecord[]; person: string }) {
  const version = useLiveData();
  const navigate = useNavigate();
  const rows = useMemo(
    () => [...grants].sort((a, b) => a.deadline.localeCompare(b.deadline)).map((g) => ({ g, ...proposalProgress(g.id, person, g.description) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grants.map((g) => g.id + g.deadline).join('|'), person, version],
  );

  return (
    <VisualCard title="Section map" subtitle="What is written in each proposal. Click a proposal to carry on where you stopped, or a square to open that section">
      {rows.length === 0 ? <EmptyVisual text="Claim a grant and its proposal sections appear here." /> : (
        <div className="overflow-x-auto">
          <div className="min-w-[760px] p-0.5">
            <div className={cn(COLS, 'pb-2')}>
              <span />
              {PROPOSAL_SECTION_DEFS.map((d) => <span key={d.key} className="text-[11px] font-bold text-slate-600 text-center">{SECTION_SHORT[d.key]}</span>)}
              <span />
            </div>
            {rows.map(({ g, cells, resume, last }) => {
              const days = daysUntil(g.deadline);
              return (
                <div key={g.id} className={cn(COLS, 'py-2.5 border-t border-slate-200')}>
                  <button type="button" onClick={() => navigate(workLink(g.id, resume))} className="text-left min-w-0 group">
                    <span className="block text-[13px] font-bold text-slate-900 truncate underline underline-offset-4 decoration-slate-300 group-hover:decoration-slate-900" title={g.title}>{g.title}</span>
                    <span className="block text-[11px] font-semibold text-slate-600 truncate mt-1">{last ? `${SECTION_SHORT[last.key]}, ${whenText(last.at ?? '')}` : 'Not started by you'}</span>
                  </button>
                  {cells.map((c) => (
                    <button
                      key={c.key} type="button" onClick={() => navigate(workLink(g.id, c))}
                      aria-label={`${c.title} of ${g.title}: ${c.state === 'none' ? 'not started' : c.state}${last?.key === c.key ? ', where you last worked' : ''}`}
                      className={cn(
                        'h-12 rounded-[10px] text-[11px] font-bold flex items-center justify-center transition-colors',
                        c.state === 'ready' && 'bg-[#0F6B3E] text-white hover:bg-[#0B5A33]',
                        c.state === 'drafting' && 'bg-[#BFE3CF] text-slate-900 hover:bg-[#A9DABD]',
                        c.state === 'none' && 'border-2 border-dashed border-slate-300 bg-white text-slate-500 hover:border-slate-500 hover:text-slate-900',
                        last?.key === c.key && 'ring-2 ring-slate-800 ring-offset-2',
                      )}
                    >
                      {c.state === 'ready' ? <span className="material-symbols-outlined text-[20px]" aria-hidden="true">check</span> : c.state === 'drafting' ? 'Drafting' : 'Start'}
                    </button>
                  ))}
                  <span className="text-right"><span className={cn('text-[11px] font-bold px-2 py-1 rounded-full whitespace-nowrap', days <= 10 ? 'bg-red-100 text-red-800' : days <= 30 ? 'bg-amber-100 text-amber-800' : 'bg-[#E6F4EC] text-[#0B4D2E]')}>{days} days</span></span>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-3 text-[11px] font-semibold text-slate-600">
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#0F6B3E]" />Ready</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#BFE3CF]" />Drafting</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded border-2 border-dashed border-slate-300" />Not started</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded ring-2 ring-slate-800" />Where you last worked</span>
            </div>
          </div>
        </div>
      )}
    </VisualCard>
  );
}
