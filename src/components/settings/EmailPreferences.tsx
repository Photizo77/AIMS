// src/components/settings/EmailPreferences.tsx
// Email settings saved on the AIMS server. Approval, account and security
// emails always send; reminders and weekly digests can be turned off.

import { useEffect, useState } from 'react';
import { apiEnabled, apiRequest, getToken } from '@/lib/api';
import { useNotifications } from '@/context/NotificationContext';

interface Prefs { reminders: boolean; digests: boolean; }

const OPTIONS: Array<{ key: keyof Prefs; label: string; hint: string }> = [
  { key: 'reminders', label: 'Reminders', hint: 'Daily overdue summary, grant deadlines and contract end dates' },
  { key: 'digests', label: 'Weekly summary', hint: 'Monday morning overview (leadership and HR)' },
];

export function EmailPreferences() {
  const { showToast } = useNotifications();
  const connected = apiEnabled && Boolean(getToken());
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!connected) return;
    let alive = true;
    apiRequest<Prefs>('/me/notification-prefs', { auth: true }).then((res) => {
      if (alive) setPrefs(res.ok ? res.data : { reminders: true, digests: true });
    });
    return () => { alive = false; };
  }, [connected]);

  const toggle = async (key: keyof Prefs) => {
    if (!prefs) return;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setSaving(true);
    const res = await apiRequest<Prefs>('/me/notification-prefs', { method: 'PUT', auth: true, body: next });
    setSaving(false);
    if (!res.ok) {
      setPrefs(prefs);
      showToast({ title: 'Not saved', message: res.error, type: 'error' });
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 flex flex-col gap-6">
      <div>
      <h2 className="text-[17px] font-bold text-slate-900">Email notifications</h2>
      <p className="text-[13px] text-slate-500 mt-1">
        Approval requests, decisions on your requests, and account or security emails always send.
      </p>
      </div>
      {!connected ? (
        <p className="text-sm text-slate-500">Sign in to the AIMS server to manage email settings.</p>
      ) : !prefs ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="flex flex-col gap-3">
          {OPTIONS.map((o) => (
            <label key={o.key} className="flex items-center justify-between gap-4 min-h-[52px] px-4 py-2 bg-slate-50 border border-slate-100 rounded-[10px] cursor-pointer hover:bg-slate-100 transition-colors">
              <span>
                <span className="block text-sm font-medium text-slate-700">{o.label}</span>
                <span className="block text-xs text-slate-500">{o.hint}</span>
              </span>
              <input
                type="checkbox"
                checked={prefs[o.key]}
                disabled={saving}
                onChange={() => toggle(o.key)}
                className="w-[18px] h-[18px] accent-aims-green"
              />
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
