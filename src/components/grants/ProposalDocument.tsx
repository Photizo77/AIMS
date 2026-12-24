// src/components/grants/ProposalDocument.tsx
// Draft a grant proposal as a Word-style document inside AIMS: a white page
// with a formatting toolbar, autosave, version snapshots, importing an
// existing Word file (.docx), and downloading a Word copy or a PDF.
// Everything that reaches the page or storage is sanitised (DOMPurify) so a
// pasted or imported document can never carry scripts to colleagues.

import { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { proposalService, PROPOSAL_SECTION_DEFS } from '@/services/proposalService';
import { grantService } from '@/services/grantService';
import { downloadFile } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { useLiveData } from '@/lib/useLiveData';
import { SECTION_SHORT, sectionCells, sectionHeadings } from '@/lib/sectionMap';
import { SectionReadyButton } from '@/components/grants/SectionReadyButton';

const ALLOWED = {
  ALLOWED_TAGS: ['p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'span', 'div', 'hr', 'sup', 'sub'],
  ALLOWED_ATTR: ['href', 'colspan', 'rowspan', 'style'],
  ALLOWED_URI_REGEXP: /^(https?:|mailto:)/i,
};
const clean = (html: string) => DOMPurify.sanitize(html, ALLOWED) as string;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Start the document from the grant and the sectioned proposal, if any. */
function starterHtml(grantId: string): string {
  const g = grantService.getGrantById(grantId);
  const p = proposalService.getProposal(grantId);
  const parts = [`<h1>${esc(g?.title ?? 'Grant proposal')}</h1>`];
  if (g?.funder) parts.push(`<p><strong>Submitted to:</strong> ${esc(g.funder)}</p>`);
  parts.push('<p><strong>Submitted by:</strong> ARDHI</p>');
  PROPOSAL_SECTION_DEFS.forEach((d) => {
    const text = p.sections.find((s) => s.key === d.key)?.content?.trim();
    parts.push(`<h2>${esc(d.title)}</h2>`);
    parts.push(text ? text.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`).join('') : `<p><em>${esc(d.hint)}</em></p>`);
  });
  return parts.join('');
}

const PAGE_CSS = `
  body { font-family: Calibri, 'Segoe UI', Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #111; }
  h1 { font-size: 20pt; color: #0B4D2E; margin: 0 0 8pt; }
  h2 { font-size: 14pt; color: #0F6B3E; margin: 16pt 0 6pt; }
  h3 { font-size: 12pt; color: #0F6B3E; margin: 12pt 0 4pt; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #94a3b8; padding: 4pt 6pt; vertical-align: top; }
  blockquote { border-left: 3pt solid #0F6B3E; margin: 8pt 0; padding-left: 10pt; color: #334155; }
`;

function wordFile(title: string, body: string): string {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page { size: A4; margin: 2.2cm; } ${PAGE_CSS}</style></head><body>${body}</body></html>`;
}

type Cmd = { icon: string; label: string; run: () => void; active?: string };

export function ProposalDocument({ grantId, openSection }: { grantId: string; openSection?: string | null }) {
  useLiveData();
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const editor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [status, setStatus] = useState<'saved' | 'saving' | 'idle'>('idle');
  const [versions, setVersions] = useState(() => proposalService.peekProposal(grantId)?.docVersions ?? []);
  const [showVersions, setShowVersions] = useState(false);
  const [words, setWords] = useState(0);
  const [atSection, setAtSection] = useState<string | null>(null);
  const worked = useRef<string | null>(null); // section edited since the last save
  const grant = grantService.getGrantById(grantId);
  const title = grant?.title ?? 'Grant proposal';

  // Load once per grant (the editor is uncontrolled so the cursor never jumps).
  useEffect(() => {
    const existing = proposalService.getProposal(grantId).docHtml;
    if (editor.current) {
      editor.current.innerHTML = clean(existing || starterHtml(grantId));
      setWords(countWords());
    }
     
  }, [grantId]);

  /** The section the cursor is in: the last section heading before it */
  const sectionAtCursor = (): string | null => {
    const root = editor.current, node = window.getSelection()?.anchorNode;
    if (!root || !node || !root.contains(node)) return null;
    let key: string | null = null;
    sectionHeadings(root).forEach((h) => {
      const pos = h.el.compareDocumentPosition(node);
      if (h.el === node || pos & Node.DOCUMENT_POSITION_CONTAINED_BY || pos & Node.DOCUMENT_POSITION_FOLLOWING) key = h.key;
    });
    return key;
  };
  const trackCursor = () => { const k = sectionAtCursor(); if (k) setAtSection(k); };

  /** Go to a section and put the cursor at the end of what is written there */
  const goToSection = (key: string) => {
    const root = editor.current;
    const def = PROPOSAL_SECTION_DEFS.find((d) => d.key === key);
    if (!root || !def) return;
    let heads = sectionHeadings(root);
    if (!heads.some((h) => h.key === key)) {
      // The document has no such heading yet: add one at the end (kept once they type).
      const h2 = document.createElement('h2'); h2.textContent = def.title;
      const para = document.createElement('p'); para.append(document.createElement('br'));
      root.append(h2, para);
      heads = sectionHeadings(root);
    }
    const head = heads.find((h) => h.key === key)?.el;
    if (!head) return;
    const nextHead = [...root.querySelectorAll('h1, h2')].find((el) => el !== head && head.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    const range = document.createRange();
    range.setStartAfter(head);
    if (nextHead) range.setEndBefore(nextHead); else range.setEnd(root, root.childNodes.length);
    if (range.toString().trim() === def.hint) {
      // Only the hint is there: select it so typing replaces it.
      const para = head.nextElementSibling;
      if (para) range.selectNodeContents(para);
    } else {
      const last = nextHead ? nextHead.previousElementSibling : root.lastElementChild;
      if (last && last !== head) range.selectNodeContents(last);
      range.collapse(false);
    }
    root.focus({ preventScroll: true });
    const sel = window.getSelection();
    sel?.removeAllRanges(); sel?.addRange(range);
    const end = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    (end && root.contains(end) && end !== root ? end : head).scrollIntoView({ block: 'center' });
    setAtSection(key);
  };
  useEffect(() => {
    if (!openSection) return;
    const id = window.setTimeout(() => goToSection(openSection), 60);
    return () => window.clearTimeout(id);
  }, [openSection, grantId]);

  // Typing over a selected hint: drop the hint's italics so the text is normal.
  useEffect(() => {
    const root = editor.current;
    if (!root) return;
    const onBefore = (e: InputEvent) => {
      if (!e.inputType.startsWith('insert')) return;
      const picked = window.getSelection()?.toString().trim();
      if (picked && PROPOSAL_SECTION_DEFS.some((d) => d.hint === picked) && document.queryCommandState('italic')) document.execCommand('removeFormat');
    };
    root.addEventListener('beforeinput', onBefore);
    return () => root.removeEventListener('beforeinput', onBefore);
  }, []);

  const countWords = () => (editor.current?.innerText.trim().split(/\s+/).filter(Boolean).length ?? 0);

  const save = () => {
    if (!editor.current) return;
    proposalService.saveDocument(grantId, clean(editor.current.innerHTML), user?.name ?? 'Grant writer', worked.current);
    worked.current = null;
    setStatus('saved');
  };
  const onInput = () => {
    setStatus('saving');
    const k = sectionAtCursor();
    if (k) { worked.current = k; setAtSection(k); }
    setWords(countWords());
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(save, 800);
  };
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); save(); } }, []); // flush on leave

  const exec = (command: string, value?: string) => {
    editor.current?.focus();
    document.execCommand(command, false, value);
    onInput();
  };
  const insertTable = () => {
    const row = '<tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>';
    exec('insertHTML', `<table><thead><tr><th>Item</th><th>Detail</th><th>Amount</th></tr></thead><tbody>${row}${row}</tbody></table><p></p>`);
  };
  const addLink = () => {
    const url = window.prompt('Link address (https://…)');
    if (url && /^https?:\/\//i.test(url)) exec('createLink', url);
  };

  // Keep pasted content clean (Word/web pastes carry lots of markup).
  const onPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const html = e.clipboardData.getData('text/html');
    if (!html) return; // plain text pastes as is
    e.preventDefault();
    exec('insertHTML', clean(html));
  };

  const importWord = async (file: File) => {
    if (!/\.docx$/i.test(file.name)) { showToast({ title: 'Choose a .docx file', message: 'Older .doc files: open in Word and save as .docx first.', type: 'error' }); return; }
    if (file.size > 15 * 1024 * 1024) { showToast({ title: 'File too large', message: 'Word files up to 15 MB can be imported.', type: 'error' }); return; }
    try {
      const mammoth = await import('mammoth');
      const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
      if (!editor.current) return;
      if (editor.current.innerText.trim() && !window.confirm('Replace the current document with the imported file? Save a version first if you want to keep it.')) return;
      editor.current.innerHTML = clean(value);
      onInput();
      showToast({ title: 'Word file imported', message: file.name, type: 'success' });
    } catch {
      showToast({ title: "Couldn't read that file", message: 'Check it opens in Word, then try again.', type: 'error' });
    }
  };

  const downloadWord = () => {
    save();
    const body = clean(editor.current?.innerHTML ?? '');
    downloadFile(`${title.replace(/[^\w\- ]+/g, '').trim() || 'Proposal'}.doc`, wordFile(title, body), 'application/msword');
  };
  const exportPdf = () => {
    save();
    const w = window.open('', '_blank');
    if (!w) { showToast({ title: 'Allow pop-ups', message: 'Your browser blocked the print window.', type: 'error' }); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page { size: A4; margin: 2.2cm; } ${PAGE_CSS}</style></head><body>${clean(editor.current?.innerHTML ?? '')}</body></html>`);
    w.document.close();
    w.focus();
    w.print();
  };

  const snapshot = () => {
    save();
    const v = proposalService.snapshotDocument(grantId, user?.name ?? 'Grant writer');
    if (v) { setVersions([...(proposalService.getProposal(grantId).docVersions ?? [])]); showToast({ title: `Version ${v.v} saved`, message: 'You can return to it any time.', type: 'success' }); }
  };
  const restore = (html: string, v: number) => {
    if (!editor.current) return;
    if (!window.confirm(`Replace the document with version ${v}?`)) return;
    editor.current.innerHTML = clean(html);
    onInput();
    setShowVersions(false);
  };

  const groups: Cmd[][] = [
    [
      { icon: 'undo', label: 'Undo', run: () => exec('undo') },
      { icon: 'redo', label: 'Redo', run: () => exec('redo') },
    ],
    [
      { icon: 'title', label: 'Heading', run: () => exec('formatBlock', 'H2') },
      { icon: 'text_fields', label: 'Subheading', run: () => exec('formatBlock', 'H3') },
      { icon: 'notes', label: 'Normal text', run: () => exec('formatBlock', 'P') },
    ],
    [
      { icon: 'format_bold', label: 'Bold', run: () => exec('bold') },
      { icon: 'format_italic', label: 'Italic', run: () => exec('italic') },
      { icon: 'format_underlined', label: 'Underline', run: () => exec('underline') },
    ],
    [
      { icon: 'format_list_bulleted', label: 'Bullets', run: () => exec('insertUnorderedList') },
      { icon: 'format_list_numbered', label: 'Numbering', run: () => exec('insertOrderedList') },
      { icon: 'format_quote', label: 'Quote', run: () => exec('formatBlock', 'BLOCKQUOTE') },
    ],
    [
      { icon: 'format_align_left', label: 'Align left', run: () => exec('justifyLeft') },
      { icon: 'format_align_center', label: 'Centre', run: () => exec('justifyCenter') },
      { icon: 'format_align_justify', label: 'Justify', run: () => exec('justifyFull') },
    ],
    [
      { icon: 'table', label: 'Insert table', run: insertTable },
      { icon: 'link', label: 'Link', run: addLink },
      { icon: 'format_clear', label: 'Clear formatting', run: () => exec('removeFormat') },
    ],
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-base font-bold text-slate-900">Proposal document</h3>
          <p className="text-xs font-semibold text-slate-500">Write it like a Word document — it saves as you type and downloads as Word or PDF.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input ref={fileInput} type="file" accept=".docx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) importWord(f); e.target.value = ''; }} />
          <button onClick={() => fileInput.current?.click()} className="px-3 py-2 border border-slate-200 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-50 flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">upload_file</span>Import Word</button>
          <button onClick={snapshot} className="px-3 py-2 border border-slate-200 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-50 flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">bookmark_add</span>Save version</button>
          <button onClick={exportPdf} className="px-3 py-2 border border-slate-200 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-50 flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>PDF</button>
          <button onClick={downloadWord} className="px-3 py-2 bg-[#0F6B3E] text-white text-xs font-bold rounded-lg hover:bg-[#0B5A33] flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">download</span>Download Word</button>
        </div>
      </div>

      {/* Stays in view while writing */}
      <div className="sticky top-16 z-10 bg-white py-2 space-y-2">
      {/* Sections: jump to one, and mark it ready */}
      <div className="flex items-center gap-2 flex-wrap">
        {sectionCells(proposalService.peekProposal(grantId), grant?.description).map((c) => (
          <button
            key={c.key} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => goToSection(c.key)} aria-current={atSection === c.key ? 'true' : undefined}
            className={cn('px-3 py-1.5 rounded-full border text-xs font-bold flex items-center gap-1', atSection === c.key ? 'bg-slate-800 border-slate-800 text-white' : c.state === 'ready' ? 'bg-[#E6F4EC] border-[#BFE3CF] text-slate-900' : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50')}
          >
            {c.state === 'ready' && <span className="material-symbols-outlined text-[15px]" aria-label="Ready">check</span>}{SECTION_SHORT[c.key]}
          </button>
        ))}
        {atSection && <span className="ml-auto"><SectionReadyButton grantId={grantId} sectionKey={atSection} /></span>}
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-2 py-1.5 flex items-center gap-1 flex-wrap" role="toolbar" aria-label="Formatting">
        {groups.map((g, gi) => (
          <div key={gi} className={cn('flex items-center gap-0.5', gi > 0 && 'pl-1 ml-1 border-l border-slate-200')}>
            {g.map((c) => (
              <button key={c.label} type="button" title={c.label} aria-label={c.label} onMouseDown={(e) => e.preventDefault()} onClick={c.run} className="w-8 h-8 rounded-md text-slate-600 hover:bg-[#E3F3EA] hover:text-[#0F6B3E] flex items-center justify-center">
                <span className="material-symbols-outlined text-[19px]">{c.icon}</span>
              </button>
            ))}
          </div>
        ))}
        <span className="ml-auto text-[11px] font-semibold text-slate-400 pr-2">{words.toLocaleString()} words · {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Up to date'}</span>
      </div>
      </div>

      {/* The page */}
      <div className="bg-slate-100 rounded-xl p-4 sm:p-8 overflow-x-auto">
        <div
          ref={editor}
          contentEditable
          suppressContentEditableWarning
          onInput={onInput}
          onKeyUp={trackCursor}
          onMouseUp={trackCursor}
          onPaste={onPaste}
          onBlur={save}
          spellCheck
          aria-label="Proposal document"
          className="proposal-page mx-auto bg-white shadow-sm max-w-[794px] min-h-[1000px] px-[72px] py-[64px] outline-none text-[15px] leading-relaxed text-slate-900"
        />
      </div>

      {versions.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl">
          <button onClick={() => setShowVersions((s) => !s)} className="w-full px-4 py-3 flex items-center justify-between text-sm font-bold text-slate-900">
            Saved versions ({versions.length})<span className="material-symbols-outlined text-[18px] text-slate-400">{showVersions ? 'expand_less' : 'expand_more'}</span>
          </button>
          {showVersions && (
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              {[...versions].reverse().map((v) => (
                <li key={v.v} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-600">Version {v.v} · {v.savedBy} · {new Date(v.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <button onClick={() => restore(v.html, v.v)} className="text-xs font-bold text-[#0F6B3E] hover:underline">Restore</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
