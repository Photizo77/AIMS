// src/pages/FinanceHub.tsx
// Finance's working pages, in tabs:
//   Records         — record income and payments, each tagged to a fund
//   Grants & donors — the donor funds (award, period, budget lines)
//   Analytics       — the cash-flow analytics page (edits still go to the ED)

import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHero } from '@/components/ui/PageHero';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { useLiveData } from '@/lib/useLiveData';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { financeService, type Fund, type FinanceRecord } from '@/services/financeService';
import { CURRENCIES, CurrencySelect, formatMoney, type Currency } from '@/lib/currency';
import { fundStats, UNRESTRICTED } from '@/lib/fundAccounting';
import { useDisplayCurrency } from '@/lib/currency';
import { Finance } from '@/pages/Finance';
import { cn } from '@/lib/utils';

type Tab = 'records' | 'funds' | 'analytics';
const field = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0F6B3E]/30';
const label = 'block text-xs font-semibold text-slate-600 mb-1';
const today = () => new Date().toISOString().slice(0, 10);

export function FinanceHub() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'records';
  const go = (t: Tab) => setParams(t === 'records' ? {} : { tab: t });
  const tabs: { k: Tab; label: string; icon: string }[] = [
    { k: 'records', label: 'Records', icon: 'receipt_long' },
    { k: 'funds', label: 'Grants & donors', icon: 'volunteer_activism' },
    { k: 'analytics', label: 'Analytics', icon: 'monitoring' },
  ];
  if (tab === 'analytics') {
    return (
      <div className="space-y-4">
        <TabBar tabs={tabs} tab={tab} go={go} />
        <Finance />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <PageHero title="Finance" subtitle={tab === 'funds' ? 'Donor funds: what each grant awarded, for how long, and its budget lines' : 'Income and payments, each tagged to a fund and a budget line'} icon="account_balance" />
      <TabBar tabs={tabs} tab={tab} go={go} />
      {tab === 'records' ? <Records /> : <Funds />}
    </div>
  );
}

function TabBar({ tabs, tab, go }: { tabs: { k: Tab; label: string; icon: string }[]; tab: Tab; go: (t: Tab) => void }) {
  return (
    <div className="flex gap-1 border-b border-slate-200" role="tablist">
      {tabs.map((t) => (
        <button key={t.k} role="tab" aria-selected={tab === t.k} onClick={() => go(t.k)} className={cn('flex items-center gap-1.5 px-4 py-2.5 text-sm font-bold border-b-2 -mb-px', tab === t.k ? 'border-[#0F6B3E] text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800')}>
          <span className="material-symbols-outlined text-[18px]">{t.icon}</span>{t.label}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── Records ─────────────────────────
function Records() {
  useLiveData();
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const funds = financeService.getFunds().filter((f) => f.status === 'active');
  const fundName = (id?: string) => (id === UNRESTRICTED ? 'Unrestricted' : funds.find((f) => f.id === id)?.name ?? (id ? 'Closed fund' : 'Not tagged'));
  const rows = [
    ...financeService.getIncome().map((r) => ({ ...r, kind: 'Income' as const })),
    ...financeService.getExpenses().map((r) => ({ ...r, kind: 'Payment' as const })),
  ].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

  const { filtered, bar } = useAdvancedFilter(rows, {
    id: 'finance-records', placeholder: 'Search description, payer, payee or reference…',
    search: (r) => `${r.label} ${r.party ?? ''} ${r.reference ?? ''} ${r.detail}`,
    date: (r) => r.date ?? '', dateLabel: 'Date',
    fields: [
      { key: 'kind', label: 'Type', get: (r) => r.kind },
      { key: 'fund', label: 'Fund', get: (r) => fundName(r.fundId) },
      { key: 'line', label: 'Budget line', get: (r) => r.budgetLine ?? '—' },
      { key: 'cur', label: 'Currency', get: (r) => r.currency ?? 'USD' },
    ],
    amount: { label: 'Amount', get: (r) => r.amount },
    exportRow: (r) => ({ Date: r.date ?? '', Type: r.kind, Description: r.label, 'Paid by / to': r.party ?? '', Amount: r.amount, Currency: r.currency ?? 'USD', Fund: fundName(r.fundId), 'Budget line': r.budgetLine ?? '', Channel: r.channel ?? '', Reference: r.reference ?? '' }),
  });

  const [mode, setMode] = useState<'income' | 'expense' | null>(null);
  const blank = { date: today(), label: '', amount: '', currency: 'USD' as Currency, fundId: '', budgetLine: '', party: '', channel: 'Bank transfer', reference: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState('');
  const fund = funds.find((x) => x.id === f.fundId);
  const save = () => {
    const amount = Number(String(f.amount).replace(/,/g, ''));
    if (!f.label.trim()) { setErr('Add a short description.'); return; }
    if (!(amount > 0)) { setErr('Enter an amount above zero.'); return; }
    if (!f.fundId) { setErr('Choose the fund this belongs to, or Unrestricted.'); return; }
    if (mode === 'expense' && f.fundId !== UNRESTRICTED && fund && fund.lines.length > 0 && !f.budgetLine) { setErr('Choose a budget line.'); return; }
    financeService.addRecord(mode!, {
      label: f.label.trim(), amount, currency: f.currency, date: f.date, fundId: f.fundId,
      budgetLine: mode === 'expense' && f.fundId !== UNRESTRICTED ? f.budgetLine || undefined : undefined,
      party: f.party.trim() || undefined, channel: f.channel, reference: f.reference.trim() || undefined,
      detail: `${mode === 'income' ? 'Received from' : 'Paid to'} ${f.party.trim() || '—'} · ${f.channel}`, createdBy: user?.name,
    });
    showToast({ title: mode === 'income' ? 'Income recorded' : 'Payment recorded', message: `${formatMoney(amount, f.currency)} · ${fundName(f.fundId)}`, type: 'success' });
    setMode(null); setF(blank); setErr('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <div className="flex gap-2">
          <button onClick={() => { setMode('income'); setF(blank); setErr(''); }} className="px-4 py-2 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#0B5A33]">Record income</button>
          <button onClick={() => { setMode('expense'); setF(blank); setErr(''); }} className="px-4 py-2 border border-slate-300 text-slate-900 text-sm font-bold rounded-lg hover:bg-slate-50">Record payment</button>
        </div>
        {funds.length === 0 && <p className="text-xs font-semibold text-amber-800">Add your donor funds under Grants & donors first, so money can be tagged.</p>}
      </div>

      {mode && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">{mode === 'income' ? 'Record income' : 'Record a payment'}</h2>
          <p className="text-xs font-semibold text-slate-500 mb-4">{mode === 'income' ? 'Money received — tag it to the donor fund it came for.' : 'Money paid out — charge it to a fund and a budget line.'}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="md:col-span-2"><span className={label}>Description</span><input className={field} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={mode === 'income' ? 'First tranche — Horizon Europe co-fund' : 'Field tablets for land mapping'} /></label>
            <label><span className={label}>Date</span><input type="date" className={field} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            <label><span className={label}>Amount</span><div className="flex gap-2"><select className={cn(field, 'w-24')} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value as Currency })} aria-label="Currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select><input className={field} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="12,400" inputMode="decimal" /></div></label>
            <label><span className={label}>Fund</span><select className={field} value={f.fundId} onChange={(e) => { const nf = funds.find((x) => x.id === e.target.value); setF({ ...f, fundId: e.target.value, budgetLine: nf?.lines[0]?.name ?? '', currency: nf?.currency ?? f.currency }); }}>
              <option value="">Choose…</option><option value={UNRESTRICTED}>Unrestricted (ARDHI's own money)</option>
              {funds.map((x) => <option key={x.id} value={x.id}>{x.name} — {x.donor}</option>)}
            </select></label>
            {mode === 'expense' && fund && fund.lines.length > 0 && (
              <label><span className={label}>Budget line</span><select className={field} value={f.budgetLine} onChange={(e) => setF({ ...f, budgetLine: e.target.value })}>{fund.lines.map((l) => <option key={l.id}>{l.name}</option>)}</select></label>
            )}
            <label><span className={label}>{mode === 'income' ? 'Received from' : 'Paid to'}</span><input className={field} value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} placeholder={mode === 'income' ? 'European Commission' : 'Kampala IT Hub'} /></label>
            <label><span className={label}>Channel</span><select className={field} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{['Bank transfer', 'Bank wire', 'Mobile money', 'Cheque', 'Petty cash'].map((c) => <option key={c}>{c}</option>)}</select></label>
            <label><span className={label}>Reference</span><input className={field} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="Bank ref or receipt number" /></label>
          </div>
          {err && <p className="text-xs font-semibold text-red-700 mt-3">{err}</p>}
          <div className="flex gap-2 mt-4">
            <button onClick={save} className="px-4 py-2 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#0B5A33]">Save</button>
            <button onClick={() => setMode(null)} className="px-4 py-2 border border-slate-200 text-slate-600 text-sm font-bold rounded-lg">Cancel</button>
          </div>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        {bar}
        {filtered.length === 0 ? (
          <p className="text-sm font-semibold text-slate-400 text-center py-10">No income or payments recorded yet.</p>
        ) : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs font-bold text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Description</th><th className="py-2 pr-3">Fund</th><th className="py-2 pr-3">Budget line</th><th className="py-2 pr-3 text-right">Amount</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((r: FinanceRecord & { kind: 'Income' | 'Payment' }) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 text-slate-600 whitespace-nowrap">{r.date ?? '—'}</td>
                    <td className="py-2.5 pr-3"><span className="font-bold text-slate-900">{r.label}</span><span className="block text-[11px] font-semibold text-slate-500">{r.kind}{r.party ? ` · ${r.party}` : ''}{r.reference ? ` · ${r.reference}` : ''}</span></td>
                    <td className={cn('py-2.5 pr-3 text-xs font-semibold', r.fundId ? 'text-slate-700' : 'text-amber-800')}>{fundName(r.fundId)}</td>
                    <td className="py-2.5 pr-3 text-xs font-semibold text-slate-600">{r.budgetLine ?? '—'}</td>
                    <td className={cn('py-2.5 pr-3 text-right font-bold whitespace-nowrap', r.kind === 'Income' ? 'text-slate-900' : 'text-slate-700')}>{r.kind === 'Payment' ? '−' : '+'}{formatMoney(r.amount, r.currency ?? 'USD')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="text-[11px] font-semibold text-slate-500">To change the amount of a record already saved, use Analytics → Financial records; the change applies after the ED approves it.</p>
    </div>
  );
}

// ───────────────────────── Funds ─────────────────────────
function Funds() {
  useLiveData();
  const { showToast } = useNotifications();
  const [cur] = useDisplayCurrency();
  const funds = financeService.getFunds();
  const empty = { id: '', name: '', donor: '', currency: 'USD' as Currency, amountAwarded: '', startDate: today(), endDate: '', lines: [{ id: 'l1', name: 'Personnel', amount: '' }] as { id: string; name: string; amount: string }[] };
  const [edit, setEdit] = useState<typeof empty | null>(null);
  const [err, setErr] = useState('');
  const open = (fd?: Fund) => {
    setErr('');
    setEdit(fd ? { id: fd.id, name: fd.name, donor: fd.donor, currency: fd.currency, amountAwarded: String(fd.amountAwarded), startDate: fd.startDate, endDate: fd.endDate, lines: fd.lines.map((l) => ({ ...l, amount: String(l.amount) })) } : { ...empty, lines: [...empty.lines] });
  };
  const save = () => {
    if (!edit) return;
    const amt = Number(edit.amountAwarded.replace(/,/g, ''));
    if (!edit.name.trim() || !edit.donor.trim()) { setErr('Give the fund a name and a donor.'); return; }
    if (!(amt > 0)) { setErr('Enter the amount the donor awarded.'); return; }
    if (!edit.endDate || edit.endDate <= edit.startDate) { setErr('The end date must be after the start date.'); return; }
    const lines = edit.lines.filter((l) => l.name.trim()).map((l, i) => ({ id: l.id || `l${i}`, name: l.name.trim(), amount: Number(String(l.amount).replace(/,/g, '')) || 0 }));
    financeService.saveFund({ id: edit.id || undefined, name: edit.name.trim(), donor: edit.donor.trim(), currency: edit.currency, amountAwarded: amt, startDate: edit.startDate, endDate: edit.endDate, lines });
    showToast({ title: 'Fund saved', message: edit.name.trim(), type: 'success' });
    setEdit(null);
  };
  const linesTotal = edit ? edit.lines.reduce((s, l) => s + (Number(String(l.amount).replace(/,/g, '')) || 0), 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <button onClick={() => open()} className="px-4 py-2 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#0B5A33]">Add a fund</button>
        <CurrencySelect />
      </div>

      {edit && (
        <section className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">{edit.id ? 'Edit fund' : 'Add a fund'}</h2>
          <p className="text-xs font-semibold text-slate-500 mb-4">One fund per donor award. Budget lines are the headings the donor approved.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="md:col-span-2"><span className={label}>Fund name</span><input className={field} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Horizon Europe — climate co-fund" /></label>
            <label><span className={label}>Donor</span><input className={field} value={edit.donor} onChange={(e) => setEdit({ ...edit, donor: e.target.value })} placeholder="European Commission" /></label>
            <label><span className={label}>Amount awarded</span><div className="flex gap-2"><select className={cn(field, 'w-24')} value={edit.currency} onChange={(e) => setEdit({ ...edit, currency: e.target.value as Currency })} aria-label="Currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select><input className={field} value={edit.amountAwarded} onChange={(e) => setEdit({ ...edit, amountAwarded: e.target.value })} placeholder="240,000" inputMode="decimal" /></div></label>
            <label><span className={label}>Starts</span><input type="date" className={field} value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} /></label>
            <label><span className={label}>Ends</span><input type="date" className={field} value={edit.endDate} onChange={(e) => setEdit({ ...edit, endDate: e.target.value })} /></label>
          </div>
          <h3 className="text-sm font-bold text-slate-900 mt-5 mb-2">Budget lines</h3>
          <div className="space-y-2">
            {edit.lines.map((l, i) => (
              <div key={i} className="flex gap-2">
                <input className={field} value={l.name} onChange={(e) => setEdit({ ...edit, lines: edit.lines.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="Equipment" aria-label="Budget line name" />
                <input className={cn(field, 'w-40')} value={l.amount} onChange={(e) => setEdit({ ...edit, lines: edit.lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} placeholder="60,000" inputMode="decimal" aria-label="Budget line amount" />
                <button onClick={() => setEdit({ ...edit, lines: edit.lines.filter((_, j) => j !== i) })} className="px-3 text-slate-400 hover:text-red-600" aria-label="Remove line"><span className="material-symbols-outlined text-[18px]">close</span></button>
              </div>
            ))}
            <button onClick={() => setEdit({ ...edit, lines: [...edit.lines, { id: `l${Date.now()}`, name: '', amount: '' }] })} className="text-xs font-bold text-[#0F6B3E]">+ Add budget line</button>
            <p className="text-[11px] font-semibold text-slate-500">Lines add up to {formatMoney(linesTotal, edit.currency)}{Number(edit.amountAwarded.replace(/,/g, '')) > 0 ? ` of ${formatMoney(Number(edit.amountAwarded.replace(/,/g, '')), edit.currency)} awarded` : ''}.</p>
          </div>
          {err && <p className="text-xs font-semibold text-red-700 mt-3">{err}</p>}
          <div className="flex gap-2 mt-4">
            <button onClick={save} className="px-4 py-2 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#0B5A33]">Save fund</button>
            <button onClick={() => setEdit(null)} className="px-4 py-2 border border-slate-200 text-slate-600 text-sm font-bold rounded-lg">Cancel</button>
          </div>
        </section>
      )}

      {funds.length === 0 && !edit ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-10 text-center shadow-sm">
          <p className="text-sm font-bold text-slate-900">No funds yet</p>
          <p className="text-xs font-semibold text-slate-500 mt-1">When a grant is awarded, add it here with its amount, dates and budget lines. Income and payments can then be tagged to it.</p>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {funds.map((fd) => {
            const st = fundStats(fd, cur);
            return (
              <section key={fd.id} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0"><h3 className="text-sm font-bold text-slate-900 truncate">{fd.name}</h3><p className="text-xs font-semibold text-slate-500">{fd.donor} · {fd.startDate} to {fd.endDate}</p></div>
                  <button onClick={() => open(fd)} className="text-xs font-bold text-[#0F6B3E] shrink-0">Edit</button>
                </div>
                <p className="text-2xl font-extrabold text-slate-900 mt-3">{formatMoney(st.total, cur)}</p>
                <p className="text-[11px] font-semibold text-slate-500">awarded · {formatMoney(fd.amountAwarded, fd.currency)} in {fd.currency}</p>
                <div className="flex h-2.5 rounded-full overflow-hidden bg-[#E1F2E8] mt-3"><span className="bg-[#0F6B3E]" style={{ width: `${Math.min(100, st.spentPct)}%` }} /><span className="bg-[#7CCB9E]" style={{ width: `${st.total ? Math.min(100, (st.committed / st.total) * 100) : 0}%` }} /></div>
                <p className="text-[11px] font-semibold text-slate-600 mt-1.5">Received {formatMoney(st.received, cur)} · spent {formatMoney(st.spent, cur)} · left {formatMoney(st.left, cur)}</p>
                <p className="text-[11px] font-semibold text-slate-500 mt-2">{fd.lines.length} budget line{fd.lines.length === 1 ? '' : 's'}: {fd.lines.map((l) => l.name).join(', ') || '—'}</p>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
