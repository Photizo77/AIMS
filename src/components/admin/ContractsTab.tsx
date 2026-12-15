import { useState } from 'react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { exportRecordSheet } from '@/lib/export';
import { RowActionsMenu } from '@/components/ui/RowActionsMenu';
import type { Contract } from '@/types';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';

const MOCK_CONTRACTS: Contract[] = [
  { id: 'con-1', employeeId: 'user-emp-001', employeeName: 'Company Administrator', type: 'permanent', startDate: '2025-06-15', salary: 45000, status: 'active', createdAt: '2025-06-15', updatedAt: '2025-06-15' },
  { id: 'con-2', employeeId: 'user-grant-001', employeeName: 'Fatima Hassan', type: 'contract', startDate: '2025-04-20', endDate: '2026-10-20', salary: 50000, status: 'active', createdAt: '2025-04-20', updatedAt: '2025-04-20' },
  { id: 'con-3', employeeId: 'user-innov-001', employeeName: 'Kevin Njoroge', type: 'permanent', startDate: '2025-05-05', salary: 60000, status: 'active', createdAt: '2025-05-05', updatedAt: '2025-05-05' },
  { id: 'con-4', employeeId: 'user-emp-004', employeeName: 'John Mutua', type: 'intern', startDate: '2026-01-10', endDate: '2026-07-10', salary: 20000, status: 'expired', createdAt: '2026-01-10', updatedAt: '2026-07-10' },
];

const STATUS_STYLES: Record<Contract['status'], string> = {
  active: 'bg-green-100 text-green-700',
  expiring: 'bg-yellow-100 text-yellow-700',
  expired: 'bg-red-100 text-red-700',
  terminated: 'bg-gray-100 text-gray-600',
};

export function ContractsTab() {
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const [showAddForm, setShowAddForm] = useState(false);
  const isED = user?.role === 'ED';
  const [selectedContract, setSelectedContract] = useState<Contract | null>(null);
  const [contracts, setContracts] = useState<Contract[]>(MOCK_CONTRACTS);

  // Contracts awaiting ED employer signature — none until a contract is created
  const [signQueue, setSignQueue] = useState<{ id: string; employee: string; role: string; type: string; effective: string; salary: string }[]>([]);

  const signContract = (id: string, employee: string) => {
    setSignQueue((prev) => prev.filter((c) => c.id !== id));
    showToast({ title: 'Contract Signed & Filed', message: `${employee} contract signed (employer signature) and auto-filed to Documents > HR & Contracts.`, type: 'success' });
  };

  const deferContract = (id: string, employee: string) => {
    setSignQueue((prev) => prev.filter((c) => c.id !== id));
    showToast({ title: 'Signature Deferred', message: `Signature on ${employee}'s contract deferred — kept on the queue.`, type: 'info' });
  };

  const { filtered, bar } = useAdvancedFilter(contracts, {
    id: 'hr-contracts', placeholder: 'Search by employee name…',
    search: (c) => `${c.employeeName} ${c.type} ${c.status}`,
    date: (c) => c.endDate ?? c.startDate, dateLabel: 'End date',
    fields: [
      { key: 'type', label: 'Type', get: (c) => c.type },
      { key: 'status', label: 'Status', get: (c) => c.status },
    ],
    amount: { label: 'Salary', get: (c) => c.salary },
    exportRow: (c) => ({ Employee: c.employeeName, Type: c.type, Start: c.startDate, End: c.endDate ?? '', Salary: c.salary, Status: c.status }),
  });

  const handleAddContract = () => {
    setShowAddForm(true);
  };

  const handleSaveContract = (input: { employeeName: string; type: Contract['type']; startDate: string; endDate?: string; salary: number }) => {
    const now = new Date().toISOString().slice(0, 10);
    const created: Contract = {
      id: `con-${Date.now()}`,
      employeeId: `user-emp-${Date.now()}`,
      employeeName: input.employeeName,
      type: input.type,
      startDate: input.startDate,
      endDate: input.endDate,
      salary: input.salary,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    setContracts((prev) => [created, ...prev]);
    setShowAddForm(false);
    showToast({
      title: 'Contract Created',
      message: `${created.employeeName}'s ${created.type} contract has been added (${created.id}).`,
      type: 'success',
    });
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Contract Management</h2>
          <p className="text-sm text-gray-500">Add, search, edit, and update employee contracts</p>
        </div>
        <button
          onClick={handleAddContract}
          className="px-4 py-2 bg-aims-mint text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
        >
          Add New Contract
        </button>
      </div>

      {/* ED Employer Signature Panel */}
      {isED && signQueue.length > 0 && (
        <div className="bg-white rounded-xl border border-aims-navy/30 border-l-4 border-l-aims-navy p-5 mb-4 shadow-sm">
          <h4 className="text-sm font-extrabold text-slate-900 mb-1">Contracts Ready for ED Signature</h4>
          <p className="text-xs text-slate-500 mb-3">ED is the employer signatory — signing auto-files to Documents {'>'} HR &amp; Contracts.</p>
          <div className="space-y-2">
            {signQueue.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-3 p-3 bg-slate-50 rounded-lg border border-slate-100">
                <div>
                  <p className="text-sm font-bold text-slate-900">{c.employee} — {c.role}</p>
                  <p className="text-[10px] text-slate-500 mt-0.5">{c.type} · Effective: {c.effective} · Salary: {c.salary}</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button onClick={() => deferContract(c.id, c.employee)} className="px-3 py-1.5 bg-white border border-slate-200 text-slate-600 text-[10px] font-bold rounded-lg hover:bg-slate-50">Defer</button>
                  <button onClick={() => signContract(c.id, c.employee)} className="px-3 py-1.5 bg-aims-green text-white text-[10px] font-bold rounded-lg hover:bg-aims-green/90 flex items-center gap-1"><span className="material-symbols-outlined text-[13px]">edit_note</span>Sign Contract & File</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {bar}

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-3 font-medium text-gray-600">Employee</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Type</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Start Date</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">End Date</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Status</th>
              <th className="text-left px-4 py-3 font-medium text-gray-600">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((contract) => (
              <tr key={contract.id} className="border-b border-gray-50 hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-800">{contract.employeeName}</td>
                <td className="px-4 py-3 text-gray-600 capitalize">{contract.type}</td>
                <td className="px-4 py-3 text-gray-600">{contract.startDate}</td>
                <td className="px-4 py-3 text-gray-600">{contract.endDate || '—'}</td>
                <td className="px-4 py-3">
                  <span className={cn('px-2 py-1 rounded-full text-xs font-medium capitalize', STATUS_STYLES[contract.status])}>
                    {contract.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <RowActionsMenu
                    label={`Actions for ${contract.employeeName}`}
                    actions={[
                      { label: 'View full details', icon: 'visibility', onClick: () => setSelectedContract(contract) },
                      { label: 'Edit contract', icon: 'edit', onClick: () => setSelectedContract(contract) },
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAddForm && (
        <AddContractModal
          onSave={handleSaveContract}
          onClose={() => setShowAddForm(false)}
        />
      )}

      {selectedContract && <ContractDetailModal contract={selectedContract} onClose={() => setSelectedContract(null)} />}
    </div>
  );
}

function AddContractModal({ onSave, onClose }: { onSave: (input: { employeeName: string; type: Contract['type']; startDate: string; endDate?: string; salary: number }) => void; onClose: () => void }) {
  const [employeeName, setEmployeeName] = useState('');
  const [type, setType] = useState<Contract['type']>('permanent');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [salary, setSalary] = useState('');

  const submit = () => {
    if (!employeeName.trim() || !startDate.trim() || !salary) {
      return;
    }
    onSave({ employeeName: employeeName.trim(), type, startDate, endDate: endDate || undefined, salary: Number(salary) });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-white rounded-2xl shadow-xl max-w-lg w-full p-6">
        <h3 className="text-lg font-bold text-gray-800 mb-4">Add New Contract</h3>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Employee</label>
            <input value={employeeName} onChange={(e) => setEmployeeName(e.target.value)} placeholder="Employee full name" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Contract Type</label>
            <select value={type} onChange={(e) => setType(e.target.value as Contract['type'])} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm">
              <option value="permanent">Permanent</option>
              <option value="contract">Contract</option>
              <option value="intern">Intern</option>
              <option value="consultant">Consultant</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">End Date (optional)</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Monthly Salary (UGX)</label>
            <input type="number" value={salary} onChange={(e) => setSalary(e.target.value)} placeholder="e.g. 2500000" className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm" />
          </div>
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">
            Cancel
          </button>
          <button onClick={submit} disabled={!employeeName.trim() || !startDate || !salary} className="px-4 py-2 text-sm bg-aims-mint text-white rounded-lg hover:opacity-90 disabled:opacity-40">
            Save Contract
          </button>
        </div>
      </div>
    </div>
  );
}

// ── CONTRACT DETAIL MODAL (full record) ──
function ContractDetailModal({ contract, onClose }: { contract: Contract; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 bg-aims-navy text-white flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold text-white/70 font-mono">{contract.id} · {contract.type}</p>
            <h3 className="text-lg font-extrabold">Employment Contract — {contract.employeeName}</h3>
          </div>
          <button onClick={onClose} className="text-white/80 hover:text-white"><span className="material-symbols-outlined text-[22px]">close</span></button>
        </div>
        <div className="p-6 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">Employee ID</p><p className="text-sm font-bold text-slate-900 mt-0.5 font-mono">{contract.employeeId}</p></div>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">Contract Type</p><p className="text-sm font-bold text-slate-900 mt-0.5 capitalize">{contract.type}</p></div>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">Start Date</p><p className="text-sm font-bold text-slate-900 mt-0.5">{contract.startDate}</p></div>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">End Date</p><p className="text-sm font-bold text-slate-900 mt-0.5">{contract.endDate || 'Indefinite'}</p></div>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">Salary</p><p className="text-sm font-extrabold text-aims-navy mt-0.5">UGX {(contract.salary * 1000).toLocaleString()}</p></div>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-100"><p className="text-[10px] font-bold text-slate-500 uppercase">Status</p><p className="text-sm font-bold text-slate-900 mt-0.5 capitalize">{contract.status}</p></div>
          </div>
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Audit Trail</p>
            <p className="text-xs text-slate-600">Created: {contract.createdAt} · Updated: {contract.updatedAt}</p>
            <p className="text-[10px] text-slate-400 mt-1">Auto-filed to Documents {'>'} HR &amp; Contracts. Refer to FORM-HR-01 for the full contract template.</p>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button onClick={() => exportRecordSheet(`${contract.employeeName} contract`, 'Employment Contract', [['Employee', contract.employeeName], ['Type', contract.type], ['Start Date', contract.startDate], ['End Date', contract.endDate || 'Indefinite'], ['Salary (Monthly)', `UGX ${(contract.salary * 1000).toLocaleString()}`], ['Status', contract.status], ['Created', contract.createdAt], ['Updated', contract.updatedAt]])} className="px-4 py-2 bg-aims-navy text-white text-xs font-bold rounded-lg">Download PDF</button>
          </div>
        </div>
      </div>
    </div>
  );
}