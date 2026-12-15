// src/components/documents/DocumentFormsPanel.tsx
// Every AIMS form in one place, inside the Document Management hub.
// Each form can be opened to fill in, downloaded as an editable Word copy,
// or exported as a print-ready PDF.

import { useNavigate } from 'react-router-dom';
import { FORMS_LIBRARY } from '@/config/forms';
import { useAdvancedFilter } from '@/components/ui/AdvancedFilter';
import { useNotifications } from '@/context/NotificationContext';
import { downloadFormWord, exportFormPdf } from '@/lib/formExport';

const MODULE_LABELS: Record<string, string> = {
  hr: 'Human Resources', attendance: 'Human Resources', finance: 'Finance', procurement: 'Finance',
  grants: 'Grants', innovations: 'Innovations', inventory: 'Inventory', rbac: 'Compliance',
};

export function DocumentFormsPanel() {
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  const { filtered, bar } = useAdvancedFilter(FORMS_LIBRARY, {
    id: 'documents-forms', placeholder: 'Search form name or code…',
    search: (f) => `${f.title} ${f.code} ${f.instructions ?? ''}`,
    fields: [{ key: 'module', label: 'Module', get: (f) => MODULE_LABELS[f.module] ?? f.module }],
  });

  return (
    <div className="p-5 space-y-4">
      {bar}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Form</th>
              <th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Code</th>
              <th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider">Module</th>
              <th className="pb-2 font-bold text-slate-500 text-xs uppercase tracking-wider text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.map((f) => (
              <tr key={f.id} className="hover:bg-slate-50">
                <td className="py-2.5 pr-3">
                  <p className="font-bold text-slate-900">{f.title}</p>
                  {f.confidentiality && <p className="text-[10px] text-aims-orange font-semibold">{f.confidentiality}</p>}
                </td>
                <td className="py-2.5 text-xs font-mono text-slate-500">{f.code}</td>
                <td className="py-2.5 text-xs text-slate-600">{MODULE_LABELS[f.module] ?? f.module}</td>
                <td className="py-2.5">
                  <div className="flex justify-end gap-1.5 flex-wrap">
                    <button onClick={() => navigate(`/forms?form=${encodeURIComponent(f.id)}`)} className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px]">edit_note</span>Fill in
                    </button>
                    <button onClick={() => { downloadFormWord(f); showToast({ title: 'Form downloaded', message: `${f.code} saved as an editable Word file.`, type: 'success' }); }} className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg border border-aims-green/30 text-aims-green hover:bg-aims-green/5 flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px]">download</span>Download
                    </button>
                    <button onClick={() => { if (!exportFormPdf(f)) showToast({ title: 'Pop-up blocked', message: 'Allow pop-ups for AIMS to export the PDF.', type: 'error' }); }} className="px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-aims-green text-white hover:bg-aims-green/90 flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px]">picture_as_pdf</span>Export PDF
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={4} className="py-8 text-center text-xs text-slate-400 italic">No forms match your search.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
