// src/components/admin/SystemPanel.tsx
// The System Administrator's "System" view: is AIMS up, who is signing in,
// what changed in security, is every module syncing, which services are
// connected. Data comes from /admin/system/overview (System Admin only).

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiEnabled, apiSystemOverview, type SystemOverview } from '@/lib/api';
import { ROLE_LABELS } from '@/config/roles';
import { KpiTiles, VisualCard, GreenPill, EmptyVisual } from '@/components/dashboard/ExecVisuals';
import type { Role } from '@/types';
import { cn } from '@/lib/utils';

const DAY_COLOUR: Record<string, string> = { up: 'bg-[#7CCB9E]', slow: 'bg-amber-400', down: 'bg-red-600' };
const SERVICES: [string, string][] = [['api', 'Server API'], ['database', 'Database'], ['storage', 'File storage']];
const ROLE_COLOURS = ['#0F6B3E', '#7CCB9E', '#0B4D2E', '#BFE3CF', '#94A3B8', '#1E293B', '#3FAE72', '#CBD5E1', '#64748B'];
const MODULE_NAMES: Record<string, string> = {
  aims_grants: 'Grants', aims_finance: 'Finance', aims_requisitions: 'Requisitions', aims_projects: 'Projects', aims_team_tasks: 'Team tasks',
  aims_attendance_register: 'Attendance', aims_leave: 'Leave', aims_docs_library: 'Documents', aims_hr_employee_docs: 'HR files',
  aims_contracts: 'Contracts', aims_user_ops: 'Accounts', aims_employees_onboarding: 'Onboarding', aims_inventory: 'Inventory',
  aims_procurement: 'Procurement', aims_proposals: 'Proposals', aims_crm: 'CRM', aims_feed_messages: 'Feed', aims_flags: 'CD flags',
  aims_compliance_vault: 'Compliance', aims_notifications: 'Notifications', aims_offboarding: 'Offboarding',
};
const EVENT_LABEL: Record<string, { label: string; icon: string; tone: string }> = {
  failed_sign_in: { label: 'Failed sign-in', icon: 'error', tone: 'bg-red-50 text-red-800' },
  role_changed: { label: 'Role changed', icon: 'shield_person', tone: 'bg-[#E6F4EC] text-[#0B4D2E]' },
  status_changed: { label: 'Account switched on/off', icon: 'toggle_on', tone: 'bg-[#E6F4EC] text-[#0B4D2E]' },
  account_approved: { label: 'Account request approved', icon: 'how_to_reg', tone: 'bg-[#E6F4EC] text-[#0B4D2E]' },
  account_declined: { label: 'Account request declined', icon: 'person_off', tone: 'bg-slate-100 text-slate-700' },
  save_blocked: { label: 'Save blocked', icon: 'block', tone: 'bg-amber-50 text-amber-800' },
};
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
};

export function SystemPanel() {
  const navigate = useNavigate();
  const [data, setData] = useState<SystemOverview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!apiEnabled) { setError('The System view needs the AIMS server.'); return; }
    let alive = true;
    const load = () => apiSystemOverview().then((r) => { if (!alive) return; if (r.ok) { setData(r.data); setError(''); } else setError(r.error); });
    load();
    const id = window.setInterval(load, 60000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);

  if (error && !data) return <VisualCard title="System" subtitle="Live status"><EmptyVisual text={error} /></VisualCard>;
  if (!data) return <VisualCard title="System" subtitle="Live status"><EmptyVisual text="Loading system status…" /></VisualCard>;

  // 30 days, oldest first
  const days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10);
    return { date: d, rec: data.history.find((h) => h.date === d) };
  });
  const recorded = data.history.length;
  const upDays = data.history.filter((h) => Object.values(h.services).every((v) => v !== 'down')).length;
  const uptime = recorded ? Math.round((upDays / recorded) * 1000) / 10 : 100;

  const hours = data.signIns.hours.slice(6, 20);
  const maxH = Math.max(1, ...hours.map((h) => h.ok + h.failed));
  const roles = Object.entries(data.accounts.byRole).sort((a, b) => b[1] - a[1]);
  const staleMs = 6 * 3600000;

  return (
    <div className="space-y-6">
      <KpiTiles tiles={[
        { label: 'Uptime', value: `${uptime}%`, sub: recorded ? `over ${recorded} recorded day${recorded === 1 ? '' : 's'}` : 'recording starts today', icon: 'monitor_heart', onClick: () => navigate('/analytics') },
        { label: 'Signed in today', value: data.signIns.signedInToday, sub: `of ${data.signIns.totalAccounts} active accounts`, icon: 'login', onClick: () => navigate('/user-management') },
        { label: 'Failed sign-ins', value: data.signIns.failed24h, sub: 'last 24 hours', icon: 'gpp_maybe', onClick: () => navigate('/rbac?tab=audit') },
        { label: 'Account requests', value: data.accounts.pending, sub: data.accounts.pending ? 'waiting for approval' : 'none waiting', icon: 'person_add', onClick: () => navigate('/user-management') },
      ]} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="Service health" subtitle="Each bar is one day — the worst status seen that day">
          <div className="space-y-2">
            {SERVICES.map(([key, name]) => (
              <div key={key} className="grid grid-cols-[110px_minmax(0,1fr)_56px] gap-3 items-center">
                <span className="text-xs font-bold text-slate-900">{name}</span>
                <div className="flex gap-[3px]">
                  {days.map(({ date, rec }) => {
                    const st = rec?.services[key];
                    return <span key={date} title={`${date}: ${st ?? 'not recorded'}`} className={cn('flex-1 h-6 rounded-[3px]', st ? DAY_COLOUR[st] : 'bg-slate-100')} />;
                  })}
                </div>
                <span className="text-[11px] font-bold text-slate-900 text-right">{key === 'api' ? 'Up' : data.now[key as 'database' | 'storage'] === 'up' ? 'Up' : data.now[key as 'database' | 'storage'] === 'slow' ? 'Slow' : 'Down'}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] font-semibold text-slate-500 mt-2 ml-[122px] mr-[68px]"><span>30 days ago</span><span>Today</span></div>
          <div className="flex gap-4 mt-3 text-[10px] font-semibold text-slate-600">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#7CCB9E]" />Up</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />Slow</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-red-600" />Down</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-100" />Not recorded</span>
          </div>
          <p className="text-[11px] font-semibold text-slate-500 mt-2">Database answered in {data.now.dbMs} ms just now. Days are recorded whenever this view is opened.</p>
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Sign-ins today" subtitle="By hour, Kampala time — red is failed attempts">
          <div className="flex gap-1.5 h-36 items-end">
            {hours.map((h) => (
              <div key={h.hour} className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-0.5" title={`${h.hour}:00 — ${h.ok} signed in, ${h.failed} failed`}>
                {h.failed > 0 && <span className="w-full rounded-t-md bg-red-600" style={{ height: `${(h.failed / maxH) * 80}%` }} />}
                <span className={cn('w-full bg-[#7CCB9E]', h.failed ? '' : 'rounded-t-md')} style={{ height: `${Math.max(h.ok ? 4 : 0, (h.ok / maxH) * 80)}%` }} />
                <span className="text-[9px] font-semibold text-slate-500">{h.hour}</span>
              </div>
            ))}
          </div>
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Data sync by module" subtitle="Last time each module reached the server">
          {data.sync.length === 0 ? <EmptyVisual text="Modules appear here once they save to the server." /> : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {data.sync.slice(0, 12).map((m) => {
                const stale = Date.now() - Date.parse(m.updatedAt) > staleMs;
                return (
                  <div key={m.name} className={cn('rounded-xl border px-3 py-2 flex gap-2 items-center', stale ? 'border-slate-200' : 'border-[#BFE3CF]')}>
                    <span className={cn('w-2.5 h-2.5 rounded-full shrink-0', stale ? 'bg-slate-300' : 'bg-[#0F6B3E]')} />
                    <span className="min-w-0"><span className="block text-xs font-bold text-slate-900 truncate">{MODULE_NAMES[m.name] ?? m.name.replace(/^aims_/, '').replace(/_/g, ' ')}</span><span className="block text-[10px] font-semibold text-slate-500">Saved {ago(m.updatedAt)}</span></span>
                  </div>
                );
              })}
            </div>
          )}
        </VisualCard>
        <VisualCard title="Accounts by role" subtitle="Each square is one active account" action={<GreenPill onClick={() => navigate('/user-management')}>Accounts</GreenPill>}>
          <div className="flex flex-wrap gap-1.5 max-w-[360px]">
            {roles.flatMap(([role, n], i) => Array.from({ length: n }, (_, k) => <span key={`${role}-${k}`} title={ROLE_LABELS[role as Role] ?? role} className="w-6 h-6 rounded-md" style={{ background: ROLE_COLOURS[i % ROLE_COLOURS.length] }} />))}
            {Array.from({ length: data.accounts.pending }, (_, k) => <span key={`p${k}`} title="Waiting for approval" className="w-6 h-6 rounded-md border-2 border-dashed border-slate-400" />)}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
            {roles.map(([role, n], i) => (
              <span key={role} className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: ROLE_COLOURS[i % ROLE_COLOURS.length] }} />{ROLE_LABELS[role as Role] ?? role} {n}</span>
            ))}
            {data.accounts.pending > 0 && <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700"><span className="w-2.5 h-2.5 rounded-sm border border-dashed border-slate-400" />Waiting {data.accounts.pending}</span>}
          </div>
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Security events" subtitle="Latest first" action={<GreenPill onClick={() => navigate('/rbac?tab=audit')}>Audit</GreenPill>}>
          {data.events.length === 0 ? <EmptyVisual text="Sign-in failures, role changes and blocked saves show up here." /> : (
            <ul className="divide-y divide-slate-100">
              {data.events.slice(0, 7).map((e, i) => {
                const meta = EVENT_LABEL[e.kind] ?? { label: e.kind.replace(/_/g, ' '), icon: 'info', tone: 'bg-slate-100 text-slate-700' };
                return (
                  <li key={i} className="flex gap-3 items-center py-2">
                    <span className={cn('w-8 h-8 rounded-full flex items-center justify-center shrink-0', meta.tone)}><span className="material-symbols-outlined text-[16px]">{meta.icon}</span></span>
                    <span className="min-w-0"><span className="block text-xs font-bold text-slate-900">{meta.label}</span><span className="block text-[11px] font-semibold text-slate-500 truncate">{e.detail}{e.by ? ` · by ${e.by}` : ''} · {ago(e.at)}</span></span>
                  </li>
                );
              })}
            </ul>
          )}
        </VisualCard>
        <VisualCard title="Connections" subtitle="Services AIMS depends on">
          <ul className="divide-y divide-slate-100">
            {([
              ['Google sign-in', data.integrations.googleSignIn ? 'Working' : 'Needs setup — add GOOGLE_CLIENT_ID', data.integrations.googleSignIn ? 'ok' : 'warn'],
              ['Email sending', data.integrations.email ? 'Working' : 'Not set up', data.integrations.email ? 'ok' : 'warn'],
              ['AI assistant', data.integrations.ai ? 'Working' : 'Not set up', data.integrations.ai ? 'ok' : 'warn'],
              ['File storage', data.integrations.storage ? 'Working' : 'Not answering', data.integrations.storage ? 'ok' : 'bad'],
              ['Cache (Redis)', data.integrations.redis === 'off' ? 'Off — not needed' : data.integrations.redis === 'up' ? 'Working' : 'Not answering — remove REDIS_URL', data.integrations.redis === 'down' ? 'warn' : data.integrations.redis === 'up' ? 'ok' : 'off'],
            ] as [string, string, string][]).map(([name, st, tone]) => (
              <li key={name} className="flex justify-between items-center gap-3 py-2">
                <span className="text-xs font-bold text-slate-900">{name}</span>
                <span className={cn('text-[10px] font-bold px-2.5 py-1 rounded-full', tone === 'ok' ? 'bg-[#E6F4EC] text-[#0B4D2E]' : tone === 'warn' ? 'bg-amber-50 text-amber-800' : tone === 'bad' ? 'bg-red-50 text-red-800' : 'bg-slate-100 text-slate-700')}>{st}</span>
              </li>
            ))}
          </ul>
        </VisualCard>
      </div>
    </div>
  );
}
