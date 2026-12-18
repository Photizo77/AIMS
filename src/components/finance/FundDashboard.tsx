// src/components/finance/FundDashboard.tsx
// Finance's dashboard: fund accounting. Every amount is tagged to a donor
// fund and a budget line, so Finance can see what each grant gave, what is
// spent and committed, whether spending keeps pace with time, and what still
// needs tagging. Amounts follow the person's currency choice (default USD).

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveData } from '@/lib/useLiveData';
import { useNotifications } from '@/context/NotificationContext';
import { financeService } from '@/services/financeService';
import { CurrencySelect, formatMoney, useDisplayCurrency } from '@/lib/currency';
import { allFundStats, cashPosition, incomeByDonor, lineStats, untagged, UNRESTRICTED, type FundStatus } from '@/lib/fundAccounting';
import { KpiTiles, VisualCard, GreenPill, GreenDonut, EmptyVisual } from '@/components/dashboard/ExecVisuals';
import { cn } from '@/lib/utils';

const STATUS_STYLE: Record<FundStatus, string> = {
  'On track': 'bg-[#E6F4EC] text-[#0B4D2E]',
  'Spending ahead': 'bg-amber-50 text-amber-800',
  'Slow to spend': 'bg-amber-50 text-amber-800',
  'Nearly spent': 'bg-red-50 text-red-800',
  'Not started': 'bg-slate-100 text-slate-700',
  'Award not set': 'bg-slate-100 text-slate-700',
};
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

export function FundDashboard() {
  useLiveData();
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  const [cur] = useDisplayCurrency();
  const funds = allFundStats(cur);
  const cash = cashPosition(cur);
  const donors = incomeByDonor(cur);
  const [pickedId, setPickedId] = useState<string>('');
  const picked = funds.find((f) => f.fund.id === pickedId) ?? funds.find((f) => f.status === 'Spending ahead') ?? funds[0];
  const lines = picked ? lineStats(picked.fund, cur) : [];
  const todo = untagged();
  const money = (n: number) => formatMoney(n, cur);
  const maxTotal = Math.max(1, ...funds.map((f) => f.total));

  // Inline tagging
  const [tagging, setTagging] = useState<string | null>(null);
  const [tagFund, setTagFund] = useState('');
  const [tagLine, setTagLine] = useState('');
  const activeFunds = financeService.getFunds().filter((f) => f.status === 'active');
  const tagFundObj = activeFunds.find((f) => f.id === tagFund);
  const saveTag = (type: 'income' | 'expense', id: string) => {
    if (!tagFund) { showToast({ title: 'Choose a fund', message: 'Pick the fund this money belongs to, or Unrestricted.', type: 'error' }); return; }
    financeService.tagRecord(type, id, { fundId: tagFund, budgetLine: tagFund !== UNRESTRICTED ? tagLine || tagFundObj?.lines[0]?.name : undefined });
    setTagging(null); setTagFund(''); setTagLine('');
    showToast({ title: 'Tagged', message: 'It now counts towards the right fund.', type: 'success' });
  };

  return (
    <div className="space-y-6">
      <KpiTiles tiles={[
        { label: 'Cash held', value: money(cash.cash), sub: 'all income less all payments', icon: 'account_balance', onClick: () => navigate('/finance') },
        { label: 'Donor (restricted) funds', value: money(cash.restricted), sub: cash.cash > 0 ? `${Math.round((cash.restricted / cash.cash) * 100)}% of cash · ${cash.fundCount} funds` : `${cash.fundCount} active funds`, icon: 'volunteer_activism', onClick: () => navigate('/finance?tab=funds') },
        { label: 'Unrestricted funds', value: money(cash.unrestricted), sub: 'free to use', icon: 'savings' },
        { label: 'Spent this month', value: money(cash.spentMonth), sub: `${money(cash.spentMonthFromFunds)} from donor funds`, icon: 'payments', onClick: () => navigate('/finance') },
      ]} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="Money by grant" subtitle="What each donor gave, and how much of it is spent" action={<CurrencySelect />}>
          {funds.length === 0 ? (
            <EmptyVisual text="Add your donor funds under Grants & donors to see them here." />
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {funds.map((f) => (
                  <li key={f.fund.id}>
                    <button type="button" onClick={() => setPickedId(f.fund.id)} className={cn('w-full grid grid-cols-[34px_minmax(0,1.2fr)_minmax(0,2fr)_auto] gap-3 items-center py-2.5 text-left rounded-lg px-1', picked?.fund.id === f.fund.id && 'bg-slate-50')}>
                      <span className="w-[34px] h-[34px] rounded-full bg-[#E6F4EC] text-[#0B4D2E] text-[11px] font-extrabold flex items-center justify-center">{initials(f.fund.donor)}</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-slate-900 truncate">{f.fund.name}</span>
                        <span className="block text-[10px] font-semibold text-slate-500 truncate">{f.fund.donor} · ends {new Date(f.fund.endDate).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="flex h-3 rounded-full overflow-hidden bg-[#E1F2E8]" style={{ width: `${Math.max(8, (f.total / maxTotal) * 100)}%` }}>
                          <span style={{ width: `${f.total ? Math.min(100, (f.spent / f.total) * 100) : 0}%` }} className="bg-[#0F6B3E]" />
                          <span style={{ width: `${f.total ? Math.min(100, (f.committed / f.total) * 100) : 0}%` }} className="bg-[#7CCB9E]" />
                        </span>
                        <span className="block text-[10px] font-semibold text-slate-600 mt-1">Award {money(f.total)} · received {money(f.received)} · spent {money(f.spent)} ({Math.round(f.spentPct)}%) · committed {money(f.committed)} · left {money(f.left)}</span>
                      </span>
                      <span className={cn('text-[10px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap', STATUS_STYLE[f.status])}>{f.status}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-4 mt-3 text-[10px] font-semibold text-slate-600">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#0F6B3E]" />Spent</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#7CCB9E]" />Committed</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#E1F2E8]" />Left</span>
              </div>
            </>
          )}
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Where income came from" subtitle="By donor">
          <GreenDonut slices={donors.map((d) => ({ label: d.label, value: Math.round(d.value) }))} centerLabel="received" format={money} empty="Income appears here once Finance records it." />
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Spending pace" subtitle={picked ? `${picked.fund.name}: money spent against time used` : 'Money spent against time used'}
          action={funds.length > 0 ? (
            <select value={picked?.fund.id ?? ''} onChange={(e) => setPickedId(e.target.value)} className="text-xs font-bold text-slate-900 border border-slate-200 rounded-lg px-2 py-1.5 bg-white max-w-[180px]" aria-label="Fund">
              {funds.map((f) => <option key={f.fund.id} value={f.fund.id}>{f.fund.name}</option>)}
            </select>) : undefined}>
          {!picked ? <EmptyVisual text="Pick a fund once you have added one." /> : (
            <div>
              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1"><span>Time used</span><span className="font-bold text-slate-900">{Math.round(picked.timePct)}%</span></div>
                  <div className="h-3 rounded-full bg-[#E1F2E8]"><div className="h-full rounded-full bg-slate-400" style={{ width: `${picked.timePct}%` }} /></div>
                </div>
                <div>
                  <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1"><span>Money spent</span><span className="font-bold text-slate-900">{Math.round(picked.spentPct)}%</span></div>
                  <div className="h-3 rounded-full bg-[#E1F2E8]"><div className={cn('h-full rounded-full', picked.spentPct - picked.timePct > 10 ? 'bg-amber-500' : 'bg-[#0F6B3E]')} style={{ width: `${Math.min(100, picked.spentPct)}%` }} /></div>
                </div>
              </div>
              <p className={cn('text-xs font-bold mt-4', picked.spentPct - picked.timePct > 10 ? 'text-amber-800' : 'text-slate-700')}>
                {picked.status === 'Award not set' ? 'Set the award amount and dates for this fund to track its pace.'
                  : picked.spentPct - picked.timePct > 10 ? `Spending is ${Math.round(picked.spentPct - picked.timePct)} points ahead of the timeline — check before the next tranche.`
                    : picked.timePct - picked.spentPct > 20 ? `Spending is ${Math.round(picked.timePct - picked.spentPct)} points behind the timeline — money may be left unspent.`
                      : 'Spending is in step with the timeline.'}
              </p>
            </div>
          )}
        </VisualCard>
        <VisualCard title="Budget lines" subtitle={picked ? `${picked.fund.name} · the mark shows where we should be today` : 'Budget lines of the chosen fund'}>
          {lines.length === 0 ? <EmptyVisual text="Add budget lines to the fund under Grants & donors." /> : (
            <ul className="space-y-2.5">
              {lines.map((l) => {
                const ahead = picked && l.pct - picked.timePct > 10;
                return (
                  <li key={l.name} className="grid grid-cols-[110px_minmax(0,1fr)_auto] gap-3 items-center">
                    <span className="text-xs font-semibold text-slate-900 truncate">{l.name}</span>
                    <span className="relative h-3.5 rounded-full bg-[#E1F2E8]">
                      <span className={cn('absolute inset-y-0 left-0 rounded-full', ahead ? 'bg-amber-500' : 'bg-[#0F6B3E]')} style={{ width: `${Math.min(100, l.pct)}%` }} />
                      {picked && <span className="absolute -top-1 -bottom-1 w-0.5 bg-slate-900" style={{ left: `${picked.timePct}%` }} />}
                    </span>
                    <span className={cn('text-[11px] font-bold', ahead ? 'text-amber-800' : 'text-slate-900')}>{money(l.spent)} of {money(l.budget)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </VisualCard>
      </div>

      <VisualCard title="How every payment is traced" subtitle="Finance tags each income and payment once; these dashboards add it up">
        <div className="flex gap-2 items-stretch flex-wrap">
          {['Donor', 'Fund (grant)', 'Budget line', 'Requisition', 'Payment'].map((s, i, arr) => (
            <div key={s} className="contents">
              <div className={cn('flex-1 min-w-[130px] rounded-xl border px-3 py-2.5', i === 0 ? 'border-[#0F6B3E] bg-[#E6F4EC]' : 'border-slate-200 bg-white')}>
                <p className="text-[10px] font-bold text-slate-500">Step {i + 1}</p>
                <p className="text-sm font-bold text-slate-900">{s}</p>
              </div>
              {i < arr.length - 1 && <span className="self-center font-extrabold text-slate-400" aria-hidden="true">→</span>}
            </div>
          ))}
        </div>
      </VisualCard>

      <VisualCard title="Needs tagging" subtitle="Untagged money is left out of grant totals" action={<GreenPill onClick={() => navigate('/finance')}>Records</GreenPill>}>
        {todo.length === 0 ? <p className="text-xs font-semibold text-slate-400 py-4 text-center">Everything is tagged.</p> : (
          <ul className="divide-y divide-slate-100">
            {todo.slice(0, 8).map(({ type, rec, missing }) => (
              <li key={rec.id} className="py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{rec.label}</p>
                    <p className="text-[11px] font-semibold text-slate-500">{type === 'income' ? 'Income' : 'Payment'} · {formatMoney(rec.amount, rec.currency ?? 'USD')}{rec.date ? ` · ${rec.date}` : ''} · <span className="text-amber-800">{missing}</span></p>
                  </div>
                  {tagging !== rec.id && <button onClick={() => { setTagging(rec.id); setTagFund(rec.fundId ?? ''); setTagLine(''); }} className="px-3 py-1.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33]">Tag</button>}
                </div>
                {tagging === rec.id && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    <select value={tagFund} onChange={(e) => { setTagFund(e.target.value); setTagLine(''); }} className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white" aria-label="Fund">
                      <option value="">Choose fund…</option>
                      <option value={UNRESTRICTED}>Unrestricted (ARDHI's own money)</option>
                      {activeFunds.map((f) => <option key={f.id} value={f.id}>{f.name} — {f.donor}</option>)}
                    </select>
                    {type === 'expense' && tagFundObj && tagFundObj.lines.length > 0 && (
                      <select value={tagLine} onChange={(e) => setTagLine(e.target.value)} className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white" aria-label="Budget line">
                        {tagFundObj.lines.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
                      </select>
                    )}
                    <button onClick={() => saveTag(type, rec.id)} className="px-3 py-1.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg">Save</button>
                    <button onClick={() => setTagging(null)} className="px-3 py-1.5 border border-slate-200 text-slate-600 text-xs font-bold rounded-lg">Cancel</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </VisualCard>
    </div>
  );
}
