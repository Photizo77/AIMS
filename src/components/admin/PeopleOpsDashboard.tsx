// src/components/admin/PeopleOpsDashboard.tsx
// The Company Admin's dashboard: people and operations only — new joiners,
// who is out this week, contracts ending, staff files, headcount and
// equipment. Read from the live HR, attendance, contract and inventory stores.

import { useNavigate } from 'react-router-dom';
import { useLiveData } from '@/lib/useLiveData';
import { userOpsGet } from '@/services/userOpsService';
import { listOnboarding, getDirectoryEntries, listPendingSubmissions } from '@/services/employeeService';
import { contractGet } from '@/services/contractService';
import { leaveGet } from '@/services/leaveService';
import { attendanceGet } from '@/services/attendanceService';
import { inventoryGet } from '@/services/inventoryService';
import { ACTIVE_STAFF } from '@/data/roster';
import { KpiTiles, VisualCard, GreenPill, EmptyVisual } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

const DAY = 86400000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
const STEP_LABELS = ['Account', 'Role', 'Login sent', 'Equipment'];

export function PeopleOpsDashboard() {
  useLiveData();
  const navigate = useNavigate();
  const go = (path: string, tab?: string) => navigate(path, { state: tab ? { tab } : undefined });

  // ── Headcount ──
  const directory = getDirectoryEntries().filter((d) => d.status !== 'offboarded');
  const people = [...ACTIVE_STAFF.map((s) => ({ name: s.name, department: s.department })), ...directory.map((d) => ({ name: d.name, department: d.department }))];
  const byDept = Object.entries(people.reduce<Record<string, number>>((m, p) => { const k = p.department || 'Unassigned'; m[k] = (m[k] ?? 0) + 1; return m; }, {}))
    .map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const maxDept = Math.max(1, ...byDept.map((d) => d.value));

  // ── New joiners ──
  const joiners = userOpsGet.onboardees().filter((o) => o.steps.some((s) => !s.done));
  const thisMonth = iso(new Date()).slice(0, 7);
  const joiningThisMonth = userOpsGet.onboardees().filter((o) => (o.startDate ?? o.hired ?? '').startsWith(thisMonth)).length;

  // ── Contracts ending in 90 days ──
  const now = Date.now();
  const ending = contractGet()
    .filter((c) => c.endDate && c.status !== 'terminated')
    .map((c) => ({ name: c.employeeName, days: Math.round((Date.parse(c.endDate as string) - now) / DAY) }))
    .filter((c) => c.days >= 0 && c.days <= 90)
    .sort((a, b) => a.days - b.days);

  // ── Who's out this week (from the attendance register) ──
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const week = Array.from({ length: 5 }, (_, i) => new Date(monday.getTime() + i * DAY));
  const history = attendanceGet.history();
  const todayIso = iso(new Date());
  const presence = attendanceGet.presence();
  const outOn = (d: Date) => {
    const di = iso(d);
    const rows = history.filter((h) => h.date === di && (h.status === 'leave' || h.mode === 'remote'))
      .map((h) => ({ name: h.name, kind: h.status === 'leave' ? 'Leave' : 'Remote' }));
    if (di === todayIso) {
      presence.filter((p) => p.mode === 'leave' || p.mode === 'remote').forEach((p) => {
        if (!rows.some((r) => r.name === p.name)) rows.push({ name: p.name, kind: p.mode === 'leave' ? 'Leave' : 'Remote' });
      });
    }
    return rows;
  };
  const outToday = outOn(new Date()).length;

  // ── Staff files: required details still missing ──
  const records = listOnboarding();
  const checks: { label: string; ok: (r: (typeof records)[number]) => boolean }[] = [
    { label: 'National ID (NIN)', ok: (r) => Boolean(r.personal?.nin?.trim()) },
    { label: 'NSSF number', ok: (r) => Boolean(r.personal?.nssf?.trim()) },
    { label: 'TIN', ok: (r) => Boolean(r.personal?.tin?.trim()) },
    { label: 'Bank details', ok: (r) => Boolean(r.banking?.accountNumber?.trim() || r.banking?.momoNumber?.trim()) },
    { label: 'Next of kin', ok: (r) => Boolean(r.nextOfKin?.name?.trim() && r.nextOfKin?.phone?.trim()) },
  ];
  const fileRows = checks.map((c) => ({ label: c.label, have: records.filter(c.ok).length, total: records.length }));

  // ── Equipment issued (assets with a named custodian) by category ──
  const assets = inventoryGet.assets().filter((a) => a.status === 'active');
  const byCat = Object.entries(assets.reduce<Record<string, { issued: number; total: number }>>((m, a) => {
    const k = a.category || 'Other';
    m[k] = m[k] ?? { issued: 0, total: 0 };
    m[k].total += 1;
    if (a.custodian && !/store|unassigned|—/i.test(a.custodian)) m[k].issued += 1;
    return m;
  }, {})).slice(0, 4);

  return (
    <div className="space-y-6">
      <KpiTiles tiles={[
        { label: 'Headcount', value: people.length, sub: `across ${byDept.length} department${byDept.length === 1 ? '' : 's'}`, icon: 'groups', onClick: () => go('/hr', 'directory') },
        { label: 'Joining this month', value: joiningThisMonth, sub: `${joiners.length} still onboarding`, icon: 'person_add', onClick: () => go('/user-management', 'onboarding') },
        { label: 'Contracts ending', value: ending.length, sub: 'in the next 90 days', icon: 'description', onClick: () => go('/hr', 'contracts') },
        { label: 'Out today', value: outToday, sub: `${leaveGet.pending().length} leave requests waiting`, icon: 'event_busy', onClick: () => go('/hr', 'leave') },
      ]} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="New joiners" subtitle="Where each new hire is in onboarding" action={<GreenPill onClick={() => go('/user-management', 'onboarding')}>Onboarding</GreenPill>}>
          {joiners.length === 0 ? <EmptyVisual text="New hires appear here once you start onboarding them." /> : (
            <ul className="divide-y divide-slate-100">
              {joiners.slice(0, 6).map((o) => (
                <li key={o.id} className="grid grid-cols-[170px_minmax(0,1fr)] gap-3 items-start py-3">
                  <div className="min-w-0"><p className="text-sm font-bold text-slate-900 truncate">{o.name}</p><p className="text-[11px] font-semibold text-slate-500 truncate">{o.role ?? 'New hire'}{o.startDate ? ` · starts ${o.startDate}` : ''}</p></div>
                  <div className="flex items-start">
                    {o.steps.slice(0, 4).map((s, i, arr) => (
                      <div key={s.id} className="contents">
                        <div className="flex flex-col items-center gap-1 flex-1">
                          <span className={cn('w-6 h-6 rounded-full border-2 flex items-center justify-center', s.done ? 'bg-[#0F6B3E] border-[#0F6B3E] text-white' : 'bg-white border-slate-300')}>
                            {s.done && <span className="material-symbols-outlined text-[14px]">check</span>}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-600 text-center">{STEP_LABELS[i] ?? s.label}</span>
                        </div>
                        {i < arr.length - 1 && <span className={cn('h-0.5 w-5 mt-3', s.done && arr[i + 1].done ? 'bg-[#0F6B3E]' : 'bg-slate-200')} />}
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Who's out this week" subtitle="Leave and remote days from the register" action={<GreenPill onClick={() => go('/attendance')}>Attendance</GreenPill>}>
          <div className="grid grid-cols-5 gap-1.5">
            {week.map((d) => {
              const isToday = iso(d) === todayIso;
              const rows = outOn(d);
              return (
                <div key={iso(d)} className="min-w-0 flex flex-col gap-1.5">
                  <p className={cn('text-[10px] font-bold text-center rounded-md py-0.5', isToday ? 'bg-[#E6F4EC] text-slate-900' : 'text-slate-500')}>{d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</p>
                  {rows.length === 0 && <p className="text-[10px] font-semibold text-slate-300 text-center">—</p>}
                  {rows.slice(0, 4).map((r) => (
                    <div key={r.name + r.kind} title={`${r.name} · ${r.kind}`} className={cn('flex items-center gap-1 rounded-lg px-1.5 py-1', r.kind === 'Leave' ? 'bg-[#E6F4EC]' : 'bg-slate-100')}>
                      <span className="w-5 h-5 rounded-full bg-white text-[9px] font-extrabold text-slate-900 flex items-center justify-center shrink-0">{initials(r.name)}</span>
                      <span className="text-[9px] font-bold text-slate-700 truncate">{r.kind}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Contracts ending" subtitle="Next 90 days — renew or close out" action={<GreenPill onClick={() => go('/hr', 'contracts')}>Contracts</GreenPill>}>
          {ending.length === 0 ? <EmptyVisual text="No contracts end in the next 90 days." /> : (
            <div className="relative h-28 mx-2">
              <div className="absolute left-0 right-0 top-14 h-0.5 bg-slate-300" />
              {[0, 30, 60, 90].map((d) => (
                <div key={d} className="absolute top-[52px] -translate-x-1/2" style={{ left: `${(d / 90) * 100}%` }}>
                  <span className="block w-px h-3 bg-slate-400 mx-auto" />
                  <span className="block text-[10px] font-semibold text-slate-500 mt-1 whitespace-nowrap">{d === 0 ? 'Today' : `${d} days`}</span>
                </div>
              ))}
              {ending.slice(0, 6).map((c, i) => (
                <div key={c.name + i} className="absolute -translate-x-1/2 text-center" style={{ left: `${(c.days / 90) * 100}%`, top: i % 2 ? 0 : 6 }}>
                  <p className="text-[11px] font-bold text-slate-900 whitespace-nowrap">{c.name.split(' ')[0]}</p>
                  <p className="text-[9px] font-semibold text-slate-500 whitespace-nowrap">in {c.days} days</p>
                  <span className={cn('block w-3.5 h-3.5 rounded-full mx-auto mt-1', c.days < 30 ? 'bg-amber-500' : 'bg-[#0F6B3E]')} style={{ marginTop: i % 2 ? 14 : 8 }} />
                </div>
              ))}
            </div>
          )}
        </VisualCard>
        <VisualCard title="Staff files" subtitle="Required details on file, out of all staff records" action={<GreenPill onClick={() => go('/hr', 'directory')}>People</GreenPill>}>
          {records.length === 0 ? <EmptyVisual text="Staff files appear here once employee forms are submitted." /> : (
            <ul className="space-y-2.5">
              {fileRows.map((f) => (
                <li key={f.label} className="grid grid-cols-[130px_minmax(0,1fr)_48px] gap-3 items-center">
                  <span className="text-xs font-semibold text-slate-900">{f.label}</span>
                  <span className="h-2.5 rounded-full bg-[#E1F2E8]"><span className={cn('block h-full rounded-full', f.have === f.total ? 'bg-[#0F6B3E]' : 'bg-[#7CCB9E]')} style={{ width: `${f.total ? (f.have / f.total) * 100 : 0}%` }} /></span>
                  <span className="text-[11px] font-bold text-slate-900 text-right">{f.have}/{f.total}</span>
                </li>
              ))}
            </ul>
          )}
          {listPendingSubmissions().length > 0 && <p className="text-[11px] font-semibold text-amber-800 mt-3">{listPendingSubmissions().length} employee form(s) waiting for you to verify.</p>}
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Headcount by department" subtitle={`${people.length} staff`}>
          {byDept.length === 0 ? <EmptyVisual text="Staff appear here once they're on file." /> : (
            <div className="flex gap-3 h-40 items-end">
              {byDept.slice(0, 8).map((d) => (
                <div key={d.label} className="flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1">
                  <span className="text-[11px] font-bold text-slate-900">{d.value}</span>
                  <span className={cn('w-full max-w-[44px] rounded-t-xl', d.value === maxDept ? 'bg-[#0F6B3E]' : 'bg-[#7CCB9E]')} style={{ height: `${Math.max(6, (d.value / maxDept) * 78)}%` }} />
                  <span className="text-[10px] font-semibold text-slate-600 text-center truncate w-full">{d.label}</span>
                </div>
              ))}
            </div>
          )}
        </VisualCard>
        <VisualCard title="Equipment issued" subtitle="Assigned to a person, out of what ARDHI owns" action={<GreenPill onClick={() => navigate('/inventory')}>Inventory</GreenPill>}>
          {byCat.length === 0 ? <EmptyVisual text="Equipment appears here once assets are added to inventory." /> : (
            <div className="flex justify-around">
              {byCat.map(([cat, v]) => {
                const r = 26, c = 2 * Math.PI * r, L = v.total ? (v.issued / v.total) * c : 0;
                return (
                  <div key={cat} className="flex flex-col items-center gap-1.5">
                    <svg width="72" height="72" viewBox="0 0 72 72" role="img" aria-label={`${cat}: ${v.issued} of ${v.total} issued`}>
                      <circle cx="36" cy="36" r={r} fill="none" stroke="#E1F2E8" strokeWidth="8" />
                      <circle cx="36" cy="36" r={r} fill="none" stroke="#0F6B3E" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${L} ${c - L}`} transform="rotate(-90 36 36)" />
                      <text x="36" y="40" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0f172a">{v.issued}/{v.total}</text>
                    </svg>
                    <span className="text-[11px] font-bold text-slate-700 text-center max-w-[90px] truncate">{cat}</span>
                  </div>
                );
              })}
            </div>
          )}
        </VisualCard>
      </div>
    </div>
  );
}
