// src/components/grants/GrantsLeadPanel.tsx
// The grants lead's tools (the ED leads grants today; a Grants Manager gets
// the same): see the live pipeline in one picture, who is carrying what, and
// hand any grant to a writer (or yourself). Writers can still claim open
// grants themselves; drafts go straight to the ED for a decision.

import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useLiveData } from '@/lib/useLiveData';
import { useTeam } from '@/lib/useInnovationTeam';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { grantService } from '@/services/grantService';
import { GRANT_STAGES, daysUntil } from '@/data/grants';
import { CurrencySelect, formatMoney, grantMoney, sumGrants, useDisplayCurrency } from '@/lib/currency';
import { KpiTiles, VisualCard, GreenPill, FunnelChart, GreenBars } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

const isOpen = (stage: string) => stage !== 'awarded' && stage !== 'declined';
const unassigned = (h?: string) => !h || h === 'Unassigned';

export function GrantsLeadPanel({ showTiles = true }: { showTiles?: boolean }) {
  useLiveData();
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const navigate = useNavigate();
  const [cur] = useDisplayCurrency();
  const { team } = useTeam('grants');

  const current = grantService.getCurrentGrants();
  const open = current.filter((g) => isOpen(g.stage));
  const claimable = open.filter((g) => unassigned(g.handler));
  const drafting = open.filter((g) => g.stage === 'drafting');
  const withEd = open.filter((g) => g.stage === 'submitted' || g.stage === 'under_review');
  const pipelineValue = sumGrants(open, 'requested', cur);

  const funnel = GRANT_STAGES.filter((s) => s.key !== 'declined').map((s) => {
    const inStage = current.filter((g) => g.stage === s.key);
    const total = sumGrants(inStage, s.key === 'awarded' ? 'awarded' : 'requested', cur);
    return { label: s.label, count: inStage.length, detail: total > 0 ? formatMoney(total, cur) : undefined };
  });
  const workload = Object.entries(open.filter((g) => !unassigned(g.handler)).reduce<Record<string, number>>((m, g) => { m[g.handler] = (m[g.handler] ?? 0) + 1; return m; }, {}))
    .map(([name, value]) => ({ label: name === user?.name ? 'You' : name.split(' ')[0], value }))
    .sort((a, b) => b.value - a.value);

  const { filtered, bar } = useAdvancedFilter([...open].sort((a, b) => a.deadline.localeCompare(b.deadline)), {
    id: 'grants-lead-assign', placeholder: 'Search grants, funders or people…',
    search: (g) => `${g.title} ${g.funder} ${g.pillar} ${g.handler}`,
    date: (g) => g.deadline, dateLabel: 'Deadline',
    fields: [
      { key: 'handler', label: 'Handler', get: (g) => (unassigned(g.handler) ? 'Unassigned' : g.handler) },
      { key: 'stage', label: 'Stage', get: (g) => GRANT_STAGES.find((s) => s.key === g.stage)?.label ?? g.stage },
      { key: 'funder', label: 'Funder', get: (g) => g.funder },
    ],
    exportRow: (g) => ({ Grant: g.title, Funder: g.funder, Handler: g.handler, Stage: g.stage, Deadline: g.deadline, [`Requested (${cur})`]: grantMoney(g, 'requested', cur) ?? '' }),
  });

  const assign = (grantId: string, title: string, handler: string) => {
    grantService.assignHandler(grantId, handler, user?.name ?? 'Grants lead');
    showToast({ title: handler === 'Unassigned' ? 'Grant opened up' : 'Grant assigned', message: handler === 'Unassigned' ? `${title} is open for the team to claim.` : `${title} → ${handler === user?.name ? 'you' : handler}`, type: 'success' });
  };

  return (
    <div className="space-y-6">
      {showTiles && (
        <KpiTiles tiles={[
          { label: 'Open to claim', value: claimable.length, sub: 'no handler yet', icon: 'handshake', onClick: () => navigate('/grants') },
          { label: 'Being drafted', value: drafting.length, sub: `${open.filter((g) => daysUntil(g.deadline) <= 7).length} due within 7 days`, icon: 'edit_note', onClick: () => navigate('/grants') },
          { label: 'Waiting on the ED', value: withEd.length, sub: 'drafts submitted for a decision', icon: 'gavel', onClick: () => navigate('/approvals') },
          { label: 'Pipeline value', value: formatMoney(pipelineValue, cur), sub: `${open.length} open grants`, icon: 'payments', onClick: () => navigate('/grants') },
        ]} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="Grant pipeline" subtitle="Live grants by stage" action={<CurrencySelect />}>
          <FunnelChart stages={funnel} onStage={() => navigate('/grants')} />
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Team workload" subtitle="Open grants per writer">
          <GreenBars data={workload} empty="Assign a grant to see who's carrying what." />
        </VisualCard>
      </div>

      <VisualCard title="Assign grants" subtitle="Give a grant to a writer or yourself — writers can also claim open ones" action={<GreenPill onClick={() => navigate('/grants')}>All grants</GreenPill>}>
        {bar}
        {filtered.length === 0 ? (
          <p className="text-xs font-semibold text-slate-400 py-6 text-center">No open grants match.</p>
        ) : (
          <ul className="divide-y divide-slate-100 mt-2">
            {filtered.slice(0, 15).map((g) => {
              const days = daysUntil(g.deadline);
              const amount = grantMoney(g, 'requested', cur);
              return (
                <li key={g.id} className="py-3 flex items-center gap-3 flex-wrap">
                  <button onClick={() => navigate(`/grants/${g.id}`)} className="min-w-0 flex-1 text-left">
                    <p className="text-sm font-bold text-slate-900 truncate hover:text-[#0F6B3E]">{g.title}</p>
                    <p className="text-[11px] font-semibold text-slate-500 truncate">{g.funder} · {amount ?? 'Amount not set'} · {GRANT_STAGES.find((s) => s.key === g.stage)?.label}</p>
                  </button>
                  <span className={cn('text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0', days <= 7 ? 'bg-red-50 text-red-700' : days <= 30 ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600')}>{days}d left</span>
                  <select value={unassigned(g.handler) ? 'Unassigned' : g.handler} onChange={(e) => assign(g.id, g.title, e.target.value)} className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white max-w-[45%]" aria-label={`Handler for ${g.title}`}>
                    <option value="Unassigned">Open to claim</option>
                    {!unassigned(g.handler) && !team.some((p) => p.name === g.handler) && <option value={g.handler}>{g.handler}</option>}
                    {team.map((p) => <option key={p.name} value={p.name}>{p.isMe ? `${p.name} (you)` : p.name}</option>)}
                  </select>
                </li>
              );
            })}
          </ul>
        )}
        {filtered.length > 15 && <p className="text-[11px] font-semibold text-slate-400 mt-2">Showing the 15 nearest deadlines — search or filter to find others.</p>}
        {team.length <= 1 && <p className="text-[11px] font-semibold text-slate-400 mt-2">Grant writers appear in the list once their accounts are active.</p>}
      </VisualCard>
    </div>
  );
}
