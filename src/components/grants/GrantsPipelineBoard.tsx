// src/components/grants/GrantsPipelineBoard.tsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { cn } from '@/lib/utils';
import { CHIP, ACCENT } from '@/lib/uiTheme';
import { KanbanCard, KanbanColumnBody, KanbanColumnHeader } from '@/components/ui/KanbanBoard';
import { GRANT_STAGES, daysUntil, grantProgress, type GrantRecord } from '@/data/grants';
import { grantService } from '@/services/grantService';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { formatMoney, grantMoney, sumGrants, useDisplayCurrency } from '@/lib/currency';


export function GrantsPipelineBoard() {
  const [cur] = useDisplayCurrency();
  const { user } = useAuth();
  const { showToast, addNotification } = useNotifications();
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('list');
  const [grants, setGrants] = useState<GrantRecord[]>(() => grantService.getCurrentGrants());

  const { filtered, bar: grantBar } = useAdvancedFilter(grants, {
    id: 'grants-pipeline', placeholder: 'Search grants, funders, pillars…',
    search: (g) => `${g.title} ${g.funder} ${g.pillar} ${g.handler} ${g.topicCode ?? ''}`,
    date: (g) => g.deadline, dateLabel: 'Deadline',
    fields: [
      { key: 'stage', label: 'Stage', get: (g) => GRANT_STAGES.find((s) => s.key === g.stage)?.label ?? g.stage },
      { key: 'funder', label: 'Funder', get: (g) => g.funder },
      { key: 'pillar', label: 'Pillar', get: (g) => g.pillar },
      { key: 'handler', label: 'Handler', get: (g) => g.handler || 'Unassigned' },
    ],
    amount: { label: 'Amount requested', get: (g) => g.amountRequested },
    exportRow: (g) => ({ Title: g.title, Funder: g.funder, Pillar: g.pillar, Handler: g.handler, Stage: g.stage, Deadline: g.deadline, 'Amount requested': g.amountRequested }),
  });

  if (!user) return null;
  const canExpressInterest = user.role === 'GRANT_WRITER' || user.role === 'GRANTS_MANAGER';

  const totalSecured = sumGrants(grants.filter((g) => g.stage === 'awarded'), 'awarded', cur);
  const activeGrants = grants.filter((g) => !['awarded', 'declined'].includes(g.stage));
  const totalPipeline = sumGrants(activeGrants, 'requested', cur);
  // Win rate is all-time (it includes grants now in history), matching the AI notes
  const allTime = grantService.getAllGrants();
  const awardedCount = allTime.filter((g) => g.stage === 'awarded').length;
  const decidedCount = allTime.filter((g) => ['awarded', 'declined'].includes(g.stage)).length;
  const winRate = decidedCount > 0 ? Math.round((awardedCount / decidedCount) * 100) : 0;
  const unassignedCount = activeGrants.filter((g) => !g.handler || g.handler === 'Unassigned').length;

  const getDeadlineColor = (days: number) => days <= 7 ? 'text-red-500 bg-red-50 border-red-200' : days <= 30 ? 'text-aims-orange bg-aims-orange/10 border-aims-orange/20' : 'text-slate-500 bg-slate-50 border-slate-200';

  const handleCardClick = (g: GrantRecord) => {
    navigate(`/grants/${g.id}`);
  };

  const handleExpressInterest = (g: GrantRecord) => {
    const updated = grantService.expressInterest(g.id, user.name);
    if (updated && updated.handler === user.name) {
      setGrants([...grantService.getCurrentGrants()]);
      addNotification({ title: 'Grant Assigned', message: `You are now assigned to "${g.title}".`, type: 'success', link: `/grants/${g.id}` });
      showToast({ title: 'Assigned', message: `You are now the handler for "${g.title}".`, type: 'success' });
    } else {
      showToast({ title: 'Already Assigned', message: 'Another writer already took this grant.', type: 'warning' });
    }
  };

  return (
    <div className="space-y-4">
      {/* Aggregate KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm', ACCENT.green)}><p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Total Secured</p><p className="text-xl font-extrabold text-slate-900 mt-1">{formatMoney(totalSecured, cur)}</p><p className="text-[10px] text-slate-400 mt-0.5">{awardedCount} awarded</p></div>
        <div className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm', ACCENT.navy)}><p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Pipeline Value</p><p className="text-xl font-extrabold text-slate-900 mt-1">{formatMoney(totalPipeline, cur)}</p><p className="text-[10px] text-slate-400 mt-0.5">{activeGrants.length} active proposals</p></div>
        <div className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm', ACCENT.orange)}><p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Win Rate</p><p className="text-xl font-extrabold text-slate-900 mt-1">{winRate}%</p><p className="text-[10px] text-slate-400 mt-0.5">{decidedCount} decided, all time</p></div>
        <div className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm', ACCENT.red)}><p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Unassigned</p><p className="text-xl font-extrabold text-slate-900 mt-1">{unassignedCount}</p><p className="text-[10px] text-slate-400 mt-0.5">open grants with no handler</p></div>
      </div>

      {/* Toggle + Search */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center bg-slate-100 rounded-lg p-1">
          <button onClick={() => setViewMode('kanban')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><span className="material-symbols-outlined text-[14px] align-middle mr-1">view_kanban</span>Kanban</button>
          <button onClick={() => setViewMode('list')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><span className="material-symbols-outlined text-[14px] align-middle mr-1">view_list</span>List</button>
        </div>
      </div>
      {grantBar}

      {/* Kanban */}
      {viewMode === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {GRANT_STAGES.map((stage) => {
            const stageGrants = filtered.filter((g) => g.stage === stage.key);
            return (
              <div key={stage.key} className="flex flex-col">
                <KanbanColumnHeader label={stage.label} count={stageGrants.length} chipClass={CHIP[stage.color]} />
                <KanbanColumnBody count={stageGrants.length} emptyLabel="No grants">
                  {stageGrants.map((g) => {
                    const days = daysUntil(g.deadline);
                    const progress = grantProgress(g);
                    const unassigned = !g.handler || g.handler === 'Unassigned';
                    return (
                      <KanbanCard key={g.id} onClick={() => handleCardClick(g)}>
                        <p className="text-sm font-bold text-slate-900 mb-1 line-clamp-2 group-hover:text-aims-navy transition-colors">{g.title}</p>
                        <div className="flex items-center gap-1 flex-wrap"><span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-aims-navy/10 text-aims-navy uppercase">{g.pillar}</span><span className="text-[9px] text-slate-400 truncate">{g.funder}</span></div>
                        <p className="text-[10px] text-slate-500 mt-1 truncate">Handler: {g.handler}</p>
                        <div className="mt-auto">
                          <div className="mb-2"><div className="flex justify-between text-[10px] mb-0.5"><span className="font-semibold text-slate-500">Progress</span><span className="font-bold text-slate-900">{progress}%</span></div><div className="w-full bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${progress}%` }} /></div></div>
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] font-bold text-slate-700">{grantMoney(g, 'requested', cur) ?? '—'}</span>
                            <div className="flex items-center gap-1.5">
                              <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded border', getDeadlineColor(days))}>{days}d left</span>
                              {unassigned && canExpressInterest && (
                                <button onClick={(e) => { e.stopPropagation(); handleExpressInterest(g); }} className="text-[10px] font-bold px-2 py-1 rounded bg-aims-green text-white hover:bg-aims-green/90 flex items-center gap-0.5">
                                  <span className="material-symbols-outlined text-[12px]">handshake</span>Express Interest
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </KanbanCard>
                    );
                  })}
                </KanbanColumnBody>
              </div>
            );
          })}
        </div>
      )}

      {/* List */}
      {viewMode === 'list' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200"><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Grant</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Funder</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Pillar</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Handler</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Stage</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Amount</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Progress</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Deadline</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((g) => {
                const days = daysUntil(g.deadline);
                const progress = grantProgress(g);
                const stageColor = GRANT_STAGES.find((s) => s.key === g.stage)?.color ?? 'navy';
                const unassigned = !g.handler || g.handler === 'Unassigned';
                return (
                  <tr key={g.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 font-bold text-slate-900">{g.title}</td>
                    <td className="py-2.5 text-slate-600 text-xs">{g.funder}</td>
                    <td className="py-2.5"><span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-aims-navy/10 text-aims-navy uppercase">{g.pillar}</span></td>
                    <td className="py-2.5 text-slate-600 text-xs">{g.handler}</td>
                    <td className="py-2.5"><span className={cn('inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide', CHIP[stageColor])}>{g.stage.replace('_', ' ')}</span></td>
                    <td className="py-2.5 text-xs font-bold text-slate-900">{grantMoney(g, 'requested', cur) ?? '—'}</td>
                    <td className="py-2.5"><div className="flex items-center gap-2"><div className="w-14 bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${progress}%` }} /></div><span className="text-[10px] font-bold text-slate-700">{progress}%</span></div></td>
                    <td className="py-2.5"><span className={cn('text-[10px] font-bold px-2 py-0.5 rounded border', getDeadlineColor(days))}>{days}d</span></td>
                    <td className="py-2.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {unassigned && canExpressInterest && (
                          <button onClick={() => handleExpressInterest(g)} className="text-[10px] font-bold px-2 py-1 rounded bg-aims-green text-white hover:bg-aims-green/90">Express Interest</button>
                        )}
                        <button onClick={() => handleCardClick(g)} className="text-xs font-bold text-aims-navy hover:underline">{'Open'}</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}


    </div>
  );
}
