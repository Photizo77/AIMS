// src/services/attendanceService.ts
// ============================================================
// AIMS — Attendance register (persisted).
// Company-wide register for HR / Company Admin management:
// real-time presence, historical records, geofence violations,
// pattern anomalies and reminder comms. Built over the unified
// staff roster; every mutation saves through the storage layer so
// screens auto-update via useLiveData and data survives reloads.
// ============================================================

import { loadJSON, saveJSON, STORAGE_KEYS, demoMode, onStoreReplaced } from '@/lib/storage';
import { ACTIVE_STAFF } from '@/data/roster';

export type PresenceMode = 'physical' | 'remote' | 'absent' | 'leave';
export type HistoryStatus = 'present' | 'late' | 'absent' | 'leave';

export interface PresenceRow {
  id: string; name: string; dept: string; checkIn: string;
  mode: PresenceMode; location: string; note?: string;
}
/** One check-in to check-out stretch. `out` is '—' while the person is still in. */
export interface AttendanceSession { in: string; out: string; mode: 'physical' | 'remote'; }
/** One row per person per day. checkIn is the first arrival, checkOut the last
 *  departure ('—' while checked in), duration the hours of every finished session. */
export interface HistoryRow {
  id: string; staffId: string; name: string; dept: string; date: string;
  checkIn: string; checkOut: string; mode: 'physical' | 'remote'; status: HistoryStatus;
  duration?: string;
  sessions?: AttendanceSession[];
}
export interface Violation {
  id: string; staffId: string; name: string; ts: string; distance: string;
  attempted: string; note: string; action?: string; resolved: boolean; recurring?: boolean;
}
export interface Anomaly { id: string; name: string; detail: string; severity: 'high' | 'medium'; resolved: boolean; }
export interface Reminder { id: string; sentAt: string; subject: string; body: string; recipients: number; }

interface AttState {
  presence: PresenceRow[];
  history: HistoryRow[];
  violations: Violation[];
  anomalies: Anomaly[];
  reminders: Reminder[];
}

function dayStr(offset = 0): string { const d = new Date(); d.setDate(d.getDate() - offset); return d.toISOString().slice(0, 10); }
function displayDate(offset = 0): string { const d = new Date(); d.setDate(d.getDate() - offset); return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); }

const MODES: PresenceMode[] = ['physical', 'physical', 'remote', 'physical', 'physical', 'remote', 'absent', 'leave'];
const TIMES = ['07:58 AM', '08:05 AM', '08:12 AM', '08:27 AM', '08:31 AM', '08:45 AM', '—', '—'];

function seedState(): AttState {
  const people = ACTIVE_STAFF;
  const presence: PresenceRow[] = people.map((p, i) => {
    const mode = MODES[i % MODES.length];
    return {
      id: p.id, name: p.name, dept: p.department, checkIn: TIMES[i % TIMES.length],
      mode, location: mode === 'remote' ? 'Remote — Home' : mode === 'physical' ? 'Office (geofenced)' : '—',
      note: mode === 'absent' ? 'Not checked in today' : mode === 'leave' ? 'On approved leave' : undefined,
    };
  });

  const history: HistoryRow[] = [];
  const statusOf = (name: string, mode: PresenceMode): HistoryStatus => {
    if (mode === 'leave') return 'leave';
    if (mode === 'absent') return 'absent';
    // deterministic "late" for a couple of people
    if (name.includes('Janet') || name.includes('Isaac')) return 'late';
    return 'present';
  };
  const ciBy = (name: string): string => (name.includes('Janet') || name.includes('Isaac') ? '08:42 AM' : '08:10 AM');
  people.forEach((p, idx) => {
    const mode = MODES[idx % MODES.length];
    if (mode === 'physical' || mode === 'remote') {
      history.push({ id: `h-${p.id}-0`, staffId: p.id, name: p.name, dept: p.department, date: dayStr(0), checkIn: ciBy(p.name), checkOut: '05:30 PM', mode, status: statusOf(p.name, mode) });
    }
    history.push({ id: `h-${p.id}-1`, staffId: p.id, name: p.name, dept: p.department, date: dayStr(1), checkIn: ciBy(p.name), checkOut: '05:15 PM', mode: 'physical', status: statusOf(p.name, mode) });
  });

  const violations: Violation[] = [
    { id: 'v1', staffId: 'u-isaac', name: 'Company Administrator', ts: `${displayDate(0)}, 09:30 AM`, distance: '2km away', attempted: 'GPS 1.2456°S, 36.7891°E', note: 'Attempted physical check-in outside geofence', resolved: false, recurring: true },
    { id: 'v2', staffId: 'u-florence', name: 'Company Administrator', ts: `${displayDate(1)}, 08:55 AM`, distance: '5km away', attempted: 'GPS 1.3012°S, 36.8123°E', note: 'Attempted physical check-in outside geofence', resolved: false },
  ];

  const anomalies: Anomaly[] = [
    { id: 'an1', name: 'Company Administrator', detail: 'Recurring lateness — 8 times this month', severity: 'high', resolved: false },
    { id: 'an2', name: 'Company Administrator', detail: 'Remote check-ins 40% of month (role is office-based)', severity: 'medium', resolved: false },
    { id: 'an3', name: 'Finance department', detail: 'Late arrivals up 60% week-on-week', severity: 'high', resolved: false },
  ];

  return { presence, history, violations, anomalies, reminders: [] };
}

const persisted = loadJSON<AttState | null>(STORAGE_KEYS.attendanceRegister, null);
let state: AttState = persisted && persisted.presence
  ? persisted
  : demoMode()
    ? seedState()
    : {
        // Clean by default: an empty register until real employees are on file
        // and actually check in (roster-based "absent" rows are not seeded).
        presence: [], history: [], violations: [], anomalies: [], reminders: [],
      };
// Sync replaced the saved copy (a pull or an automatic merge): reload it.
onStoreReplaced(STORAGE_KEYS.attendanceRegister, () => { const fresh = loadJSON<AttState | null>(STORAGE_KEYS.attendanceRegister, null); if (fresh && typeof fresh === 'object') state = fresh; });

/** Reload the demo attendance register (Settings → Load demo dataset) */
export function loadDemoAttendance(): void {
  state = seedState();
  persist();
}

function persist(): void { saveJSON(STORAGE_KEYS.attendanceRegister, state); }
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const attendanceGet = {
  presence: (): PresenceRow[] => clone(state.presence),
  history: (): HistoryRow[] => clone(state.history),
  violations: (): Violation[] => clone(state.violations),
  anomalies: (): Anomaly[] => clone(state.anomalies),
  reminders: (): Reminder[] => clone(state.reminders),
  counts: () => {
    const presence = state.presence;
    return {
      total: presence.length,
      physical: presence.filter((p) => p.mode === 'physical').length,
      remote: presence.filter((p) => p.mode === 'remote').length,
      absent: presence.filter((p) => p.mode === 'absent').length,
      leave: presence.filter((p) => p.mode === 'leave').length,
      lateToday: state.history.filter((h) => h.date === dayStr(0) && h.status === 'late').length,
    };
  },
};

/** Mark an employee absent for today (management action) */
export function markAbsence(staffId: string, note: string): void {
  const person = ACTIVE_STAFF.find((s) => s.id === staffId);
  state = {
    ...state,
    presence: state.presence.map((p) => (p.id === staffId ? { ...p, mode: 'absent' as PresenceMode, location: '—', checkIn: '—', note: note || 'Marked absent by HR' } : p)),
    history: [
      {
        id: `h-${Date.now()}`, staffId, name: person?.name ?? 'Employee', dept: person?.department ?? '—',
        date: dayStr(0), checkIn: '—', checkOut: '—', mode: 'physical', status: 'absent' as HistoryStatus,
      },
      ...state.history.filter((h) => !(h.staffId === staffId && h.date === dayStr(0))),
    ],
  };
  persist();
}

export function resolveViolation(id: string, actionNote: string): void {
  state = { ...state, violations: state.violations.map((v) => (v.id === id ? { ...v, resolved: true, action: actionNote } : v)) };
  persist();
}

export function resolveAnomaly(id: string): void {
  state = { ...state, anomalies: state.anomalies.map((a) => (a.id === id ? { ...a, resolved: true } : a)) };
  persist();
}

/**
 * Record a user-initiated check-in (geofence-verified physical or remote).
 * Marks the person present in the register and writes a dated history record.
 */
export function recordUserCheckIn(staffId: string, name?: string, mode: 'physical' | 'remote' = 'remote', location = 'ARDHI Office, Kampala', verified = false): void {
  if (mode === 'physical' && !verified) return; // never record an unverified physical check-in
  const person = ACTIVE_STAFF.find((s) => s.id === staffId);
  const displayName = person?.name ?? name ?? 'Employee';
  const dept = person?.department ?? '—';
  const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  state = {
    ...state,
    presence: state.presence.map((p) => (p.id === staffId ? { ...p, mode, checkIn: time, location, note: undefined } : p)),
  };
  const date = dayStr(0);
  const existing = state.history.find((h) => h.staffId === staffId && h.date === date);
  const started: AttendanceSession = { in: time, out: '—', mode };
  if (!existing) {
    state = {
      ...state,
      history: [
        { id: `h-${Date.now()}-${staffId}`, staffId, name: displayName, dept, date, checkIn: time, checkOut: '—', mode, status: 'present' as HistoryStatus, sessions: [started] },
        ...state.history,
      ],
    };
  } else {
    const before = sessionsOf(existing);
    const open = before.find((s) => s.out === '—');
    // Already in the same way (e.g. a second device): that session carries on.
    // Switching between remote and physical ends one session and starts the next.
    if (open?.mode !== mode) {
      const sessions = [...before.map((s) => (s === open ? { ...s, out: time } : s)), started];
      const status = existing.checkIn === '—' ? 'present' as HistoryStatus : existing.status;
      state = { ...state, history: state.history.map((h) => (h.id === existing.id ? { ...withSessions(h, sessions), status } : h)) };
    }
  }
  persist();
}

/** Record a user-initiated check-out: ends today's open session and re-adds the day's hours. */
export function recordUserCheckOut(staffId: string): void {
  const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const date = dayStr(0);
  state = {
    ...state,
    history: state.history.map((h) => {
      if (h.staffId !== staffId || h.date !== date) return h;
      const sessions = sessionsOf(h);
      if (!sessions.some((s) => s.out === '—')) return h;
      return withSessions(h, sessions.map((s) => (s.out === '—' ? { ...s, out: time } : s)));
    }),
  };
  persist();
}

/** Every session of a day. Records saved before sessions existed count as one. */
export function sessionsOf(h: HistoryRow): AttendanceSession[] {
  if (h.sessions?.length) return h.sessions;
  return h.checkIn && h.checkIn !== '—' ? [{ in: h.checkIn, out: h.checkOut || '—', mode: h.mode }] : [];
}

/** How the day was worked, for filters and exports. */
export function dayMode(h: HistoryRow): string {
  return [...new Set(sessionsOf(h).map((s) => s.mode))].sort().join(' + ') || h.mode;
}

function withSessions(h: HistoryRow, sessions: AttendanceSession[]): HistoryRow {
  const finished = sessions.filter((s) => s.out !== '—');
  return {
    ...h,
    sessions,
    checkIn: sessions[0].in,
    checkOut: sessions[sessions.length - 1].out,
    // Any time at the office makes it an office day.
    mode: sessions.some((s) => s.mode === 'physical') ? 'physical' : 'remote',
    duration: finished.length ? formatMinutes(finished.reduce((sum, s) => sum + minutesBetween(s.in, s.out), 0)) : undefined,
  };
}

function minuteOfDay(time: string): number {
  const m = time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return NaN;
  const hour = m[3] ? (Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0) : Number(m[1]);
  return hour * 60 + Number(m[2]);
}

function minutesBetween(from: string, to: string): number {
  const diff = minuteOfDay(to) - minuteOfDay(from);
  if (Number.isNaN(diff)) return 0;
  return diff < 0 ? diff + 24 * 60 : diff;
}

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  return h > 0 ? `${h}h ${total % 60}m` : `${total % 60}m`;
}

/** Log a blocked physical check-in (outside the office geofence). */
export function logGeofenceAttempt(staffId: string, name: string, distanceMeters: number, coords = ''): Violation {
  const v: Violation = {
    id: `v-${Date.now()}`,
    staffId,
    name,
    ts: `${displayDate(0)}, ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`,
    distance: `${Math.round(distanceMeters)}m away`,
    attempted: coords || 'GPS location outside office radius',
    note: 'Blocked physical check-in — outside the 200m office geofence',
    resolved: false,
    recurring: false,
  };
  state = { ...state, violations: [v, ...state.violations] };
  persist();
  return clone(v);
}

/** Record reminder comms (subject/body to all active staff) */
export function sendReminder(subject: string, body: string): Reminder {
  const reminder: Reminder = { id: `rem-${Date.now()}`, sentAt: new Date().toISOString(), subject, body, recipients: ACTIVE_STAFF.length };
  state = { ...state, reminders: [reminder, ...state.reminders] };
  persist();
  return reminder;
}

/** All active staff email addresses (for real email dispatch) */
export function staffEmails(): string[] { return ACTIVE_STAFF.map((s) => s.email).filter(Boolean); }

/**
 * Attendance auto check-in: called when a user logs in.
 * Marks the person present in the register and writes a dated
 * history record (the per-user aims_attendance_{userId} session state
 * is handled separately by AttendanceContext).
 */
export function recordAutoCheckIn(staffId: string, name?: string, location = 'System login — office session'): void {
  const person = ACTIVE_STAFF.find((s) => s.id === staffId);
  const displayName = person?.name ?? name ?? 'Employee';
  const dept = person?.department ?? '—';
  const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  state = {
    ...state,
    presence: state.presence.map((p) => (p.id === staffId ? { ...p, mode: 'remote' as PresenceMode, checkIn: time, location, note: undefined } : p)),
  };
  const date = dayStr(0);
  const exists = state.history.some((h) => h.staffId === staffId && h.date === date);
  if (!exists) {
    state = {
      ...state,
      history: [
        { id: `h-${Date.now()}-${staffId}`, staffId, name: displayName, dept, date, checkIn: time, checkOut: '—', mode: 'remote', status: 'present' as HistoryStatus },
        ...state.history,
      ],
    };
  }
  persist();
}
