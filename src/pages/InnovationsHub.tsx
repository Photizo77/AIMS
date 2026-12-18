// src/pages/InnovationsHub.tsx
// Innovations & Tasks for innovation leads (Head of Innovations, and the
// System Administrator who leads the team): Projects, Proposals, Team tasks.

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PageHero } from '@/components/ui/PageHero';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useLiveData } from '@/lib/useLiveData';
import { innovationService, isExecutingProject, proposalStatus } from '@/services/innovationService';
import { listTeamTasks } from '@/services/teamTaskService';
import { ProposalModal } from '@/components/innovations/ProposalModal';
import { InnovationLeadPanel } from '@/components/innovations/InnovationLeadPanel';
import { INNOVATION_STAGES, INNOVATION_STAGE_LABELS, type InnovationProject, type InnovationStage } from '@/types';
import { cn } from '@/lib/utils';

type Tab = 'projects' | 'proposals' | 'tasks';
const DAY = 86400000;
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
const ugx = (n: number) => (n >= 1e6 ? `UGX ${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `UGX ${Math.round(n / 1e3)}K` : `UGX ${n}`);

export function InnovationsHub() {
  useLiveData();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'projects';
  const go = (t: Tab) => setParams(t === 'projects' ? {} : { tab: t });
  const [showNew, setShowNew] = useState(false);
  const all = innovationService.getAllProjects();
  const live = all.filter(isExecutingProject);
  const proposals = all.filter((p) => !isExecutingProject(p));
  const counts: Record<Tab, number> = {
    projects: live.length,
    proposals: proposals.filter((p) => proposalStatus(p) === 'review').length,
    tasks: listTeamTasks().filter((t) => t.status !== 'done').length,
  };
  if (!user) return null;
  return (
    <div className="space-y-6">
      <PageHero title="Innovations & Tasks" subtitle="Your team's projects, proposals and tasks" icon="lightbulb"
        actions={<button onClick={() => setShowNew(true)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold">New project</button>} />
      <nav className="flex gap-1 border-b border-slate-200" role="tablist" aria-label="Innovations sections">
        {([['projects', 'Projects'], ['proposals', 'Proposals'], ['tasks', 'Team tasks']] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)} className={cn('flex items-center gap-2 px-4 py-2.5 text-sm font-bold border-b-[3px] -mb-px', tab === k ? 'border-[#0F6B3E] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800')}>
            {label}<span className={cn('text-[11px] font-bold px-2 rounded-full', tab === k ? 'bg-[#0F6B3E] text-white' : 'bg-slate-100 text-slate-600')}>{counts[k]}</span>
          </button>
        ))}
      </nav>
      {tab === 'projects' && <Projects projects={live} />}
      {tab === 'proposals' && <Proposals proposals={proposals} reviewer={user.name} />}
      {tab === 'tasks' && <InnovationLeadPanel showTiles={false} />}
      <ProposalModal open={showNew} editing={null} creatorName={user.name} onClose={() => setShowNew(false)} onSaved={() => { setShowNew(false); go('proposals'); }} />
    </div>
  );
}

// ───────── Projects ─────────
function Projects({ projects }: { projects: InnovationProject[] }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [stage, setStage] = useState<InnovationStage | 'all'>('all');
  const shown = projects.filter((p) => (stage === 'all' || p.stage === stage) && `${p.title} ${p.leadName} ${p.contributorNames.join(' ')}`.toLowerCase().includes(q.toLowerCase()));
  const status = (p: InnovationProject): [string, string] => {
    if (proposalStatus(p) === 'complete') return ['Complete', 'bg-[#E6F4EC] text-[#0B4D2E]'];
    if (p.daysInStage > 14) return [`Stalled ${p.daysInStage} days`, 'bg-red-50 text-red-800'];
    if (!p.budget) return ['No budget yet', 'bg-slate-100 text-slate-700'];
    const overdue = p.milestones.some((m) => !m.completed && Date.parse(m.dueDate) < Date.now());
    return overdue ? ['Milestone overdue', 'bg-amber-50 text-amber-800'] : ['On track', 'bg-[#E6F4EC] text-[#0B4D2E]'];
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects or people" aria-label="Search projects" className="flex-1 min-w-[220px] border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white" />
        {(['all', ...INNOVATION_STAGES] as const).map((s) => {
          const n = s === 'all' ? projects.length : projects.filter((p) => p.stage === s).length;
          return <button key={s} onClick={() => setStage(s)} className={cn('px-3 py-1.5 rounded-full text-xs font-bold border', stage === s ? 'bg-[#0F6B3E] text-white border-[#0F6B3E]' : 'bg-white text-slate-800 border-slate-200')}>{s === 'all' ? 'All' : INNOVATION_STAGE_LABELS[s]} {n}</button>;
        })}
      </div>
      {shown.length === 0 ? (
        <p className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm font-semibold text-slate-400">{projects.length ? 'No projects match.' : 'Approved proposals become projects here.'}</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {shown.map((p) => {
            const si = INNOVATION_STAGES.indexOf(p.stage);
            const next = p.milestones.filter((m) => !m.completed).sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
            const [st, stCls] = status(p);
            const pct = Math.max(0, Math.min(100, p.progressPercent || 0));
            const r = 22, c = 2 * Math.PI * r, L = (pct / 100) * c;
            return (
              <button key={p.id} onClick={() => navigate(`/innovations/${p.id}`)} className="text-left bg-white border border-slate-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-shadow flex flex-col gap-3">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-extrabold text-slate-900 truncate">{p.title}</p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E6F4EC] text-[#0B4D2E]">{INNOVATION_STAGE_LABELS[p.stage]}</span>
                      <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full', stCls)}>{st}</span>
                    </div>
                  </div>
                  <svg width="58" height="58" viewBox="0 0 58 58" role="img" aria-label={`${pct}% done`} className="shrink-0">
                    <circle cx="29" cy="29" r={r} fill="none" stroke="#E1F2E8" strokeWidth="7" />
                    <circle cx="29" cy="29" r={r} fill="none" stroke="#0F6B3E" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${L} ${c - L}`} transform="rotate(-90 29 29)" />
                    <text x="29" y="33" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0f172a">{pct}%</text>
                  </svg>
                </div>
                <div>
                  <div className="flex gap-[3px]">{INNOVATION_STAGES.map((s, k) => <span key={s} className={cn('flex-1 h-1.5 rounded-full', k <= si ? 'bg-[#0F6B3E]' : 'bg-[#E1F2E8]')} />)}</div>
                  <p className="text-[10px] font-semibold text-slate-500 mt-1">{p.daysInStage} days in {INNOVATION_STAGE_LABELS[p.stage]}</p>
                </div>
                <div className="flex gap-2 items-center bg-slate-50 rounded-xl px-3 py-2">
                  <span className="material-symbols-outlined text-[#0F6B3E] text-[18px]">flag</span>
                  <span className="min-w-0"><span className="block text-[10px] font-semibold text-slate-500">Next milestone</span><span className="block text-xs font-bold text-slate-900 truncate">{next ? `${next.title} · ${new Date(next.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : 'None set'}</span></span>
                </div>
                {p.budget ? (
                  <div>
                    <div className="flex justify-between text-[10px] font-semibold text-slate-500"><span>Budget</span><span className="font-bold text-slate-900">{ugx(p.budgetSpent ?? 0)} of {ugx(p.budget)}</span></div>
                    <div className="h-1.5 rounded-full bg-[#E1F2E8] mt-1"><div className="h-full rounded-full bg-[#7CCB9E]" style={{ width: `${Math.min(100, ((p.budgetSpent ?? 0) / p.budget) * 100)}%` }} /></div>
                  </div>
                ) : null}
                <div className="flex items-center justify-between">
                  <div className="flex -space-x-1.5">
                    {[...new Set([p.leadName, ...p.contributorNames])].slice(0, 5).map((n) => <span key={n} title={n} className="w-7 h-7 rounded-full bg-[#E6F4EC] border-2 border-white text-[10px] font-extrabold text-slate-900 flex items-center justify-center">{initials(n)}</span>)}
                  </div>
                  <span className="text-xs font-bold text-[#0F6B3E]">Open →</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ───────── Proposals ─────────
const STATUS_PILL: Record<string, [string, string]> = {
  draft: ['Draft', 'bg-slate-100 text-slate-700'], review: ['In review', 'bg-[#E6F4EC] text-[#0B4D2E]'],
  changes: ['Changes asked', 'bg-amber-50 text-amber-800'], archived: ['Archived', 'bg-slate-100 text-slate-500'],
};
function Proposals({ proposals, reviewer }: { proposals: InnovationProject[]; reviewer: string }) {
  const { showToast } = useNotifications();
  const order = { review: 0, changes: 1, draft: 2, archived: 3 } as Record<string, number>;
  const list = [...proposals].sort((a, b) => (order[proposalStatus(a)] ?? 9) - (order[proposalStatus(b)] ?? 9));
  const [selId, setSelId] = useState<string>('');
  const sel = list.find((p) => p.id === selId) ?? list[0];
  const [feedback, setFeedback] = useState('');
  const decide = (decision: 'approved' | 'changes') => {
    if (!sel) return;
    if (decision === 'changes' && feedback.trim().length < 5) { showToast({ title: 'Add feedback', message: 'Say what should change.', type: 'error' }); return; }
    const r = innovationService.decideProposal(sel.id, decision, reviewer, feedback);
    if (!r) { showToast({ title: 'Not in review', message: 'Only proposals sent for review can be decided.', type: 'error' }); return; }
    showToast({ title: decision === 'approved' ? 'Approved — project started' : 'Changes requested', message: sel.title, type: 'success' });
    setFeedback('');
  };
  if (list.length === 0) return <p className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm font-semibold text-slate-400">No proposals yet.</p>;
  const lc = sel?.lifecycle;
  const waited = lc?.submittedAt ? Math.max(0, Math.round((Date.now() - Date.parse(lc.submittedAt)) / DAY)) : null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <section className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-2 self-start">
        <h2 className="text-sm font-bold text-slate-900">Proposals</h2>
        {list.map((p) => {
          const [label, cls] = STATUS_PILL[proposalStatus(p)] ?? [proposalStatus(p), 'bg-slate-100 text-slate-700'];
          return (
            <button key={p.id} onClick={() => { setSelId(p.id); setFeedback(''); }} className={cn('w-full text-left rounded-xl border px-3 py-2.5', sel?.id === p.id ? 'border-[#0F6B3E] bg-[#E6F4EC]' : 'border-slate-200 bg-white')}>
              <span className="flex justify-between gap-2 items-center"><span className="text-sm font-bold text-slate-900 truncate">{p.title}</span><span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0', cls)}>{label}</span></span>
              <span className="block text-[11px] font-semibold text-slate-500 mt-0.5">{p.leadName}{p.lifecycle?.submittedAt ? ` · sent ${new Date(p.lifecycle.submittedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</span>
            </button>
          );
        })}
      </section>
      {sel && (
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <div className="flex justify-between gap-3 flex-wrap">
            <div><h2 className="text-lg font-extrabold text-slate-900">{sel.title}</h2><p className="text-xs font-semibold text-slate-500">{sel.leadName}{lc?.category ? ` · ${lc.category}` : ''}{lc?.timeline ? ` · ${lc.timeline}` : ''}</p></div>
            {proposalStatus(sel) === 'review' && <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#E6F4EC] text-[#0B4D2E] self-start">In review{waited !== null ? ` · ${waited} days` : ''}</span>}
          </div>
          <h3 className="text-sm font-bold text-slate-900 mt-4">What it is</h3>
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{sel.description || '—'}</p>
          {lc?.expectedImpact && (<><h3 className="text-sm font-bold text-slate-900 mt-4">Expected impact</h3><p className="text-sm text-slate-700 leading-relaxed">{lc.expectedImpact}</p></>)}
          {lc?.budgetLines && lc.budgetLines.length > 0 && (
            <>
              <h3 className="text-sm font-bold text-slate-900 mt-4 mb-1">Budget</h3>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {lc.budgetLines.map((l, i) => <tr key={i}><td className="py-1.5 text-slate-900">{l.item}</td><td className="py-1.5 text-slate-500 capitalize">{l.kind}</td><td className="py-1.5 text-right font-bold text-slate-900">{ugx(l.amount)}</td></tr>)}
                  <tr><td className="pt-2 font-extrabold text-slate-900" colSpan={2}>Total</td><td className="pt-2 text-right font-extrabold text-slate-900">{ugx(lc.budgetLines.reduce((s, l) => s + l.amount, 0))}</td></tr>
                </tbody>
              </table>
            </>
          )}
          {lc?.decision && <p className="text-xs font-semibold text-slate-600 mt-4">Last decision: {lc.decision.decision === 'approved' ? 'approved' : 'changes asked'} by {lc.decision.reviewer}{lc.decision.feedback ? ` — "${lc.decision.feedback}"` : ''}</p>}
          {proposalStatus(sel) === 'review' ? (
            <div className="border-t border-slate-200 mt-5 pt-4">
              <label htmlFor="proposal-feedback" className="block text-xs font-bold text-slate-900 mb-1.5">Your feedback</label>
              <textarea id="proposal-feedback" rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder={`What should ${sel.leadName.split(' ')[0]} change, or why it is approved`} className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
              <div className="flex gap-2 mt-3">
                <button onClick={() => decide('approved')} className="px-4 py-2 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#0B5A33]">Approve and start project</button>
                <button onClick={() => decide('changes')} className="px-4 py-2 border border-slate-300 text-slate-900 text-sm font-bold rounded-lg hover:bg-slate-50">Ask for changes</button>
              </div>
            </div>
          ) : (
            <p className="text-xs font-semibold text-slate-500 mt-5 border-t border-slate-200 pt-4">{proposalStatus(sel) === 'draft' ? 'Still a draft — it can be decided once it is sent for review.' : proposalStatus(sel) === 'changes' ? 'Waiting for the author to revise and resend.' : 'No action needed.'}</p>
          )}
        </section>
      )}
    </div>
  );
}
