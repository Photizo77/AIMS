// src/pages/AIAssistant.tsx
import { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { useNotifications } from '@/context/NotificationContext';
import { functionHeaders } from '@/lib/api';
import { executiveBrief, answerQuery } from '@/lib/aiEngine';
import { grantService } from '@/services/grantService';
import { innovationService } from '@/services/innovationService';
import { listDocs } from '@/services/docService';
import { requisitions as liveRequisitions } from '@/services/requisitionService';

type ModelId = 'claude' | 'kimi3' | 'qwen';
type ModeId = 'grant_writing' | 'general' | 'research';
type ContextType = 'grant' | 'document' | 'requisition' | 'research' | 'innovation';

interface Model { id: ModelId; name: string; vendor: string; description: string; icon: string; }
interface Mode { id: ModeId; name: string; description: string; icon: string; tone: string; }

const MODELS: Model[] = [
  { id: 'claude', name: 'Claude 3.5 Sonnet', vendor: 'Anthropic', description: 'Best for long-form narratives & compliance', icon: 'auto_awesome' },
  { id: 'kimi3', name: 'Kimi-3', vendor: 'Moonshot', description: 'Strong at multilingual content & synthesis', icon: 'translate' },
  { id: 'qwen', name: 'Qwen 2.5', vendor: 'Alibaba', description: 'Fast responses for quick research', icon: 'bolt' },
];

const MODES: Mode[] = [
  { id: 'grant_writing', name: 'Grant Writing', description: 'Institutional tone, pulls grant context, funder-aligned', icon: 'volunteer_activism', tone: 'formal' },
  { id: 'general', name: 'General', description: 'Versatile assistant for any task', icon: 'chat', tone: 'neutral' },
  { id: 'research', name: 'Research Assistant', description: 'Deep analysis, citations, literature review', icon: 'science', tone: 'academic' },
];

interface Attachment {
  type: 'file' | 'url' | 'context';
  name: string;
  content?: string;
  module?: ContextType;
  size?: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachments?: Attachment[];
}

interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  mode: ModeId;
}

interface ContextItem { type: ContextType; id: string; name: string; module: string; description: string }

/** Real AIMS records the user can attach as context — nothing invented. */
function contextItems(): ContextItem[] {
  const ugx = (n: number) => `UGX ${(n / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 })}M`;
  return [
    ...grantService.getCurrentGrants().slice(0, 15).map((g) => ({ type: 'grant' as ContextType, id: g.id, name: g.title, module: 'Grants', description: `${g.funder} · ${g.stage} · due ${g.deadline}` })),
    ...listDocs().slice(0, 10).map((d) => ({ type: 'document' as ContextType, id: d.id, name: d.title, module: 'Documents', description: `${d.fileType} · ${d.uploadedBy}` })),
    ...liveRequisitions.slice(0, 10).map((r) => ({ type: 'requisition' as ContextType, id: r.id, name: r.title, module: 'Approvals', description: `${ugx(r.amount)} · ${r.status}` })),
    ...innovationService.getAllProjects().slice(0, 10).map((p) => ({ type: 'innovation' as ContextType, id: p.id, name: p.title, module: 'Innovations', description: `${p.stage} · ${p.progressPercent}%` })),
  ];
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.floor((today.getTime() - msgDate.getTime()) / 86400000);
  if (diffDays === 0) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return d.toLocaleDateString('en-GB', { weekday: 'short' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function AIAssistant() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { showToast } = useNotifications();

  // State with localStorage persistence
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    const saved = localStorage.getItem(`ai_conversations_${user?.email ?? 'guest'}`);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });

  const [activeConvId, setActiveConvId] = useState<string | null>(() => {
    const saved = localStorage.getItem(`ai_active_conversation_${user?.email ?? 'guest'}`);
    return saved || null;
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [inputText, setInputText] = useState('');
  const [selectedModel, setSelectedModel] = useState<ModelId>('claude');
  const [selectedMode, setSelectedMode] = useState<ModeId>('grant_writing');
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [showModePicker, setShowModePicker] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [showContextPicker, setShowContextPicker] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isTyping, setIsTyping] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Persist to localStorage
  useEffect(() => {
    const key = user?.email ?? 'guest';
    localStorage.setItem(`ai_conversations_${key}`, JSON.stringify(conversations));
  }, [conversations, user?.email]);

  useEffect(() => {
    const key = user?.email ?? 'guest';
    if (activeConvId) {
      localStorage.setItem(`ai_active_conversation_${key}`, activeConvId);
    }
  }, [activeConvId, user?.email]);

  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;
  const currentModel = MODELS.find((m) => m.id === selectedModel) ?? MODELS[0];
  const currentMode = MODES.find((m) => m.id === selectedMode) ?? MODES[0];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages]);

  useEffect(() => {
    if (renamingId && renameInputRef.current) renameInputRef.current.focus();
  }, [renamingId]);

  const filteredConversations = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = q
      ? conversations.filter((c) =>
          c.title.toLowerCase().includes(q) ||
          c.messages.some((m) => m.content.toLowerCase().includes(q))
        )
      : conversations;
    return filtered.sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [conversations, searchQuery]);

  const pinnedConvs = filteredConversations.filter((c) => c.pinned);
  const otherConvs = filteredConversations.filter((c) => !c.pinned);

  const handleNewChat = () => {
    const newConv: Conversation = {
      id: `c-${Date.now()}`,
      title: 'New conversation',
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pinned: false,
      mode: selectedMode,
    };
    setConversations([newConv, ...conversations]);
    setActiveConvId(newConv.id);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach((file) => {
      const attachment: Attachment = {
        type: 'file',
        name: file.name,
        size: file.size < 1024 * 1024
          ? `${(file.size / 1024).toFixed(0)} KB`
          : `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
      };
      setAttachments((prev) => [...prev, attachment]);
      showToast({ title: 'File attached', message: file.name, type: 'success' });
    });

    e.target.value = '';
  };

  const handleUrlAttach = () => {
    if (!urlInput.trim()) return;
    const attachment: Attachment = {
      type: 'url',
      name: urlInput.trim(),
      content: urlInput.trim(),
    };
    setAttachments((prev) => [...prev, attachment]);
    setUrlInput('');
    setShowUrlInput(false);
    showToast({ title: 'URL attached', message: urlInput.trim(), type: 'success' });
  };

  const handleContextAttach = (item: ContextItem) => {
    const attachment: Attachment = {
      type: 'context',
      name: item.name,
      module: item.type,
      content: `${item.module}: ${item.description}`,
    };
    setAttachments((prev) => [...prev, attachment]);
    setShowContextPicker(false);
    showToast({ title: 'Context attached', message: item.name, type: 'success' });
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSend = () => {
    if (!inputText.trim() && attachments.length === 0) return;

    let targetConvId = activeConvId;
    if (!targetConvId) {
      const newConv: Conversation = {
        id: `c-${Date.now()}`,
        title: inputText.trim().slice(0, 50) || 'New conversation',
        messages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        pinned: false,
        mode: selectedMode,
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveConvId(newConv.id);
      targetConvId = newConv.id;
    }

    const userMsg: Message = {
      id: `m-${Date.now()}`,
      role: 'user',
      content: inputText.trim() || '(attachment only)',
      timestamp: new Date().toISOString(),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
    };

    const sendTargetId = targetConvId;

    setConversations((prev) =>
      prev.map((c) =>
        c.id === sendTargetId
          ? {
              ...c,
              messages: [...c.messages, userMsg],
              updatedAt: new Date().toISOString(),
              title: c.messages.length === 0 && inputText.trim() ? inputText.trim().slice(0, 50) : c.title,
            }
          : c
      )
    );
    setInputText('');
    setAttachments([]);
    setIsTyping(true);

    // Ask the AI service, with the conversation so far, so replies follow the thread.
    const history = (conversations.find((c) => c.id === sendTargetId)?.messages ?? []).slice(-12);
    const withAttachments = (m: Message) =>
      m.attachments && m.attachments.length > 0
        ? `${m.content}\n\n[Attached: ${m.attachments.map((x) => `${x.name}${x.content && x.content !== x.name ? ` — ${x.content.slice(0, 1500)}` : ''}`).join('; ')}]`
        : m.content;
    const payload = [...history, userMsg].map((m) => ({ role: m.role, content: withAttachments(m) }));
    const finish = (content: string) => {
      const aiMsg: Message = { id: `m-${Date.now() + 1}`, role: 'assistant', content, timestamp: new Date().toISOString() };
      setConversations((prev) =>
        prev.map((c) => (c.id === sendTargetId ? { ...c, messages: [...c.messages, aiMsg], updatedAt: new Date().toISOString() } : c))
      );
      setIsTyping(false);
    };
    fetch('/api/chat', {
      method: 'POST',
      headers: functionHeaders(),
      body: JSON.stringify({ model: 'deepseek-chat', messages: payload, systemPrompt: buildSystemPrompt(selectedMode, user?.name ?? '', user?.role ?? '') }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || typeof data.reply !== 'string' || !data.reply.trim()) throw new Error(data.error || `HTTP ${res.status}`);
        finish(data.reply.trim());
      })
      .catch(() => finish(offlineReply(userMsg.content)));
  };

  const togglePin = (id: string) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)));
  };

  const deleteConversation = (id: string) => {
    const remaining = conversations.filter((c) => c.id !== id);
    setConversations(remaining);
    if (activeConvId === id) setActiveConvId(remaining[0]?.id ?? null);
  };

  const startRename = (conv: Conversation) => {
    setRenamingId(conv.id);
    setRenameValue(conv.title);
  };

  const commitRename = () => {
    if (renamingId && renameValue.trim()) {
      setConversations((prev) => prev.map((c) => (c.id === renamingId ? { ...c, title: renameValue.trim() } : c)));
    }
    setRenamingId(null);
    setRenameValue('');
  };

  if (!user) return <div className="p-8 text-center text-slate-500">Loading…</div>;

  return (
    <div className="h-[calc(100vh-7rem)] bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex">
      {/* ── LEFT SIDEBAR ── */}
      <div
        className={cn(
          'flex-shrink-0 bg-slate-50 border-r border-slate-200 flex flex-col transition-all duration-200',
          sidebarOpen ? 'w-72' : 'w-0 overflow-hidden'
        )}
      >
        <div className="p-3 border-b border-slate-200">
          <button
            onClick={handleNewChat}
            className="w-full py-2.5 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#1e5019] transition-colors flex items-center justify-center gap-2 shadow-sm"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>New Chat
          </button>
          <div className="relative mt-2">
            <span className="material-symbols-outlined text-slate-400 text-[16px] absolute left-2.5 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search conversations…"
              className="w-full text-xs border border-slate-200 rounded-lg pl-8 pr-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-[#0F6B3E]/30"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
          {pinnedConvs.length > 0 && (
            <div>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 mb-1 flex items-center gap-1">
                <span className="material-symbols-outlined text-[12px]">push_pin</span>Pinned
              </p>
              <div className="space-y-0.5">
                {pinnedConvs.map((c) => (
                  <ConversationItem
                    key={c.id}
                    conv={c}
                    isActive={c.id === activeConvId}
                    isRenaming={renamingId === c.id}
                    renameValue={renameValue}
                    renameInputRef={renameInputRef}
                    onSelect={() => setActiveConvId(c.id)}
                    onRenameChange={setRenameValue}
                    onRenameCommit={commitRename}
                    onRenameStart={() => startRename(c)}
                    onTogglePin={() => togglePin(c.id)}
                    onDelete={() => deleteConversation(c.id)}
                  />
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 mb-1">Recent</p>
            <div className="space-y-0.5">
              {otherConvs.length === 0 && <p className="text-xs text-slate-400 italic px-2 py-4 text-center">No conversations</p>}
              {otherConvs.map((c) => (
                <ConversationItem
                  key={c.id}
                  conv={c}
                  isActive={c.id === activeConvId}
                  isRenaming={renamingId === c.id}
                  renameValue={renameValue}
                  renameInputRef={renameInputRef}
                  onSelect={() => setActiveConvId(c.id)}
                  onRenameChange={setRenameValue}
                  onRenameCommit={commitRename}
                  onRenameStart={() => startRename(c)}
                  onTogglePin={() => togglePin(c.id)}
                  onDelete={() => deleteConversation(c.id)}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Sidebar footer */}
        <div className="p-3 border-t border-slate-200">
          <p className="text-[10px] text-slate-400 text-center mb-2">💡 History persisted across sessions</p>
          <button
            onClick={() => navigate('/grants')}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200/50 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>Back to Grants
          </button>
        </div>
      </div>

      {/* ── MAIN CHAT AREA ── */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
              <span className="material-symbols-outlined text-[20px]">
                {sidebarOpen ? 'left_panel_close' : 'left_panel_open'}
              </span>
            </button>

            {/* Mode selector */}
            <div className="relative">
              <button
                onClick={() => setShowModePicker(!showModePicker)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <span className="material-symbols-outlined text-[#0F6B3E] text-[18px]">{currentMode.icon}</span>
                <span className="text-sm font-bold text-slate-900">{currentMode.name}</span>
                <span className="material-symbols-outlined text-slate-400 text-[16px]">expand_more</span>
              </button>
              {showModePicker && (
                <div className="absolute top-full left-0 mt-1 w-80 bg-white border border-slate-200 rounded-lg shadow-xl z-30 overflow-hidden">
                  {MODES.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setSelectedMode(m.id);
                        setShowModePicker(false);
                      }}
                      className={cn(
                        'w-full flex items-start gap-3 px-3 py-2.5 hover:bg-slate-50 transition-colors text-left',
                        selectedMode === m.id && 'bg-[#0F6B3E]/5'
                      )}
                    >
                      <span
                        className={cn(
                          'material-symbols-outlined text-[20px] mt-0.5',
                          selectedMode === m.id ? 'text-[#0F6B3E]' : 'text-slate-400'
                        )}
                      >
                        {m.icon}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-slate-900">{m.name}</p>
                        <p className="text-[10px] text-slate-500">{m.description}</p>
                      </div>
                      {selectedMode === m.id && <span className="material-symbols-outlined text-[#0F6B3E] text-[18px]">check</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Model selector */}
            <div className="relative">
              <button
                onClick={() => setShowModelPicker(!showModelPicker)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <span className="material-symbols-outlined text-[#0F6B3E] text-[18px]">{currentModel.icon}</span>
                <span className="text-sm font-semibold text-slate-700">{currentModel.name}</span>
                <span className="material-symbols-outlined text-slate-400 text-[16px]">expand_more</span>
              </button>
              {showModelPicker && (
                <div className="absolute top-full left-0 mt-1 w-80 bg-white border border-slate-200 rounded-lg shadow-xl z-30 overflow-hidden">
                  {MODELS.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        setSelectedModel(m.id);
                        setShowModelPicker(false);
                      }}
                      className={cn(
                        'w-full flex items-start gap-3 px-3 py-2.5 hover:bg-slate-50 transition-colors text-left',
                        selectedModel === m.id && 'bg-[#0F6B3E]/5'
                      )}
                    >
                      <span
                        className={cn(
                          'material-symbols-outlined text-[20px] mt-0.5',
                          selectedModel === m.id ? 'text-[#0F6B3E]' : 'text-slate-400'
                        )}
                      >
                        {m.icon}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-slate-900">{m.name}</p>
                        <p className="text-[10px] text-slate-500">{m.vendor} — {m.description}</p>
                      </div>
                      {selectedModel === m.id && <span className="material-symbols-outlined text-[#0F6B3E] text-[18px]">check</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {!activeConv || activeConv.messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <div className="w-16 h-16 rounded-2xl bg-[#0F6B3E]/10 flex items-center justify-center mb-4">
                <span className="material-symbols-outlined text-[#0F6B3E] text-[40px]">smart_toy</span>
              </div>
              <h2 className="text-2xl font-extrabold text-slate-900 mb-1">Grant Assistant</h2>
              <p className="text-sm text-slate-500 mb-6 max-w-md">
                AI-powered drafting, research, and analysis. Attach files, URLs, or context from any module.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-xl w-full">
                {[
                  'Draft a theory of change for my latest proposal',
                  'Review this budget narrative for inconsistencies',
                  'Summarize the funder priorities from this URL',
                  'Generate M&E indicators for this outcome',
                ].map((suggestion, i) => (
                  <button
                    key={i}
                    onClick={() => setInputText(suggestion)}
                    className="text-left text-xs p-3 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 text-slate-700 transition-colors"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeConv.messages.map((msg) => (
                <div key={msg.id} className={cn('flex gap-3', msg.role === 'user' ? 'flex-row-reverse' : 'flex-row')}>
                  <div
                    className={cn(
                      'w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold text-white flex-shrink-0',
                      msg.role === 'user' ? 'bg-slate-700' : 'bg-[#0F6B3E]'
                    )}
                  >
                    {msg.role === 'user' ? (
                      (user?.name ?? '').split(' ').map((n) => n[0]).join('').slice(0, 2) || 'U'
                    ) : (
                      <span className="material-symbols-outlined text-[16px]">smart_toy</span>
                    )}
                  </div>
                  <div className={cn('flex-1 min-w-0', msg.role === 'user' ? 'flex justify-end' : '')}>
                    <div
                      className={cn(
                        'max-w-[85%] inline-block rounded-2xl px-4 py-2.5 text-sm',
                        msg.role === 'user' ? 'bg-[#0F6B3E] text-white rounded-tr-sm' : 'bg-slate-100 text-slate-900 rounded-tl-sm'
                      )}
                    >
                      {/* Attachments */}
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2 space-y-1">
                          {msg.attachments.map((att, i) => (
                            <div
                              key={i}
                              className={cn(
                                'flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs',
                                msg.role === 'user' ? 'bg-white/20' : 'bg-white border border-slate-200'
                              )}
                            >
                              <span className="material-symbols-outlined text-[14px]">
                                {att.type === 'file' ? 'attach_file' : att.type === 'url' ? 'link' : 'description'}
                              </span>
                              <span className="font-semibold truncate">{att.name}</span>
                              {att.size && <span className="text-[10px] opacity-70">({att.size})</span>}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                    </div>
                    <p className={cn('text-[10px] text-slate-400 mt-1', msg.role === 'user' ? 'text-right mr-1' : 'ml-1')}>
                      {formatTime(msg.timestamp)}
                    </p>
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="flex gap-3">
                  <div className="w-8 h-8 rounded-full bg-[#0F6B3E] flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-white text-[16px]">smart_toy</span>
                  </div>
                  <div className="bg-slate-100 rounded-2xl rounded-tl-sm px-4 py-3 inline-flex gap-1">
                    <span className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </>
          )}
        </div>

        {/* Input */}
        <div className="px-5 py-3 border-t border-slate-200 bg-white flex-shrink-0">
          {/* Attachments preview */}
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {attachments.map((att, i) => (
                <div
                  key={i}
                  className="flex items-center gap-2 px-3 py-1.5 bg-[#0F6B3E]/10 border border-[#0F6B3E]/20 rounded-lg group"
                >
                  <span className="material-symbols-outlined text-[#0F6B3E] text-[14px]">
                    {att.type === 'file' ? 'attach_file' : att.type === 'url' ? 'link' : 'description'}
                  </span>
                  <span className="text-xs font-semibold text-slate-700 truncate max-w-[200px]">{att.name}</span>
                  {att.size && <span className="text-[10px] text-slate-500">({att.size})</span>}
                  <button onClick={() => removeAttachment(i)} className="text-slate-400 hover:text-red-500 transition-colors">
                    <span className="material-symbols-outlined text-[14px]">close</span>
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* URL input */}
          {showUrlInput && (
            <div className="mb-2 flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleUrlAttach();
                  if (e.key === 'Escape') {
                    setShowUrlInput(false);
                    setUrlInput('');
                  }
                }}
                placeholder="Paste URL here…"
                className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F6B3E]/30"
                autoFocus
              />
              <button
                onClick={handleUrlAttach}
                className="px-4 py-2 bg-[#0F6B3E] text-white text-sm font-bold rounded-lg hover:bg-[#1e5019] transition-colors"
              >
                Attach
              </button>
              <button
                onClick={() => {
                  setShowUrlInput(false);
                  setUrlInput('');
                }}
                className="px-4 py-2 bg-slate-100 text-slate-600 text-sm font-bold rounded-lg hover:bg-slate-200 transition-colors"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Context picker */}
          {showContextPicker && (
            <div className="mb-2 bg-white border border-slate-200 rounded-lg shadow-xl max-h-80 overflow-y-auto">
              <div className="px-3 py-2 border-b border-slate-100 sticky top-0 bg-white">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                  Attach context from any module
                </p>
              </div>
              {contextItems().map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleContextAttach(item)}
                  className="w-full flex items-start gap-3 px-3 py-2.5 hover:bg-slate-50 transition-colors text-left"
                >
                  <span className="material-symbols-outlined text-[16px] text-slate-400 mt-0.5">
                    {item.type === 'grant' ? 'volunteer_activism' : item.type === 'document' ? 'description' : item.type === 'requisition' ? 'request_quote' : item.type === 'research' ? 'science' : 'lightbulb'}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{item.name}</p>
                    <p className="text-[10px] text-slate-500">
                      {item.module} • {item.description}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-2 focus-within:border-[#0F6B3E] focus-within:ring-2 focus-within:ring-[#0F6B3E]/20 transition-all">
            {/* Attachment buttons */}
            <div className="flex gap-1 flex-shrink-0">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="p-2 rounded-lg hover:bg-slate-200 text-slate-500 transition-colors"
                title="Upload file"
              >
                <span className="material-symbols-outlined text-[18px]">upload_file</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileUpload}
                className="hidden"
                accept=".pdf,.docx,.xlsx,.txt,.png,.jpg,.jpeg"
              />
              <button
                onClick={() => setShowUrlInput(!showUrlInput)}
                className={cn(
                  'p-2 rounded-lg transition-colors',
                  showUrlInput ? 'bg-[#0F6B3E]/10 text-[#0F6B3E]' : 'hover:bg-slate-200 text-slate-500'
                )}
                title="Attach URL"
              >
                <span className="material-symbols-outlined text-[18px]">link</span>
              </button>
              <button
                onClick={() => setShowContextPicker(!showContextPicker)}
                className={cn(
                  'p-2 rounded-lg transition-colors',
                  showContextPicker ? 'bg-[#0F6B3E]/10 text-[#0F6B3E]' : 'hover:bg-slate-200 text-slate-500'
                )}
                title="Attach context from modules"
              >
                <span className="material-symbols-outlined text-[18px]">attach_file</span>
              </button>
            </div>

            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask anything, upload files, or attach context…"
              rows={1}
              className="flex-1 bg-transparent text-sm text-slate-900 px-2 py-1.5 focus:outline-none resize-none max-h-32"
              style={{ minHeight: '36px' }}
            />
            <button
              onClick={handleSend}
              disabled={(!inputText.trim() && attachments.length === 0) || isTyping}
              className={cn(
                'p-2 rounded-full transition-all flex-shrink-0',
                (inputText.trim() || attachments.length > 0) && !isTyping
                  ? 'bg-[#0F6B3E] text-white hover:bg-[#1e5019]'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              )}
            >
              <span className="material-symbols-outlined text-[18px]">arrow_upward</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-400 mt-1.5 text-center">
            💡 Fine-tuned for grant writing • Humanized responses • Persistent history
          </p>
        </div>
      </div>
    </div>
  );
}

// ── Conversation sidebar item ──
function ConversationItem({
  conv,
  isActive,
  isRenaming,
  renameValue,
  renameInputRef,
  onSelect,
  onRenameChange,
  onRenameCommit,
  onRenameStart,
  onTogglePin,
  onDelete,
}: {
  conv: Conversation;
  isActive: boolean;
  isRenaming: boolean;
  renameValue: string;
  renameInputRef: React.LegacyRef<HTMLInputElement>;
  onSelect: () => void;
  onRenameChange: (v: string) => void;
  onRenameCommit: () => void;
  onRenameStart: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={cn(
        'group relative flex items-center gap-1 px-2 py-2 rounded-lg cursor-pointer transition-colors',
        isActive ? 'bg-white border border-slate-200 shadow-sm' : 'hover:bg-white/50'
      )}
    >
      {conv.pinned && <span className="material-symbols-outlined text-[#0F6B3E] text-[12px] flex-shrink-0">push_pin</span>}
      <div className="flex-1 min-w-0" onClick={onSelect}>
        {isRenaming ? (
          <input
            ref={renameInputRef}
            type="text"
            value={renameValue}
            onChange={(e) => onRenameChange(e.target.value)}
            onBlur={onRenameCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onRenameCommit();
              if (e.key === 'Escape') onRenameCommit();
            }}
            className="w-full text-xs bg-white border border-[#0F6B3E] rounded px-1 py-0.5 focus:outline-none"
            autoFocus
          />
        ) : (
          <>
            <p className="text-xs font-semibold text-slate-900 truncate">{conv.title}</p>
            <p className="text-[10px] text-slate-400 truncate">
              {formatDate(conv.updatedAt)} • {conv.messages.length} msg{conv.messages.length !== 1 ? 's' : ''}
            </p>
          </>
        )}
      </div>
      <div
        className={cn(
          'flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity',
          isActive && 'opacity-100'
        )}
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin();
          }}
          className={cn('p-0.5 rounded hover:bg-slate-200/60 transition-colors', conv.pinned && 'text-[#0F6B3E]')}
          title={conv.pinned ? 'Unpin' : 'Pin'}
        >
          <span className="material-symbols-outlined text-[14px]">push_pin</span>
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRenameStart();
          }}
          className="p-0.5 rounded hover:bg-slate-200/60 text-slate-500 transition-colors"
          title="Rename"
        >
          <span className="material-symbols-outlined text-[14px]">edit</span>
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (confirm('Delete this conversation?')) onDelete();
          }}
          className="p-0.5 rounded hover:bg-red-100 text-slate-500 hover:text-red-500 transition-colors"
          title="Delete"
        >
          <span className="material-symbols-outlined text-[14px]">delete</span>
        </button>
      </div>
    </div>
  );
}

// ── How the assistant talks ──
const MODE_GUIDANCE: Record<ModeId, string> = {
  grant_writing: 'Right now you are helping with grant writing: funder-aligned, clear, persuasive institutional prose. When drafting, write the actual text, not a description of it.',
  general: 'Right now you are a general work assistant: planning, writing, summarising, thinking problems through.',
  research: 'Right now you are a research assistant: careful analysis, say how sure you are, and point to sources the user can check. Never invent citations.',
};

function buildSystemPrompt(mode: ModeId, userName: string, role: string): string {
  const brief = executiveBrief().lines.slice(0, 6).map((l) => `- ${l}`).join('\n');
  const firstName = userName.split(' ')[0] || 'there';
  return [
    `You are the AIMS assistant for ARDHI, a Ugandan organisation working on land rights, research, advocacy and innovation. You are talking with ${firstName} (role: ${role.replace(/_/g, ' ').toLowerCase()}).`,
    'Talk like a thoughtful colleague, not a system: warm, plain and direct. Answer the question first, in natural sentences. Use short paragraphs; only use bullet points or headings when the content is genuinely a list or a document. No canned openers ("Great question", "Certainly!"), no sign-offs, no restating the question, no emoji.',
    'Match the length to the question: a quick question gets a couple of sentences, a drafting request gets the full draft. If the request is ambiguous, ask one short clarifying question instead of guessing.',
    'Only state ARDHI figures that appear in the snapshot below or in what the user attached. If you do not know something about ARDHI, say so plainly and suggest where in AIMS to look. Amounts are in Ugandan shillings (UGX) unless stated.',
    MODE_GUIDANCE[mode],
    brief ? `Current AIMS snapshot:\n${brief}` : 'There is no recorded AIMS data yet.',
  ].join('\n\n');
}

/** Used when the AI service cannot be reached: answer from AIMS data, in plain words. */
function offlineReply(question: string): string {
  const answer = answerQuery(question).replace(/^Summary:\n/, '');
  return `I couldn't reach the AI service just now, so here's what I can tell you straight from AIMS:\n\n${answer}\n\nTry again in a moment for a fuller answer.`;
}
