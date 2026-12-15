// src/lib/currency.tsx
// Money in AIMS grants: each grant keeps its amount in the currency the
// funder uses (USD, EUR or UGX). Anyone can choose which currency amounts
// are SHOWN in (default USD); the choice is remembered on this device.
// Conversions use reference rates kept in one place below.

import { useEffect, useState } from 'react';
import type { GrantRecord } from '@/data/grants';

export type Currency = 'USD' | 'EUR' | 'UGX';
export const CURRENCIES: Currency[] = ['USD', 'EUR', 'UGX'];

/** Units of each currency per 1 USD. Update here when rates move. */
export const REFERENCE_RATES: Record<Currency, number> = { USD: 1, EUR: 0.92, UGX: 3700 };
export const RATES_NOTE = 'Converted at reference rates: 1 USD = 0.92 EUR = 3,700 UGX';

export function convert(amount: number, from: Currency, to: Currency): number {
  if (from === to) return amount;
  return (amount / REFERENCE_RATES[from]) * REFERENCE_RATES[to];
}

const SYMBOL: Record<Currency, string> = { USD: '$', EUR: '€', UGX: 'UGX ' };

/** Short form: $1.2M, €850K, UGX 4.2B */
export function formatMoney(amount: number, currency: Currency): string {
  const s = SYMBOL[currency];
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${s}${(abs / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${sign}${s}${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}${s}${Math.round(abs / 1e3)}K`;
  return `${sign}${s}${Math.round(abs)}`;
}

/**
 * The currency a grant's amounts are stored in. Older grants have none set:
 * EU calls (Horizon Europe, European Commission) are in EUR, the rest were
 * entered in UGX.
 */
export function grantCurrency(g: Pick<GrantRecord, 'funder'> & { currency?: Currency }): Currency {
  if (g.currency) return g.currency;
  return /european commission|horizon europe|\bEU\b/i.test(g.funder ?? '') ? 'EUR' : 'UGX';
}

/** A grant amount shown in the chosen currency, or null when none was entered. */
export function grantMoney(g: GrantRecord & { currency?: Currency }, which: 'requested' | 'awarded', show: Currency): string | null {
  const raw = which === 'awarded' ? g.amountAwarded ?? 0 : g.amountRequested ?? 0;
  if (!raw) return null;
  return formatMoney(convert(raw, grantCurrency(g), show), show);
}

/** Sum of grant amounts in the chosen currency. */
export function sumGrants(list: (GrantRecord & { currency?: Currency })[], which: 'requested' | 'awarded', show: Currency): number {
  return list.reduce((s, g) => {
    const raw = which === 'awarded' ? g.amountAwarded ?? g.amountRequested ?? 0 : g.amountRequested ?? 0;
    return s + (raw ? convert(raw, grantCurrency(g), show) : 0);
  }, 0);
}

// ── The person's display choice ──
const KEY = 'aims_display_currency';
const EVENT = 'aims:display-currency';

function readChoice(): Currency {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'USD' || v === 'EUR' || v === 'UGX') return v;
  } catch { /* ignore */ }
  return 'USD';
}

export function useDisplayCurrency(): [Currency, (c: Currency) => void] {
  const [cur, setCur] = useState<Currency>(readChoice);
  useEffect(() => {
    const on = () => setCur(readChoice());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const set = (c: Currency) => {
    try { localStorage.setItem(KEY, c); } catch { /* ignore */ }
    window.dispatchEvent(new Event(EVENT));
  };
  return [cur, set];
}

/** Small "Show amounts in" dropdown; every amount on screen follows it. */
export function CurrencySelect({ className }: { className?: string }) {
  const [cur, set] = useDisplayCurrency();
  return (
    <label className={`inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 ${className ?? ''}`} title={RATES_NOTE}>
      Show amounts in
      <select value={cur} onChange={(e) => set(e.target.value as Currency)} className="text-xs font-bold text-slate-900 border border-slate-200 rounded-lg px-2 py-1.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F6B3E]/30" aria-label="Currency to show amounts in">
        {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    </label>
  );
}
