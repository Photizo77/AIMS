// src/pages/Inventory.tsx
// ============================================================
// AIMS — Inventory Management (role-scoped)
// Company Admin / ED: full hub. CD: read-only + flag. Others: legacy view.
// ============================================================

import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { InventoryManager } from '@/components/inventory/InventoryManager';
import { InventoryHub } from '@/components/inventory/InventoryHub';
import { openFlagForED } from '@/components/grants/FlagForEDModal';
import { FormsShortcut } from '@/components/forms/FormsShortcut';
import { useLiveData } from '@/lib/useLiveData';
import { inventoryGet } from '@/services/inventoryService';
import { PageHero } from '@/components/ui/PageHero';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';

function InventoryReadOnly() {
  useLiveData();
  // Live, read-only view of the same store the hub writes to
  const READ_ONLY_ASSETS = inventoryGet.assets();
  const LOW_STOCK = inventoryGet.lowStock();
  const { filtered: assetView, bar } = useAdvancedFilter(READ_ONLY_ASSETS, {
    id: 'inventory-readonly', placeholder: 'Search asset, tag or custodian…',
    search: (a) => `${a.name} ${a.tag} ${a.custodian} ${a.category}`,
    date: (a) => a.acquired, dateLabel: 'Acquired',
    fields: [
      { key: 'category', label: 'Category', get: (a) => a.category },
      { key: 'condition', label: 'Condition', get: (a) => a.condition },
      { key: 'custodian', label: 'Custodian', get: (a) => a.custodian },
    ],
    exportRow: (a) => ({ Asset: a.name, Tag: a.tag, Category: a.category, Custodian: a.custodian, Condition: a.condition }),
  });
  return (
    <div className="space-y-6">
      <div className="bg-aims-orange/10 border border-aims-orange/30 rounded-xl p-4">
        <p className="text-sm font-bold text-aims-orange mb-2">⚠️ Low-Stock Alerts</p>
        <div className="space-y-1">
          {LOW_STOCK.length === 0 && <p className="text-xs text-slate-500 italic">No stock items below their reorder threshold.</p>}
          {LOW_STOCK.map((s) => (
            <p key={s.id} className="text-xs text-aims-orange">• {s.name}: {s.qty} (threshold: {s.threshold})</p>
          ))}
        </div>
      </div>

      {bar}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
        <table className="w-full text-left text-sm">
          <thead><tr className="bg-slate-50 border-b border-slate-200">
            <th className="px-4 py-2.5 font-bold text-slate-500 text-xs uppercase tracking-wider">Asset</th>
            <th className="px-4 py-2.5 font-bold text-slate-500 text-xs uppercase tracking-wider">Tag</th>
            <th className="px-4 py-2.5 font-bold text-slate-500 text-xs uppercase tracking-wider">Category</th>
            <th className="px-4 py-2.5 font-bold text-slate-500 text-xs uppercase tracking-wider">Custodian</th>
            <th className="px-4 py-2.5 font-bold text-slate-500 text-xs uppercase tracking-wider">Condition</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {READ_ONLY_ASSETS.length === 0 && <tr><td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-400 italic">No assets registered yet.</td></tr>}
            {assetView.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-bold text-slate-900">{a.name}</td>
                <td className="px-4 py-2.5 text-slate-500 text-xs font-mono">{a.tag}</td>
                <td className="px-4 py-2.5 text-slate-600 text-xs">{a.category}</td>
                <td className="px-4 py-2.5 text-slate-600 text-xs">{a.custodian}</td>
                <td className="px-4 py-2.5"><span className={cn('text-[10px] font-bold px-2 py-0.5 rounded uppercase', a.condition === 'Excellent' ? 'bg-aims-green/15 text-aims-green' : a.condition === 'Good' ? 'bg-aims-navy/10 text-aims-navy' : 'bg-aims-orange/15 text-aims-orange')}>{a.condition}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <button onClick={() => openFlagForED({ recordLabel: `Inventory — ${LOW_STOCK.length} item(s) below reorder threshold`, sourceModule: 'inventory' })} className="px-4 py-2 border border-aims-orange/30 text-aims-orange text-xs font-bold rounded-lg hover:bg-aims-orange/10 flex items-center gap-1.5 w-fit">
        <span className="material-symbols-outlined text-[15px]">flag</span>Flag Inventory Concern for ED
      </button>
      <p className="text-[10px] text-slate-400 italic">CD inventory access: view-only. Cannot reorder, adjust thresholds or approve disposal.</p>
    </div>
  );
}

export function Inventory() {
  const { user } = useAuth();

  return (
    <div className="space-y-6">
      <PageHero title="Inventory & Asset Management" subtitle="Assets, stock & consumables, reorders, assignment, maintenance and stock-take" icon="inventory_2" />
      <FormsShortcut module="inventory" title="Inventory Forms — Reorder Request · Asset Register Entry" />
      {user?.role === 'CD' ? <InventoryReadOnly /> : user?.role === 'COMPANY_ADMIN' || user?.role === 'ED' ? <InventoryHub /> : <InventoryManager />}
    </div>
  );
}
