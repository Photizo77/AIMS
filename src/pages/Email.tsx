// src/pages/Email.tsx
// AIMS mail, stored on the AIMS server: each person has an Inbox, Sent and
// Trash, and every message is also delivered to the recipients by email.
import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useNotifications } from '@/context/NotificationContext';
import { useAuth } from '@/context/AuthContext';
import { sendEmail, listMail, updateMail, deleteMail, type MailItem } from '@/lib/email';
import { apiEnabled } from '@/lib/api';
import { cn } from '@/lib/utils';

type Folder = 'inbox' | 'starred' | 'sent' | 'trash';

const FOLDERS: { key: Folder; label: string; icon: string }[] = [
  { key: 'inbox', label: 'Inbox', icon: 'inbox' },
  { key: 'starred', label: 'Starred', icon: 'star' },
  { key: 'sent', label: 'Sent', icon: 'send' },
  { key: 'trash', label: 'Trash', icon: 'delete' },
];

interface EmailMessage {
  id: string;
  from: string;
  fromEmail: string;
  to: string;
  subject: string;
  body: string;
  timestamp: string;
  read: boolean;
  starred: boolean;
  folder: 'inbox' | 'sent' | 'trash';
  labels: string[];
  hasAttachment: boolean;
  threadId: string;
}

function fromServer(m: MailItem): EmailMessage {
  return {
    id: m.id, from: m.senderName, fromEmail: m.senderEmail, to: m.recipients.join(', '),
    subject: m.subject, body: m.body, timestamp: m.sentAt, read: m.read, starred: m.starred,
    folder: m.folder, labels: [], hasAttachment: false, threadId: m.messageId,
  };
}

const EMOJI_LIST = ['😀','😊','👍','🎉','✅','⚠️','🔥','💡','📎','📧','🙏','👋','✨','🚀','💪','❤️','😢','🤔','👀','📌'];

function formatDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today.getTime() - 86400000);
  const msgDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (msgDate.getTime() === today.getTime()) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (msgDate.getTime() === yesterday.getTime()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatFullDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' at ' + new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function AutocompleteEmailInput({ label, value, onChange, contacts }: { label: React.ReactNode; value: string; onChange: (val: string) => void; contacts: string[] }) {
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);

  const filtered = useMemo(() => {
    if (!value.trim()) return contacts.slice(0, 8);
    const q = value.toLowerCase();
    return contacts.filter((c) => c.toLowerCase().includes(q)).slice(0, 8);
  }, [value, contacts]);

  useEffect(() => { setHighlightIndex(0); }, [filtered]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!showSuggestions) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlightIndex((i) => Math.min(i + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlightIndex((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && filtered.length > 0) { e.preventDefault(); onChange(filtered[highlightIndex]); setShowSuggestions(false); }
    else if (e.key === 'Escape') { setShowSuggestions(false); }
  };

  return (
    <div className="relative">
      <label className="block text-xs font-bold text-slate-700 mb-1">{label}</label>
      <input
        type="text"
        value={value}
        onChange={(e) => { onChange(e.target.value); setShowSuggestions(true); }}
        onFocus={() => setShowSuggestions(true)}
        onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
        onKeyDown={handleKeyDown}
        placeholder="Type email address…"
        className="w-full text-sm border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-medium"
      />
      {showSuggestions && filtered.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl z-50 max-h-48 overflow-y-auto">
          {filtered.map((contact, i) => (
            <button
              key={contact}
              onMouseDown={(e) => { e.preventDefault(); onChange(contact); setShowSuggestions(false); }}
              className={cn('w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors', i === highlightIndex ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-slate-50')}
            >
              <span className="material-symbols-outlined text-[16px] text-slate-400">person</span>
              <span className="font-semibold">{contact}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function EmailPage() {
  const { showToast } = useNotifications();
  const { user } = useAuth();
  const [activeFolder, setActiveFolder] = useState<Folder>('inbox');
  const [selectedEmail, setSelectedEmail] = useState<EmailMessage | null>(null);
  const [emails, setEmails] = useState<EmailMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [sending, setSending] = useState(false);
  const [contacts, setContacts] = useState<string[]>([]);

  const load = useCallback(async (folder: Folder, quiet = false) => {
    if (!apiEnabled) return;
    if (!quiet) setLoading(true);
    const res = await listMail(folder);
    if (!quiet) setLoading(false);
    if (!res.ok) { if (!quiet) setLoadError(res.error); return; }
    setLoadError(null);
    const list = res.data.map(fromServer);
    setEmails(list);
    if (folder === 'inbox') setUnreadCount(list.filter((e) => !e.read).length);
    setContacts((prev) => Array.from(new Set([...prev, ...list.flatMap((e) => [e.fromEmail, ...e.to.split(', ')])])).filter((c) => c && c !== user?.email));
  }, [user?.email]);

  // Load the folder, and check for new mail every minute.
  useEffect(() => {
    void load(activeFolder);
    const t = setInterval(() => void load(activeFolder, true), 60_000);
    return () => clearInterval(t);
  }, [activeFolder, load]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showComposer, setShowComposer] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [attachments, setAttachments] = useState<{ name: string; size: string }[]>([]);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Focus editor when composer opens
  useEffect(() => {
    if (showComposer && editorRef.current) {
      editorRef.current.focus();
    }
  }, [showComposer]);

  const filteredEmails = emails.filter((e) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    if (q.startsWith('from:')) return e.from.toLowerCase().includes(q.replace('from:', '').trim());
    if (q.startsWith('to:')) return e.to.toLowerCase().includes(q.replace('to:', '').trim());
    if (q.startsWith('subject:')) return e.subject.toLowerCase().includes(q.replace('subject:', '').trim());
    if (q.startsWith('has:attachment')) return e.hasAttachment;
    if (q.startsWith('is:unread')) return !e.read;
    if (q.startsWith('before:')) return new Date(e.timestamp) < new Date(q.replace('before:', '').trim());
    if (q.startsWith('after:')) return new Date(e.timestamp) > new Date(q.replace('after:', '').trim());
    if (q.startsWith('label:')) return e.labels.some((l) => l.toLowerCase().includes(q.replace('label:', '').trim()));
    return e.subject.toLowerCase().includes(q) || e.body.toLowerCase().includes(q) || e.from.toLowerCase().includes(q);
  }).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  // ── Mail actions, saved on the server ──
  const updateEmail = (id: string, patch: Partial<Pick<EmailMessage, 'read' | 'starred'>>) => {
    setEmails((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    setSelectedEmail((s) => (s && s.id === id ? { ...s, ...patch } : s));
    if (activeFolder === 'inbox' && patch.read !== undefined) setUnreadCount((n) => Math.max(0, n + (patch.read ? -1 : 1)));
    void updateMail(id, patch).then((res) => {
      if (!res.ok) { showToast({ title: 'Not saved', message: res.error, type: 'error' }); void load(activeFolder, true); }
    });
  };
  const removeEmail = async (id: string) => {
    setEmails((prev) => prev.filter((m) => m.id !== id));
    setSelectedEmail(null);
    const res = await deleteMail(id);
    if (!res.ok) { showToast({ title: 'Not deleted', message: res.error, type: 'error' }); void load(activeFolder, true); return; }
    showToast({ title: res.data.deleted ? 'Deleted' : 'Moved to Trash', message: res.data.deleted ? 'The message was deleted for good.' : 'Open Trash to restore or delete it for good.', type: 'success' });
  };
  const restoreEmail = async (e: EmailMessage) => {
    setEmails((prev) => prev.filter((m) => m.id !== e.id));
    setSelectedEmail(null);
    const res = await updateMail(e.id, { folder: e.fromEmail === user?.email ? 'sent' : 'inbox' });
    if (!res.ok) { showToast({ title: 'Not restored', message: res.error, type: 'error' }); void load(activeFolder, true); return; }
    showToast({ title: 'Restored', message: e.subject, type: 'success' });
  };
  const openEmail = (e: EmailMessage) => {
    setSelectedEmail(e);
    if (!e.read) updateEmail(e.id, { read: true });
  };

  // ── Rich Text Commands ──
  const execFormat = (command: string, value?: string) => {
    document.execCommand(command, false, value);
    editorRef.current?.focus();
  };

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const newAttachments = Array.from(files).map((f) => ({
      name: f.name,
      size: f.size < 1024 * 1024 ? `${(f.size / 1024).toFixed(0)} KB` : `${(f.size / (1024 * 1024)).toFixed(1)} MB`,
    }));
    setAttachments((prev) => [...prev, ...newAttachments]);
    showToast({ title: 'File Attached', message: `${newAttachments.length} file(s) added`, type: 'success' });
    // Reset input so same file can be re-selected
    e.target.value = '';
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const insertEmoji = (emoji: string) => {
    editorRef.current?.focus();
    document.execCommand('insertText', false, emoji);
    setShowEmojiPicker(false);
  };

  const handleSend = async () => {
    if (!composeTo.trim() || !composeSubject.trim()) {
      showToast({ title: 'Missing Fields', message: 'Recipient and subject are required.', type: 'error' });
      return;
    }
    const savedBody = editorRef.current?.innerText?.trim() ?? '';
    setSending(true);
    const result = await sendEmail({ to: composeTo, subject: composeSubject, body: savedBody });
    setSending(false);
    if (!result.ok) {
      // Keep the draft open so nothing is lost.
      showToast({ title: 'Not sent', message: result.message, type: 'error' });
      return;
    }
    showToast({ title: 'Message sent', message: `To: ${composeTo} • ${result.message}`, type: result.failed?.length ? 'info' : 'success' });
    setShowComposer(false);
    setComposeTo('');
    setComposeSubject('');
    setAttachments([]);
    setShowEmojiPicker(false);
    if (editorRef.current) editorRef.current.innerHTML = '';
    void load(activeFolder, true);
  };

  const handleQuickReply = () => {
    if (!selectedEmail) return;
    setComposeTo(selectedEmail.fromEmail);
    setComposeSubject(`Re: ${selectedEmail.subject}`);
    setShowComposer(true);
    // Set editor content after render
    setTimeout(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = `<br><br><blockquote style="border-left:3px solid #cbd5e1;padding-left:12px;color:#64748b;margin:8px 0;">On ${formatFullDate(selectedEmail.timestamp)}, ${selectedEmail.from} wrote:<br>${selectedEmail.body.split('\n')[0]}</blockquote>`;
      }
    }, 50);
  };

  return (
    <div className="flex h-[calc(100vh-7rem)] gap-0 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* ── Folder Sidebar ── */}
      <div className="w-56 flex-shrink-0 border-r border-slate-200 bg-slate-50 p-3 space-y-0.5 overflow-y-auto">
        <button onClick={() => setShowComposer(true)} className="w-full py-2.5 mb-3 bg-aims-navy text-white text-sm font-bold rounded-full hover:bg-aims-navy/90 transition-colors flex items-center justify-center gap-2 shadow-md">
          <span className="material-symbols-outlined text-[18px] text-white">edit</span><span className="text-white">Compose</span>
        </button>
        {FOLDERS.map((f) => (
          <button key={f.key} onClick={() => { setActiveFolder(f.key); setSelectedEmail(null); }} className={cn('w-full flex items-center gap-3 px-4 py-2 rounded-r-full text-sm font-medium transition-colors', activeFolder === f.key ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-200/50')}>
            <span className="material-symbols-outlined text-[20px]">{f.icon}</span>
            <span className="flex-1 text-left">{f.label}</span>
            {f.key === 'inbox' && unreadCount > 0 && <span className="text-xs font-bold text-blue-700">{unreadCount}</span>}
          </button>
        ))}
        <p className="pt-3 mt-3 border-t border-slate-200 px-4 text-[11px] leading-4 text-slate-400">
          Messages are saved in AIMS and also emailed to every recipient. Replies to those emails go to the sender’s own inbox.
        </p>
      </div>

      {/* ── Message List ── */}
      <div className={cn('flex-shrink-0 border-r border-slate-200 flex flex-col', selectedEmail ? 'w-96' : 'flex-1')}>
        <div className="p-3 border-b border-slate-200">
          <div className="relative">
            <span className="material-symbols-outlined text-slate-400 text-[18px] absolute left-3 top-1/2 -translate-y-1/2">search</span>
            <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search mail (from:, subject:, label:, has:attachment)…" className="w-full text-sm border border-slate-200 rounded-lg pl-10 pr-3 py-2 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-colors" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {!apiEnabled && <p className="text-sm text-slate-400 text-center py-12">Mail needs the AIMS server.</p>}
          {loadError && (
            <div className="text-center py-12">
              <p className="text-sm text-red-600">Could not load mail: {loadError}</p>
              <button onClick={() => void load(activeFolder)} className="mt-2 text-xs font-bold text-aims-navy hover:underline">Try again</button>
            </div>
          )}
          {apiEnabled && !loadError && loading && emails.length === 0 && <p className="text-sm text-slate-400 text-center py-12">Loading…</p>}
          {apiEnabled && !loadError && !loading && filteredEmails.length === 0 && <p className="text-sm text-slate-400 text-center py-12 italic">No messages here</p>}
          {filteredEmails.map((e) => (
            <div key={e.id} onClick={() => openEmail(e)} className={cn('px-4 py-3 border-b border-slate-100 cursor-pointer transition-colors', selectedEmail?.id === e.id ? 'bg-blue-50 border-l-4 border-l-blue-600' : !e.read ? 'bg-white' : 'bg-slate-50/30', 'hover:bg-slate-50')}>
              <div className="flex items-center justify-between mb-1">
                <span className={cn('text-sm truncate max-w-[220px]', !e.read ? 'font-bold text-slate-900' : 'font-medium text-slate-600')}>{activeFolder === 'sent' ? `To: ${e.to}` : e.from}</span>
                <span className="text-[11px] text-slate-400 flex-shrink-0">{formatDate(e.timestamp)}</span>
              </div>
              <p className={cn('text-sm truncate mb-1', !e.read ? 'font-bold text-slate-800' : 'text-slate-600')}>{e.subject}</p>
              <p className="text-xs text-slate-400 truncate">{e.body.split('\n')[0]}</p>
              <div className="flex items-center gap-2 mt-1.5">
                {e.hasAttachment && <span className="material-symbols-outlined text-[14px] text-slate-400">attach_file</span>}
                {e.starred && <span className="material-symbols-outlined text-[14px] text-yellow-500">star</span>}
                {e.labels.slice(0, 2).map((l) => <span key={l} className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-600 uppercase">{l}</span>)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Reading Pane ── */}
      {selectedEmail && (
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex items-center gap-1 px-4 py-2 border-b border-slate-200">
            <button onClick={() => setSelectedEmail(null)} className="p-2 rounded-full hover:bg-slate-100 text-slate-500"><span className="material-symbols-outlined text-[20px]">arrow_back</span></button>
            {selectedEmail.folder === 'trash' && (
              <button onClick={() => void restoreEmail(selectedEmail)} className="p-2 rounded-full hover:bg-slate-100 text-slate-500" title="Restore"><span className="material-symbols-outlined text-[20px]">restore_from_trash</span></button>
            )}
            <button onClick={() => void removeEmail(selectedEmail.id)} className="p-2 rounded-full hover:bg-slate-100 text-slate-500" title={selectedEmail.folder === 'trash' ? 'Delete for good' : 'Move to Trash'}><span className="material-symbols-outlined text-[20px]">{selectedEmail.folder === 'trash' ? 'delete_forever' : 'delete'}</span></button>
            <div className="ml-auto flex items-center gap-1">
              <button onClick={() => updateEmail(selectedEmail.id, { read: false })} className="p-2 rounded-full hover:bg-slate-100 text-slate-500" title="Mark Unread"><span className="material-symbols-outlined text-[20px]">mark_email_unread</span></button>
              <button onClick={() => updateEmail(selectedEmail.id, { starred: !selectedEmail.starred })} className={cn('p-2 rounded-full hover:bg-slate-100', selectedEmail.starred ? 'text-yellow-500' : 'text-slate-500')} title="Star"><span className="material-symbols-outlined text-[20px]">{selectedEmail.starred ? 'star' : 'star_outline'}</span></button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-6">
            <h2 className="text-xl font-bold text-slate-900 mb-4">{selectedEmail.subject}</h2>
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-full bg-aims-navy text-white flex items-center justify-center text-sm font-bold flex-shrink-0">{selectedEmail.from.split(' ').map((n) => n[0]).join('').slice(0, 2)}</div>
              <div>
                <p className="text-sm font-bold text-slate-900">{selectedEmail.from} <span className="font-normal text-slate-500">&lt;{selectedEmail.fromEmail}&gt;</span></p>
                <p className="text-xs text-slate-500">to {selectedEmail.to}</p>
                <p className="text-xs text-slate-400 mt-0.5">{formatFullDate(selectedEmail.timestamp)}</p>
              </div>
            </div>
            {selectedEmail.labels.length > 0 && <div className="flex gap-1.5 mb-4">{selectedEmail.labels.map((l) => <span key={l} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 uppercase">{l}</span>)}</div>}
            <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap mb-6">{selectedEmail.body}</div>
            {selectedEmail.hasAttachment && (
              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Attachments</p>
                <div className="flex gap-2">
                  <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-100 transition-colors">
                    <span className="material-symbols-outlined text-[20px] text-slate-400">description</span>
                    <div><p className="text-xs font-bold text-slate-900">document.pdf</p><p className="text-[10px] text-slate-400">245 KB</p></div>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="px-6 py-3 border-t border-slate-200 flex gap-2">
            <button onClick={handleQuickReply} className="px-4 py-2 border border-slate-300 text-slate-700 text-sm font-bold rounded-full hover:bg-slate-50 transition-colors flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">reply</span>Reply</button>
            <button onClick={() => { setComposeTo(selectedEmail.fromEmail); setComposeSubject(`Re: ${selectedEmail.subject}`); setShowComposer(true); }} className="px-4 py-2 border border-slate-300 text-slate-700 text-sm font-bold rounded-full hover:bg-slate-50 transition-colors flex items-center gap-1.5"><span className="material-symbols-outlined text-[16px]">forward</span>Forward</button>
          </div>
        </div>
      )}

      {/* ── FULL-WINDOW COMPOSE OVERLAY ── */}
      {showComposer && (
        <div className="fixed inset-0 z-50 bg-black/20 backdrop-blur-[1px] flex items-end justify-center sm:items-center">
          <div className="bg-white rounded-t-xl sm:rounded-xl shadow-2xl w-full sm:max-w-2xl sm:mx-4 flex flex-col max-h-[90vh] sm:max-h-[80vh] animate-in slide-in-from-bottom-4 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-slate-200 rounded-t-xl">
              <h3 className="text-sm font-bold text-slate-900">New Message</h3>
              <button onClick={() => setShowComposer(false)} className="p-1 rounded hover:bg-slate-100 text-slate-900 hover:text-[#0F6B3E]"><span className="material-symbols-outlined text-[18px]">close</span></button>
            </div>

            {/* Fields */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <AutocompleteEmailInput label={<span className="font-bold text-slate-700">To</span>} value={composeTo} onChange={setComposeTo} contacts={contacts} />
              <p className="-mt-1 text-[11px] text-slate-400">Separate several addresses with commas (up to 20).</p>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Subject</label>
                <input type="text" value={composeSubject} onChange={(e) => setComposeSubject(e.target.value)} placeholder="Subject" className="w-full text-sm border border-slate-300 rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-bold" />
              </div>

              {/* ── Formatting Toolbar (FUNCTIONAL) ── */}
              <div className="flex items-center gap-0.5 border border-slate-200 rounded-lg px-1.5 py-1 bg-slate-50 flex-wrap">
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('bold'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-700 font-bold text-sm min-w-[28px]" title="Bold (Ctrl+B)">B</button>
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('italic'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-700 italic text-sm min-w-[28px]" title="Italic (Ctrl+I)">I</button>
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('underline'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-700 underline text-sm min-w-[28px]" title="Underline (Ctrl+U)">U</button>
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('strikeThrough'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-700 line-through text-sm min-w-[28px]" title="Strikethrough">S</button>
                <div className="w-px h-5 bg-slate-300 mx-1" />
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('insertUnorderedList'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-600" title="Bullet List"><span className="material-symbols-outlined text-[18px]">format_list_bulleted</span></button>
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('insertOrderedList'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-600" title="Numbered List"><span className="material-symbols-outlined text-[18px]">format_list_numbered</span></button>
                <div className="w-px h-5 bg-slate-300 mx-1" />
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('createLink', prompt('Enter URL:') || ''); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-600" title="Insert Link"><span className="material-symbols-outlined text-[18px]">link</span></button>
                <div className="relative">
                  <button onMouseDown={(e) => { e.preventDefault(); setShowEmojiPicker(!showEmojiPicker); }} className={cn('p-1.5 rounded hover:bg-slate-200 text-slate-600', showEmojiPicker && 'bg-slate-200')} title="Emoji"><span className="material-symbols-outlined text-[18px]">emoji_emotions</span></button>
                  {showEmojiPicker && (
                    <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-xl p-2 z-50 w-56 grid grid-cols-5 gap-1">
                      {EMOJI_LIST.map((emoji) => (
                        <button key={emoji} onMouseDown={(e) => { e.preventDefault(); insertEmoji(emoji); }} className="w-9 h-9 rounded hover:bg-slate-100 text-lg flex items-center justify-center transition-colors">{emoji}</button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="w-px h-5 bg-slate-300 mx-1" />
                <button onMouseDown={(e) => { e.preventDefault(); execFormat('removeFormat'); }} className="p-1.5 rounded hover:bg-slate-200 text-slate-600" title="Clear Formatting"><span className="material-symbols-outlined text-[18px]">format_clear</span></button>
              </div>

              {/* Hidden file input for attachments */}
              <input ref={fileInputRef} type="file" multiple onChange={handleFileAttach} className="hidden" />

              {/* ── Rich Text Editor (contentEditable) ── */}
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                className="w-full min-h-[200px] max-h-[400px] overflow-y-auto text-sm border border-slate-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                style={{ lineHeight: '1.6' }}
                data-placeholder="Write your message…"
              />

              {/* Attachment Chips */}
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att, i) => (
                    <div key={i} className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-lg">
                      <span className="material-symbols-outlined text-[16px] text-blue-500">attach_file</span>
                      <div>
                        <p className="text-xs font-bold text-slate-900">{att.name}</p>
                        <p className="text-[10px] text-slate-500">{att.size}</p>
                      </div>
                      <button onClick={() => removeAttachment(i)} className="ml-1 text-slate-400 hover:text-red-500"><span className="material-symbols-outlined text-[14px]">close</span></button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between bg-slate-50 rounded-b-xl">
              <span className="text-[10px] text-slate-400">Sending as {user?.name} ({user?.email})</span>
              <div className="flex items-center gap-2">
                <button onClick={() => setShowComposer(false)} className="px-4 py-2 text-sm font-bold text-slate-500 hover:text-slate-700">Discard</button>
                <button onClick={() => void handleSend()} disabled={sending} className="px-6 py-2 bg-blue-600 text-white text-sm font-bold rounded-full hover:bg-blue-700 transition-colors shadow-md flex items-center gap-1.5 disabled:opacity-60">{sending ? 'Sending…' : 'Send'}<span className="material-symbols-outlined text-[16px]">send</span></button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}