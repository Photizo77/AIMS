// src/services/teamTaskService.ts
// Team tasks the Head of Innovations allocates to innovators (or herself).
// Stored under aims_team_tasks, which the sync engine pushes to the server
// like every other STORAGE_KEYS collection. Reads always come from storage,
// so a pull from colleagues is reflected without a module reload.

import { loadJSON, saveJSON, STORAGE_KEYS } from '@/lib/storage';

export type TaskPriority = 'high' | 'medium' | 'low';
export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface TeamTask {
  id: string;
  title: string;
  notes?: string;
  assigneeName: string;
  assignedBy: string;
  dueDate: string; // yyyy-mm-dd
  priority: TaskPriority;
  status: TaskStatus;
  /** Optional link to an innovation project */
  projectId?: string;
  projectTitle?: string;
  createdAt: string;
  updatedAt: string;
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = { todo: 'To do', in_progress: 'In progress', done: 'Done' };
export const TASK_PRIORITY_LABEL: Record<TaskPriority, string> = { high: 'High', medium: 'Medium', low: 'Low' };

export function listTeamTasks(): TeamTask[] {
  const raw = loadJSON<TeamTask[] | null>(STORAGE_KEYS.teamTasks, null);
  return Array.isArray(raw) ? raw : [];
}

function save(tasks: TeamTask[]): void {
  saveJSON(STORAGE_KEYS.teamTasks, tasks);
}

export function addTeamTask(input: Omit<TeamTask, 'id' | 'status' | 'createdAt' | 'updatedAt'>): TeamTask {
  const now = new Date().toISOString();
  const task: TeamTask = { ...input, id: `tt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, status: 'todo', createdAt: now, updatedAt: now };
  save([task, ...listTeamTasks()]);
  return task;
}

export function updateTeamTask(id: string, patch: Partial<Pick<TeamTask, 'status' | 'assigneeName' | 'dueDate' | 'priority' | 'title' | 'notes'>>): void {
  save(listTeamTasks().map((t) => (t.id === id ? { ...t, ...patch, updatedAt: new Date().toISOString() } : t)));
}

export function deleteTeamTask(id: string): void {
  save(listTeamTasks().filter((t) => t.id !== id));
}

export function isOverdue(t: TeamTask): boolean {
  return t.status !== 'done' && t.dueDate < new Date().toISOString().slice(0, 10);
}
