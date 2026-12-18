// src/pages/Grants.tsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { cn } from '@/lib/utils';
import { CHIP } from '@/lib/uiTheme';
import { GRANT_STAGES, daysUntil, grantProgress, type GrantRecord } from '@/data/grants';
import { grantService, importGrantOpportunities } from '@/services/grantService';
import { GrantEnrichmentPanel } from '@/components/grants/GrantEnrichmentPanel';
import type { GrantEnrichmentData } from '@/lib/grantEnrichment';
import { GrantsPipelineBoard } from '@/components/grants/GrantsPipelineBoard';
import { KanbanCard, KanbanColumnBody, KanbanColumnHeader } from '@/components/ui/KanbanBoard';
import { DashboardAiInsights } from '@/components/dashboard/DashboardAiInsights';
import { PageHero } from '@/components/ui/PageHero';
import { AIPanel } from '@/components/ai/AIPanel';
import { grantPipelineInsights } from '@/lib/aiEngine';
import { useLiveData } from '@/lib/useLiveData';
import { GrantHistory } from '@/components/grants/GrantHistory';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { CURRENCIES, CurrencySelect, formatMoney, grantMoney, sumGrants, useDisplayCurrency, type Currency } from '@/lib/currency';
import { KpiTiles } from '@/components/dashboard/ExecVisuals';
import { readCallDocument, readCallIntoGrant } from '@/lib/grantCall';


// Roles that see the FULL org-wide pipeline on this page
const FULL_VIEW_ROLES = ['CD', 'ED', 'COMPANY_ADMIN', 'SYS_ADMIN'];

interface TimelineEvent { date: string; kind: 'milestone' | 'activity'; title: string; sub?: string; done?: boolean; overdue?: boolean; }

function buildTimeline(g: GrantRecord): TimelineEvent[] {
  const milestoneEvents: TimelineEvent[] = g.milestones.map((m) => ({
    date: m.dueDate, kind: 'milestone', title: m.title, sub: `Assigned to ${m.assignee}`,
    done: m.completed, overdue: !m.completed && new Date(m.dueDate).getTime() < Date.now(),
  }));
  const activityEvents: TimelineEvent[] = g.activity.map((a) => ({
    date: a.timestamp.slice(0, 10), kind: 'activity', title: a.action, sub: a.actor,
  }));
  return [...milestoneEvents, ...activityEvents].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function Grants() {
  useLiveData(); // keep the AI insights in step with grants as they are added or moved
  const { user } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('list');
  const [scope, setScope] = useState<'mine' | 'shared'>('shared');
  const [cur] = useDisplayCurrency();
  const [showAdd, setShowAdd] = useState(false);
  const [newGrant, setNewGrant] = useState({ title: '', funder: '', pillar: '', description: '', deadline: '', amount: '', currency: 'USD' as Currency, assignMe: true });
  const [callLink, setCallLink] = useState('');
  const [callFile, setCallFile] = useState<File | null>(null);

  // Import the live grant opportunity watchlist (Horizon Europe + ARDHI tracker)
  function handleImportWatchlist() {
    const count = importGrantOpportunities();
    showToast({
      title: count > 0 ? `${count} Grant${count > 1 ? 's' : ''} Imported` : 'Watchlist Up to Date',
      message: count > 0 ? 'Live opportunity watchlist added to aims_grants — reloading the view.' : 'The grant watchlist was already imported — no duplicates were added.',
      type: count > 0 ? 'success' : 'info',
    });
    if (count > 0) window.setTimeout(() => window.location.reload(), 700);
  }

  // Apply enriched fields into the Add Grant form (only fills fields left blank)
  function handleEnrichApply(d: GrantEnrichmentData) {
    const deadlineOnly = (raw: string | null): string => {
      const iso = (raw ?? '').match(/^(\d{4}-\d{2}-\d{2})/);
      if (iso) return iso[1];
      if (raw) {
        const t = new Date(raw).getTime();
        if (!Number.isNaN(t) && t > 0) return new Date(t).toISOString().slice(0, 10);
      }
      return '';
    };
    const ugxAmount = (d.award_value_ceiling ?? '').replace(/[^0-9.]/g, '');
    setNewGrant((s) => ({
      ...s,
      title: s.title || (d.grant_title ?? ''),
      funder: s.funder || (d.funder_donor ?? ''),
      pillar: s.pillar || (d.thematic_focus ? d.thematic_focus.slice(0, 45) : ''),
      description: s.description || (d.what_it_funds_abstract ?? ''),
      deadline: s.deadline || deadlineOnly(d.submission_deadline),
      amount: s.amount || (ugxAmount ? ugxAmount : ''),
    }));
    showToast({
      title: 'Enriched Grant Applied',
      message: 'Title, funder, pillar, dates and amounts from the source page were copied into this form (blank fields only).',
      type: 'success',
    });
  }

  // Advanced filter for the writer workspace (before the guards: hooks run on every render)
  const writerPool = user
    ? grantService.getCurrentGrants()
        .filter((g) => scope === 'shared' || g.handler === user.name || g.contributors.includes(user.name))
        .filter((g) => showClosed || (g.stage !== 'awarded' && g.stage !== 'declined'))
        .sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime())
    : [];
  const { filtered: visible, bar: grantBar } = useAdvancedFilter(writerPool, {
    id: 'grants-writer', placeholder: 'Title, funder, pillar…',
    search: (g) => `${g.title} ${g.funder} ${g.pillar} ${g.handler} ${g.topicCode ?? ''}`,
    date: (g) => g.deadline, dateLabel: 'Deadline',
    fields: [
      { key: 'stage', label: 'Stage', get: (g) => GRANT_STAGES.find((s) => s.key === g.stage)?.label ?? g.stage },
      { key: 'funder', label: 'Funder', get: (g) => g.funder },
      { key: 'pillar', label: 'Pillar', get: (g) => g.pillar },
      { key: 'handler', label: 'Handler', get: (g) => g.handler },
    ],
    amount: { label: 'Amount requested', get: (g) => g.amountRequested },
    exportRow: (g) => ({ Title: g.title, Funder: g.funder, Pillar: g.pillar, Handler: g.handler, Stage: g.stage, Deadline: g.deadline, 'Amount requested': g.amountRequested }),
  });

  if (!user) return <div className="p-8 text-center text-slate-500">Loading…</div>;

  // ── CD / ED / Admins: FULL org-wide pipeline board ──
  if (FULL_VIEW_ROLES.includes(user.role)) {
    return (
      <div className="space-y-6">
        <PageHero
          title="Grants Pipeline"
          subtitle="Organization-wide grant tracking from identification to award"
          icon="volunteer_activism"
          actions={
            <button onClick={handleImportWatchlist} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold bg-white/15 border border-white/25 text-white hover:bg-white/25 transition-colors">
              <span className="material-symbols-outlined text-[15px]">playlist_add</span>Import Grant Watchlist
            </button>
          }
        />
        <AIPanel compact title="AI Insights — Your Grants" insights={grantPipelineInsights()} />
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <div className="flex justify-end mb-3"><CurrencySelect /></div>
          <GrantsPipelineBoard />
        </div>
        <GrantHistory />
      </div>
    );
  }

  // ── Grant Writers / everyone else: MY GRANTS personal workspace ──
  const userName = user.name;
  // Live store (not the static seed) so grants added by any writer appear instantly
  // Grants past their deadline leave the lists automatically (see Grant History)
  const allLiveGrants = grantService.getCurrentGrants();
  const myGrants = allLiveGrants.filter((g) => g.handler === userName || g.contributors.includes(userName));
  const showAll = scope === 'shared';

  const activeMine = myGrants.filter((g) => !['awarded', 'declined'].includes(g.stage));
  const nextDeadline = activeMine.length > 0 ? activeMine.reduce((min, g) => daysUntil(g.deadline) < daysUntil(min.deadline) ? g : min) : null;
  const myPendingTasks = myGrants.reduce((count, g) => count + g.milestones.filter((m) => !m.completed && m.assignee === userName).length, 0);
  const mySecured = sumGrants(grantService.getMyGrants(userName).filter((g) => g.stage === 'awarded'), 'awarded', cur);

  const getDeadlineColor = (days: number) => days <= 7 ? 'text-red-500 bg-red-50 border-red-200' : days <= 30 ? 'text-aims-orange bg-aims-orange/10 border-aims-orange/20' : 'text-slate-500 bg-slate-50 border-slate-200';

  const pillarSuggestions = Array.from(new Set(allLiveGrants.map((g) => g.pillar).filter(Boolean))).slice(0, 10);

  const handleAddGrant = () => {
    const amount = Number(String(newGrant.amount).replace(/,/g, ''));
    const assignMe = newGrant.assignMe;
    if (!newGrant.title.trim() || !newGrant.funder.trim() || !newGrant.deadline || !(amount > 0)) {
      showToast({ title: 'Missing Details', message: 'Provide at least a title, funder, deadline and requested amount.', type: 'error' });
      return;
    }
    const created = grantService.createGrant({
      title: newGrant.title,
      funder: newGrant.funder,
      pillar: newGrant.pillar,
      description: newGrant.description,
      deadline: newGrant.deadline,
      amountRequested: amount,
      currency: newGrant.currency,
      link: callLink,
      handler: assignMe ? user.name : 'Unassigned',
      createdBy: user.name,
    });
    setShowAdd(false);
    setNewGrant({ title: '', funder: '', pillar: '', description: '', deadline: '', amount: '', currency: 'USD', assignMe: true });
    // Read the call straight away (document first, else the link) — runs in the background.
    const file = callFile, link = callLink.trim();
    setCallFile(null); setCallLink('');
    if (file || /^https?:\/\//i.test(link)) {
      void (async () => {
        try {
          const input = file ? { text: await readCallDocument(file) } : { url: link };
          const out = await readCallIntoGrant(created.id, input, user.name);
          showToast(out.ok
            ? { title: 'Call read', message: `${created.title}: summary, ${out.info.eligibility.length} eligibility rule(s)${out.info.deadline ? ` and deadline ${out.info.deadline}` : ''}.`, type: 'success' }
            : { title: "Couldn't read the call", message: out.error, type: 'error' });
        } catch (e) {
          grantService.setCallStatus(created.id, 'failed', (e as Error).message);
          showToast({ title: "Couldn't read the call", message: (e as Error).message, type: 'error' });
        }
      })();
    }
    showToast({ title: 'Grant Added', message: `"${created.title}" added to the shared pipeline${assignMe ? ' — assigned to you.' : ' — leave it open for the team to claim.'}`, type: 'success' });
    navigate(`/grants/${created.id}`);
  };

  return (
    <div className="space-y-6">
      <PageHero
        title="Grants"
        subtitle="Add opportunities, collaborate with the team and share resources on every grant"
        icon="volunteer_activism"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={handleImportWatchlist} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold bg-white/15 border border-white/25 text-white hover:bg-white/25 transition-colors">
              <span className="material-symbols-outlined text-[15px]">playlist_add</span>Import Watchlist
            </button>
            <button onClick={() => setShowAdd(true)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold bg-white text-aims-navy hover:bg-aims-mint transition-colors">
              <span className="material-symbols-outlined text-[15px]">add_circle</span>Add Grant
            </button>
          </div>
        }
      />

      <KpiTiles tiles={[
        { label: 'My active grants', value: activeMine.length, sub: 'as handler or contributor', icon: 'folder_shared', onClick: () => setScope('mine') },
        { label: 'Next deadline', value: nextDeadline ? `${daysUntil(nextDeadline.deadline)}d` : '—', sub: nextDeadline ? nextDeadline.title : 'no active grants', icon: 'event', onClick: () => nextDeadline && navigate(`/grants/${nextDeadline.id}`) },
        { label: 'My pending tasks', value: myPendingTasks, sub: 'milestones assigned to you', icon: 'checklist' },
        { label: 'My secured value', value: formatMoney(mySecured, cur), sub: 'awarded grants you worked on', icon: 'workspace_premium' },
      ]} />

      <DashboardAiInsights scope="grants" title="Needs a look" onlyAttention />

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex-1 min-w-[260px] [&>div]:mb-0">{grantBar}</div>
          <CurrencySelect className="pb-1.5" />
          <div className="min-w-[140px]">
            <label className="block text-xs font-semibold text-slate-500 mb-1">Show</label>
            <select value={showClosed ? 'all' : 'active'} onChange={(e) => setShowClosed(e.target.value === 'all')} className="w-full text-xs border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-aims-navy/30">
              <option value="active">Active only</option>
              <option value="all">Include closed</option>
            </select>
          </div>
        </div>
      </div>

      {visible.length === 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center shadow-sm">
          <span className="material-symbols-outlined text-[48px] text-slate-300 mb-3">volunteer_activism</span>
          <p className="text-sm font-bold text-slate-700 mb-1">No grants match your filters</p>
          <p className="text-xs text-slate-400">{showAll ? 'Nothing in the shared pipeline matches yet — add the first grant opportunity.' : 'You are not currently assigned as Handler or Contributor on any grants in this view.'}</p>
          {!showAll && (
            <button onClick={() => setShowAdd(true)} className="mt-4 px-4 py-2 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 flex items-center gap-1.5 mx-auto">
              <span className="material-symbols-outlined text-[15px]">add_circle</span>Add Grant
            </button>
          )}
        </div>
      )}

      {/* View toggle */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center bg-slate-100 rounded-lg p-1">
            <button onClick={() => setScope('mine')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', scope === 'mine' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>My Grants</button>
            <button onClick={() => setScope('shared')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', scope === 'shared' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>All Shared Grants</button>
          </div>
          <div className="flex items-center bg-slate-100 rounded-lg p-1">
            <button onClick={() => setViewMode('kanban')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><span className="material-symbols-outlined text-[14px] align-middle mr-1">view_kanban</span>Kanban</button>
            <button onClick={() => setViewMode('list')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><span className="material-symbols-outlined text-[14px] align-middle mr-1">view_list</span>List</button>
          </div>
        </div>
        <p className="text-[10px] text-slate-400 italic">{showAll ? 'Every grant in the shared pipeline — open any grant to view, add resources or comment' : 'Showing grants where you are Handler or Contributor'}</p>
      </div>

      {/* Kanban — My Grants by stage */}
      {viewMode === 'kanban' && visible.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {GRANT_STAGES.map((stage) => {
            const stageGrants = visible.filter((g) => g.stage === stage.key);
            return (
              <div key={stage.key} className="flex flex-col">
                <KanbanColumnHeader label={stage.label} count={stageGrants.length} chipClass={CHIP[stage.color]} />
                <KanbanColumnBody count={stageGrants.length} emptyLabel="None">
                  {stageGrants.map((g) => {
                    const progress = grantProgress(g);
                    const days = daysUntil(g.deadline);
                    return (
                      <KanbanCard key={g.id} onClick={() => navigate(`/grants/${g.id}`)}>
                        <p className="text-sm font-bold text-slate-900 mb-1 line-clamp-2 group-hover:text-aims-navy transition-colors">{g.title}</p>
                        <p className="text-[10px] text-slate-500 truncate">{g.funder}</p>
                        <div className="mt-auto">
                          <div className="mb-2"><div className="w-full bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${progress}%` }} /></div></div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold text-slate-700 truncate">{grantMoney(g, 'requested', cur) ?? 'Amount not set'}</span>
                            <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded border shrink-0', days <= 7 ? 'text-red-500 bg-red-50 border-red-200' : days <= 30 ? 'text-aims-orange bg-aims-orange/10 border-aims-orange/20' : 'text-slate-500 bg-slate-50 border-slate-200')}>{days}d</span>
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

      {/* List — expandable grant rows */}
      {viewMode === 'list' && visible.length > 0 && (
      <div className="space-y-4">
        {visible.map((g) => {
          const days = daysUntil(g.deadline);
          const progress = grantProgress(g);
          const isExpanded = expandedId === g.id;
          const isHandler = g.handler === userName;
          const isContributor = g.contributors.includes(userName);
          const membership = isHandler
            ? { label: 'You are Handler', cls: 'bg-aims-green/10 text-aims-green border-aims-green/20' }
            : isContributor
              ? { label: 'You are Contributor', cls: 'bg-aims-navy/10 text-aims-navy border-aims-navy/20' }
              : g.handler === 'Unassigned'
                ? { label: 'Unassigned — claim it', cls: 'bg-aims-orange/10 text-aims-orange border-aims-orange/20' }
                : { label: 'Shared grant', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
          const stageColor = GRANT_STAGES.find((s) => s.key === g.stage)?.color ?? 'navy';
          const timeline = buildTimeline(g);
          const nextMilestone = g.milestones.find((m) => !m.completed);

          return (
            <div key={g.id} className={cn('bg-white rounded-xl border shadow-sm transition-all', isExpanded ? 'border-aims-navy shadow-md' : 'border-slate-200')}>
              <div className="p-5 cursor-pointer" onClick={() => setExpandedId(isExpanded ? null : g.id)}>
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="flex-1 min-w-[240px]">
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span className={cn('inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide', CHIP[stageColor])}>{g.stage.replace('_', ' ')}</span>
                      <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded border', membership.cls)}>{membership.label}</span>
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-aims-navy/10 text-aims-navy uppercase">{g.pillar}</span>
                    </div>
                    <p className="text-base font-extrabold text-slate-900">{g.title}</p>
                    <p className="text-xs font-semibold text-slate-500 mt-0.5">{g.funder} • {grantMoney(g, 'requested', cur) ? `Requested ${grantMoney(g, 'requested', cur)}` : 'Amount not set'}{g.amountAwarded ? ` • Awarded ${grantMoney(g, 'awarded', cur)}` : ''}</p>
                    {nextMilestone && <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1"><span className="material-symbols-outlined text-[12px]">flag</span>Next up: {nextMilestone.title} (due {formatDate(nextMilestone.dueDate)})</p>}
                  </div>
                  <div className="text-right flex flex-col items-end gap-2">
                    <span className={cn('text-xs font-bold px-2.5 py-1 rounded border', getDeadlineColor(days))}><span className="material-symbols-outlined text-[12px] align-middle mr-1">event</span>{days}d until deadline</span>
                    <div className="w-36">
                      <div className="flex justify-between text-[10px] mb-0.5"><span className="font-semibold text-slate-500">Progress</span><span className="font-bold text-slate-900">{progress}%</span></div>
                      <div className="w-full bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${progress}%` }} /></div>
                    </div>
                    {g.handler === 'Unassigned' && g.stage !== 'awarded' && g.stage !== 'declined' && (
                      <button onClick={(e) => { e.stopPropagation(); grantService.expressInterest(g.id, userName); showToast({ title: 'Grant claimed', message: `${g.title} is yours — you're the handler now.`, type: 'success' }); }} className="px-3 py-1.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33]">Claim</button>
                    )}
                    <span className="text-xs font-bold text-aims-navy flex items-center gap-1">{isExpanded ? 'Hide Timeline' : 'View Timeline'}<span className="material-symbols-outlined text-[16px]">{isExpanded ? 'expand_less' : 'expand_more'}</span></span>
                  </div>
                </div>
              </div>

              {isExpanded && (
                <div className="px-5 pb-5 border-t border-slate-100 pt-4">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-3">Grant Timeline — Milestones & Activity</p>
                  <div className="relative">
                    <div className="absolute left-[11px] top-2 bottom-2 w-0.5 bg-slate-200" />
                    <div className="space-y-3">
                      {timeline.map((ev, idx) => (
                        <div key={idx} className="relative flex gap-3">
                          <div className={cn('relative z-10 w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 border-2 border-white',
                            ev.kind === 'activity' ? 'bg-slate-300' : ev.done ? 'bg-aims-green' : ev.overdue ? 'bg-red-500' : 'bg-slate-200')}>
                            <span className={cn('material-symbols-outlined text-[12px]', ev.kind === 'activity' ? 'text-white' : ev.done ? 'text-white' : ev.overdue ? 'text-white' : 'text-slate-500')}>
                              {ev.kind === 'activity' ? 'radio_button_checked' : ev.done ? 'check' : ev.overdue ? 'warning' : 'circle'}
                            </span>
                          </div>
                          <div className={cn('flex-1 pb-1 rounded-lg px-3 py-2 border', ev.kind === 'milestone' ? (ev.done ? 'bg-aims-green/5 border-aims-green/20' : ev.overdue ? 'bg-red-50 border-red-200' : 'bg-slate-50 border-slate-200') : 'bg-white border-slate-100')}>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <p className={cn('text-sm font-bold', ev.done ? 'text-slate-500 line-through' : ev.overdue ? 'text-red-600' : 'text-slate-900')}>{ev.title}</p>
                              <div className="flex items-center gap-2">
                                {ev.kind === 'milestone' && <span className={cn('text-[9px] font-bold px-1.5 py-0.5 rounded uppercase', ev.done ? 'bg-aims-green/15 text-aims-green' : ev.overdue ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-500')}>{ev.done ? 'Done' : ev.overdue ? 'Overdue' : 'Pending'}</span>}
                                {ev.kind === 'activity' && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase bg-aims-navy/10 text-aims-navy">Activity</span>}
                                <span className="text-[10px] text-slate-400 font-mono">{formatDate(ev.date)}</span>
                              </div>
                            </div>
                            {ev.sub && <p className="text-[10px] text-slate-500 mt-0.5">{ev.sub}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between flex-wrap gap-2">
                    <p className="text-[10px] text-slate-400">Deadline: {formatDate(g.deadline)} • Handler: {g.handler}{g.contributors.length > 0 ? ` • Contributors: ${g.contributors.join(', ')}` : ''}</p>
                    <button onClick={() => navigate(`/grants/${g.id}`)} className="px-4 py-2 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 transition-colors flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-[16px]">open_in_new</span>Open Full Detail
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      )}

      {/* Past deadlines — applied for or not */}
      <GrantHistory only={showAll ? undefined : (g) => g.handler === userName || g.contributors.includes(userName)} />

      {/* Add Grant Modal — any grant writer can add a shared opportunity */}
      {showAdd && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowAdd(false)} />
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="bg-white border-b border-slate-200 px-6 py-4 text-slate-900 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#0F6B3E] flex items-center gap-1.5"><span className="material-symbols-outlined text-[14px]">volunteer_activism</span>Add Grant Opportunity</p>
                  <h2 className="text-lg font-extrabold text-slate-900 mt-0.5">New Grant</h2>
                  <p className="text-xs font-semibold text-slate-500">Added to the shared pipeline — the whole grants team can see it, add resources and comment</p>
                </div>
                <button onClick={() => setShowAdd(false)} className="text-slate-400 hover:text-[#0F6B3E] shrink-0"><span className="material-symbols-outlined">close</span></button>
              </div>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              <GrantEnrichmentPanel onApply={handleEnrichApply} compact />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block"><span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Grant Title *</span>
                    <input value={newGrant.title} onChange={(e) => setNewGrant((s) => ({ ...s, title: e.target.value }))} placeholder="e.g. Climate-Smart Irrigation Scale-Up" className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30" />
                  </label>
                </div>
                <label className="block">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Funder *</span>
                  <input value={newGrant.funder} onChange={(e) => setNewGrant((s) => ({ ...s, funder: e.target.value }))} placeholder="e.g. USAID, EU, Mastercard Foundation" className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30" />
                </label>
                <label className="block">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Pillar / Programme</span>
                  <input value={newGrant.pillar} onChange={(e) => setNewGrant((s) => ({ ...s, pillar: e.target.value }))} placeholder="e.g. Land Rights, Climate, Livelihoods" list="pillar-suggestions" className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30" />
                  <datalist id="pillar-suggestions">{pillarSuggestions.map((p) => <option key={p} value={p} />)}</datalist>
                </label>
                <div className="sm:col-span-2">
                  <label className="block"><span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Description</span>
                    <textarea value={newGrant.description} onChange={(e) => setNewGrant((s) => ({ ...s, description: e.target.value }))} rows={3} placeholder="What the opportunity funds, who it serves and why ARDHI is a strong fit…" className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30 resize-y" />
                  </label>
                </div>
                <label className="block">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Deadline *</span>
                  <input type="date" value={newGrant.deadline} onChange={(e) => setNewGrant((s) => ({ ...s, deadline: e.target.value }))} className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30" />
                </label>
                <label className="block">
                  <span className="block text-xs font-semibold text-slate-600 mb-1">Requested amount *</span>
                  <div className="flex gap-2">
                    <select value={newGrant.currency} onChange={(e) => setNewGrant((s) => ({ ...s, currency: e.target.value as Currency }))} className="text-sm border border-slate-200 rounded-lg px-2 py-2 bg-white" aria-label="Currency">
                      {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <input value={newGrant.amount} onChange={(e) => setNewGrant((s) => ({ ...s, amount: e.target.value }))} placeholder="e.g. 150,000" className="flex-1 min-w-0 text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30" />
                  </div>
                </label>
              </div>
              <div className="rounded-xl border border-[#BFE3CF] bg-[#F4FAF6] p-3 space-y-2">
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px] text-[#0F6B3E]">auto_awesome</span>The call — AI reads it as soon as you save</p>
                <p className="text-[11px] font-semibold text-slate-600">Add the link to the call or attach the call document. AIMS pulls out a summary, who is eligible and the deadline, and puts them on the grant.</p>
                <input value={callLink} onChange={(e) => setCallLink(e.target.value)} placeholder="https://… link to the call" aria-label="Link to the call" className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white" />
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <span className="px-3 py-1.5 border border-slate-300 rounded-lg bg-white font-bold cursor-pointer">Attach call document</span>
                  <input type="file" accept=".pdf,.docx,.txt,.md" className="sr-only" onChange={(e) => setCallFile(e.target.files?.[0] ?? null)} />
                  <span className="truncate">{callFile ? callFile.name : 'PDF, Word or text'}</span>
                </label>
              </div>
              <label className="flex items-center gap-2 p-3 bg-slate-50 rounded-lg border border-slate-100 cursor-pointer">
                <input type="checkbox" checked={newGrant.assignMe} onChange={(e) => setNewGrant((s) => ({ ...s, assignMe: e.target.checked }))} className="w-4 h-4 rounded accent-aims-green" />
                <span className="text-xs font-bold text-slate-700">Assign to me as Handler</span>
                <span className="text-[10px] text-slate-400 ml-auto">Untick to leave it unassigned so anyone on the team can claim it</span>
              </label>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <p className="text-[10px] text-slate-400 italic">Stored in aims_grants · appears instantly for the whole team</p>
              <div className="flex items-center gap-2">
                <button onClick={() => setShowAdd(false)} className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg">Cancel</button>
                <button onClick={handleAddGrant} className="px-5 py-2 bg-aims-green text-white text-xs font-bold rounded-lg hover:bg-aims-green/90 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[15px]">add_circle</span>Add Grant
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}