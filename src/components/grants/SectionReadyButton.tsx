// Marks a proposal section ready (or reopens it). The writer decides; AIMS never guesses.
import { useLiveData } from '@/lib/useLiveData';
import { proposalService } from '@/services/proposalService';
import { grantService } from '@/services/grantService';
import { sectionCells } from '@/lib/sectionMap';

export function SectionReadyButton({ grantId, sectionKey }: { grantId: string; sectionKey: string }) {
  useLiveData();
  const cell = sectionCells(proposalService.peekProposal(grantId), grantService.getGrantById(grantId)?.description).find((c) => c.key === sectionKey);
  if (!cell) return null;
  const ready = cell.state === 'ready';
  return (
    <button
      type="button" disabled={cell.state === 'none'} onClick={() => proposalService.setReady(grantId, sectionKey, !ready)}
      title={cell.state === 'none' ? 'Write something in this section first' : undefined}
      className={ready
        ? 'px-3 py-2 border border-slate-300 bg-white text-slate-900 text-xs font-bold rounded-lg hover:bg-slate-50 shrink-0'
        : 'px-3 py-2 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33] disabled:bg-slate-200 disabled:text-slate-500 shrink-0'}
    >
      {ready ? 'Reopen section' : 'Mark section ready'}
    </button>
  );
}
