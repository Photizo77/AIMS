// src/components/admin/AccountRequests.tsx
// People who used "Continue with Google" without an AIMS account and asked
// for access. An administrator picks their role and approves, or declines.
// Hidden when there is nothing waiting.

import { useEffect, useState } from 'react';
import { apiAccountRequests, apiApproveRequest, apiDeclineRequest, type AccountRequest } from '@/lib/api';
import { ROLE_LABELS } from '@/config/roles';
import { useNotifications } from '@/context/NotificationContext';
import type { Role } from '@/types';

const ROLES: Role[] = ['INNOVATOR', 'GRANT_WRITER', 'GRANTS_MANAGER', 'FINANCE', 'HEAD_OF_INNOVATIONS', 'COMPANY_ADMIN', 'CD', 'ED', 'SYS_ADMIN'];

export function AccountRequests() {
  const { showToast } = useNotifications();
  const [requests, setRequests] = useState<AccountRequest[]>([]);
  const [roleFor, setRoleFor] = useState<Record<string, Role>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => apiAccountRequests().then((res) => { if (res.ok) setRequests(res.data); });
  useEffect(() => { load(); }, []);

  if (requests.length === 0) return null;

  const approve = async (r: AccountRequest) => {
    const role = roleFor[r.id];
    if (!role) { showToast({ title: 'Choose a role first', message: `Pick ${r.name}'s role, then approve.`, type: 'error' }); return; }
    setBusy(r.id);
    const res = await apiApproveRequest(r.id, role);
    setBusy(null);
    if (!res.ok) { showToast({ title: "Couldn't approve", message: res.error, type: 'error' }); return; }
    showToast({ title: 'Account approved', message: `${r.name} can now sign in with Google as ${ROLE_LABELS[role]}.`, type: 'success' });
    load();
  };
  const decline = async (r: AccountRequest) => {
    if (!window.confirm(`Decline ${r.name}'s request? Their request is removed; they never had access.`)) return;
    setBusy(r.id);
    const res = await apiDeclineRequest(r.id);
    setBusy(null);
    if (!res.ok) { showToast({ title: "Couldn't decline", message: res.error, type: 'error' }); return; }
    showToast({ title: 'Request declined', message: r.email, type: 'info' });
    load();
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm" id="account-requests">
      <div className="mb-4">
        <h3 className="text-base font-bold text-slate-900">Account requests ({requests.length})</h3>
        <p className="text-xs font-semibold text-slate-500">People who signed up with Google. Choose a role to let them in.</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {requests.map((r) => (
          <li key={r.id} className="py-3 flex items-center gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">{r.name}</p>
              <p className="text-xs font-semibold text-slate-500">{r.email} · asked {new Date(r.requestedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</p>
            </div>
            <select value={roleFor[r.id] ?? ''} onChange={(e) => setRoleFor((m) => ({ ...m, [r.id]: e.target.value as Role }))} className="text-xs border border-slate-200 rounded-lg px-2 py-2 bg-white" aria-label={`Role for ${r.name}`}>
              <option value="">Choose role…</option>
              {ROLES.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
            </select>
            <button onClick={() => approve(r)} disabled={busy === r.id} className="px-4 py-2 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33] disabled:opacity-60">Approve</button>
            <button onClick={() => decline(r)} disabled={busy === r.id} className="px-4 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-lg hover:bg-slate-50 disabled:opacity-60">Decline</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
