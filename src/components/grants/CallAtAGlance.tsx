// src/components/grants/CallAtAGlance.tsx
// What the AI read from the grant call: summary, who is eligible, deadline
// and required documents. Can be (re)read from the link or a call document.

import { useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useLiveData } from '@/lib/useLiveData';
import { grantService } from '@/services/grantService';
import { readCallDocument, readCallIntoGrant } from '@/lib/grantCall';
import { cn } from '@/lib/utils';

const fmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export function CallAtAGlance({ grantId, onDeadline }: { grantId: string; onDeadline?: (iso: string) => void }) {
  useLiveData();
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const g = grantService.getGrantById(grantId);
  if (!g) return null;
  const info = g.callInfo;
  const reading = busy || g.callStatus === 'reading';

  const run = async (input: { url: string } | { text: string }) => {
    setBusy(true);
    const out = await readCallIntoGrant(grantId, input, user?.name ?? 'AIMS');
    setBusy(false);
    showToast(out.ok ? { title: 'Call read', message: 'Summary, eligibility and deadline updated.', type: 'success' } : { title: "Couldn't read the call", message: out.error, type: 'error' });
  };
  const fromFile = async (file: File) => {
    try { await run({ text: await readCallDocument(file) }); } catch (e) { setBusy(false); showToast({ title: "Couldn't read the file", message: (e as Error).message, type: 'error' }); }
  };
  const deadlineDiffers = info?.deadline && info.deadline !== g.deadline;

  return (
    <section className="rounded-2xl border border-[#BFE3CF] bg-[#F4FAF6] p-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5"><span className="material-symbols-outlined text-[18px] text-[#0F6B3E]">auto_awesome</span>The call at a glance</h3>
          <p className="text-[11px] font-semibold text-slate-600">{info ? `Read by AI from the ${info.source === 'link' ? 'call link' : 'call document'} · ${new Date(info.extractedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · check against the call before you rely on it` : 'AI reads the call and pulls out the summary, eligibility and deadline.'}</p>
        </div>
        <div className="flex gap-2">
          {g.link && <button disabled={reading} onClick={() => run({ url: g.link as string })} className="px-3 py-1.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg disabled:opacity-60">{info ? 'Read again' : 'Read the call'}</button>}
          <button disabled={reading} onClick={() => fileRef.current?.click()} className="px-3 py-1.5 border border-slate-300 bg-white text-slate-900 text-xs font-bold rounded-lg disabled:opacity-60">Use a call document</button>
          <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) fromFile(f); e.target.value = ''; }} />
        </div>
      </div>

      {reading && <p className="text-xs font-semibold text-slate-700 mt-3 flex items-center gap-2"><span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>Reading the call…</p>}
      {!reading && g.callStatus === 'failed' && <p className="text-xs font-semibold text-red-700 mt-3">Couldn't read the call{g.callError ? `: ${g.callError}` : ''}. Try again, or attach the call document.</p>}
      {!reading && !info && g.callStatus !== 'failed' && !g.link && <p className="text-xs font-semibold text-slate-500 mt-3">No call link on this grant — attach the call document to read it.</p>}

      {info && !reading && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
          <div className="md:col-span-2 space-y-3">
            <div>
              <p className="text-xs font-bold text-slate-900">What the call is about</p>
              <p className="text-sm text-slate-700 leading-relaxed">{info.summary ?? 'The call does not describe itself clearly.'}</p>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-900">Who is eligible{info.eligibleApplicants ? ` — ${info.eligibleApplicants}` : ''}</p>
              {info.eligibility.length === 0 ? <p className="text-sm text-slate-500">No eligibility rules stated in the call.</p> : (
                <ul className="mt-1 space-y-1">
                  {info.eligibility.map((e, i) => <li key={i} className="text-sm text-slate-700 flex gap-2"><span className="material-symbols-outlined text-[16px] text-[#0F6B3E] mt-0.5">check_circle</span>{e}</li>)}
                </ul>
              )}
            </div>
            {info.requiredDocuments.length > 0 && (
              <div>
                <p className="text-xs font-bold text-slate-900">Documents the call asks for</p>
                <p className="text-sm text-slate-700">{info.requiredDocuments.join(' · ')}</p>
              </div>
            )}
          </div>
          <div className="space-y-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3">
              <p className="text-xs font-bold text-slate-900">Deadline</p>
              <p className="text-lg font-extrabold text-slate-900">{info.deadline ? fmt(info.deadline) : 'Not stated exactly'}</p>
              {info.deadlineText && <p className="text-[11px] font-semibold text-slate-600">As written: {info.deadlineText}</p>}
              {deadlineDiffers && (
                <div className="mt-2 rounded-lg bg-amber-50 p-2">
                  <p className="text-[11px] font-semibold text-amber-800">The grant says {g.deadline ? fmt(g.deadline) : 'no deadline'}.</p>
                  <button onClick={() => { grantService.setDeadline(grantId, info.deadline as string, user?.name ?? 'AIMS'); onDeadline?.(info.deadline as string); showToast({ title: 'Deadline updated', message: fmt(info.deadline as string), type: 'success' }); }} className="mt-1.5 px-2.5 py-1 bg-[#0F6B3E] text-white text-[11px] font-bold rounded-md">Use the call's deadline</button>
                </div>
              )}
            </div>
            {(info.amount || info.funder) && (
              <div className={cn('bg-white rounded-xl border border-slate-200 p-3')}>
                {info.funder && <><p className="text-xs font-bold text-slate-900">Funder</p><p className="text-sm text-slate-700 mb-1.5">{info.funder}</p></>}
                {info.amount && <><p className="text-xs font-bold text-slate-900">Funding</p><p className="text-sm text-slate-700">{info.amount}</p></>}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
