// src/components/sync/SyncEngine.tsx
// ============================================================
// AIMS — sync engine host.
//  • Listens for saveJSON events and debounce-pushes enabled domains.
//  • Server-first: on every page load of an API session it pulls every domain
//    (the database is the source of truth), uploads browser data the server
//    has never seen, and reloads once when the server copy differed.
//  • Polls for colleagues' edits and offers a refresh.
//  • Renders a conflict banner when the server copy changed underneath us
//    (409): Pull server copy / Overwrite with mine / Keep local & stop syncing.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { SYNC_SAVE_EVENT } from '@/lib/storage';
import {
  SYNCABLE_LABELS,
  SYNCABLE_NAMES,
  SYNC_CONFLICT_EVENT,
  isSyncEnabled,
  isSyncReady,
  localRecords,
  isCollectionData,
  pullDomain,
  initialSync,
  checkRemoteUpdates,
  flushPending,
  hasPendingPushes,
  pushRecords,
  queuePush,
  setSyncEnabled,
  storageKeyFor,
  type SyncConflictDetail,
} from '@/lib/sync';

interface ConflictItem {
  name: string;
  serverUpdatedAt?: string | null;
}

export function SyncEngine() {
  const { user, authMode } = useAuth();
  const pulledRef = useRef(false);
  const [conflicts, setConflicts] = useState<ConflictItem[]>([]);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [remoteUpdates, setRemoteUpdates] = useState(false);
  // True until the first server pull of this page load finishes. Edits made
  // before then would be replaced by the server copy, so the UI is covered.
  const [loadingServer, setLoadingServer] = useState(() => !isSyncReady());

  const serverLinked = Boolean(user) && authMode === 'api';
  // The signed-in user's own attendance session state lives under a per-user key.
  const attendanceKey = user ? `aims_attendance_${user.id}` : null;

  // Server-first pull once per page load; reload once when server data replaced local.
  useEffect(() => {
    if (!serverLinked || pulledRef.current) return;
    pulledRef.current = true;
    (async () => {
      const result = await initialSync(attendanceKey ? [attendanceKey] : []);
      if (result.changed.length === 0) { setLoadingServer(false); return; }
      // Services read localStorage when they load — one refresh applies the server copy.
      // Guard against a reload loop if something keeps rewriting local data.
      const LOOP_KEY = 'aims_sync_reload_at';
      let last = 0;
      try { last = Number(sessionStorage.getItem(LOOP_KEY) || 0); } catch { /* ignore */ }
      if (Date.now() - last < 15000) { setLoadingServer(false); return; }
      try { sessionStorage.setItem(LOOP_KEY, String(Date.now())); } catch { /* ignore */ }
      window.location.reload();
    })();
  }, [serverLinked, attendanceKey]);

  // Push on save (debounced) for enabled domains + the user's attendance key.
  useEffect(() => {
    if (!serverLinked) return;
    const onSave = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string; value: unknown }>).detail;
      if (!detail || !isCollectionData(detail.value)) return;
      if (attendanceKey && detail.key === attendanceKey) { queuePush(attendanceKey, detail.value); return; }
      const name = SYNCABLE_NAMES.find((n) => storageKeyFor(n) === detail.key);
      if (!name || !isSyncEnabled(name)) return;
      queuePush(name, detail.value);
    };
    // Don't lose the last edit when the tab is hidden or closed.
    const onHide = () => { if (document.visibilityState === 'hidden') flushPending(); };
    window.addEventListener(SYNC_SAVE_EVENT, onSave);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener(SYNC_SAVE_EVENT, onSave);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushPending);
    };
  }, [serverLinked, attendanceKey]);

  // Every 60s (while the tab is visible) check whether colleagues changed data.
  useEffect(() => {
    if (!serverLinked) return;
    const tick = async () => {
      if (document.visibilityState !== 'visible' || !isSyncReady() || hasPendingPushes()) return;
      const newer = await checkRemoteUpdates(attendanceKey ? [attendanceKey] : []);
      if (newer.length > 0) setRemoteUpdates(true);
    };
    const id = window.setInterval(() => { tick().catch(() => { /* ignore */ }); }, 60000);
    return () => window.clearInterval(id);
  }, [serverLinked, attendanceKey]);

  // Conflict events from pushRecords (409).
  useEffect(() => {
    const onConflict = (e: Event) => {
      const detail = (e as CustomEvent<SyncConflictDetail>).detail;
      if (!detail?.key) return;
      setConflicts((prev) =>
        prev.some((c) => c.name === detail.key) ? prev : [...prev, { name: detail.key, serverUpdatedAt: detail.serverUpdatedAt }]
      );
    };
    window.addEventListener(SYNC_CONFLICT_EVENT, onConflict);
    return () => window.removeEventListener(SYNC_CONFLICT_EVENT, onConflict);
  }, []);

  const handlePull = async (name: string) => {
    setBusyName(name);
    try {
      const out = await pullDomain(name);
      setConflicts((prev) => prev.filter((c) => c.name !== name));
      if (out.pulled) window.location.reload(); // apply server copy
    } finally {
      setBusyName(null);
    }
  };

  const handleOverwrite = async (name: string) => {
    setBusyName(name);
    try {
      const out = await pushRecords(name, localRecords(name) ?? [], { force: true });
      if (out.ok) setConflicts((prev) => prev.filter((c) => c.name !== name));
    } finally {
      setBusyName(null);
    }
  };

  const handleStopSyncing = (name: string) => {
    setSyncEnabled(name, false);
    setConflicts((prev) => prev.filter((c) => c.name !== name));
  };

  if (serverLinked && loadingServer) {
    return (
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-white/80 backdrop-blur-sm">
        <div className="flex items-center gap-3 bg-white border border-slate-200 shadow-xl rounded-2xl px-5 py-4">
          <span className="material-symbols-outlined text-aims-navy text-[22px] animate-spin">progress_activity</span>
          <p className="text-sm font-semibold text-slate-700">Loading your data from the AIMS server…</p>
        </div>
      </div>
    );
  }

  if (conflicts.length === 0 && !remoteUpdates) return null;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[70] w-[min(92vw,560px)] space-y-2">
      {remoteUpdates && conflicts.length === 0 && (
        <div className="bg-white border border-aims-navy/30 shadow-xl rounded-2xl p-3 flex items-center gap-3">
          <span className="material-symbols-outlined text-aims-navy text-[18px]">cloud_sync</span>
          <p className="text-xs text-slate-700 flex-1">Colleagues have updated AIMS data. Refresh to see the latest.</p>
          <button
            onClick={async () => {
              // Pull the changed domains first so the reload shows them straight away.
              const names = await checkRemoteUpdates(attendanceKey ? [attendanceKey] : []);
              for (const n of names) await pullDomain(n);
              window.location.reload();
            }}
            className="text-xs font-bold bg-aims-navy text-white rounded-lg px-3 py-1.5 hover:opacity-90"
          >
            Refresh
          </button>
          <button
            onClick={() => setRemoteUpdates(false)}
            aria-label="Dismiss"
            className="text-slate-400 hover:text-slate-600"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      )}
      {conflicts.map((c) => (
        <div key={c.name} className="bg-white border border-aims-orange/40 shadow-xl rounded-2xl p-4">
          <p className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <span className="material-symbols-outlined text-aims-orange text-[18px]">sync_problem</span>
            Sync conflict — {SYNCABLE_LABELS[c.name] ?? c.name}
          </p>
          <p className="text-xs text-slate-600 mt-1">
            This data changed on the server since you last saved. Choose how to proceed — picking
            &ldquo;Pull&rdquo; discards your unsynced local edits for this domain.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              onClick={() => handlePull(c.name)}
              disabled={busyName === c.name}
              className="text-xs font-bold bg-aims-navy text-white rounded-lg px-3 py-1.5 hover:opacity-90 disabled:opacity-50"
            >
              Pull server copy
            </button>
            <button
              onClick={() => handleOverwrite(c.name)}
              disabled={busyName === c.name}
              className="text-xs font-bold bg-aims-orange text-white rounded-lg px-3 py-1.5 hover:opacity-90 disabled:opacity-50"
            >
              Overwrite with mine
            </button>
            <button
              onClick={() => handleStopSyncing(c.name)}
              className="text-xs font-bold text-slate-600 border border-slate-300 rounded-lg px-3 py-1.5 hover:bg-slate-50"
            >
              Keep local &amp; stop syncing
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
