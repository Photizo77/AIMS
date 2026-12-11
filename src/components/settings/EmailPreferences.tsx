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
    <div className="bg-white rounded-xl border border-slate-200 p-6 mb-6">
      <h2 className="text-base font-bold text-slate-900 mb-1">Email notifications</h2>
      <p className="text-xs text-slate-500 mb-4">
        Approval requests, decisions on your requests, and account or security emails always send.
      </p>
      {!connected ? (
        <p className="text-sm text-slate-500">Sign in to the AIMS server to manage email settings.</p>
      ) : !prefs ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-3">
          {OPTIONS.map((o) => (
            <label key={o.key} className="flex items-center justify-between gap-4 p-3 bg-slate-50 rounded-lg cursor-pointer hover:bg-slate-100 transition-colors">
              <span>
                <span className="block text-sm font-medium text-slate-700">{o.label}</span>
                <span className="block text-xs text-slate-500">{o.hint}</span>
              </span>
              <input
                type="checkbox"
                checked={prefs[o.key]}
                disabled={saving}
                onChange={() => toggle(o.key)}
                className="w-4 h-4 rounded border-slate-300 text-aims-green focus:ring-aims-green"
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
