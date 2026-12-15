// src/components/admin/ServerUserDirectory.tsx
// ============================================================
// User Management → Directory, backed by the AIMS server.
// Creating a user emails them a 6-digit activation code (72 hours);
// they confirm it on /activate, get a 30-minute set-password link,
// then sign in. Role and status changes are saved on the server.
// ============================================================

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { ROLE_HIERARCHY, ROLE_LABELS } from '@/config/roles';
import type { Role } from '@/types';
import { cn } from '@/lib/utils';
import {
  apiListUsers, apiProvisionUser, apiResendActivation, apiSetUserRole, apiSetUserStatus, type ApiUser,
} from '@/lib/api';
import { RowActionsMenu } from '@/components/ui/RowActionsMenu';
import { displayTitle } from '@/config/roles';

/** Roles the signed-in user may grant: System and Company Administrators any role; others up to their own rank. */
function grantableRoles(actorRole: Role | undefined): Role[] {
  const all = actorRole === 'SYS_ADMIN' || actorRole === 'COMPANY_ADMIN';
  const rank = actorRole ? ROLE_HIERARCHY[actorRole] ?? 0 : 0;
  return (Object.keys(ROLE_LABELS) as Role[])
    .filter((r) => all || ROLE_HIERARCHY[r] <= rank)
    .sort((a, b) => ROLE_HIERARCHY[b] - ROLE_HIERARCHY[a]);
}

const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

export function ServerUserDirectory() {
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const roles = useMemo(() => grantableRoles(user?.role), [user?.role]);

  const [users, setUsers] = useState<ApiUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'GRANT_WRITER' as Role, department: '' });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [roleTarget, setRoleTarget] = useState<ApiUser | null>(null);
  const [newRole, setNewRole] = useState<Role>('GRANT_WRITER');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await apiListUsers();
    setLoading(false);
    if (!res.ok) { setLoadError(res.error); return; }
    setLoadError(null);
    setUsers(res.data);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const filtered = users.filter((u) => {
    const q = search.trim().toLowerCase();
    const matches = !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    const status = u.activationPending ? 'pending' : u.status;
    return matches && (filterStatus === 'all' || status === filterStatus);
  });

  const counts = {
    active: users.filter((u) => u.status === 'active' && !u.activationPending).length,
    pending: users.filter((u) => u.activationPending).length,
    inactive: users.filter((u) => u.status !== 'active').length,
  };

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (form.name.trim().length < 2) { setFormError('Enter the person’s full name.'); return; }
    if (!emailOk(form.email)) { setFormError('Enter a valid work email.'); return; }
    setSaving(true);
    const res = await apiProvisionUser({
      name: form.name.trim(), email: form.email.trim(), role: form.role, department: form.department.trim() || undefined,
    });
    setSaving(false);
    if (!res.ok) { setFormError(res.error); return; }
    showToast({
      title: 'User created',
      message: res.data.emailSent
        ? `An activation code was emailed to ${res.data.credentials.loginEmail}. It is valid for 72 hours.`
        : `The account was created, but the email could not be sent. Use "Send new activation code" to try again.`,
      type: res.data.emailSent ? 'success' : 'error',
    });
    setForm({ name: '', email: '', role: form.role, department: '' });
    setShowCreate(false);
    void load();
  };

  const resend = async (u: ApiUser) => {
    setBusyId(u.id);
    const res = await apiResendActivation(u.id);
    setBusyId(null);
    if (!res.ok) { showToast({ title: 'Not sent', message: res.error, type: 'error' }); return; }
    showToast({
      title: res.data.emailSent ? 'Activation code sent' : 'Email not sent',
      message: res.data.emailSent ? `A new 72-hour code was emailed to ${u.email}. Their old password no longer works.` : 'The email service did not accept the message. Try again shortly.',
      type: res.data.emailSent ? 'success' : 'error',
    });
    void load();
  };

  const toggleStatus = async (u: ApiUser) => {
    setBusyId(u.id);
    const res = await apiSetUserStatus(u.id, u.status === 'active' ? 'inactive' : 'active');
    setBusyId(null);
    if (!res.ok) { showToast({ title: 'Not changed', message: res.error, type: 'error' }); return; }
    showToast({ title: res.data.user.status === 'active' ? 'Account enabled' : 'Account disabled', message: `${u.name} is now ${res.data.user.status}.`, type: 'info' });
    void load();
  };

  const saveRole = async () => {
    if (!roleTarget) return;
    setBusyId(roleTarget.id);
    const res = await apiSetUserRole(roleTarget.id, newRole);
    setBusyId(null);
    if (!res.ok) { showToast({ title: 'Role not changed', message: res.error, type: 'error' }); return; }
    showToast({ title: 'Role updated', message: `${roleTarget.name} is now ${ROLE_LABELS[newRole]}.`, type: 'success' });
    setRoleTarget(null);
    void load();
  };

  const inputCls = 'w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Stat label="Active" value={counts.active} tone="border-t-aims-green" />
        <Stat label="Awaiting activation" value={counts.pending} tone="border-t-aims-orange" />
        <Stat label="Disabled" value={counts.inactive} tone="border-t-slate-300" />
        <Stat label="Total accounts" value={users.length} tone="border-t-aims-navy" />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email…" className="flex-1 min-w-[180px] text-xs border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-aims-navy/30" />
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="text-xs border border-slate-200 rounded-lg px-3 py-2">
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="pending">Awaiting activation</option>
            <option value="inactive">Disabled</option>
          </select>
          <button onClick={() => { setShowCreate(true); setFormError(null); }} className="px-4 py-2 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">person_add</span>Create user
          </button>
        </div>

        {loadError ? (
          <div className="py-8 text-center">
            <p className="text-sm text-red-600">Could not load accounts: {loadError}</p>
            <button onClick={() => void load()} className="mt-3 text-xs font-bold text-aims-navy hover:underline">Try again</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200">
                  {['Name', 'Email', 'Role', 'Department', 'Status'].map((h) => <th key={h} className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">{h}</th>)}
                  <th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && users.length === 0 && (
                  <tr><td colSpan={6} className="py-10 text-center text-xs text-slate-400">Loading accounts…</td></tr>
                )}
                {!loading && filtered.length === 0 && (
                  <tr><td colSpan={6} className="py-10 text-center text-xs text-slate-400">No accounts match.</td></tr>
                )}
                {filtered.map((u) => {
                  const self = u.id === user?.id;
                  const canManage = !self && roles.includes(u.role);
                  return (
                    <tr key={u.id} className={cn('hover:bg-slate-50 transition-colors', busyId === u.id && 'opacity-60')}>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-aims-navy text-white flex items-center justify-center text-[10px] font-bold">{u.name.split(' ').map((n) => n[0]).join('').slice(0, 2)}</div>
                          <p className="font-bold text-slate-900">{u.name}{self && <span className="ml-1.5 text-[10px] font-semibold text-slate-400">(you)</span>}</p>
                        </div>
                      </td>
                      <td className="py-2.5 text-slate-600 text-xs">{u.email}</td>
                      <td className="py-2.5"><span className="text-[10px] font-bold px-2 py-0.5 rounded bg-aims-navy/10 text-aims-navy ">{displayTitle({ role: u.role, department: u.department })}</span></td>
                      <td className="py-2.5 text-slate-600 text-xs">{u.department || '—'}</td>
                      <td className="py-2.5">
                        {u.status !== 'active' ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded uppercase bg-slate-100 text-slate-500">Disabled</span>
                        ) : u.activationPending ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded uppercase bg-aims-orange/15 text-aims-orange">Awaiting activation</span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded uppercase bg-aims-green/15 text-aims-green">Active</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        {canManage ? (
                          <RowActionsMenu
                            label={`Actions for ${u.name}`}
                            actions={[
                              { label: 'Change role', icon: 'admin_panel_settings', onClick: () => { setRoleTarget(u); setNewRole(u.role); } },
                              { label: 'Send new activation code', icon: 'mark_email_unread', onClick: () => void resend(u) },
                              {
                                label: u.status === 'active' ? 'Disable account' : 'Enable account',
                                icon: u.status === 'active' ? 'person_off' : 'how_to_reg',
                                tone: u.status === 'active' ? 'danger' : 'primary',
                                divider: true,
                                onClick: () => void toggleStatus(u),
                              },
                            ]}
                          />
                        ) : (
                          <span className="text-[10px] text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => !saving && setShowCreate(false)}>
          <form onSubmit={create} onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Create user</h2>
              <p className="text-xs text-slate-500 mt-1">They get an email with a 6-digit activation code (valid 72 hours). After entering it, they are emailed a link to set their password (valid 30 minutes), then they sign in.</p>
            </div>
            <label className="block">
              <span className="text-xs font-bold text-slate-600">Full name</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} autoFocus required />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-600">Work email</span>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@ardhi.org.ug" className={inputCls} required />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-600">Role</span>
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} className={inputCls}>
                {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-600">Department <span className="font-normal text-slate-400">(optional)</span></span>
              <input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className={inputCls} />
            </label>
            {formError && <p role="alert" className="text-xs text-red-600">{formError}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" disabled={saving} onClick={() => setShowCreate(false)} className="px-4 py-2 text-sm font-bold text-slate-500">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg text-sm font-bold bg-aims-green text-white disabled:opacity-60">{saving ? 'Creating…' : 'Create and email code'}</button>
            </div>
          </form>
        </div>
      )}

      {roleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => setRoleTarget(null)}>
          <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Change role</h2>
              <p className="text-xs text-slate-500 mt-1">{roleTarget.name} is {ROLE_LABELS[roleTarget.role]}. They are emailed about the change.</p>
            </div>
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as Role)} className={inputCls}>
              {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button onClick={() => setRoleTarget(null)} className="px-4 py-2 text-sm font-bold text-slate-500">Cancel</button>
              <button onClick={() => void saveRole()} disabled={newRole === roleTarget.role || busyId === roleTarget.id} className="px-4 py-2 rounded-lg text-sm font-bold bg-aims-green text-white disabled:opacity-50">Save role</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm', tone)}>
      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{label}</p>
      <p className="text-2xl font-extrabold text-slate-900 mt-1">{value}</p>
    </div>
  );
}
