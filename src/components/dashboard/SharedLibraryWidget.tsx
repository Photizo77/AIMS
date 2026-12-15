// src/components/dashboard/SharedLibraryWidget.tsx
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useNotifications } from '@/context/NotificationContext';
import { downloadFile } from '@/lib/storage';
import { listDocs, docRecordSheet } from '@/services/docService';

const ICONS: Record<string, { icon: string; color: string }> = {
  PDF: { icon: 'picture_as_pdf', color: 'text-red-500' },
  DOCX: { icon: 'description', color: 'text-blue-600' },
  XLSX: { icon: 'table_chart', color: 'text-[#0F6B3E]' },
  ZIP: { icon: 'folder_zip', color: 'text-orange-500' },
};

export function SharedLibraryWidget() {
  const navigate = useNavigate();
  const { showToast } = useNotifications();
  // Real shared-reference documents only — newest first, four at most.
  const docs = listDocs()
    .filter((d) => d.category === 'shared_reference')
    .sort((x, y) => y.uploadedAt.localeCompare(x.uploadedAt))
    .slice(0, 4);

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[#0F6B3E] text-[22px]">local_library</span>
          <div>
            <h3 className="text-base font-bold text-slate-900">Shared Reference Library</h3>
            <p className="text-xs font-semibold text-slate-500">Quick access — available to all roles</p>
          </div>
        </div>
        <button
          onClick={() => navigate('/documents')}
          className="text-xs font-bold text-aims-navy hover:underline flex items-center gap-1"
        >
          Open Hub<span className="material-symbols-outlined text-[14px]">arrow_forward</span>
        </button>
      </div>

      {docs.length === 0 ? (
        <p className="text-xs font-semibold text-slate-400 py-6 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">Documents shared with all roles appear here once they're uploaded to the Documents hub.</p>
      ) : (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {docs.map((doc) => {
          const look = ICONS[doc.fileType.toUpperCase()] ?? { icon: 'draft', color: 'text-slate-500' };
          return (
          <button
            key={doc.id}
            onClick={() => {
              downloadFile(`${doc.title.replace(/\.[^.]+$/, '')}.txt`, docRecordSheet(doc), 'text/plain;charset=utf-8');
              showToast({ title: 'Download started', message: doc.title, type: 'success' });
            }}
            className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-100 hover:bg-slate-50 hover:border-[#0F6B3E]/30 transition-colors text-left group"
          >
            <span className={cn('material-symbols-outlined text-[20px] flex-shrink-0', look.color)}>{look.icon}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-slate-900 truncate group-hover:text-[#0F6B3E] transition-colors">{doc.title}</p>
              <p className="text-[10px] font-semibold text-slate-400">{doc.fileType} • {doc.fileSize}</p>
            </div>
            <span className="material-symbols-outlined text-[16px] text-slate-300 group-hover:text-[#0F6B3E] flex-shrink-0">download</span>
          </button>
          );
        })}
      </div>
      )}
    </div>
  );
}