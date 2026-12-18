// src/lib/fundAccounting.ts
// Fund accounting: adds up every income and payment by the donor fund it is
// tagged to, so Finance sees what each grant gave, what is spent, what is
// committed in open requisitions, and whether spending keeps pace with time.
// All sums are converted to the currency the person chose to view.

import { financeService, type Fund, type FinanceRecord } from '@/services/financeService';
import { getAllRequisitions } from '@/services/requisitionService';
import { convert, type Currency } from '@/lib/currency';

export const UNRESTRICTED = 'unrestricted';
const recCur = (r: FinanceRecord): Currency => r.currency ?? 'USD';
const inCur = (r: FinanceRecord, show: Currency) => convert(r.amount || 0, recCur(r), show);
const todayIso = () => new Date().toISOString().slice(0, 10);

export type FundStatus = 'On track' | 'Spending ahead' | 'Slow to spend' | 'Nearly spent' | 'Not started' | 'Award not set';

export interface FundStats {
  fund: Fund;
  total: number;      // award, in the chosen currency
  received: number;   // income tagged to the fund
  spent: number;      // payments tagged to the fund
  committed: number;  // open requisitions charged to the fund
  left: number;
  spentPct: number;   // of the award
  timePct: number;    // of the grant period used
  status: FundStatus;
}

function timeUsedPct(f: Fund): number {
  const s = Date.parse(f.startDate), e = Date.parse(f.endDate), n = Date.now();
  if (!s || !e || e <= s) return 0;
  return Math.max(0, Math.min(100, ((n - s) / (e - s)) * 100));
}

export function fundStats(f: Fund, show: Currency): FundStats {
  const income = financeService.getIncome().filter((r) => r.fundId === f.id);
  const spentRecs = financeService.getExpenses().filter((r) => r.fundId === f.id);
  const received = income.reduce((s, r) => s + inCur(r, show), 0);
  const spent = spentRecs.reduce((s, r) => s + inCur(r, show), 0);
  // Requisitions are in UGX; pushed/approved ones are committed until paid out.
  const committed = getAllRequisitions()
    .filter((q) => q.fundId === f.id && (q.status === 'pushed' || q.status === 'approved'))
    .reduce((s, q) => s + convert(q.amount || 0, 'UGX', show), 0);
  const total = convert(f.amountAwarded || 0, f.currency, show);
  const spentPct = total > 0 ? (spent / total) * 100 : 0;
  const timePct = timeUsedPct(f);
  let status: FundStatus = 'On track';
  if (!total) status = 'Award not set';
  else if (f.startDate > todayIso()) status = 'Not started';
  else if (spentPct >= 85) status = 'Nearly spent';
  else if (spentPct - timePct > 10) status = 'Spending ahead';
  else if (timePct > 25 && timePct - spentPct > 20) status = 'Slow to spend';
  return { fund: f, total, received, spent, committed, left: Math.max(0, total - spent - committed), spentPct, timePct, status };
}

export function allFundStats(show: Currency): FundStats[] {
  return financeService.getFunds().filter((f) => f.status === 'active').map((f) => fundStats(f, show));
}

/** Spending per budget line of a fund, in the chosen currency */
export function lineStats(f: Fund, show: Currency) {
  const exp = financeService.getExpenses().filter((r) => r.fundId === f.id);
  return f.lines.map((l) => {
    const budget = convert(l.amount || 0, f.currency, show);
    const spent = exp.filter((r) => r.budgetLine === l.name).reduce((s, r) => s + inCur(r, show), 0);
    return { name: l.name, budget, spent, pct: budget > 0 ? (spent / budget) * 100 : 0 };
  });
}

/** Income grouped by donor (fund donor, else the party who paid) */
export function incomeByDonor(show: Currency): { label: string; value: number }[] {
  const byId = new Map(financeService.getFunds().map((f) => [f.id, f]));
  const m = new Map<string, number>();
  financeService.getIncome().forEach((r) => {
    const fund = r.fundId ? byId.get(r.fundId) : undefined;
    const key = fund?.donor || r.party || (r.fundId === UNRESTRICTED ? 'Unrestricted income' : 'Not tagged');
    m.set(key, (m.get(key) ?? 0) + inCur(r, show));
  });
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

export function cashPosition(show: Currency) {
  const inc = financeService.getIncome(), exp = financeService.getExpenses();
  const cash = inc.reduce((s, r) => s + inCur(r, show), 0) - exp.reduce((s, r) => s + inCur(r, show), 0);
  const restricted = allFundStats(show).reduce((s, f) => s + Math.max(0, f.received - f.spent), 0);
  const month = todayIso().slice(0, 7);
  const monthRecs = exp.filter((r) => (r.date ?? '').startsWith(month));
  const spentMonth = monthRecs.reduce((s, r) => s + inCur(r, show), 0);
  const spentMonthFromFunds = monthRecs.filter((r) => r.fundId && r.fundId !== UNRESTRICTED).reduce((s, r) => s + inCur(r, show), 0);
  return { cash, restricted, unrestricted: cash - restricted, spentMonth, spentMonthFromFunds, fundCount: allFundStats(show).length };
}

/** Records not yet tied to a fund (or marked unrestricted) — left out of grant totals */
export function untagged(): { type: 'income' | 'expense'; rec: FinanceRecord; missing: string }[] {
  const out: { type: 'income' | 'expense'; rec: FinanceRecord; missing: string }[] = [];
  financeService.getIncome().forEach((r) => { if (!r.fundId) out.push({ type: 'income', rec: r, missing: 'No donor or fund set' }); });
  financeService.getExpenses().forEach((r) => {
    if (!r.fundId) out.push({ type: 'expense', rec: r, missing: 'No fund set' });
    else if (r.fundId !== UNRESTRICTED && !r.budgetLine) out.push({ type: 'expense', rec: r, missing: 'No budget line' });
  });
  return out;
}
