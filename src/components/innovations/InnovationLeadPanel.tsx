// src/components/innovations/InnovationLeadPanel.tsx
// The innovation lead's workspace (Head of Innovations, and the System
// Administrator's "Innovation team" view): allocate team tasks to innovators
// or yourself, hand out project milestones, review proposals, watch workload
// and presence, and flag stalled projects to the ED.

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useLiveData } from '@/lib/useLiveData';
import { useInnovationTeam } from '@/lib/useInnovationTeam';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { innovationService, isExecutingProject } from '@/services/innovationService';
import { attendanceGet } from '@/services/attendanceService';
import { openFlagForED } from '@/components/grants/FlagForEDModal';
import {
  addTeamTask, deleteTeamTask, isOverdue, listTeamTasks, updateTeamTask,
  TASK_PRIORITY_LABEL, TASK_STATUS_LABEL, type TaskPriority, type TaskStatus,
} from '@/services/teamTaskService';
import { INNOVATION_STAGES, INNOVATION_STAGE_LABELS } from '@/types';
import { KpiTiles, VisualCard, GreenPill, FunnelChart, GreenBars, GreenDonut } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'done'];
const PRIORITY_CHIP: Record<TaskPriority, string> = {
  high: 'bg-red-50 text-red-700',
  medium: 'bg-amber-50 text-amber-800',
  low: 'bg-slate-100 text-slate-600',
};
const inTwoWeeks = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function InnovationLeadPanel({ showTiles = true }: { showTiles?: boolean } = {}) {
  useLiveData();
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const navigate = useNavigate();
  const { team } = useInnovationTeam();

  const tasks = listTeamTasks();
  const projects = innovationService.getAllProjects();
  const executing = projects.filter(isExecutingProject);
  const stalled = executing.filter((p) => p.daysInStage > 14);
  const toReview = projects.filter((p) => p.lifecycle?.status === 'review');
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const overdue = tasks.filter(isOverdue);

  // ── New task form ──
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState(inTwoWeeks());
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [projectId, setProjectId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  const assigneeName = assignee || user?.name || '';
  const createTask = () => {
    if (!title.trim()) { setFormError('Give the task a title.'); return; }
    if (!due) { setFormError('Pick a due date.'); return; }
    const project = executing.find((p) => p.id === projectId);
    addTeamTask({
      title: title.trim(), notes: notes.trim() || undefined, assigneeName, assignedBy: user?.name ?? 'Innovation lead',
      dueDate: due, priority, projectId: project?.id, projectTitle: project?.title,
    });
    showToast({ title: 'Task assigned', message: `${title.trim()} → ${assigneeName === user?.name ? 'you' : assigneeName}`, type: 'success' });
    setTitle(''); setNotes(''); setProjectId(''); setPriority('medium'); setDue(inTwoWeeks()); setFormError('');
  };

  const { filtered, bar } = useAdvancedFilter(tasks, {
    id: 'innovation-team-tasks', placeholder: 'Search tasks, people or projects…',
    search: (t) => `${t.title} ${t.assigneeName} ${t.projectTitle ?? ''} ${t.notes ?? ''}`,
    date: (t) => t.dueDate, dateLabel: 'Due',
    fields: [
      { key: 'assignee', label: 'Assigned to', get: (t) => t.assigneeName },
      { key: 'priority', label: 'Priority', get: (t) => TASK_PRIORITY_LABEL[t.priority] },
      { key: 'overdue', label: 'Timing', get: (t) => (isOverdue(t) ? 'Overdue' : 'On time') },
    ],
    exportRow: (t) => ({ Task: t.title, 'Assigned to': t.assigneeName, Due: t.dueDate, Priority: TASK_PRIORITY_LABEL[t.priority], Status: TASK_STATUS_LABEL[t.status], Project: t.projectTitle ?? '' }),
  });

  // ── Visual data ──
  const workload = team
    .map((p) => ({ label: p.isMe ? 'You' : p.name.split(' ')[0], value: openTasks.filter((t) => t.assigneeName === p.name).length }))
    .filter((d) => d.value > 0);
  const funnel = INNOVATION_STAGES.map((s) => ({ label: INNOVATION_STAGE_LABELS[s], count: executing.filter((p) => p.stage === s).length }));
  const teamNames = new Set(team.map((p) => p.name));
  const presence = attendanceGet.presence().filter((p) => teamNames.has(p.name));
  const presenceSlices = [
    { label: 'In office', value: presence.filter((p) => p.mode === 'physical').length },
    { label: 'Remote', value: presence.filter((p) => p.mode === 'remote').length },
    { label: 'On leave', value: presence.filter((p) => p.mode === 'leave').length },
    { label: 'Absent', value: presence.filter((p) => p.mode === 'absent').length },
  ];
  const openMilestones = executing.flatMap((p) => p.milestones.filter((m) => !m.completed).map((m) => ({ p, m })));

  const field = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0F6B3E]/30';

  return (
    <div className="space-y-6">
      {showTiles && (
        <KpiTiles tiles={[
        { label: 'Open team tasks', value: openTasks.length, sub: `${tasks.filter((t) => t.status === 'done').length} done`, icon: 'task_alt' },
        { label: 'Overdue', value: overdue.length, sub: overdue.length ? 'need a nudge' : 'all on time', icon: 'schedule' },
        { label: 'Proposals to review', value: toReview.length, sub: 'approve or send back', icon: 'rate_review', onClick: () => navigate('/tasks?review=1') },
        { label: 'Stalled projects', value: stalled.length, sub: '14+ days in one stage', icon: 'warning' },
      ]} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-2" title="Assign a task" subtitle="To a team member or yourself">
          <div className="space-y-3">
            <input value={title} onChange={(e) => { setTitle(e.target.value); setFormError(''); }} placeholder="Draft the field-test plan" className={field} aria-label="Task title" />
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-500">Assign to
                <select value={assigneeName} onChange={(e) => setAssignee(e.target.value)} className={cn(field, 'mt-1')}>
                  {team.map((p) => <option key={p.name} value={p.name}>{p.isMe ? `${p.name} (you)` : p.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-500">Due
                <input type="date" value={due} onChange={(e) => { setDue(e.target.value); setFormError(''); }} className={cn(field, 'mt-1')} />
              </label>
              <label className="text-xs font-semibold text-slate-500">Priority
                <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={cn(field, 'mt-1')}>
                  {(['high', 'medium', 'low'] as TaskPriority[]).map((p) => <option key={p} value={p}>{TASK_PRIORITY_LABEL[p]}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-500">Project (optional)
                <select value={projectId} onChange={(e) => setProjectId(e.target.value)} className={cn(field, 'mt-1')}>
                  <option value="">Not tied to a project</option>
                  {executing.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
            </div>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Notes for the assignee (optional)" className={field} aria-label="Notes" />
            {formError && <p className="text-xs font-semibold text-red-600">{formError}</p>}
            <button onClick={createTask} className="w-full py-2.5 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#0B5A33] transition-colors flex items-center justify-center gap-1.5">
              <span className="material-symbols-outlined text-[18px]">add_task</span>Assign task
            </button>
            {team.length <= 1 && <p className="text-[11px] font-semibold text-slate-400">Only you are on the team so far — innovators appear here once their accounts are active.</p>}
          </div>
        </VisualCard>
        <VisualCard className="lg:col-span-3" title="Team workload" subtitle="Open tasks per person">
          <GreenBars data={workload} empty="Assign a task to see who's carrying what." />
        </VisualCard>
      </div>

      <VisualCard title="Team task board" subtitle="Move tasks along, reassign or remove them">
        {bar}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-2">
          {STATUSES.map((st, i) => {
            const col = filtered.filter((t) => t.status === st);
            return (
              <div key={st} className="rounded-xl bg-slate-50 border border-slate-100 p-3 min-h-[140px]">
                <div className={cn('flex items-center justify-between mb-3 rounded-lg px-3 py-1.5', i === 0 ? 'bg-[#0F6B3E] text-white' : 'bg-[#E6F4EC] text-slate-900')}>
                  <span className="text-sm font-bold">{TASK_STATUS_LABEL[st]}</span>
                  <span className="text-xs font-semibold">{col.length}</span>
                </div>
                <div className="space-y-2">
                  {col.length === 0 && <p className="text-xs font-semibold text-slate-400 text-center py-4">Nothing here</p>}
                  {col.map((t) => (
                    <div key={t.id} className={cn('bg-white rounded-lg border p-3', isOverdue(t) ? 'border-red-200' : 'border-slate-200')}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900 leading-snug">{t.title}</p>
                        <span className={cn('text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0', PRIORITY_CHIP[t.priority])}>{TASK_PRIORITY_LABEL[t.priority]}</span>
                      </div>
                      {t.projectTitle && <p className="text-[11px] font-semibold text-[#0F6B3E] mt-0.5 truncate">{t.projectTitle}</p>}
                      {t.notes && <p className="text-xs text-slate-500 mt-1">{t.notes}</p>}
                      <p className={cn('text-[11px] font-semibold mt-1.5', isOverdue(t) ? 'text-red-600' : 'text-slate-500')}>Due {fmtDate(t.dueDate)}{isOverdue(t) ? ' · overdue' : ''}</p>
                      <div className="flex items-center gap-1.5 mt-2">
                        <select value={t.assigneeName} onChange={(e) => updateTeamTask(t.id, { assigneeName: e.target.value })} className="flex-1 min-w-0 text-[11px] border border-slate-200 rounded-md px-1.5 py-1 bg-white" aria-label="Reassign">
                          {!team.some((p) => p.name === t.assigneeName) && <option value={t.assigneeName}>{t.assigneeName}</option>}
                          {team.map((p) => <option key={p.name} value={p.name}>{p.isMe ? `${p.name} (you)` : p.name}</option>)}
                        </select>
                        <select value={t.status} onChange={(e) => updateTeamTask(t.id, { status: e.target.value as TaskStatus })} className="text-[11px] border border-slate-200 rounded-md px-1.5 py-1 bg-white" aria-label="Status">
                          {STATUSES.map((s) => <option key={s} value={s}>{TASK_STATUS_LABEL[s]}</option>)}
                        </select>
                        <button onClick={() => { deleteTeamTask(t.id); showToast({ title: 'Task removed', message: t.title, type: 'info' }); }} className="text-slate-300 hover:text-red-500" aria-label={`Remove ${t.title}`}>
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </VisualCard>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="Project pipeline" subtitle="Live projects by stage" action={<GreenPill onClick={() => navigate('/innovations')}>Open projects</GreenPill>}>
          <FunnelChart stages={funnel} onStage={() => navigate('/innovations')} />
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Team today" subtitle="Where your innovators are">
          <GreenDonut slices={presenceSlices} centerLabel="team" empty="No team check-ins recorded today yet." />
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Project milestones" subtitle="Hand each open milestone to someone">
          {openMilestones.length === 0 ? (
            <p className="text-xs font-semibold text-slate-400 py-6 text-center">Open milestones from live projects appear here.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {openMilestones.slice(0, 12).map(({ p, m }) => (
                <li key={m.id} className="py-2.5 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 truncate">{m.title}</p>
                    <p className="text-[11px] font-semibold text-slate-500 truncate">{p.title} · due {fmtDate(m.dueDate)}</p>
                  </div>
                  <select value={m.assigneeName} onChange={(e) => { innovationService.assignMilestone(p.id, m.id, e.target.value, user?.name ?? 'Innovation lead'); showToast({ title: 'Milestone reassigned', message: `${m.title} → ${e.target.value}`, type: 'success' }); }} className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white max-w-[45%]" aria-label={`Assign ${m.title}`}>
                    {!team.some((t) => t.name === m.assigneeName) && <option value={m.assigneeName}>{m.assigneeName}</option>}
                    {team.map((t) => <option key={t.name} value={t.name}>{t.isMe ? `${t.name} (you)` : t.name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          )}
        </VisualCard>
        <VisualCard title="Needs your attention" subtitle="Proposals waiting and stalled projects">
          {toReview.length === 0 && stalled.length === 0 ? (
            <p className="text-xs font-semibold text-slate-400 py-6 text-center">Nothing waiting — proposals to review and stalled projects show up here.</p>
          ) : (
            <ul className="space-y-2">
              {toReview.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="min-w-0"><p className="text-sm font-bold text-slate-900 truncate">{p.title}</p><p className="text-[11px] font-semibold text-slate-500">Proposal from {p.leadName}</p></div>
                  <GreenPill onClick={() => navigate('/tasks?review=1')}>Review</GreenPill>
                </li>
              ))}
              {stalled.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-red-50/60 border border-red-100">
                  <div className="min-w-0"><p className="text-sm font-bold text-slate-900 truncate">{p.title}</p><p className="text-[11px] font-semibold text-red-600">{p.daysInStage} days in {INNOVATION_STAGE_LABELS[p.stage]}</p></div>
                  <div className="flex gap-1.5 shrink-0">
                    <button onClick={() => navigate(`/innovations/${p.id}`)} className="text-[11px] font-semibold text-[#0F6B3E] border border-[#0F6B3E]/30 rounded-full px-3 py-1 hover:bg-[#0F6B3E]/5">Open</button>
                    <button onClick={() => openFlagForED({ recordLabel: `Innovation — ${p.title} stalled ${p.daysInStage} days`, sourceModule: 'innovations' })} className="text-[11px] font-semibold text-white bg-[#C2410C] rounded-full px-3 py-1 hover:bg-[#9A3412]">Flag to ED</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </VisualCard>
      </div>
    </div>
  );
}
