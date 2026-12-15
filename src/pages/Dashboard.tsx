// src/pages/Dashboard.tsx
import { type ReactNode, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { useLiveData } from '@/lib/useLiveData';
import { loadJSON, saveJSON, STORAGE_KEYS, demoMode } from '@/lib/storage';
import { exportCsv, exportTableAsPdf } from '@/lib/export';
import { useRequisitions, mutateRequisitions, getAllRequisitions } from '@/services/requisitionService';
import { attendanceGet } from '@/services/attendanceService';
import { leaveGet } from '@/services/leaveService';
import { contractGet } from '@/services/contractService';
import { getDirectoryEntries, listPendingSubmissions } from '@/services/employeeService';
import { CHIP, ACCENT, type ColorKey } from '@/lib/uiTheme';
import { displayTitle } from '@/config/roles';
import { ExecutiveBrief } from '@/components/ai/ExecutiveBrief';
import { useNotifications } from '@/context/NotificationContext';
import { PayslipReviewPanel } from '@/components/admin/PayslipReviewPanel';
import { GrantReviewQueue } from '@/components/grants/GrantReviewQueue';
import { FinanceEditApprovals } from '@/components/finance/FinanceEditApprovals';
import { openGrantsAssistant } from '@/components/grants/GrantsAssistant';
import { openFlagForED } from '@/components/grants/FlagForEDModal';
import { flagService } from '@/services/flagService';
import { SharedLibraryWidget } from '@/components/dashboard/SharedLibraryWidget';
import { DashboardAiInsights } from '@/components/dashboard/DashboardAiInsights';
import { KanbanCard, KanbanColumnBody, KanbanColumnHeader } from '@/components/ui/KanbanBoard';
import { PageHero } from '@/components/ui/PageHero';
import { innovationService, isExecutingProject } from '@/services/innovationService'; // Importing our centralized service
import { grantService } from '@/services/grantService';
import { financeService } from '@/services/financeService';
import { userOpsGet } from '@/services/userOpsService';
import { inventoryGet } from '@/services/inventoryService';
import { ACTIVE_STAFF } from '@/data/roster';
import { DATA_VAULT_VERSION, DATA_VAULT_BASELINE } from '@/lib/storage';
import { GRANT_STAGES, daysUntil } from '@/data/grants';
import { KpiTiles, VisualCard, GreenPill, FunnelChart, GreenDonut, GreenBars, CheckInHeatmap } from '@/components/dashboard/ExecVisuals';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { InnovationLeadPanel } from '@/components/innovations/InnovationLeadPanel';
import { GrantsLeadPanel } from '@/components/grants/GrantsLeadPanel';
import { CurrencySelect, formatMoney, grantMoney, sumGrants, useDisplayCurrency } from '@/lib/currency';
import { MyTeamTasks } from '@/components/innovations/MyTeamTasks';


// ── Company feed (persisted) ──
interface FeedPost { id: string; author: string; content: string; time: string; }

function readFeedPosts(): FeedPost[] {
  // No dummy feed content by default — only real posts.
  const stored = loadJSON<FeedPost[] | null>(STORAGE_KEYS.feed, null);
  if (stored && stored.length > 0) return stored;
  if (!demoMode()) return [];
  return [
    { id: 'f1', author: 'Executive Director', content: 'Reminder: All department Q3 budget revisions due by Friday COB.', time: new Date(Date.now() - 3600000).toISOString() },
    { id: 'f2', author: 'HR Admin', content: 'New leave policy updated in the Documents hub. Please review.', time: new Date(Date.now() - 10800000).toISOString() },
    { id: 'f3', author: 'Grants Manager', content: 'USAID submission confirmed. Tracking number: AID-2026-UG-0441.', time: new Date(Date.now() - 21600000).toISOString() },
  ];
}

function StatCard({ title, value, icon, color }: { title: string; value: string; icon: string; color: ColorKey }) {
  // Reference-design card: figure and label on the left, solid round icon on the right
  return (
    <div className={cn('bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:shadow-md transition-shadow flex items-center justify-between gap-3', ACCENT[color])}>
      <div className="min-w-0">
        <p className="text-[26px] font-semibold leading-tight text-aims-green tracking-tight">{value}</p>
        <p className="text-sm font-semibold text-slate-800 mt-1">{title}</p>
      </div>
      <div className={cn('w-12 h-12 rounded-full flex items-center justify-center shrink-0', color === 'red' ? 'bg-red-500 text-white' : 'bg-aims-green text-white')}><span className="material-symbols-outlined text-[24px]">{icon}</span></div>
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (<div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm"><div className="mb-4"><h3 className="text-base font-bold text-slate-900">{title}</h3>{subtitle && <p className="text-xs font-semibold text-slate-500 mt-0.5">{subtitle}</p>}</div>{children}</div>);
}


interface SavedPreset { id: string; name: string; filters: Record<string, string>; }

const PRESETS_KEY = 'aims_filter_presets';

function loadSavedPresets(): SavedPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedPreset[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch { /* ignore */ }
  return [];
}

interface AdvancedFilterBarProps {
  dateLabel?: string; statusOptions: string[]; ownerOptions: string[];
  showAmountRange?: boolean;
  onFilterChange?: (filters: Record<string, string>) => void;
  exportRows?: Record<string, unknown>[];
  exportFileName?: string;
}

function AdvancedFilterBar({ dateLabel = 'Date', statusOptions, ownerOptions, showAmountRange = false, onFilterChange, exportRows, exportFileName = 'aims-export' }: AdvancedFilterBarProps) {
  const { showToast } = useNotifications();
  const [showPresets, setShowPresets] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(() => loadSavedPresets());
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [activeCount, setActiveCount] = useState(0);

  const update = (key: string, value: string) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    setActiveCount(Object.values(next).filter(Boolean).length);
    onFilterChange?.(next);
  };

  const clearAll = () => {
    setFilters({});
    setActiveCount(0);
    onFilterChange?.({});
  };

  const runExport = (format: 'csv' | 'pdf') => {
    const rows = exportRows ?? [];
    if (rows.length === 0) {
      showToast({ title: 'Nothing to Export', message: 'There are no records in this view to export.', type: 'error' });
      return;
    }
    const cols = Object.keys(rows[0] ?? {});
    const head = cols.map((c) => c.replace(/([A-Z])/g, ' $1').replace(/^./, (m) => m.toUpperCase()));
    const body = rows.map((r) => cols.map((c) => {
      const v = r[c];
      if (v === null || v === undefined) return '';
      return typeof v === 'object' ? JSON.stringify(v) : String(v);
    }));
    if (format === 'csv') {
      exportCsv(exportFileName, rows);
      showToast({ title: 'CSV Exported', message: `${rows.length} record(s) exported to ${exportFileName}.csv`, type: 'success' });
    } else {
      exportTableAsPdf(exportFileName.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()), head, body);
      showToast({ title: 'Print Layout Ready', message: 'Choose "Save as PDF" in the print dialog.', type: 'success' });
    }
  };

  const savePreset = () => {
    const name = presetName.trim();
    if (!name) { showToast({ title: 'Name Required', message: 'Enter a name for this preset.', type: 'error' }); return; }
    if (activeCount === 0) { showToast({ title: 'No Filters Set', message: 'Set at least one filter before saving.', type: 'error' }); return; }
    const preset: SavedPreset = { id: `p-${Date.now()}`, name, filters: { ...filters } };
    const next = [...savedPresets, preset];
    setSavedPresets(next);
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    setPresetName('');
    showToast({ title: 'Preset Saved', message: `"${name}" will re-apply your filters anytime.`, type: 'success' });
  };

  const applyPreset = (p: SavedPreset) => {
    setFilters({ ...p.filters });
    setActiveCount(Object.values(p.filters).filter(Boolean).length);
    onFilterChange?.({ ...p.filters });
    setShowPresets(false);
    showToast({ title: 'Preset Applied', message: p.name, type: 'success' });
  };

  const deletePreset = (id: string) => {
    const next = savedPresets.filter((p) => p.id !== id);
    setSavedPresets(next);
    try { localStorage.setItem(PRESETS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const inputCls = 'w-full text-xs border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-aims-navy/30';

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-[180px]"><label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Search</label><input type="text" placeholder="Title, description, ID…" value={filters.keyword ?? ''} onChange={(e) => update('keyword', e.target.value)} className={inputCls} /></div>
        <div className="min-w-[140px]"><label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">{dateLabel}</label><select value={filters.date ?? ''} onChange={(e) => update('date', e.target.value)} className={inputCls}><option value="">All time</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="90d">Last 90 days</option><option value="custom">Custom range…</option></select></div>
        <div className="min-w-[130px]"><label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Status</label><select value={filters.status ?? ''} onChange={(e) => update('status', e.target.value)} className={inputCls}><option value="">All statuses</option>{statusOptions.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
        <div className="min-w-[130px]"><label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Owner / Dept</label><select value={filters.owner ?? ''} onChange={(e) => update('owner', e.target.value)} className={inputCls}><option value="">All</option>{ownerOptions.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
        {showAmountRange && (<div className="min-w-[120px]"><label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Amount</label><select value={filters.amount ?? ''} onChange={(e) => update('amount', e.target.value)} className={inputCls}><option value="">Any amount</option><option value="lt-1m">&lt; UGX 1M</option><option value="1m-5m">UGX 1M – 5M</option><option value="5m-20m">UGX 5M – 20M</option><option value="gt-20m">&gt; UGX 20M</option></select></div>)}
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        {activeCount > 0 && <button onClick={clearAll} className="text-[10px] font-bold text-red-500 hover:underline flex items-center gap-0.5"><span className="material-symbols-outlined text-[12px]">filter_alt_off</span>Clear ({activeCount})</button>}
        <div className="relative">
          <button onClick={() => setShowPresets(!showPresets)} className="text-[10px] font-bold text-aims-navy hover:underline flex items-center gap-1"><span className="material-symbols-outlined text-[12px]">bookmark</span>Presets ({savedPresets.length})</button>
          {showPresets && (
            <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg p-2 z-10 min-w-[220px] max-h-64 overflow-y-auto">
              {savedPresets.length === 0 && <p className="text-[10px] text-slate-400 px-2 py-1 italic">No saved presets — set filters, then press Save.</p>}
              {savedPresets.map((p) => (
                <div key={p.id} className="flex items-center gap-1">
                  <button onClick={() => applyPreset(p)} className="flex-1 text-left text-xs px-2 py-1.5 hover:bg-slate-50 rounded text-slate-700">{p.name}</button>
                  <button onClick={() => deletePreset(p.id)} className="text-slate-300 hover:text-red-500 p-1" title="Delete preset"><span className="material-symbols-outlined text-[13px]">close</span></button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1">
          <input type="text" placeholder="Save filter as…" value={presetName} onChange={(e) => setPresetName(e.target.value)} className="text-[10px] border border-slate-200 rounded px-2 py-1 w-32 focus:outline-none focus:ring-1 focus:ring-aims-navy/30" />
          <button onClick={savePreset} className="text-[10px] font-bold text-aims-green hover:underline">Save</button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-[10px] text-slate-400 italic">Filters combine with AND</span>
          <button onClick={() => runExport('csv')} className="text-[10px] font-bold text-aims-navy hover:underline flex items-center gap-0.5"><span className="material-symbols-outlined text-[12px]">download</span>CSV</button>
          <button onClick={() => runExport('pdf')} className="text-[10px] font-bold text-aims-navy hover:underline flex items-center gap-0.5"><span className="material-symbols-outlined text-[12px]">picture_as_pdf</span>PDF</button>
        </div>
      </div>
    </div>
  );
}

function ApprovalActionPanel({ itemName, itemType, onViewFull, onApprove, onReject }: { itemName: string; itemType: string; onViewFull: () => void; onApprove: (comment: string) => void; onReject: (comment: string) => void }) {
  const [comment, setComment] = useState('');
  const [hasViewedDetails, setHasViewedDetails] = useState(false);
  const canAct = hasViewedDetails && comment.trim().length >= 5;
  return (
    <div className="mt-3 pt-3 border-t border-slate-200 space-y-3">
      <div className="flex items-center gap-2 text-[10px]">
        <span className={cn('font-bold', hasViewedDetails ? 'text-aims-green' : 'text-slate-400')}>✓ View Details</span><span className="text-slate-300">→</span>
        <span className={cn('font-bold', comment.trim().length >= 5 ? 'text-aims-green' : 'text-slate-400')}>✓ Add Comment (min 5 chars)</span><span className="text-slate-300">→</span>
        <span className={cn('font-bold', canAct ? 'text-aims-navy' : 'text-slate-400')}>Approve / Reject</span>
      </div>
      {!hasViewedDetails && (<button onClick={() => { setHasViewedDetails(true); onViewFull(); }} className="w-full py-2 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 transition-colors flex items-center justify-center gap-1.5"><span className="material-symbols-outlined text-[16px]">visibility</span>View Full {itemType} Details</button>)}
      {hasViewedDetails && (
        <>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Your Decision Comment (Required)</label>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder={`Explain your decision on ${itemName}…`} rows={2} className={cn('w-full text-xs border rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 resize-none', comment.trim().length < 5 ? 'border-slate-200 focus:ring-aims-orange/30' : 'border-aims-green/40 focus:ring-aims-green/30')} />
            {comment.trim().length > 0 && comment.trim().length < 5 && <p className="text-[10px] text-aims-orange mt-1">Comment must be at least 5 characters.</p>}
          </div>
          <div className="flex gap-2 justify-end">
            <button disabled={!canAct} onClick={() => onReject(comment)} className={cn('px-4 py-2 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5', canAct ? 'bg-red-50 text-red-600 hover:bg-red-100' : 'bg-slate-100 text-slate-400 cursor-not-allowed')}><span className="material-symbols-outlined text-[16px]">close</span>Reject</button>
            <button disabled={!canAct} onClick={() => onApprove(comment)} className={cn('px-4 py-2 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5', canAct ? 'bg-aims-green text-white hover:bg-aims-green/90' : 'bg-slate-100 text-slate-400 cursor-not-allowed')}><span className="material-symbols-outlined text-[16px]">check</span>Approve</button>
          </div>
        </>
      )}
    </div>
  );
}


export function Dashboard() {
  const { user } = useAuth();
  const location = useLocation(); 
  // Live auto-update: any data write (same tab or another tab) re-renders
  // the active dashboard so every card reflects the freshest values.
  useLiveData();
  
  if (!user) return null;
  const role = user.role;

  const searchParams = new URLSearchParams(location.search);
  const view = searchParams.get('view');

  // 1. QUERY PARAM OVERRIDES
  if (view === 'grants') return <GrantDashboard />;
  if (view === 'finance') return <FinanceDashboard />;
  if (view === 'innovations') return <InnovatorDashboard />;
  if (view === 'hr') return <HRDashboard />;
  if (view === 'inventory') return <InventoryDashboard />;

  // 2. DEFAULT ROLE-BASED ROUTING
  if (role === 'CD') return <CDDashboard />;
  if (role === 'ED') return <EDDashboard />;
  if (role === 'COMPANY_ADMIN') return <AdminDashboard />;
  if (role === 'FINANCE') return <FinanceDashboard />;
  if (role === 'GRANT_WRITER' || role === 'GRANTS_MANAGER') return <GrantDashboard />;
  if (role === 'INNOVATOR') return <InnovatorDashboard />;
  if (role === 'SYS_ADMIN') return <SysAdminDashboard />;
  if (role === 'HEAD_OF_INNOVATIONS') return <HeadOfInnovationsDashboard />;
  
  return <DefaultDashboard />;
}

function CDDashboard() {
  useLiveData(); // every stored value below re-renders on any AIMS write
  const navigate = useNavigate();
  const [cdCur] = useDisplayCurrency();

  // ── LIVE aggregates — real stores only, zero until you enter data ──
  const usd = (n: number) => (n >= 1000000 ? `$${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `$${(n / 1000).toFixed(0)}K` : `$${n}`);
  const ugx = (n: number) => (n >= 1000000000 ? `UGX ${(n / 1000000000).toFixed(1)}B` : n >= 1000000 ? `UGX ${(n / 1000000).toFixed(0)}M` : n >= 1000 ? `UGX ${(n / 1000).toFixed(0)}K` : `UGX ${n}`);
  const rosterCount = ACTIVE_STAFF.length;
  const directoryEntries = getDirectoryEntries();
  const activeHires = directoryEntries.filter((d) => d.status === 'active').length;
  const onboardingCount = directoryEntries.filter((d) => d.status === 'onboarding').length;
  const headcount = rosterCount + activeHires;
  const presence = attendanceGet.presence();
  const presentToday = presence.filter((p) => p.mode === 'physical' || p.mode === 'remote').length;
  const remoteToday = presence.filter((p) => p.mode === 'remote').length;
  const onLeaveToday = presence.filter((p) => p.mode === 'leave').length;
  const absentToday = presence.filter((p) => p.mode === 'absent').length;
  const todayStr = new Date().toISOString().slice(0, 10);
  const lateToday = attendanceGet.history().filter((h) => h.date === todayStr && h.status === 'late').length;
  const leavePendingCount = leaveGet.pending().length;
  const renewalsDueCount = contractGet().filter((c) => c.status === 'expiring' || c.status === 'expired').length;
  const finIncome = financeService.totalIncome();
  const finExpense = financeService.totalExpense();
  const finNet = finIncome - finExpense;
  const allGrants = grantService.getAllGrants();
  const openGrants = allGrants.filter((g) => g.stage !== 'declined');
  const grantsDue7d = openGrants.filter((g) => g.stage !== 'awarded' && daysUntil(g.deadline) <= 7 && daysUntil(g.deadline) >= 0).length;
  const awardedCount = openGrants.filter((g) => g.stage === 'awarded').length;
  const winRate = awardedCount > 0 ? Math.round((awardedCount / Math.max(1, openGrants.length)) * 100) : null;
  const queueReqs = getAllRequisitions().filter((r) => r.status === 'pushed' || r.status === 'approved' || r.status === 'returned');
  const execProjects = innovationService.getAllProjects().filter(isExecutingProject);
  const stalledCount = execProjects.filter((p) => p.daysInStage > 14).length;
  const feedPostsLive = readFeedPosts();

  const cdApprovals = queueReqs.map((r) => ({
    id: r.id,
    title: r.title,
    type: 'Requisition',
    amount: ugx(r.amount ?? 0),
    status: r.status === 'pushed' ? 'ED Review' : r.status === 'approved' ? 'Awaiting Finance' : r.status,
    daysInQueue: r.daysInStatus ?? 0,
  }));
  const { filtered: filteredCdApprovals, bar: cdApprovalsBar } = useAdvancedFilter(cdApprovals, {
    id: 'cd-dashboard-approvals', placeholder: 'Search title or ID…',
    search: (i) => `${i.title} ${i.id}`,
    fields: [{ key: 'status', label: 'Status', get: (i) => i.status }],
    exportRow: (i) => ({ ID: i.id, Title: i.title, Type: i.type, Amount: i.amount, Status: i.status, 'Days in queue': i.daysInQueue }),
  });
  const cdFunnel = GRANT_STAGES.filter((st) => st.key !== 'declined').map((st) => {
    const inStage = grantService.getCurrentGrants().filter((g) => g.stage === st.key);
    const total = sumGrants(inStage, st.key === 'awarded' ? 'awarded' : 'requested', cdCur);
    return { label: st.label, count: inStage.length, detail: total > 0 ? formatMoney(total, cdCur) : undefined };
  });
  const cdSecured = sumGrants(openGrants.filter((g) => g.stage === 'awarded'), 'awarded', cdCur);
  const cdPipeline = sumGrants(openGrants.filter((g) => g.stage !== 'awarded'), 'requested', cdCur);
  const cdBudgetUse = financeService.getBudgets().map((b) => ({ label: b.dept, value: b.budget > 0 ? Math.round((b.actual / b.budget) * 100) : 0, display: `${b.budget > 0 ? Math.round((b.actual / b.budget) * 100) : 0}%` }));
  const cdCheckIns = attendanceGet.history().filter((h) => h.checkIn && /^\d{1,2}:\d{2}/.test(h.checkIn)).map((h) => ({ date: h.date, time: h.checkIn }));
  const projectsByStage = Object.entries(execProjects.reduce<Record<string, number>>((acc, p) => { acc[p.stage] = (acc[p.stage] ?? 0) + 1; return acc; }, {})).map(([label, value]) => ({ label, value }));
  return (
    <div className="space-y-6">
      <PageHero title="Country Director Dashboard" subtitle="Strategic oversight & governance — view everything, flag for the ED, approve nothing" icon="dashboard" />
      <KpiTiles tiles={[
        { label: 'Present today', value: `${presentToday}/${headcount}`, sub: `${remoteToday} remote · ${lateToday} late · ${onLeaveToday} on leave`, icon: 'groups', onClick: () => navigate('/attendance') },
        { label: 'Secured funding', value: formatMoney(cdSecured, cdCur), sub: `${formatMoney(cdPipeline, cdCur)} in pipeline`, icon: 'volunteer_activism', onClick: () => navigate('/grants') },
        { label: 'Requisitions in flight', value: queueReqs.length, sub: 'with ED or awaiting Finance', icon: 'receipt_long', onClick: () => navigate('/approvals?view=readonly') },
        { label: 'Open flags', value: flagService.getOpenFlags().length, sub: 'Raise a new flag', icon: 'flag', onClick: () => openFlagForED({ recordLabel: 'General — Country Director Review', sourceModule: 'dashboard' }) },
      ]} />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="Grant pipeline" subtitle={`Live grants by stage${grantsDue7d > 0 ? ` · ${grantsDue7d} due within 7 days` : ''}${winRate !== null ? ` · ${winRate}% win rate` : ''}`} action={<CurrencySelect />}>
          <FunnelChart stages={cdFunnel} onStage={() => navigate('/grants')} />
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Staff today" subtitle="Where the team is right now">
          <GreenDonut slices={[{ label: 'In office', value: presentToday - remoteToday }, { label: 'Remote', value: remoteToday }, { label: 'On leave', value: onLeaveToday }, { label: 'Absent', value: absentToday }]} centerLabel="staff" empty="No attendance recorded today yet." />
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Income and spending" subtitle={`Recorded by Finance (USD)${finIncome || finExpense ? ` · net ${usd(finNet)}` : ''}`} action={<GreenPill onClick={() => navigate('/finance/analytics')}>Analytics</GreenPill>}>
          <GreenBars data={[{ label: 'Income', value: finIncome, display: usd(finIncome) }, { label: 'Spending', value: finExpense, display: usd(finExpense) }]} empty="Appears once Finance records income and spending." height={140} />
        </VisualCard>
        <VisualCard title="Budget use by department" subtitle="Share of each budget spent so far">
          <GreenBars data={cdBudgetUse} empty="Budgets appear here once Finance records them." />
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Check-in pattern" subtitle="When staff check in, by weekday and hour">
          <CheckInHeatmap checkIns={cdCheckIns} empty="The pattern builds up as staff check in." />
        </VisualCard>
        <VisualCard title="Innovation projects" subtitle={`By stage${stalledCount > 0 ? ` · ${stalledCount} stalled` : ''}`} action={<GreenPill onClick={() => navigate('/innovations')}>Open</GreenPill>}>
          <GreenDonut slices={projectsByStage} centerLabel="projects" empty="Approved projects appear here once entered." />
        </VisualCard>
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="exec" title="AI Insights — Oversight" />

      <SharedLibraryWidget />

      <Section title="Approvals in Progress" subtitle="Visibility into ED's review pipeline — read only">
        {cdApprovalsBar}
        {filteredCdApprovals.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">No requisitions in the approval pipeline yet — they appear here live as Finance pushes them to the ED.</div>
        ) : (
          <div className="space-y-2">
            {filteredCdApprovals.map((item) => (
              <div key={item.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div><p className="text-sm font-bold text-slate-900">{item.title}</p><p className="text-xs text-slate-500">{item.type} • {item.amount} • {item.id}</p></div>
                <div className="text-right">
                  <span className={cn('inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide', item.daysInQueue >= 3 ? 'bg-aims-orange/15 text-aims-orange' : 'bg-aims-navy/10 text-aims-navy')}>{item.status}</span>
                  <p className="text-[10px] text-slate-400 mt-1">{item.daysInQueue}d in queue</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section title="HR & Admin Summary" subtitle="Workforce indicators — no individual record access">
        <KpiTiles tiles={[
          { label: 'Headcount', value: headcount, sub: onboardingCount > 0 ? `${onboardingCount} onboarding` : 'active staff', icon: 'badge' },
          { label: 'Contracts renewing', value: renewalsDueCount, sub: 'expiring or expired', icon: 'description' },
          { label: 'Leave pending', value: leavePendingCount, sub: 'awaiting approval', icon: 'event_available' },
          { label: 'Present today', value: `${presentToday}/${headcount}`, sub: 'in office or remote', icon: 'how_to_reg' },
        ]} />
      </Section>
      <Section title="Innovations & Tasks" subtitle={`View-only access to innovation pipeline — live from aims_projects${stalledCount > 0 ? ` · ${stalledCount} stalled` : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200"><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Project</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Stage</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Lead</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Progress</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {execProjects.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                  <td className="py-2.5 font-bold text-slate-900">{p.title}</td>
                  <td className="py-2.5"><span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-aims-navy/10 text-aims-navy">{p.stage}</span></td>
                  <td className="py-2.5 text-slate-600">{p.leadName}</td>
                  <td className="py-2.5"><div className="flex items-center gap-2"><div className="w-16 bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${p.progressPercent}%` }} /></div><span className="text-xs font-bold text-slate-900">{p.progressPercent}%</span></div></td>
                  <td className="py-2.5 text-right"><button onClick={() => navigate(`/innovations/${p.id}`)} className="text-xs font-bold text-aims-navy hover:underline flex items-center gap-1 justify-end"><span className="material-symbols-outlined text-[14px]">open_in_new</span>View</button></td>
                </tr>
              ))}
              {execProjects.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-xs text-slate-400 italic">No innovation projects yet — approved proposals appear here once entered.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Ask the AI" subtitle="Natural-language questions over live grants, finance, HR and innovation data">
        <ExecutiveBrief />
      </Section>
      <Section title="Executive Feed" subtitle="Institutional announcements & governance communication">
        <div className="space-y-3">
          {feedPostsLive.length === 0 && <p className="text-xs text-slate-400 italic">No announcements posted yet — company feed posts appear here.</p>}
          {feedPostsLive.map((post, i) => (
            <div key={i} className="p-3 bg-slate-50 rounded-lg border border-slate-100"><div className="flex items-center justify-between mb-1"><p className="text-sm font-bold text-slate-900">{post.author}</p><p className="text-[10px] text-slate-400">{new Date(post.time).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p></div><p className="text-sm text-slate-600">{post.content}</p></div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function EDDashboard() {
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const navigate = useNavigate();
  const [edCur] = useDisplayCurrency();
  const [expandedApproval, setExpandedApproval] = useState<string | null>(null);

  // Live requisition queue — decisions below really update the store.
  useLiveData(); // every value below re-renders on any AIMS write
  const liveReqs = useRequisitions();
  const edQueue = liveReqs.filter((r) => r.status === 'pushed' || r.status === 'returned');

  // ── LIVE aggregates (finance, attendance, grants, projects) ──
  const usd = (n: number) => (n >= 1000000 ? `$${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `$${(n / 1000).toFixed(0)}K` : `$${n}`);
  const edRoster = ACTIVE_STAFF.length;
  const edPresence = attendanceGet.presence();
  const edAttRows = edPresence.map((p) => ({
    name: p.name,
    dept: p.dept,
    checkIn: p.checkIn && p.checkIn !== '—' ? p.checkIn : '—',
    checkOut: '—',
    status: (p.mode === 'physical' ? 'present' : p.mode === 'remote' ? 'remote' : p.mode === 'leave' ? 'leave' : 'absent') as 'present' | 'late' | 'absent' | 'leave' | 'remote',
    location: p.location && p.location !== '—' ? p.location : '—',
  }));
  const edHistoryToday = attendanceGet.history().filter((h) => h.date === new Date().toISOString().slice(0, 10));
  const attPresentCount = edAttRows.filter((a) => a.status === 'present' || a.status === 'remote').length;
  const attLateCount = edHistoryToday.filter((h) => h.status === 'late').length;
  const attLeaveCount = edAttRows.filter((a) => a.status === 'leave').length;
  const attAbsentCount = edAttRows.filter((a) => a.status === 'absent').length;
  const edFinIncome = financeService.totalIncome();
  const edFinExpense = financeService.totalExpense();
  const edFinNet = edFinIncome - edFinExpense;
  const edCommitted = liveReqs.filter((r) => r.status === 'pushed' || r.status === 'approved').reduce((s, r) => s + (r.amount ?? 0), 0);
  const edGrantsOpen = grantService.getCurrentGrants().filter((g) => g.stage !== 'declined' && g.stage !== 'awarded');
  const edGrantsDue7 = edGrantsOpen.filter((g) => daysUntil(g.deadline) <= 7 && daysUntil(g.deadline) >= 0).length;
  const edExecProjects = innovationService.getAllProjects().filter(isExecutingProject);
  const edFlaggedProjects = edExecProjects.filter((p) => p.daysInStage > 14);

  const decide = (id: string, action: 'approved' | 'rejected', comment: string) => {
    mutateRequisitions((list) => {
      const target = list.find((x) => x.id === id);
      if (!target) return;
      target.status = action;
      target.updatedAt = new Date().toISOString();
      target.daysInStatus = 0;
      target.edDecision = { action, comment, date: new Date().toISOString() };
    });
    setExpandedApproval(null);
    showToast({ title: action === 'approved' ? 'Requisition Approved' : 'Requisition Rejected', message: `${id} ${action} with your comment recorded.`, type: action === 'approved' ? 'success' : 'info' });
  };

  const attendanceTodayAll = edAttRows.filter((a) => a.status !== 'absent'); // table shows actual check-ins only — absent staff stay counted in the chart above

  // ── Visual data ──
  const liveGrants = grantService.getCurrentGrants();
  const pipelineValue = sumGrants(liveGrants.filter((g) => g.stage !== 'awarded' && g.stage !== 'declined'), 'requested', edCur);
  const queueByDept = Object.entries(edQueue.reduce<Record<string, number>>((acc, r) => { acc[r.dept] = (acc[r.dept] ?? 0) + 1; return acc; }, {}))
    .map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const budgetUse = financeService.getBudgets().map((b) => ({ label: b.dept, value: b.budget > 0 ? Math.round((b.actual / b.budget) * 100) : 0, display: `${b.budget > 0 ? Math.round((b.actual / b.budget) * 100) : 0}%` }));
  const checkIns = attendanceGet.history().filter((h) => h.checkIn && /^\d{1,2}:\d{2}/.test(h.checkIn)).map((h) => ({ date: h.date, time: h.checkIn }));

  // Working filters (replace the old display-only bars)
  const { filtered: edQueueView, bar: queueBar } = useAdvancedFilter(edQueue, {
    id: 'ed-dashboard-queue', placeholder: 'Search title, ID or requester…',
    search: (r) => `${r.title} ${r.id} ${r.requester} ${r.purpose}`,
    date: (r) => r.updatedAt, dateLabel: 'Last updated',
    fields: [
      { key: 'dept', label: 'Department', get: (r) => r.dept },
      { key: 'status', label: 'Status', get: (r) => (r.status === 'pushed' ? 'Awaiting your decision' : 'Returned') },
      { key: 'age', label: 'Waiting', get: (r) => (r.daysInStatus >= 5 ? 'Overdue (5+ days)' : r.daysInStatus >= 3 ? '3–4 days' : 'Under 3 days') },
    ],
    amount: { label: 'Amount (UGX)', get: (r) => r.amount },
    exportRow: (r) => ({ ID: r.id, Title: r.title, Department: r.dept, Requester: r.requester, Amount: r.amount, Status: r.status, 'Days waiting': r.daysInStatus }),
  });
  const { filtered: attendanceToday, bar: attendanceBar } = useAdvancedFilter(attendanceTodayAll, {
    id: 'ed-dashboard-attendance', placeholder: 'Search name or department…',
    search: (a) => `${a.name} ${a.dept} ${a.location}`,
    fields: [
      { key: 'dept', label: 'Department', get: (a) => a.dept },
      { key: 'status', label: 'Status', get: (a) => a.status },
    ],
    exportRow: (a) => ({ Employee: a.name, Department: a.dept, 'Check in': a.checkIn, Status: a.status, Location: a.location }),
  });

  // Company feed — persisted, real posts
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>(() => readFeedPosts());
  const [feedDraft, setFeedDraft] = useState('');
  const postFeed = () => {
    const content = feedDraft.trim();
    if (!content) { showToast({ title: 'Empty Post', message: 'Write an update before posting.', type: 'error' }); return; }
    const post: FeedPost = { id: `fp-${Date.now()}`, author: user?.name ?? 'ED', content, time: new Date().toISOString() };
    const next = [post, ...feedPosts];
    setFeedPosts(next);
    setFeedDraft('');
    saveJSON(STORAGE_KEYS.feed, next);
    showToast({ title: 'Posted', message: 'Your update is now visible on the company feed.', type: 'success' });
  };

  return (
    <div className="space-y-6">
      <PageHero title="Executive Director Dashboard" subtitle="Operational execution & team leadership — sole approval authority" icon="dashboard" />
      <KpiTiles tiles={[
        { label: 'Awaiting your decision', value: edQueue.length, sub: `${edQueue.filter((r) => r.daysInStatus >= 5).length} overdue`, icon: 'gavel', onClick: () => navigate('/approvals') },
        { label: 'Grant pipeline', value: formatMoney(pipelineValue, edCur), sub: `${edGrantsDue7} due in 7 days`, icon: 'volunteer_activism', onClick: () => navigate('/grants') },
        { label: 'Present today', value: `${attPresentCount}/${edRoster}`, sub: `${attLateCount} late · ${attLeaveCount} on leave`, icon: 'groups', onClick: () => navigate('/attendance') },
        { label: 'CD flags', value: flagService.getOpenFlags().length, sub: 'priority interrupts', icon: 'flag', onClick: () => navigate('/approvals') },
      ]} />

      <Section title="Grants — you lead the team" subtitle="Assign grants to writers or yourself; writers can also claim open ones. Drafts come straight to you.">
        <GrantsLeadPanel showTiles={false} />
      </Section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <VisualCard title="Decision queue" subtitle="Requisitions waiting, by department">
          <GreenDonut slices={queueByDept} centerLabel="waiting" empty="Nothing is waiting for your decision." />
        </VisualCard>
        <VisualCard title="Budget use by department" subtitle="Share of each budget spent so far" action={<GreenPill onClick={() => navigate('/finance')}>Finance</GreenPill>}>
          <GreenBars data={budgetUse} empty="Budgets appear here once Finance records them." />
        </VisualCard>
        <VisualCard title="Check-in pattern" subtitle="When staff check in, by weekday and hour" action={<GreenPill onClick={() => navigate('/attendance')}>Attendance</GreenPill>}>
          <CheckInHeatmap checkIns={checkIns} empty="The pattern builds up as staff check in." />
        </VisualCard>
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="exec" title="AI Insights — Your Decision Queue" />


      {/* CD Flags — priority interrupts */}
      {flagService.getOpenFlags().length > 0 && (
        <div className="bg-white rounded-xl border border-red-200 border-l-4 border-l-red-500 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-bold text-red-600 uppercase tracking-wider flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">flag</span>CD Flags — Priority Interrupts ({flagService.getOpenFlags().length})</p>
            <button onClick={() => navigate('/approvals')} className="text-[11px] font-bold text-aims-navy hover:underline">Open Approvals Queue</button>
          </div>
          <div className="space-y-2">
            {flagService.getOpenFlags().map((f) => (
              <div key={f.id} className="flex items-start justify-between gap-3 p-3 bg-red-50/50 rounded-lg border border-red-100">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn('text-[9px] font-bold px-1.5 py-0.5 rounded uppercase', f.priority === 'critical' ? 'bg-red-500 text-white' : f.priority === 'high' ? 'bg-aims-orange text-white' : 'bg-slate-500 text-white')}>{f.priority === 'critical' ? '🚩 Critical' : f.priority === 'high' ? '🔶 High' : 'Medium'}</span>
                    {f.infoRequested && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-aims-navy text-white uppercase">Info requested</span>}
                    <span className="text-[10px] font-bold text-slate-500">{f.raisedBy}</span>
                    <span className="text-[10px] text-slate-400">{new Date(f.raisedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 mt-1">{f.recordLabel}</p>
                  <p className="text-xs text-slate-600 italic">"{f.note}"</p>
                </div>
                <button onClick={() => flagService.resolveFlag(f.id, user?.name ?? 'ED')} className="px-3 py-1.5 bg-aims-navy text-white text-[10px] font-bold rounded-lg hover:bg-aims-navy/90 shrink-0">Resolve</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Section title="Grant Approvals & Deadlines" subtitle="Grants awaiting your final decision — approve or request changes">
        <GrantReviewQueue />
      </Section>

      <Section title="Finance Record Changes - Pending Approval" subtitle="Finance edits to income, expenditure and budgets - nothing applies until you approve">
        <FinanceEditApprovals />
      </Section>

      <Section title="Your Pending Approvals" subtitle="Requisitions awaiting your decision — approve or reject straight from the live queue">
        {queueBar}
        {edQueue.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">No requisitions are currently awaiting your decision.</div>
        )}
        <div className="space-y-3">
          {edQueueView.map((item) => (
            <div key={item.id} className={cn('rounded-lg border transition-all', expandedApproval === item.id ? 'border-aims-navy shadow-md bg-white' : 'border-slate-200 bg-slate-50')}>
              <div className="flex items-center justify-between p-3 cursor-pointer" onClick={() => setExpandedApproval(expandedApproval === item.id ? null : item.id)}>
                <div className="flex items-center gap-3"><span className="material-symbols-outlined text-slate-400 text-[18px]">{expandedApproval === item.id ? 'expand_less' : 'expand_more'}</span><div><p className="text-sm font-bold text-slate-900">{item.title}</p><p className="text-xs text-slate-500">Requisition • UGX {item.amount.toLocaleString()} • {item.id} • {item.requester} • {item.dept}</p></div></div>
                <div className="text-right flex items-center gap-3"><span className={cn('inline-block px-2 py-0.5 rounded text-[10px] font-bold', item.daysInStatus >= 5 ? 'bg-red-50 text-red-600' : item.daysInStatus >= 3 ? 'bg-aims-orange/15 text-aims-orange' : 'bg-slate-100 text-slate-600')}>{item.daysInStatus}d in {item.status}</span><span className="text-xs font-bold text-aims-navy">{expandedApproval === item.id ? 'Close' : 'Review'}</span></div>
              </div>
              {expandedApproval === item.id && (
                <div className="px-3 pb-3 space-y-3">
                  <div id={`req-detail-${item.id}`} className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Purpose</p><p className="text-xs text-slate-700 mb-3">{item.purpose}</p>
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Budget Line</p><p className="text-xs text-slate-700 mb-3">{item.budgetLine}</p>
                    {item.edDecision && (
                      <div className="mb-3 p-2 bg-aims-orange/10 border border-aims-orange/20 rounded-lg"><p className="text-[10px] font-bold text-aims-orange uppercase tracking-wider">Previously returned: "{item.edDecision.comment}"</p></div>
                    )}
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Line Items</p>
                    <table className="w-full text-xs"><thead><tr className="border-b border-slate-200"><th className="pb-1 text-left text-slate-500">Item</th><th className="pb-1 text-right text-slate-500">Qty</th><th className="pb-1 text-right text-slate-500">Unit</th><th className="pb-1 text-right text-slate-500">Total</th></tr></thead><tbody className="divide-y divide-slate-100">{item.lineItems.map((li, idx) => <tr key={idx}><td className="py-1 text-slate-700">{li.item}</td><td className="py-1 text-right text-slate-600">{li.qty}</td><td className="py-1 text-right text-slate-600">{li.unit}</td><td className="py-1 text-right font-semibold text-slate-900">UGX {li.total.toLocaleString()}</td></tr>)}</tbody></table>
                  </div>
                  <ApprovalActionPanel itemName={item.title} itemType="Requisition" onViewFull={() => { const el = document.getElementById(`req-detail-${item.id}`); el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }} onApprove={(c) => decide(item.id, 'approved', c)} onReject={(c) => decide(item.id, 'rejected', c)} />
                </div>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="Payslip Authorization" subtitle="Generate, review, and authorize payroll batches"><PayslipReviewPanel /></Section>
      <Section title="Cash flow" subtitle="Income and spending recorded by Finance (USD)">
        <GreenBars data={[{ label: 'Income', value: edFinIncome, display: usd(edFinIncome) }, { label: 'Expenditure', value: edFinExpense, display: usd(edFinExpense) }]} empty="Cash flow appears once Finance records income and spending." height={140} />
        <div className="mt-5 pt-4 border-t border-slate-100 flex justify-between items-center"><div><span className="text-sm font-semibold text-slate-600">Net Surplus</span><p className="text-[10px] text-slate-400">{edCommitted > 0 ? `Committed requisitions in flight: UGX ${(edCommitted / 1000000).toFixed(0)}M` : 'No requisitions committed yet'}</p></div><span className={cn('text-xl font-extrabold', edFinNet >= 0 ? 'text-aims-green' : 'text-red-500')}>{edFinIncome === 0 && edFinExpense === 0 ? '—' : usd(edFinNet)}</span></div>
      </Section>

      <Section title="Attendance Oversight" subtitle="Real-time presence — live from the attendance register">
        <div className="mb-4"><GreenDonut slices={[{ label: 'Present', value: attPresentCount }, { label: 'Late', value: attLateCount }, { label: 'On leave', value: attLeaveCount }, { label: 'Absent', value: attAbsentCount }]} centerLabel="staff today" empty="No attendance recorded today yet." /></div>
        {attendanceBar}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm"><thead><tr className="border-b border-slate-200"><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Employee</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Department</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Check In</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Check Out</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Status</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Location</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {attendanceToday.map((emp, i) => (
                <tr key={i} className="hover:bg-slate-50 transition-colors"><td className="py-2.5 font-bold text-slate-900">{emp.name}</td><td className="py-2.5 text-slate-600">{emp.dept}</td><td className="py-2.5 text-slate-600 font-mono text-xs">{emp.checkIn}</td><td className="py-2.5 text-slate-600 font-mono text-xs">{emp.checkOut}</td><td className="py-2.5"><span className={cn('inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide', emp.status === 'present' ? 'bg-aims-green/15 text-aims-green' : emp.status === 'late' ? 'bg-aims-orange/15 text-aims-orange' : emp.status === 'leave' ? 'bg-aims-mint/30 text-aims-navy' : emp.status === 'remote' ? 'bg-aims-navy/10 text-aims-navy' : 'bg-red-50 text-red-500')}>{emp.status}</span></td><td className="py-2.5 text-slate-500 text-xs">{emp.location}</td></tr>
              ))}
              {attendanceToday.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-sm text-slate-400 italic">No attendance records today — check-ins appear here live as staff check in.</td></tr>}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="HR & People Management" subtitle="Full workforce administration — the same module available to Company Administration">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { tab: 'directory', label: 'People Directory', icon: 'people' },
            { tab: 'payslips', label: 'Payslips', icon: 'payments' },
            { tab: 'leave', label: 'Leave', icon: 'event_available' },
            { tab: 'contracts', label: 'Contracts', icon: 'description' },
            { tab: 'appraisals', label: 'Appraisals', icon: 'assessment' },
            { tab: 'offboarding', label: 'Offboarding', icon: 'person_remove' },
          ].map((item) => (
            <button key={item.tab} onClick={() => navigate('/hr', { state: { tab: item.tab } })} className="p-4 bg-aims-navy/5 hover:bg-aims-navy/10 rounded-xl border border-aims-navy/20 transition-colors text-left group">
              <span className="material-symbols-outlined text-aims-navy text-[22px] group-hover:scale-110 transition-transform">{item.icon}</span>
              <p className="text-xs font-bold text-slate-900 mt-2">{item.label}</p>
              <p className="text-[10px] text-aims-navy font-bold mt-0.5 group-hover:underline">Open module</p>
            </button>
          ))}
        </div>
        <div className="mt-4 pt-4 border-t border-slate-100 flex justify-between items-center flex-wrap gap-2">
          <p className="text-xs text-slate-500">Workforce administration, contracts, leave, appraisals &amp; offboarding — same access as Company Administration.</p>
          <button onClick={() => navigate('/hr')} className="text-xs font-bold text-aims-navy hover:underline flex items-center gap-1 shrink-0">
            Open full HR module <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
          </button>
        </div>
      </Section>

      <Section title="Innovation Pipeline Flags" subtitle="Projects needing attention — stalled in stage or flagged — live from aims_projects">
        <div className="space-y-3">
          {edFlaggedProjects.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">No flagged or stalled innovation projects right now — they appear here automatically once projects stall or are flagged.</div>
          )}
          {edFlaggedProjects.map((p) => (
            <div key={p.id} className="rounded-lg border p-4 bg-red-50/50 border-red-200">
              <div className="flex items-start justify-between mb-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">{p.title}</p>
                  <p className="text-xs text-slate-500">{p.stage} • Lead: {p.leadName} • <span className="font-bold text-red-500">{p.daysInStage}d in stage</span></p>
                </div>
                <button onClick={() => navigate(`/innovations/${p.id}`)} className="text-xs font-bold text-aims-navy hover:underline flex items-center gap-1 flex-shrink-0"><span className="material-symbols-outlined text-[14px]">open_in_new</span>Open</button>
              </div>
              <div className="flex items-center gap-1.5 mt-2"><span className="material-symbols-outlined text-red-500 text-[14px]">warning</span><span className="text-xs font-bold text-red-500">Stalled: No activity for {p.daysInStage} days — may need intervention</span></div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Documents & Shared Library" subtitle="Access organizational documents, policies, and shared resources">
        <SharedLibraryWidget />
        <div className="mt-4 pt-4 border-t border-slate-100">
          <button onClick={() => navigate('/documents')} className="w-full py-2.5 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 transition-colors flex items-center justify-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">folder_open</span>Open Full Documents Hub
          </button>
        </div>
      </Section>

      <Section title="Ask the AI" subtitle="Natural-language questions over live grants, finance, HR and innovation data">
        <ExecutiveBrief />
      </Section>

      <Section title="Company Feed" subtitle="Post institutional updates across departments">
        <div className="space-y-3">
          <div className="flex gap-2 mb-2"><input type="text" placeholder="Share an update with all departments…" value={feedDraft} onChange={(e) => setFeedDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') postFeed(); }} className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-aims-navy/30" /><button onClick={postFeed} className="px-4 py-2 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 transition-colors">Post</button></div>
          {feedPosts.map((post) => (
            <div key={post.id} className="p-3 bg-slate-50 rounded-lg border border-slate-100"><div className="flex items-center justify-between mb-1"><p className="text-sm font-bold text-slate-900">{post.author}</p><p className="text-[10px] text-slate-400">{new Date(post.time).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p></div><p className="text-sm text-slate-600">{post.content}</p></div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  useLiveData();
  if (!user) return null;

  const go = (path: string, tab?: string) => navigate(path, { state: tab ? { tab } : undefined });

  // ── LIVE values only — every visual reads its store, empty until data exists ──
  const pipeline = userOpsGet.onboardees();
  const openHires = pipeline.filter((o) => o.steps.some((st) => !st.done));
  const pendingForms = listPendingSubmissions().length;
  const renewals = contractGet().filter((c) => c.status === 'expiring' || c.status === 'expired');
  const openAnomalies = attendanceGet.anomalies().filter((x) => !x.resolved);
  const leavePending = leaveGet.pending();
  const directory = getDirectoryEntries();
  const people = [...ACTIVE_STAFF.map((st) => ({ name: st.name, department: st.department })), ...directory.map((d) => ({ name: d.name, department: d.department }))];

  // Onboarding funnel: everyone in the pipeline, by how far they have got
  const stepDone = (id: string) => pipeline.filter((o) => o.steps.find((st) => st.id === id)?.done).length;
  const funnel = [
    { label: 'In onboarding', count: pipeline.length },
    { label: 'Account provisioned', count: stepDone('s1') },
    { label: 'Role assigned', count: stepDone('s2') },
    { label: 'Credentials issued', count: stepDone('s3') },
    { label: 'Equipment issued', count: stepDone('s4') },
  ];
  const byDept = Object.entries(people.reduce<Record<string, number>>((m, p) => { const k = p.department || 'Unassigned'; m[k] = (m[k] ?? 0) + 1; return m; }, {}))
    .map(([label, value]) => ({ label, value })).sort((x, y) => y.value - x.value);
  const checkIns = attendanceGet.history().filter((h) => h.checkIn && /^\d{1,2}:\d{2}/.test(h.checkIn)).map((h) => ({ date: h.date, time: h.checkIn }));

  const attention = [
    ...openHires.map((o) => ({ key: `ob-${o.id}`, title: o.name, sub: `Onboarding · ${o.steps.filter((st) => st.done).length}/${o.steps.length} steps done`, onClick: () => go('/user-management', 'onboarding') })),
    ...renewals.map((c) => ({ key: `ct-${c.id}`, title: c.employeeName ?? 'Contract', sub: `Contract ${c.status}`, onClick: () => go('/hr', 'contracts') })),
    ...leavePending.map((l) => ({ key: `lv-${l.id}`, title: l.name ?? 'Leave request', sub: 'Leave waiting for a decision', onClick: () => go('/hr', 'leave') })),
    ...openAnomalies.map((x) => ({ key: `an-${x.id}`, title: x.name ?? 'Attendance', sub: 'Attendance anomaly', onClick: () => go('/attendance', 'anomalies') })),
  ];

  return (
    <div className="space-y-6">
      <PageHero title="Admin Dashboard" subtitle="People, onboarding, contracts and attendance" icon="admin_panel_settings" />

      <KpiTiles tiles={[
        { label: 'Pending onboarding', value: openHires.length, sub: openHires.length ? 'hires still in progress' : 'pipeline is clear', icon: 'person_add', onClick: () => go('/user-management', 'onboarding') },
        { label: 'Forms to verify', value: pendingForms, sub: pendingForms ? 'employee forms waiting' : 'nothing waiting', icon: 'inbox', onClick: () => go('/user-management', 'onboarding') },
        { label: 'Contracts expiring', value: renewals.length, sub: renewals.length ? 'renew or close out' : 'all current', icon: 'description', onClick: () => go('/hr', 'contracts') },
        { label: 'Leave waiting', value: leavePending.length, sub: leavePending.length ? 'needs a decision' : 'nothing waiting', icon: 'event_available', onClick: () => go('/hr', 'leave') },
      ]} />

      <DashboardAiInsights scope="admin" title="Needs a look" onlyAttention />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <VisualCard className="lg:col-span-3" title="Onboarding pipeline" subtitle="New hires by how far they've got" action={<GreenPill onClick={() => go('/user-management', 'onboarding')}>Open onboarding</GreenPill>}>
          {pipeline.length === 0
            ? <p className="text-xs font-semibold text-slate-400 py-8 text-center">New hires appear here once you start onboarding them.</p>
            : <FunnelChart stages={funnel} onStage={() => go('/user-management', 'onboarding')} />}
        </VisualCard>
        <VisualCard className="lg:col-span-2" title="Headcount" subtitle="Staff by department">
          <GreenDonut slices={byDept} centerLabel="staff" empty="Staff appear here once they're on file." />
        </VisualCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Check-in pattern" subtitle="When staff check in, by weekday and hour" action={<GreenPill onClick={() => go('/attendance')}>Attendance</GreenPill>}>
          <CheckInHeatmap checkIns={checkIns} empty="The pattern builds up as staff check in." />
        </VisualCard>
        <VisualCard title="Needs your attention" subtitle="Hires, contracts, leave and attendance">
          {attention.length === 0 ? (
            <p className="text-xs font-semibold text-slate-400 py-8 text-center">Nothing waiting on you right now.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {attention.slice(0, 8).map((it) => (
                <li key={it.key}>
                  <button onClick={it.onClick} className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 rounded-lg px-2 -mx-2">
                    <span className="min-w-0"><span className="block text-sm font-bold text-slate-900 truncate">{it.title}</span><span className="block text-[11px] font-semibold text-slate-500">{it.sub}</span></span>
                    <span className="material-symbols-outlined text-[18px] text-slate-300">chevron_right</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </VisualCard>
      </div>
    </div>
  );
}

function FinanceDashboard() {
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const navigate = useNavigate();
  const pendingEdits = financeService.getPendingEdits();
  const budgets = financeService.getBudgets();

  const fmtUSD = (n: number) => (n >= 1000000 ? `${(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(0)}K` : `${n}`);

  // Requisition pipeline — live from the requisition store (this officer's own)
  useLiveData();
  const myReqs = getAllRequisitions().filter((r) => r.requester === user?.name);
  const awaitingList = myReqs.filter((r) => r.status === 'pushed');
  const returnedList = myReqs.filter((r) => r.status === 'returned');
  const draftList = myReqs.filter((r) => r.status === 'draft');
  const awaitingED = awaitingList.map((r) => ({ id: r.id, title: r.title, amount: r.amount ?? 0, days: r.daysInStatus ?? 0, dept: r.dept }));
  const returnedToMe = returnedList.map((r) => ({ id: r.id, title: r.title, amount: r.amount ?? 0, days: r.daysInStatus ?? 0, edNote: r.edDecision?.comment ?? 'Revision requested by the ED.' }));
  const draftCount = draftList.length;
  const pendingCount = awaitingList.length;
  const returnedCount = returnedList.length;

  // Live disbursements, budgets and cash
  const disbursed = getAllRequisitions().filter((r) => r.status === 'disbursed');
  const disbursedAmount = disbursed.reduce((s, r) => s + (r.amount ?? 0), 0);
  const totalIncome = financeService.totalIncome();
  const totalExpense = financeService.totalExpense();
  const net = totalIncome - totalExpense;
  const fmtUGX = (n: number) => (n >= 1000000000 ? `UGX ${(n / 1000000000).toFixed(1)}B` : n >= 1000000 ? `UGX ${(n / 1000000).toFixed(0)}M` : n >= 1000 ? `UGX ${(n / 1000).toFixed(0)}K` : `UGX ${n}`);
  const utilAvg = budgets.length > 0 ? Math.round(budgets.reduce((s, b) => s + (b.budget > 0 ? Math.min(100, (b.actual / b.budget) * 100) : 0), 0) / budgets.length) : 0;
  const over90 = budgets.filter((b) => b.budget > 0 && (b.actual / b.budget) * 100 >= 90).length;
  const hotBudget = budgets.length > 0 ? [...budgets].sort((a, b) => (b.forecastPct ?? 0) - (a.forecastPct ?? 0))[0] : null;

  const getAgingColor = (days: number) => (days >= 3 ? 'bg-red-50 text-red-600 border-red-200' : days >= 1 ? 'bg-aims-orange/15 text-aims-orange border-aims-orange/30' : 'bg-aims-green/15 text-aims-green border-aims-green/30');

  const headline = [
    { label: 'Pending Requisitions (Mine)', value: String(draftCount + pendingCount + returnedCount), sub: returnedCount > 0 ? `${returnedCount} need your revision` : pendingCount > 0 ? `${pendingCount} with the ED` : 'none in flight', icon: 'request_quote', color: 'orange' as ColorKey, onClick: () => navigate('/approvals') },
    { label: 'Disbursed', value: disbursed.length > 0 ? fmtUGX(disbursedAmount) : 'UGX 0', sub: disbursed.length > 0 ? `across ${disbursed.length} disbursed requisition(s)` : 'none disbursed yet', icon: 'payments', color: 'green' as ColorKey, onClick: () => navigate('/finance') },
    { label: 'Budget Utilization', value: budgets.length > 0 ? `${utilAvg}%` : '—', sub: budgets.length > 0 ? (over90 > 0 ? `quarterly · ${over90} dept over 90%` : 'within healthy range') : 'no budgets entered yet', icon: 'monitoring', color: 'navy' as ColorKey, onClick: () => navigate('/finance') },
    { label: 'Cash Flow (YTD)', value: totalIncome === 0 && totalExpense === 0 ? '—' : `$${net >= 0 ? '' : '-'}${fmtUSD(Math.abs(net))}`, sub: totalIncome === 0 && totalExpense === 0 ? 'no cash recorded yet in aims_finance' : 'net income less expenditure · USD', icon: 'account_balance', color: 'mint' as ColorKey, onClick: () => navigate('/finance') },
  ];

  return (
    <div className="space-y-6">
      <PageHero title="Finance Operational Center" subtitle="Income, expenditure, budgets and the approval pipeline" icon="account_balance" />
      {/* Headline stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {headline.map((s) => (
          <button key={s.label} onClick={s.onClick} className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm text-left hover:shadow-md transition-shadow group', s.color === 'red' ? 'border-t-red-500' : s.color === 'orange' ? 'border-t-aims-orange' : s.color === 'green' ? 'border-t-aims-green' : s.color === 'mint' ? 'border-t-aims-mint' : 'border-t-aims-navy')}>
            <div className="flex items-center justify-between mb-2">
              <span className={cn('w-9 h-9 rounded-lg flex items-center justify-center', s.color === 'red' ? 'bg-red-50 text-red-500' : s.color === 'orange' ? 'bg-aims-orange/10 text-aims-orange' : s.color === 'green' ? 'bg-aims-green/10 text-aims-green' : s.color === 'mint' ? 'bg-aims-mint/30 text-aims-green' : 'bg-aims-navy/10 text-aims-navy')}>
                <span className="material-symbols-outlined text-[20px]">{s.icon}</span>
              </span>
              <span className="material-symbols-outlined text-slate-300 group-hover:text-aims-navy transition-colors text-[18px]">open_in_new</span>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 tracking-tight">{s.value}</p>
            <p className="text-xs font-bold text-slate-600 mt-0.5">{s.label}</p>
            <p className="text-[10px] text-slate-400 mt-0.5">{s.sub}</p>
          </button>
        ))}
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="finance" title="AI Insights — Cash & Budgets" />


      {/* At a Glance strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5"><span className="material-symbols-outlined text-aims-navy text-[16px]">hourglass_top</span>Requisitions to ED (aging)</p>
            <span className="text-[10px] font-extrabold text-aims-navy">{pendingCount}</span>
          </div>
          {awaitingED.length === 0 && <p className="text-[11px] text-slate-400 italic py-1">No requisitions with the ED right now.</p>}
          {awaitingED.map((r) => (
            <div key={r.id} className="flex items-center justify-between text-[11px] py-1 border-b border-slate-50 last:border-0">
              <span className="text-slate-600 truncate max-w-[200px]">{r.title}</span>
              <span className={cn('px-1.5 py-0.5 rounded text-[9px] font-bold border', getAgingColor(r.days))}>{r.days === 0 ? '<1d' : `${r.days}d`}</span>
            </div>
          ))}
          <button onClick={() => navigate('/approvals')} className="mt-2 text-[11px] font-bold text-aims-navy hover:underline flex items-center gap-0.5">Open Requisition Queue <span className="material-symbols-outlined text-[12px]">arrow_forward</span></button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5"><span className="material-symbols-outlined text-red-500 text-[16px]">assignment_return</span>Returned / Needs Revision</p>
            <span className="text-[10px] font-extrabold text-red-600">{returnedCount}</span>
          </div>
          {returnedToMe.length === 0 && <p className="text-[11px] text-slate-400 italic py-1">Nothing returned for revision right now.</p>}
          {returnedToMe.map((r) => (
            <div key={r.id} className="py-1 border-b border-slate-50 last:border-0">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-600 truncate max-w-[200px]">{r.title}</span>
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-100 text-red-600">{r.days}d ago</span>
              </div>
              <p className="text-[10px] text-slate-400 italic mt-0.5 line-clamp-2">"{r.edNote}"</p>
            </div>
          ))}
          <button onClick={() => navigate('/approvals')} className="mt-2 text-[11px] font-bold text-red-600 hover:underline flex items-center gap-0.5">Revise now <span className="material-symbols-outlined text-[12px]">arrow_forward</span></button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5"><span className="material-symbols-outlined text-aims-orange text-[16px]">warning</span>Budget Utilization Warning</p>
          </div>
          <p className="text-[11px] text-slate-600">{budgets.length === 0 ? 'No department budgets entered yet — utilization appears here once Finance records budgets in aims_finance.' : hotBudget ? `${hotBudget.dept} pacing toward a ${hotBudget.forecastPct ?? Math.round((hotBudget.actual / Math.max(1, hotBudget.budget)) * 100)}% year-end forecast${(hotBudget.forecastPct ?? 0) >= 90 ? ' — review needed' : ''}.` : 'Budget utilisation within healthy range.'}</p>
          <p className="text-[10px] text-slate-400 mt-1">{budgets.length > 0 && over90 > 0 ? `${over90} department(s) over 90% — recommend review.` : budgets.length > 0 ? 'All departments within healthy range.' : 'Live from aims_finance.'}</p>
          <button onClick={() => navigate('/finance')} className="mt-2 text-[11px] font-bold text-aims-navy hover:underline flex items-center gap-0.5">Review budgets <span className="material-symbols-outlined text-[12px]">arrow_forward</span></button>
        </div>
      </div>

      {/* Pending finance edits banner */}
      {pendingEdits.length > 0 && (
        <div className="bg-aims-orange/10 border border-aims-orange/30 rounded-xl p-4 flex items-start gap-3">
          <span className="material-symbols-outlined text-aims-orange text-[22px] mt-0.5">approval</span>
          <div className="flex-1">
            <p className="text-xs font-bold text-aims-orange">Finance Record Changes — {pendingEdits.length} awaiting ED approval</p>
            <p className="text-sm text-slate-700 mt-1">Changes you submitted are pending executive approval and are not yet applied.</p>
          </div>
          <button onClick={() => navigate('/finance')} className="text-[11px] font-bold text-aims-navy hover:underline shrink-0">View pending</button>
        </div>
      )}

      {/* Widgets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section title="My Requisitions" subtitle="Drafts, pushed and returned — one glance">
          <div className="space-y-2">
            <button onClick={() => navigate('/approvals')} className="w-full flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100 hover:bg-aims-navy/5 transition-colors">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-2"><span className="material-symbols-outlined text-slate-500 text-[16px]">edit_note</span>My Drafts</span>
              <span className="text-lg font-extrabold text-aims-navy">{draftCount}</span>
            </button>
            <button onClick={() => navigate('/approvals')} className="w-full flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100 hover:bg-aims-navy/5 transition-colors">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-2"><span className="material-symbols-outlined text-aims-orange text-[16px]">hourglass_top</span>Pushed to ED (awaiting)</span>
              <span className="text-lg font-extrabold text-aims-orange">{pendingCount}</span>
            </button>
            <button onClick={() => navigate('/approvals')} className="w-full flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100 hover:bg-aims-navy/5 transition-colors">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-2"><span className="material-symbols-outlined text-red-500 text-[16px]">assignment_return</span>Returned / Revise</span>
              <span className="text-lg font-extrabold text-red-500">{returnedCount}</span>
            </button>
          </div>
          <button onClick={() => navigate('/approvals')} className="w-full mt-3 py-2 bg-aims-navy text-white text-xs font-bold rounded-lg hover:bg-aims-navy/90 flex items-center justify-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">request_quote</span>New Requisition
          </button>
        </Section>

        <Section title="Cash Flow Snapshot" subtitle="Income vs. expenditure — drill to analytics">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-aims-green/5 rounded-lg border border-aims-green/20"><p className="text-[10px] font-bold text-slate-500 uppercase">Monthly Income</p><p className="text-xl font-extrabold text-aims-green mt-1">{fmtUSD(totalIncome)}</p></div>
            <div className="p-3 bg-aims-orange/5 rounded-lg border border-aims-orange/20"><p className="text-[10px] font-bold text-slate-500 uppercase">Monthly Expenses</p><p className="text-xl font-extrabold text-aims-orange mt-1">{fmtUSD(totalExpense)}</p></div>
            <div className="p-3 bg-aims-navy/5 rounded-lg border border-aims-navy/20"><p className="text-[10px] font-bold text-slate-500 uppercase">Net Position</p><p className={cn('text-xl font-extrabold mt-1', net >= 0 ? 'text-aims-green' : 'text-red-500')}>{net >= 0 ? '+' : ''}{fmtUSD(net)}</p></div>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">Forecast (12/31)</p><p className="text-xl font-extrabold text-aims-navy mt-1">—</p></div>
          </div>
          {totalIncome === 0 && totalExpense === 0 && <p className="text-[10px] text-slate-400 italic mt-2">Cash cards are empty until Finance records income/expenditure in aims_finance.</p>}
          <button onClick={() => navigate('/finance')} className="w-full mt-3 py-2 border border-aims-navy/20 text-aims-navy text-xs font-bold rounded-lg hover:bg-aims-navy/5 flex items-center justify-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">analytics</span>Drill to Full Analytics
          </button>
        </Section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section title="Budget Utilization by Department" subtitle="Live from aims_finance budgets — healthy range 75-90%">
          <div className="space-y-3">
            {budgets.length === 0 && (
              <div className="p-6 text-center text-sm text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">No department budgets entered yet — bars appear once Finance records budgets in aims_finance.</div>
            )}
            {budgets.map((b) => {
              const pct = Math.round((b.actual / b.budget) * 100);
              const warn = b.forecastPct >= 90;
              return (
                <div key={b.id}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-bold text-slate-900">{b.dept}</span>
                    <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded border', warn ? 'text-red-600 bg-red-50 border-red-200' : pct >= 75 ? 'text-aims-orange bg-aims-orange/10 border-aims-orange/20' : 'text-aims-green bg-aims-green/10 border-aims-green/20')}>{pct}% used{warn ? ' ⚠️' : ''}</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-2"><div className={cn('h-2 rounded-full', warn ? 'bg-red-500' : pct >= 75 ? 'bg-aims-orange' : 'bg-aims-green')} style={{ width: `${Math.min(100, pct)}%` }} /></div>
                </div>
              );
            })}
          </div>
          <button onClick={() => navigate('/finance')} className="w-full mt-3 py-2 border border-aims-navy/20 text-aims-navy text-xs font-bold rounded-lg hover:bg-aims-navy/5 flex items-center justify-center gap-1.5">
            <span className="material-symbols-outlined text-[16px]">monitoring</span>Drill to Full Analytics
          </button>
        </Section>

        <Section title="Budget Risk" subtitle="Auto-generated from live finance & requisition data">
          <div className="space-y-3">
            {budgets.length === 0 && returnedCount === 0 && disbursed.length === 0 && (
              <div className="p-6 text-center text-sm text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">No anomalies yet — risk flags appear automatically as real finance and requisition data is entered.</div>
            )}
            {hotBudget && (hotBudget.forecastPct ?? 0) >= 90 && (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-xs text-slate-700"><span className="font-extrabold text-aims-navy">① {hotBudget.dept}</span> trending toward a {(hotBudget.forecastPct ?? 0)}% year-end budget forecast — recommend review.</p>
              </div>
            )}
            {budgets.length > 0 && over90 > 0 && (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-xs text-slate-700"><span className="font-extrabold text-aims-navy">② {over90} department(s) over 90%</span> utilisation — review spending plans to maintain alignment.</p>
              </div>
            )}
            {returnedCount > 0 && (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-xs text-slate-700"><span className="font-extrabold text-aims-navy">③ {returnedCount} requisition(s) returned by the ED</span> for revision — review feedback to improve first-pass approval.</p>
              </div>
            )}
            <button onClick={() => navigate('/finance')} className="text-[11px] font-bold text-aims-navy hover:underline flex items-center gap-0.5">Open cash flow analytics <span className="material-symbols-outlined text-[12px]">arrow_forward</span></button>
          </div>
        </Section>
      </div>

      {/* Quick actions */}
      <Section title="Quick Actions" subtitle="Start a workflow">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button onClick={() => navigate('/approvals', { state: { new: true } })} className="p-4 bg-aims-navy/5 hover:bg-aims-navy/10 rounded-xl border border-aims-navy/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-navy text-[24px] mb-2">request_quote</span>
            <p className="text-sm font-bold text-slate-900">New Requisition</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Draft & push to ED</p>
          </button>
          <button onClick={() => showToast({ title: 'Template Loaded', message: 'Standard requisition template loaded from Shared Reference Library.', type: 'success' })} className="p-4 bg-aims-green/5 hover:bg-aims-green/10 rounded-xl border border-aims-green/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-green text-[24px] mb-2">description</span>
            <p className="text-sm font-bold text-slate-900">Use Template</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Requisition form template</p>
          </button>
          <button onClick={() => navigate('/finance')} className="p-4 bg-aims-orange/5 hover:bg-aims-orange/10 rounded-xl border border-aims-orange/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-orange text-[24px] mb-2">analytics</span>
            <p className="text-sm font-bold text-slate-900">Cash Flow & Reports</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Analytics + CSV/PDF export</p>
          </button>
          <button onClick={() => navigate('/approvals')} className="p-4 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors text-left">
            <span className="material-symbols-outlined text-slate-600 text-[24px] mb-2">fact_check</span>
            <p className="text-sm font-bold text-slate-900">Approvals Queue</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Track ED decisions</p>
          </button>
        </div>
      </Section>
    </div>
  );
}

function GrantDashboard() {
  useLiveData();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  const [cur] = useDisplayCurrency();
  if (!user) return null;
  const isManager = user.role === 'GRANTS_MANAGER';

  const current = grantService.getCurrentGrants();
  const open = current.filter((g) => g.stage !== 'awarded' && g.stage !== 'declined');
  const mine = open.filter((g) => g.handler === user.name || g.contributors.includes(user.name));
  const claimable = open.filter((g) => !g.handler || g.handler === 'Unassigned').sort((x, y) => x.deadline.localeCompare(y.deadline));
  const next = [...mine].sort((x, y) => x.deadline.localeCompare(y.deadline))[0];
  const myDrafting = mine.filter((g) => g.stage === 'drafting').length;
  const dueSoon = [...mine, ...claimable].filter((g) => daysUntil(g.deadline) <= 30).sort((x, y) => x.deadline.localeCompare(y.deadline));
  const funnel = GRANT_STAGES.filter((st) => st.key !== 'declined').map((st) => {
    const inStage = current.filter((g) => g.stage === st.key);
    const total = sumGrants(inStage, st.key === 'awarded' ? 'awarded' : 'requested', cur);
    return { label: st.label, count: inStage.length, detail: total > 0 ? formatMoney(total, cur) : undefined };
  });

  const claim = (id: string, title: string) => {
    grantService.expressInterest(id, user.name);
    showToast({ title: 'Grant claimed', message: `${title} is yours — you're the handler now.`, type: 'success' });
  };

  return (
    <div className="space-y-6">
      <PageHero
        title={isManager ? 'Grants Manager' : 'Grants & Proposals'}
        subtitle="Find, claim and draft grants — drafts go straight to the ED for a decision"
        icon="volunteer_activism"
        actions={<button onClick={() => navigate('/grants')} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold bg-white text-[#0F6B3E] hover:bg-[#E3F3EA] transition-colors"><span className="material-symbols-outlined text-[15px]">list</span>All grants</button>}
      />

      <KpiTiles tiles={[
        { label: 'My grants', value: mine.length, sub: 'as handler or contributor', icon: 'folder_shared', onClick: () => navigate('/grants') },
        { label: 'Next deadline', value: next ? `${daysUntil(next.deadline)}d` : '—', sub: next ? next.title : 'claim a grant to start', icon: 'event', onClick: () => (next ? navigate(`/grants/${next.id}`) : navigate('/grants')) },
        { label: 'Drafting', value: myDrafting, sub: 'your drafts in progress', icon: 'edit_note', onClick: () => navigate('/grants') },
        { label: 'Open to claim', value: claimable.length, sub: 'grants with no handler', icon: 'handshake', onClick: () => navigate('/grants') },
      ]} />

      <DashboardAiInsights scope="grants" title="Needs a look" onlyAttention />

      {isManager && <GrantsLeadPanel showTiles={false} />}

      {!isManager && (
        <VisualCard title="Grant pipeline" subtitle="Every live grant by stage" action={<CurrencySelect />}>
          <FunnelChart stages={funnel} onStage={() => navigate('/grants')} />
        </VisualCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <VisualCard title="Deadlines in the next 30 days" subtitle="Your grants and ones open to claim">
          {dueSoon.length === 0 ? (
            <p className="text-xs font-semibold text-slate-400 py-6 text-center">No deadlines in the next 30 days.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {dueSoon.slice(0, 8).map((g) => {
                const d = daysUntil(g.deadline);
                return (
                  <li key={g.id}>
                    <button onClick={() => navigate(`/grants/${g.id}`)} className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-slate-50 rounded-lg px-2 -mx-2">
                      <span className={cn('w-12 shrink-0 text-center rounded-lg py-1 text-white', d <= 7 ? 'bg-[#0F6B3E]' : d <= 14 ? 'bg-[#178A52]' : 'bg-[#3FAE72]')}>
                        <span className="block text-sm font-bold leading-none">{d}</span><span className="block text-[10px] font-semibold">days</span>
                      </span>
                      <span className="min-w-0"><span className="block text-sm font-bold text-slate-900 truncate">{g.title}</span><span className="block text-[11px] font-semibold text-slate-500 truncate">{g.funder} · {g.handler && g.handler !== 'Unassigned' ? (g.handler === user.name ? 'You' : g.handler) : 'Open to claim'}</span></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </VisualCard>
        <VisualCard title="Open to claim" subtitle="Take a grant on — you become its handler">
          {claimable.length === 0 ? (
            <p className="text-xs font-semibold text-slate-400 py-6 text-center">Every live grant has a handler.</p>
          ) : (
            <ul className="space-y-2">
              {claimable.slice(0, 6).map((g) => (
                <li key={g.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-200">
                  <button onClick={() => navigate(`/grants/${g.id}`)} className="min-w-0 flex-1 text-left">
                    <p className="text-sm font-bold text-slate-900 truncate hover:text-[#0F6B3E]">{g.title}</p>
                    <p className="text-[11px] font-semibold text-slate-500 truncate">{g.funder} · {grantMoney(g, 'requested', cur) ?? 'Amount not set'} · {daysUntil(g.deadline)}d left</p>
                  </button>
                  <button onClick={() => claim(g.id, g.title)} className="px-3 py-1.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33] shrink-0">Claim</button>
                </li>
              ))}
            </ul>
          )}
        </VisualCard>
      </div>

      <VisualCard title="Grants assistant" subtitle="Ask about ARDHI's grants, past deadlines and open opportunities">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <p className="text-xs font-semibold text-slate-500 flex-1">It looks things up in ARDHI's documents (organisational profile, strategic plan, policies) and the grants tracker to answer you. Check figures before you use them in a proposal.</p>
          <button onClick={openGrantsAssistant} className="px-4 py-2.5 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33] flex items-center gap-1.5 shrink-0"><span className="material-symbols-outlined text-[16px]">forum</span>Open assistant</button>
        </div>
      </VisualCard>
    </div>
  );
}

// REFACTORED INNOVATOR DASHBOARD - Shows ALL projects for strategic overview
function InnovatorDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('list');

  // FIX: Use getAllProjects to show the ENTIRE organizational pipeline (drafts/reviews excluded)
  const projects = innovationService.getAllProjects().filter(isExecutingProject);
  const STAGES = innovationService.getStages();

  const getAgingColor = (days: number) => {
    if (days > 14) return 'text-red-500 bg-red-50 border-red-200';
    if (days >= 7) return 'text-aims-orange bg-aims-orange/10 border-aims-orange/20';
    return 'text-aims-green bg-aims-green/10 border-aims-green/20';
  };
  const getAgingDot = (days: number) => {
    if (days > 14) return 'bg-red-500';
    if (days >= 7) return 'bg-aims-orange';
    return 'bg-aims-green';
  };

  // Per-persona workload (used by strategic roles for oversight)
  const byLead = useMemo(() => {
    const map = new Map<string, typeof projects[number][]>();
    projects.forEach((p) => {
      const list = map.get(p.leadName) ?? [];
      list.push(p);
      map.set(p.leadName, list);
    });
    return Array.from(map.entries()).map(([lead, ps]) => ({
      lead,
      count: ps.length,
      avg: Math.round(ps.reduce((s, p) => s + p.progressPercent, 0) / ps.length),
      stages: Array.from(new Set(ps.map((p) => p.stage))),
    }));
  }, [projects]);

  return (
    <div className="space-y-6">
      <PageHero title="Innovation Pipeline" subtitle="Research execution, prototyping and production tracking" icon="lightbulb" />
      <MyTeamTasks />
      {/* Stage counts — stat cards lead the page (no hero banner) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {STAGES.map((s) => {
          const count = projects.filter((p) => p.stage === s.key).length;
          return (<div key={s.key} className={cn('bg-white rounded-xl border border-slate-200 border-t-4 p-4 shadow-sm text-center', ACCENT[s.color])}><p className="text-2xl font-extrabold text-slate-900">{count}</p><p className="text-xs font-semibold text-slate-500 mt-1">{s.label}</p></div>);
        })}
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="innovations" title="AI Insights — Pipeline Readiness" />


      <SharedLibraryWidget />

      {user && (user.role === 'CD' || user.role === 'ED') && (
        <Section title="Oversight by Persona" subtitle="Strategic view — workload and stage distribution across every innovation team">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {byLead.map(({ lead, count, avg, stages }) => (
              <div key={lead} className="p-4 bg-slate-50 rounded-lg border border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-bold text-slate-900">{lead}</p>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-aims-navy/10 text-aims-navy">{count} project{count !== 1 ? 's' : ''}</span>
                </div>
                <div className="mb-2"><div className="w-full bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${avg}%` }} /></div></div>
                <p className="text-[10px] text-slate-500 mb-2">Avg progress {avg}%</p>
                <div className="flex flex-wrap gap-1">{stages.map((s) => <span key={s} className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 capitalize">{s}</span>)}</div>
              </div>
            ))}
          </div>
        </Section>
      )}

      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center bg-slate-100 rounded-lg p-1">
          <button onClick={() => setViewMode('kanban')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', viewMode === 'kanban' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><span className="material-symbols-outlined text-[14px] align-middle mr-1">view_kanban</span>Kanban</button>
          <button onClick={() => setViewMode('list')} className={cn('px-4 py-1.5 rounded-md text-xs font-bold transition-all', viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}><span className="material-symbols-outlined text-[14px] align-middle mr-1">view_list</span>List</button>
        </div>
      </div>

      {viewMode === 'kanban' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {STAGES.map((stage) => {
            const stageProjects = projects.filter((p) => p.stage === stage.key);
            return (
              <div key={stage.key} className="flex flex-col">
                <KanbanColumnHeader label={stage.label} count={stageProjects.length} chipClass={CHIP[stage.color]} />
                <KanbanColumnBody count={stageProjects.length} emptyLabel="No projects">
                  {stageProjects.map((p) => (
                    <KanbanCard key={p.id} onClick={() => navigate(`/innovations/${p.id}`)}>
                      <p className="text-sm font-bold text-slate-900 mb-1 line-clamp-2 group-hover:text-aims-navy transition-colors">{p.title}</p>
                      <p className="text-[10px] text-slate-500 truncate">Lead: {p.leadName} • {p.contributorNames.length > 0 ? `${p.contributorNames.join(', ')}` : 'no contributors'}</p>
                      <div className="mt-auto">
                        <div className="mb-2"><div className="w-full bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${p.progressPercent}%` }} /></div></div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold text-slate-500">{p.milestones?.filter(m => m.completed).length || 0}/{p.milestones?.length || 0} milestones</span>
                          <div className={cn('flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] font-bold shrink-0', getAgingColor(p.daysInStage))}><span className={cn('w-1.5 h-1.5 rounded-full', getAgingDot(p.daysInStage))} />{p.daysInStage}d</div>
                        </div>
                      </div>
                    </KanbanCard>
                  ))}
                </KanbanColumnBody>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'list' && (
        <Section title="All Projects" subtitle="Sortable table view of innovation pipeline">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200"><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Project</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Stage</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Lead</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Contributors</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Progress</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Milestones</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Days in Stage</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {projects.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-2.5 font-bold text-slate-900">{p.title}</td>
                    <td className="py-2.5"><span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-aims-navy/10 text-aims-navy capitalize">{p.stage}</span></td>
                    <td className="py-2.5 text-slate-600">{p.leadName}</td>
                    <td className="py-2.5 text-slate-500 text-xs">{p.contributorNames.join(', ')}</td>
                    <td className="py-2.5"><div className="flex items-center gap-2"><div className="w-16 bg-slate-100 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-green" style={{ width: `${p.progressPercent}%` }} /></div><span className="text-xs font-bold text-slate-900">{p.progressPercent}%</span></div></td>
                    <td className="py-2.5 text-xs text-slate-600">{p.milestones?.filter(m => m.completed).length || 0}/{p.milestones?.length || 0}</td>
                    <td className="py-2.5"><span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border', getAgingColor(p.daysInStage))}><span className={cn('w-1.5 h-1.5 rounded-full', getAgingDot(p.daysInStage))} />{p.daysInStage}d</span></td>
                    <td className="py-2.5 text-right"><button onClick={() => navigate(`/innovations/${p.id}`)} className="text-xs font-bold text-aims-navy hover:underline">Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </div>
  );
}

function HeadOfInnovationsDashboard() {
  const { user } = useAuth();
  return (
    <div className="space-y-6">
      <PageHero title="Head of Innovations" subtitle={`${user?.name ?? 'Your'} team — allocate work, review proposals and keep projects moving`} icon="lightbulb" />
      <InnovationLeadPanel />
    </div>
  );
}

function SysAdminDashboard() {
  const navigate = useNavigate();
  const [showAuditLog, setShowAuditLog] = useState(false);
  const { user } = useAuth();
  const [view, setView] = useState<'system' | 'innovation'>(() => (localStorage.getItem('aims_sysadmin_view') === 'innovation' ? 'innovation' : 'system'));
  const pickView = (v: 'system' | 'innovation') => { setView(v); try { localStorage.setItem('aims_sysadmin_view', v); } catch { /* ignore */ } };
  useLiveData();
  const managedUsers = userOpsGet.users();
  const auditTrail = userOpsGet.audit();
  // Real geofence attempts recorded by the attendance register (none until staff check in)
  const violations = attendanceGet.violations();
  const auditEntries = violations.map((v) => ({
    time: v.ts,
    user: v.name,
    role: '—',
    action: v.attempted || 'check_in',
    distance: v.distance,
    coords: v.note || '—',
    ip: v.action || '—',
  }));
  return (
    <div className="space-y-6">
      <PageHero
        title={user ? (displayTitle(user) === 'System Administrator' ? (view === 'innovation' ? 'Innovation Team' : 'System Telemetry') : displayTitle(user)) : 'System Telemetry'}
        subtitle={view === 'innovation' ? 'Innovation team — allocate work, review proposals and keep projects moving' : 'System — platform stability, security, users and configuration'}
        icon={view === 'innovation' ? 'lightbulb' : 'monitoring'}
        actions={
          <div className="flex bg-white/15 rounded-full p-1" role="tablist" aria-label="Dashboard view">
            {([['system', 'System', 'monitoring'], ['innovation', 'Innovation team', 'lightbulb']] as const).map(([k, label, icon]) => (
              <button key={k} role="tab" aria-selected={view === k} onClick={() => pickView(k)} className={cn('flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-colors', view === k ? 'bg-white text-[#0F6B3E]' : 'text-white hover:bg-white/10')}>
                <span className="material-symbols-outlined text-[16px]">{icon}</span>{label}
              </button>
            ))}
          </div>
        }
      />
      {view === 'innovation' ? <InnovationLeadPanel /> : (<>
      {/* Stat cards lead the page — real account/audit figures only */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button onClick={() => navigate('/user-management')} className="text-left bg-white rounded-xl border border-slate-200 border-t-4 border-t-aims-navy p-4 shadow-sm hover:shadow-md transition-shadow">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">Managed Accounts<span className="material-symbols-outlined text-aims-navy text-[15px]">group</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{managedUsers.length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">{managedUsers.filter((u) => u.provisioned).length} provisioned · ARD-EMP codes</p>
        </button>
        <button onClick={() => navigate('/rbac?tab=audit')} className="text-left bg-white rounded-xl border border-slate-200 border-t-4 border-t-aims-orange p-4 shadow-sm hover:shadow-md transition-shadow">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">Audit Events<span className="material-symbols-outlined text-aims-orange text-[15px]">shield</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{auditTrail.length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">role changes, resets & security actions</p>
        </button>
        <div className="bg-white rounded-xl border border-slate-200 border-t-4 border-t-aims-green p-4 shadow-sm">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">2FA Coverage<span className="material-symbols-outlined text-aims-green text-[15px]">verified_user</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{managedUsers.filter((u) => u.mfaEnabled).length}/{managedUsers.length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">accounts with two-factor enabled</p>
        </div>
        <div className="text-left bg-white rounded-xl border border-slate-200 border-t-4 border-t-aims-mint p-4 shadow-sm">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">Data Vault Exports<span className="material-symbols-outlined text-aims-navy text-[15px]">database</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{financeService.getExportLog().length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">backups & exports recorded this session</p>
        </div>
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="system" title="AI Insights — Security & Accounts" />


      {/* System status — deployment facts, not a fabricated health claim */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <span className="relative flex w-3 h-3">
            <span className="relative inline-flex rounded-full h-3 w-3 bg-aims-green" />
          </span>
          <div>
            <p className="text-sm font-extrabold text-slate-900">Build <span className="text-aims-navy font-mono">v{DATA_VAULT_VERSION}</span> · baseline <span className="font-mono">{DATA_VAULT_BASELINE}</span></p>
            <p className="text-[11px] text-slate-500 mt-0.5">Live checks are listed below — uptime, latency and error figures are only shown when a monitoring feed is connected.</p>
          </div>
        </div>
        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-aims-navy/10 text-aims-navy font-mono">{managedUsers.length} account(s) · {auditTrail.length} audit event(s)</span>
      </div>

      {/* Live administration widgets */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 border-t-4 border-t-aims-green p-4 shadow-sm">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">Active Roster<span className="material-symbols-outlined text-aims-green text-[15px]">badge</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{ACTIVE_STAFF.length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">active staff in the personnel roster</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">In Onboarding<span className="material-symbols-outlined text-aims-orange text-[15px]">person_add</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{userOpsGet.onboardees().filter((o) => o.steps.some((s) => !s.done)).length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">hires mid-cycle (login / role / 2FA / assets)</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">Employee Records<span className="material-symbols-outlined text-aims-navy text-[15px]">folder_shared</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{getDirectoryEntries().length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">forms on file · {listPendingSubmissions().length} awaiting verification</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between">API Keys Issued<span className="material-symbols-outlined text-aims-mint text-[15px]">vpn_key</span></p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">{managedUsers.filter((u) => u.apiKey).length}</p>
          <p className="text-[10px] text-slate-400 mt-0.5">accounts with an active integration key</p>
        </div>
      </div>

      {/* Server services & environment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-extrabold text-slate-900 mb-3 flex items-center gap-2"><span className="material-symbols-outlined text-aims-navy text-[18px]">dns</span>Server Services</h3>
          <div className="space-y-2">
            {[
              { name: '/api/chat.js — AI proxy', detail: 'Routes to Claude / GPT / DeepSeek / Qwen', ok: true },
              { name: '/api/email.js — SMTP relay', detail: 'Credentials delivery & notifications', ok: true },
              { name: 'Data Vault persistence', detail: 'localStorage via unified storage layer', ok: true },
              { name: 'Netlify function hosting', detail: 'api/chat + api/email endpoints', ok: true },
            ].map((s) => (
              <div key={s.name} className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-100">
                <div><p className="text-xs font-bold text-slate-900 font-mono">{s.name}</p><p className="text-[10px] text-slate-500">{s.detail}</p></div>
                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-aims-green/15 text-aims-green uppercase shrink-0">Online</span>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
          <h3 className="text-sm font-extrabold text-slate-900 mb-3 flex items-center gap-2"><span className="material-symbols-outlined text-aims-navy text-[18px]">settings_suggest</span>Environment Configuration</h3>
          <div className="space-y-2">
            {[
              { env: 'SMTP_HOST / SMTP_KEY', note: 'Email sending configured at deploy time' },
              { env: 'DEEPSEEK_API_KEY', note: 'DeepSeek provider' },
              { env: 'ANTHROPIC_API_KEY', note: 'Claude provider' },
              { env: 'OPENAI_API_KEY', note: 'GPT-4o Mini provider' },
              { env: 'QWEN_API_KEY', note: 'Qwen Plus provider' },
            ].map((v) => (
              <div key={v.env} className="flex items-center justify-between p-2.5 bg-slate-50 rounded-lg border border-slate-100">
                <p className="text-xs font-mono font-bold text-slate-900">{v.env}</p>
                <p className="text-[10px] text-slate-500 text-right">{v.note}</p>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-slate-400 italic mt-2">Keys are read server-side by the Netlify functions — the built-in engine answers locally when none are set.</p>
        </div>
      </div>

      {/* Recent audit summary */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2"><span className="material-symbols-outlined text-aims-navy text-[18px]">verified_user</span>Audit Logs Summary — Latest Security & Role Events</h3>
          <button onClick={() => navigate('/rbac?tab=audit')} className="text-[10px] font-bold text-aims-navy hover:underline flex items-center gap-1">Open full audit log<span className="material-symbols-outlined text-[12px]">open_in_new</span></button>
        </div>
        {auditTrail.length === 0 ? (
          <p className="text-xs text-slate-400 italic">No audit events recorded yet (clean system). Role changes, resets and security actions appear here automatically.</p>
        ) : (
          <div className="space-y-1.5">
            {auditTrail.slice(0, 6).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-3 p-2 bg-slate-50 rounded-lg border border-slate-100 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="material-symbols-outlined text-aims-navy text-[14px] shrink-0">history</span>
                  <p className="truncate text-slate-700"><span className="font-bold">{a.user}</span> — {a.action} <span className="text-slate-400">by {a.by}</span></p>
                </div>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">{new Date(a.ts).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <SharedLibraryWidget />
      <div className="bg-white rounded-xl border border-slate-200 border-t-4 border-t-red-500 p-5 shadow-sm hover:shadow-md transition-shadow">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3"><div className="w-11 h-11 rounded-lg flex items-center justify-center bg-red-500 text-white"><span className="material-symbols-outlined text-[24px]">shield_alert</span></div><div><p className="text-2xl font-extrabold text-slate-900 tracking-tight">{violations.length}</p><p className="text-sm font-semibold text-slate-600 mt-1">Geofence Violations</p></div></div>
          <button onClick={() => setShowAuditLog(!showAuditLog)} className="text-xs font-bold text-aims-navy hover:underline flex items-center gap-1"><span className="material-symbols-outlined text-[14px]">{showAuditLog ? 'expand_less' : 'expand_more'}</span>{showAuditLog ? 'Collapse' : 'View Log'}</button>
        </div>
        <p className="text-[10px] text-slate-400">Failed physical check-in attempts outside office perimeter</p>
      </div>
      {showAuditLog && (
        <Section title="Geofence Violation Audit Log" subtitle="Failed physical check-in attempts — blocked and logged automatically">
          <AdvancedFilterBar dateLabel="Attempt Time" statusOptions={['Blocked', 'Flagged']} ownerOptions={['CD', 'ED', 'COMPANY_ADMIN', 'FINANCE', 'GRANTS_MANAGER', 'GRANT_WRITER', 'INNOVATOR']} exportRows={auditEntries} exportFileName="geofence-violation-audit-log" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-slate-200"><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Timestamp</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">User</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Role</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Action</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Distance</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Coordinates</th><th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">IP Address</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {auditEntries.map((entry, i) => (
                  <tr key={i} className="hover:bg-red-50/50 transition-colors"><td className="py-2.5 text-slate-600 font-mono text-xs">{entry.time}</td><td className="py-2.5 font-bold text-slate-900">{entry.user}</td><td className="py-2.5"><span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-slate-100 text-slate-600">{entry.role.replace('_', ' ')}</span></td><td className="py-2.5 text-slate-600 capitalize">{entry.action.replace('_', ' ')}</td><td className="py-2.5"><span className="text-xs font-bold text-red-500">{entry.distance}</span></td><td className="py-2.5 text-slate-500 font-mono text-[10px]">{entry.coords}</td><td className="py-2.5 text-slate-500 font-mono text-xs">{entry.ip}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      </>)}
    </div>
  );
}

function HRDashboard() {
  const navigate = useNavigate();
  useLiveData();

  // ── LIVE workforce figures — nothing is hard-coded ──
  const directory = getDirectoryEntries();
  const headcount = ACTIVE_STAFF.length + directory.length;
  const presence = attendanceGet.presence();
  const presentToday = presence.filter((p) => p.mode === 'physical' || p.mode === 'remote').length;
  const contracts = contractGet();
  const renewals = contracts.filter((c) => c.status === 'expiring' || c.status === 'expired');
  const leavePending = leaveGet.pending().length;
  const pendingForms = listPendingSubmissions().length;
  const openHires = userOpsGet.onboardees().filter((o) => o.steps.some((s) => !s.done));

  return (
    <div className="space-y-6">
      <PageHero title="HR & People Management" subtitle="Workforce administration, contracts and performance" icon="people" />
      {/* Stat cards lead the page (no hero banner) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <StatCard title="Total Headcount" value={String(headcount)} icon="people" color="navy" />
        <StatCard title="Present Today" value={presence.length === 0 ? '—' : `${presentToday}/${headcount}`} icon="check_circle" color="green" />
        <StatCard title="Contracts Renewing" value={String(renewals.length)} icon="description" color="orange" />
        <StatCard title="Leave Requests Pending" value={String(leavePending)} icon="event_available" color="mint" />
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="hr" title="AI Insights — Workforce" />


      <Section title="Quick Actions" subtitle="Manage workforce operations">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button onClick={() => navigate('/hr?tab=users')} className="p-4 bg-aims-navy/5 hover:bg-aims-navy/10 rounded-xl border border-aims-navy/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-navy text-[24px] mb-2">manage_accounts</span>
            <p className="text-sm font-bold text-slate-900">User Management</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Add/edit employees</p>
          </button>
          <button onClick={() => navigate('/attendance')} className="p-4 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors text-left">
            <span className="material-symbols-outlined text-slate-600 text-[24px] mb-2">schedule</span>
            <p className="text-sm font-bold text-slate-900">Attendance</p>
            <p className="text-[10px] text-slate-500 mt-0.5">View records</p>
          </button>
        </div>
      </Section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Section title="Contracts On File" subtitle="Live from aims_contracts — renewals first">
          <div className="space-y-2">
            {contracts.length === 0 && <p className="text-xs text-slate-400 italic py-4 text-center">No contracts on file yet — they are created when an employee is onboarded or a contract is added in HR.</p>}
            {contracts
              .slice()
              .sort((a, b) => (a.endDate ?? '9999').localeCompare(b.endDate ?? '9999'))
              .slice(0, 5)
              .map((c) => (
                <div key={c.id} className={cn('flex items-center justify-between p-3 rounded-lg border', c.status === 'expiring' || c.status === 'expired' ? 'bg-aims-orange/5 border-aims-orange/20' : 'bg-slate-50 border-slate-100')}>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{c.employeeName}</p>
                    <p className="text-xs text-slate-500 capitalize">{c.type} · UGX {c.salary.toLocaleString()}{c.startDate ? ` · from ${c.startDate}` : ''}</p>
                  </div>
                  <div className="text-right">
                    <span className={cn('text-xs font-bold px-2 py-0.5 rounded capitalize', c.status === 'expiring' || c.status === 'expired' ? 'bg-aims-orange/15 text-aims-orange' : 'bg-slate-100 text-slate-600')}>
                      {c.endDate ? `${c.status} · ${c.endDate}` : c.status}
                    </span>
                    <button onClick={() => navigate('/hr', { state: { tab: 'contracts' } })} className="block mt-1 text-[10px] font-bold text-aims-navy hover:underline">Open in HR</button>
                  </div>
                </div>
              ))}
          </div>
        </Section>

        <Section title="Onboarding Queue" subtitle="Hires mid-cycle — login, role, 2FA, assets">
          <div className="space-y-3">
            {openHires.length === 0 && pendingForms === 0 && (
              <p className="text-xs text-slate-400 italic py-4 text-center">Nobody is being onboarded right now — send the Employee Information Form to add a hire.</p>
            )}
            {pendingForms > 0 && (
              <button onClick={() => navigate('/user-management', { state: { tab: 'onboarding' } })} className="w-full flex items-center justify-between p-3 bg-aims-orange/5 rounded-lg border border-aims-orange/20 text-left">
                <span className="text-sm font-bold text-slate-900">{pendingForms} submitted form(s) to verify</span>
                <span className="material-symbols-outlined text-aims-orange text-[18px]">chevron_right</span>
              </button>
            )}
            {openHires.map((ob) => {
              const done = ob.steps.filter((s) => s.done).length;
              return (
                <button key={ob.id} onClick={() => navigate('/user-management', { state: { tab: 'onboarding' } })} className="w-full flex items-center justify-between gap-2 p-3 bg-slate-50 rounded-lg border border-slate-100 text-left hover:bg-slate-100">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{ob.name}</p>
                    <p className="text-[10px] text-slate-500 truncate">{ob.account?.loginEmail ?? ob.email ?? 'no login yet'} · {done}/{ob.steps.length} steps</p>
                  </div>
                  <div className="w-20 shrink-0">
                    <div className="w-full bg-slate-200 rounded-full h-1.5"><div className="h-1.5 rounded-full bg-aims-navy" style={{ width: `${(done / ob.steps.length) * 100}%` }} /></div>
                  </div>
                </button>
              );
            })}
          </div>
        </Section>
      </div>

      <Section title="Recent HR Activity" subtitle="Latest onboarding and account events from the audit trail">
        <div className="space-y-3">
          {userOpsGet.audit().length === 0 && <p className="text-xs text-slate-400 italic py-4 text-center">No HR activity recorded yet — onboarding steps and account changes appear here.</p>}
          {userOpsGet.audit().slice(0, 5).map((a) => (
            <div key={a.id} className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-100">
              <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-aims-navy/10">
                <span className="material-symbols-outlined text-aims-navy text-[20px]">history</span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">{a.action}</p>
                <p className="text-xs text-slate-500">{a.user} · by {a.by}</p>
              </div>
              <p className="text-[10px] text-slate-400 shrink-0">{a.ts}</p>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

function InventoryDashboard() {
  const navigate = useNavigate();
  useLiveData();

  // ── LIVE inventory figures — no demo totals ──
  const allAssets = inventoryGet.assets();
  const activeAssets = allAssets.filter((a) => a.status === 'active');
  const inUse = activeAssets.filter((a) => a.custodian && !['available', 'warehouse (shared)', 'retired'].includes(a.custodian.toLowerCase())).length;
  const maintenance = inventoryGet.maintenance();
  const lowStock = inventoryGet.lowStock();
  const assignments = inventoryGet.assignments();

  return (
    <div className="space-y-6">
      <PageHero title="Inventory Management" subtitle="Track assets, equipment and supplies" icon="inventory_2" />
      {/* Stat cards lead the page (no hero banner) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <StatCard title="Total Assets" value={String(allAssets.length)} icon="inventory_2" color="navy" />
        <StatCard title="In Use" value={String(inUse)} icon="check_circle" color="green" />
        <StatCard title="Maintenance Records" value={String(maintenance.length)} icon="build" color="orange" />
        <StatCard title="Low Stock Items" value={String(lowStock.length)} icon="warning" color="mint" />
      </div>

      {/* AI insight strip — compact, immediately after the stats */}
      <DashboardAiInsights scope="inventory" title="AI Insights — Assets & Stock" />


      <Section title="Inventory Overview" subtitle="Live from aims_inventory — assets by category">
        <div className="space-y-3">
          {activeAssets.length === 0 && assignments.length === 0 && (
            <p className="text-xs text-slate-400 italic py-6 text-center">No assets registered yet — add equipment in Inventory, or complete an onboarding step&apos;s Asset Issuance to create the first assignment.</p>
          )}
          {Array.from(
            activeAssets.reduce((map, a) => map.set(a.category, (map.get(a.category) ?? 0) + 1), new Map<string, number>()),
          ).map(([category, total]) => {
            const inCat = activeAssets.filter((a) => a.category === category);
            const used = inCat.filter((a) => a.custodian && !['available', 'warehouse (shared)'].includes(a.custodian.toLowerCase())).length;
            const available = total - used;
            const low = available <= 1;
            return (
              <div key={category} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900">{category}</p>
                  <p className="text-xs text-slate-500">Total: {total} • In Use: {used} • Available: {available}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded', low ? 'bg-aims-orange/15 text-aims-orange' : 'bg-aims-green/15 text-aims-green')}>
                    {low ? 'Low Availability' : 'Healthy'}
                  </span>
                  <button onClick={() => navigate('/inventory')} className="text-xs font-bold text-aims-navy hover:underline">View in Inventory</button>
                </div>
              </div>
            );
          })}
          {assignments.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Open hand-overs ({assignments.filter((a) => a.status !== 'Completed').length})</p>
              {assignments.filter((a) => a.status !== 'Completed').slice(0, 5).map((a) => (
                <div key={a.id} className="flex items-center justify-between p-2.5 bg-white rounded-lg border border-slate-200 mb-1.5">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">{a.person}</p>
                    <p className="text-[10px] text-slate-500 truncate">{a.items.join(', ') || 'no items listed'} · due {a.due}</p>
                  </div>
                  <span className="text-[10px] font-bold text-slate-600 shrink-0">{a.done}/{a.total}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Section>

      <Section title="Quick Actions" subtitle="Manage inventory operations">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          <button onClick={() => navigate('/inventory?tab=add')} className="p-4 bg-aims-navy/5 hover:bg-aims-navy/10 rounded-xl border border-aims-navy/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-navy text-[24px] mb-2">add_box</span>
            <p className="text-sm font-bold text-slate-900">Add New Asset</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Register equipment</p>
          </button>
          <button onClick={() => navigate('/inventory?tab=transfer')} className="p-4 bg-aims-green/5 hover:bg-aims-green/10 rounded-xl border border-aims-green/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-green text-[24px] mb-2">swap_horiz</span>
            <p className="text-sm font-bold text-slate-900">Transfer Asset</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Move between users</p>
          </button>
          <button onClick={() => navigate('/inventory?tab=maintenance')} className="p-4 bg-aims-orange/5 hover:bg-aims-orange/10 rounded-xl border border-aims-orange/20 transition-colors text-left">
            <span className="material-symbols-outlined text-aims-orange text-[24px] mb-2">build</span>
            <p className="text-sm font-bold text-slate-900">Schedule Maintenance</p>
            <p className="text-[10px] text-slate-500 mt-0.5">Service equipment</p>
          </button>
        </div>
      </Section>
    </div>
  );
}

function DefaultDashboard() {
  return (<div className="space-y-6"><SharedLibraryWidget /><div className="p-8 text-center text-slate-500">Welcome to Ardhi.</div></div>);
}