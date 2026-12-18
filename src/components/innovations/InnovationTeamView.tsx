// src/components/innovations/InnovationTeamView.tsx
// The innovation lead's dashboard view (Gloria's "Innovation team" view and
// any Head of Innovations): a roadmap of live projects with milestones, team
// capacity, the proposal journey and this week's tasks. The full working
// screens live under Innovations & Tasks.

import { useNavigate } from 'react-router-dom';
import { useLiveData } from '@/lib/useLiveData';
import { useInnovationTeam } from '@/lib/useInnovationTeam';
import { innovationService, isExecutingProject, proposalStatus } from '@/services/innovationService';
import { listTeamTasks, isOverdue, TASK_STATUS_LABEL, type TaskStatus } from '@/services/teamTaskService';
import { INNOVATION_STAGE_LABELS, type InnovationStage } from '@/types';
import { KpiTiles, VisualCard, GreenPill, EmptyVisual } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

const DAY = 86400000;
const CAPACITY = 6;
const STAGE_FILL: Record<InnovationStage, string> = {
  research: '#BFE3CF', concept: '#BFE3CF', prototype: '#7CCB9E', testing: '#7CCB9E', production: '#0F6B3E', deployed: '#0F6B3E',
};

export function InnovationTeamView() {
  useLiveData();
  const navigate = useNavigate();
  const { team } = useInnovationTeam();
  const all = innovationService.getAllProjects();
  const live = all.filter((p) => isExecutingProject(p) && proposalStatus(p) !== 'complete');
  const proposals = all.filter((p) => !isExecutingProject(p));
  const tasks = listTeamTasks();
  const open = tasks.filter((t) => t.status !== 'done');
  const week = Date.now() + 7 * DAY;
  const dueThisWeek = open.filter((t) => Date.parse(t.dueDate) <= week).length;
  const toReview = proposals.filter((p) => proposalStatus(p) === 'review');
  const oldestReview = toReview.map((p) => p.lifecycle?.submittedAt).filter(Boolean).sort()[0];

  // Roadmap window: from the earliest live project start to 2 months past the latest milestone
  const starts = live.map((p) => Date.parse(p.createdAt)).filter(Number.isFinite);
  const ends = live.flatMap((p) => p.milestones.map((m) => Date.parse(m.dueDate))).filter(Number.isFinite);
  const from = new Date(Math.min(Date.now() - 30 * DAY, ...starts)); from.setDate(1);
  const to = new Date(Math.max(Date.now() + 60 * DAY, ...ends, from.getTime() + 150 * DAY));
  const span = to.getTime() - from.getTime();
  const pos = (t: number) => Math.max(0, Math.min(100, ((t - from.getTime()) / span) * 100));
  const months: Date[] = [];
  for (let d = new Date(from); d <= to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);

  const journey = [
    { label: 'Draft', n: proposals.filter((p) => proposalStatus(p) === 'draft').length },
    { label: 'In review', n: toReview.length, hot: true },
    { label: 'Changes asked', n: proposals.filter((p) => proposalStatus(p) === 'changes').length },
    { label: 'Approved', n: all.filter((p) => p.lifecycle?.decision?.decision === 'approved').length },
  ];
  const cols: TaskStatus[] = ['todo', 'in_progress', 'done'];
  const thisWeek = tasks.filter((t) => t.status !== 'done' ? Date.parse(t.dueDate) <= week + 7 * DAY : Date.now() - Date.parse(t.updatedAt) < 7 * DAY);

  return (
    <div className="space-y-6">
      <KpiTiles tiles={[
        { label: 'Live projects', value: live.length, sub: `${live.filter((p) => p.stage === 'testing').length} in testing`, icon: 'lightbulb', onClick: () => navigate('/innovations') },
        { label: 'Open team tasks', value: open.length, sub: `${dueThisWeek} due this week`, icon: 'task_alt', onClick: () => navigate('/innovations?tab=tasks') },
        { label: 'Proposals to review', value: toReview.length, sub: oldestReview ? `oldest waiting ${Math.max(0, Math.round((Date.now() - Date.parse(oldestReview)) / DAY))} days` : 'none waiting', icon: 'rate_review', onClick: () => navigate('/innovations?tab=proposals') },
        { label: 'Overdue', value: open.filter(isOverdue).length, sub: 'tasks past their date', icon: 'flag', onClick: () => navigate('/innovations?tab=tasks') },
      ]} />

      <VisualCard title="Project roadmap" subtitle="Live projects, their stage and when the next milestones land" action={<GreenPill onClick={() => navigate('/innovations')}>All projects</GreenPill>}>
        {live.length === 0 ? <EmptyVisual text="Approved projects appear on the roadmap." /> : (
          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-[170px_minmax(0,1fr)] text-[11px] font-bold text-slate-600 border-b border-slate-200 pb-1.5">
                <span>Project</span>
                <span className="relative h-4">{months.map((m) => <span key={m.toISOString()} className="absolute" style={{ left: `${pos(m.getTime())}%` }}>{m.toLocaleDateString('en-GB', { month: 'short' })}</span>)}</span>
              </div>
              <div className="relative">
                {live.slice(0, 8).map((p) => {
                  const start = pos(Date.parse(p.createdAt));
                  const last = Math.max(Date.now() + 14 * DAY, ...p.milestones.map((m) => Date.parse(m.dueDate)).filter(Number.isFinite));
                  const fill = STAGE_FILL[p.stage];
                  return (
                    <div key={p.id} className="grid grid-cols-[170px_minmax(0,1fr)] items-center h-10 border-b border-slate-100">
                      <button onClick={() => navigate(`/innovations/${p.id}`)} className="text-left text-xs font-bold text-slate-900 truncate pr-2 hover:text-[#0F6B3E]">{p.title}</button>
                      <span className="relative h-full">
                        <span className={cn('absolute top-2 h-6 rounded-lg text-[10px] font-bold flex items-center pl-2.5 overflow-hidden whitespace-nowrap', fill === '#0F6B3E' ? 'text-white' : 'text-slate-900')} style={{ left: `${start}%`, width: `${Math.max(6, pos(last) - start)}%`, background: fill }}>{INNOVATION_STAGE_LABELS[p.stage]}</span>
                        {p.milestones.filter((m) => !m.completed).map((m) => (
                          <span key={m.id} title={`${m.title} · ${m.dueDate}`} className="absolute top-[13px] w-3 h-3 bg-slate-800 border-2 border-white rotate-45 -ml-1.5" style={{ left: `${pos(Date.parse(m.dueDate))}%` }} />
                        ))}
                      </span>
                    </div>
                  );
                })}
                <span className="absolute top-0 bottom-0 w-0.5 bg-red-600" style={{ left: `calc(170px + (100% - 170px) * ${pos(Date.now()) / 100})` }} aria-hidden="true" />
              </div>
              <div className="flex flex-wrap gap-4 mt-2.5 text-[10px] font-semibold text-slate-600">
                <span>◆ open milestone</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#BFE3CF]" />Research / concept</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#7CCB9E]" />Prototype / testing</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#0F6B3E]" />Production</span>
                <span className="flex items-center gap-1.5"><span className="w-0.5 h-3 bg-red-600" />Today</span>
              </div>
            </div>
          </div>
        )}
      </VisualCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Team capacity" subtitle={`Open tasks per person, out of ${CAPACITY}`}>
          {team.length === 0 ? <EmptyVisual text="Innovators appear here once their accounts are active." /> : (
            <div className="flex flex-wrap justify-around gap-4">
              {team.slice(0, 8).map((person) => {
                const k = open.filter((t) => t.assigneeName === person.name).length;
                const full = k >= CAPACITY;
                const r = 28, c = 2 * Math.PI * r, L = (Math.min(k, CAPACITY) / CAPACITY) * c;
                return (
                  <div key={person.name} className="flex flex-col items-center gap-1">
                    <svg width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={`${person.name} has ${k} open tasks`}>
                      <circle cx="38" cy="38" r={r} fill="none" stroke="#E1F2E8" strokeWidth="8" />
                      <circle cx="38" cy="38" r={r} fill="none" stroke={full ? '#D97706' : '#0F6B3E'} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${L} ${c - L}`} transform="rotate(-90 38 38)" />
                      <text x="38" y="43" textAnchor="middle" fontSize="15" fontWeight="800" fill="#0f172a">{k}</text>
                    </svg>
                    <span className="text-xs font-bold text-slate-900">{person.isMe ? 'You' : person.name.split(' ')[0]}</span>
                    <span className={cn('text-[10px] font-semibold', full ? 'text-amber-800' : 'text-slate-500')}>{full ? 'full' : `${CAPACITY - k} free`}</span>
                  </div>
                );
              })}
            </div>
          )}
        </VisualCard>
        <VisualCard title="Proposal journey" subtitle="Ideas on their way to becoming projects" action={<GreenPill onClick={() => navigate('/innovations?tab=proposals')}>Proposals</GreenPill>}>
          <div className="flex items-center gap-1.5">
            {journey.map((j, i) => (
              <div key={j.label} className="contents">
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  <span className={cn('rounded-full flex items-center justify-center text-base font-extrabold', j.hot ? 'bg-[#0F6B3E] text-white' : 'bg-[#E6F4EC] text-slate-900')} style={{ width: 44 + Math.min(j.n, 6) * 5, height: 44 + Math.min(j.n, 6) * 5 }}>{j.n}</span>
                  <span className="text-[11px] font-bold text-slate-900">{j.label}</span>
                </div>
                {i < journey.length - 1 && <span className="flex-1 h-0.5 bg-[#BFE3CF] mb-5" />}
              </div>
            ))}
          </div>
          <p className="text-[11px] font-semibold text-slate-600 mt-3">{toReview.length ? `${toReview.length} proposal${toReview.length === 1 ? ' is' : 's are'} waiting for your decision.` : 'Nothing waiting for your decision.'}</p>
        </VisualCard>
      </div>

      <VisualCard title="This week's tasks" subtitle="Due within two weeks, and what was finished in the last 7 days" action={<button onClick={() => navigate('/innovations?tab=tasks')} className="px-3 py-1.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33]">Assign a task</button>}>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {cols.map((st) => {
            const items = thisWeek.filter((t) => t.status === st);
            return (
              <div key={st} className="bg-slate-50 rounded-xl p-3 space-y-2 min-w-0">
                <p className="text-xs font-extrabold text-slate-900">{TASK_STATUS_LABEL[st]} <span className="font-semibold text-slate-500">{items.length}</span></p>
                {items.length === 0 && <p className="text-[11px] font-semibold text-slate-400">Nothing here</p>}
                {items.slice(0, 5).map((t) => (
                  <div key={t.id} className={cn('bg-white border rounded-lg px-2.5 py-2', isOverdue(t) ? 'border-red-200' : 'border-slate-200')}>
                    <p className="text-xs font-bold text-slate-900 truncate">{t.title}</p>
                    <p className={cn('text-[10px] font-semibold', isOverdue(t) ? 'text-red-700' : 'text-slate-500')}>{t.assigneeName.split(' ')[0]} · {new Date(`${t.dueDate}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </VisualCard>
    </div>
  );
}
