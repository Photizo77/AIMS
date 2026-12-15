// src/components/innovations/MyTeamTasks.tsx
// Tasks an innovation lead assigned to the signed-in person, with a quick
// status switch. Shown on the Innovator dashboard.

import { useAuth } from '@/context/AuthContext';
import { useLiveData } from '@/lib/useLiveData';
import { isOverdue, listTeamTasks, TASK_PRIORITY_LABEL, TASK_STATUS_LABEL, updateTeamTask, type TaskStatus } from '@/services/teamTaskService';
import { VisualCard } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'done'];

export function MyTeamTasks() {
  useLiveData();
  const { user } = useAuth();
  if (!user) return null;
  const mine = listTeamTasks()
    .filter((t) => t.assigneeName === user.name)
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || a.dueDate.localeCompare(b.dueDate));
  const open = mine.filter((t) => t.status !== 'done').length;
  return (
    <VisualCard title="My tasks" subtitle={open ? `${open} open · assigned by your innovation lead` : 'Tasks your innovation lead assigns you appear here'}>
      {mine.length === 0 ? (
        <p className="text-xs font-semibold text-slate-400 py-4 text-center">Nothing assigned to you right now.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {mine.map((t) => (
            <li key={t.id} className="py-2.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className={cn('text-sm font-bold truncate', t.status === 'done' ? 'text-slate-400 line-through' : 'text-slate-900')}>{t.title}</p>
                <p className={cn('text-[11px] font-semibold', isOverdue(t) ? 'text-red-600' : 'text-slate-500')}>
                  Due {new Date(`${t.dueDate}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · {TASK_PRIORITY_LABEL[t.priority]} priority{t.projectTitle ? ` · ${t.projectTitle}` : ''} · from {t.assignedBy}
                </p>
                {t.notes && <p className="text-xs text-slate-500 mt-0.5">{t.notes}</p>}
              </div>
              <select value={t.status} onChange={(e) => updateTeamTask(t.id, { status: e.target.value as TaskStatus })} className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white" aria-label={`Status of ${t.title}`}>
                {STATUSES.map((s) => <option key={s} value={s}>{TASK_STATUS_LABEL[s]}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
    </VisualCard>
  );
}
