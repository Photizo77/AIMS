// src/lib/sync.ts
// ============================================================
// AIMS — server sync engine (Phase 1).
// Bridges the unified browser storage layer to the AIMS backend
// /collections/:key API. Sync is OPT-IN per domain (default OFF) and only
// runs for API-authenticated sessions.
//
//   Push : saveJSON() in storage.ts dispatches SYNC_SAVE_EVENT → this module
//          debounces a PUT /collections/:key (whole-array replace).
//   Pull : pullEnabledDomains() on API login, and explicit restore/backup
//          from Settings → Data Vault.
//   Guard: PUTs carry baseUpdatedAt; a 409 conflict surfaces as
//          SYNC_CONFLICT_EVENT → UI offers pull / overwrite / stop syncing.
// ============================================================

import {
  STORAGE_KEYS,
  DATA_CHANGED_EVENT,
  reloadStore,
  loadJSON,
  demoMode,
  setDemoMode,
} from '@/lib/storage';
import { merge3 } from '@/lib/merge3';
import { apiEnabled, apiRequest, getToken } from '@/lib/api';

// ── Events ──
export const SYNC_CONFLICT_EVENT = 'aims:sync-conflict';
export interface SyncConflictDetail { key: string; serverUpdatedAt?: string | null; }

const TOGGLES_KEY = 'aims_sync_toggles';
const META_KEY = 'aims_sync_meta';

// ── Labels for the Settings panel ──
export const SYNCABLE_LABELS: Record<string, string> = {
  grants: 'Grants',
  projects: 'Innovations',
  finance: 'Finance',
  requisitions: 'Requisitions',
  proposals: 'Proposals',
  compliance: 'Compliance vault',
  notifications: 'Notifications',
  feed: 'Feed',
  employees: 'People directory',
  hrDocs: 'HR documents',
  docsLibrary: 'Document library',
  inventory: 'Inventory',
  attendanceRegister: 'Attendance register',
  leave: 'Leave',
  offboarding: 'Offboarding',
  userOps: 'User operations',
  crm: 'CRM contacts',
  contracts: 'Contracts',
  flags: 'Flags',
  formSubmissions: 'Form submissions',
};

/** Storage-key names that are data domains (excludes UI state + per-user attendance prefix). */
const EXCLUDED = new Set(['fab', 'sidebar', 'attendancePrefix']);
export const SYNCABLE_NAMES: string[] = Object.keys(STORAGE_KEYS).filter((n) => !EXCLUDED.has(n));

/** Map a syncable name to its full storage key value, e.g. 'grants' → 'aims_grants'. */
export function storageKeyFor(name: string): string {
  return STORAGE_KEYS[name as keyof typeof STORAGE_KEYS] ?? name;
}

// ── Toggles (per-domain, default ON) ──
// With a live backend the server database is the source of truth, so every
// domain syncs unless someone explicitly switched it off (stored as false).
interface Toggles { [name: string]: boolean | undefined; }

function readToggles(): Toggles {
  try {
    const raw = localStorage.getItem(TOGGLES_KEY);
    return raw ? (JSON.parse(raw) as Toggles) : {};
  } catch { return {}; }
}

function writeToggles(t: Toggles): void {
  try { localStorage.setItem(TOGGLES_KEY, JSON.stringify(t)); } catch { /* ignore */ }
}

export function isSyncEnabled(name: string): boolean {
  return readToggles()[name] !== false;
}

export function setSyncEnabled(name: string, on: boolean): void {
  const t = readToggles();
  if (on) delete t[name]; else t[name] = false;
  writeToggles(t);
}

// ── Sync metadata (server timestamps per domain) ──
export interface SyncMetaEntry {
  serverUpdatedAt?: string;
  lastPushedAt?: string;
  lastPulledAt?: string;
}
type SyncMeta = Record<string, SyncMetaEntry | undefined>;

function readMeta(): SyncMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as SyncMeta) : {};
  } catch { return {}; }
}

function writeMeta(m: SyncMeta): void {
  try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { /* ignore */ }
}

function metaFor(name: string): SyncMetaEntry {
  return readMeta()[name] ?? {};
}

function setMeta(name: string, entry: SyncMetaEntry): void {
  const m = readMeta();
  m[name] = { ...metaFor(name), ...entry };
  writeMeta(m);
}

// ── Local helpers ──
/**
 * A synced domain is either a list of records or one JSON object
 * (e.g. aims_leave = { requests, balances }, aims_finance = { income, ... }).
 */
export type CollectionData = unknown[] | Record<string, unknown>;

export function isCollectionData(v: unknown): v is CollectionData {
  return Array.isArray(v) || (v !== null && typeof v === 'object');
}

function hasContent(v: CollectionData | null): boolean {
  if (!v) return false;
  return Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0;
}

export function localRecords(name: string): CollectionData | null {
  const raw = loadJSON<unknown>(storageKeyFor(name), null);
  return isCollectionData(raw) ? raw : null;
}

function writeLocal(name: string, records: CollectionData): void {
  try { localStorage.setItem(storageKeyFor(name), JSON.stringify(records)); } catch { /* ignore */ }
  reloadStore(storageKeyFor(name));
  try { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { key: storageKeyFor(name) } })); } catch { /* ignore */ }
}

const inFlight = new Set<string>();

// The server copy each collection was last in sync with (pull or push) — the
// common ancestor for automatic merges when two saves collide.
const baseCopies: Record<string, CollectionData> = {};
function rememberBase(name: string, records: CollectionData): void {
  try { baseCopies[name] = JSON.parse(JSON.stringify(records)) as CollectionData; } catch { /* ignore */ }
}
const debounce: Record<string, ReturnType<typeof setTimeout>> = {};
const pending: Record<string, CollectionData> = {};

// Pushes are held back until the initial pull for this page load finished.
// Before that, local data may be an empty/default copy (fresh browser, after
// a reset) and pushing it would overwrite the shared database.
let syncReady = false;
export function isSyncReady(): boolean { return syncReady; }

// Domains whose server state is known this page load (pulled, confirmed
// absent, or uploaded). Saves to any other domain are not pushed: if its
// load failed (rate limit, outage) the local copy may be stale or empty and
// must not replace the shared database.
const verified = new Set<string>();

// ── Push ──
export interface PushOutcome {
  name: string;
  ok: boolean;
  conflict?: boolean;
  error?: string;
  serverUpdatedAt?: string | null;
}

function conflictOutcome(base: PushOutcome, name: string, res: { error?: string; detail?: unknown }): PushOutcome {
  const detail = res.detail as { serverUpdatedAt?: string } | null | undefined;
  const serverUpdatedAt = detail?.serverUpdatedAt ?? null;
  try {
    window.dispatchEvent(new CustomEvent<SyncConflictDetail>(SYNC_CONFLICT_EVENT, { detail: { key: name, serverUpdatedAt } }));
  } catch { /* ignore */ }
  return { ...base, conflict: true, error: res.error, serverUpdatedAt };
}

/** PUT the whole collection (atomic replace) with optimistic concurrency; merges and retries on a clash. */
export async function pushRecords(
  name: string,
  records: CollectionData,
  opts: { force?: boolean } = {}
): Promise<PushOutcome> {
  const base: PushOutcome = { name, ok: false };
  if (!apiEnabled || !getToken()) return { ...base, error: 'Not connected to the AIMS server' };
  if (inFlight.has(name)) return { ...base, error: 'Already syncing' };

  inFlight.add(name);
  try {
    let toSend = records;
    for (let attempt = 0; attempt < 3; attempt++) {
      const entry = metaFor(name);
      const res = await apiRequest<{ name: string; records: CollectionData; updatedAt: string }>(
        `/collections/${encodeURIComponent(storageKeyFor(name))}`,
        {
          method: 'PUT',
          auth: true,
          body: {
            records: toSend,
            baseUpdatedAt: entry.serverUpdatedAt ?? undefined,
            force: opts.force === true ? true : undefined,
          },
        }
      );

      if (res.ok) {
        const now = new Date().toISOString();
        setMeta(name, { serverUpdatedAt: res.data.updatedAt, lastPushedAt: now });
        rememberBase(name, toSend);
        return { ...base, ok: true, serverUpdatedAt: res.data.updatedAt };
      }

      if (res.status !== 409 || opts.force) {
        if (res.status === 409) return conflictOutcome(base, name, res);
        return { ...base, error: res.error };
      }

      // Someone else saved first: merge their copy with ours and try again.
      const server = await apiRequest<{ name: string; records: CollectionData; updatedAt: string }>(
        `/collections/${encodeURIComponent(storageKeyFor(name))}`,
        { auth: true }
      );
      if (!server.ok || !isCollectionData(server.data.records)) return conflictOutcome(base, name, res);
      const merged = merge3(baseCopies[name], toSend, server.data.records);
      if (!isCollectionData(merged)) return conflictOutcome(base, name, res);
      rememberBase(name, server.data.records);
      setMeta(name, { serverUpdatedAt: server.data.updatedAt, lastPulledAt: new Date().toISOString() });
      writeLocal(name, merged); // the service reloads, so the next save builds on the merge
      toSend = merged;
    }
    return { ...base, conflict: true, error: 'Too many people saving at once — try again in a moment.' };
  } finally {
    inFlight.delete(name);
  }
}

/** Debounced push triggered by saveJSON events (ignored until the initial pull is done). */
export function queuePush(name: string, records: CollectionData): void {
  if (!syncReady || !verified.has(name)) return;
  pending[name] = records;
  if (debounce[name]) clearTimeout(debounce[name]);
  debounce[name] = setTimeout(() => {
    delete debounce[name];
    const recs = pending[name];
    delete pending[name];
    if (recs) pushRecords(name, recs).catch(() => { /* handled inside */ });
  }, 800);
}

/** Push every queued save right now (tab hidden / closing). */
export function flushPending(): void {
  for (const name of Object.keys(pending)) {
    if (debounce[name]) { clearTimeout(debounce[name]); delete debounce[name]; }
    const recs = pending[name];
    delete pending[name];
    if (recs) pushRecords(name, recs).catch(() => { /* handled inside */ });
  }
}

export function hasPendingPushes(): boolean {
  return Object.keys(pending).length > 0 || inFlight.size > 0;
}

// ── Pull ──
export interface PullOutcome { name: string; pulled: boolean; error?: string; }

/** Pull one domain from the server (404 = no copy yet → not pulled). */
export async function pullDomain(name: string): Promise<PullOutcome> {
  if (!apiEnabled || !getToken()) return { name, pulled: false, error: 'Not connected' };
  const res = await apiRequest<{ name: string; records: CollectionData; updatedAt: string }>(
    `/collections/${encodeURIComponent(storageKeyFor(name))}`,
    { auth: true }
  );
  if (res.ok) {
    writeLocal(name, res.data.records);
    rememberBase(name, res.data.records);
    setMeta(name, { serverUpdatedAt: res.data.updatedAt, lastPulledAt: new Date().toISOString() });
    verified.add(name);
    return { name, pulled: true };
  }
  // 404 = no server copy yet — nothing to pull (not an error)
  return { name, pulled: false, error: res.status === 404 ? undefined : res.error };
}

// ── Server-first startup sync ──
export interface InitialSyncResult {
  /** Domains whose local copy was replaced by the server copy */
  changed: string[];
  /** Domains first uploaded from this browser (server had no copy yet) */
  uploaded: string[];
  errors: string[];
}

/**
 * Run once per page load for an API session. The server copy always wins:
 *  - server has the collection  → replace the local copy if it differs
 *  - server has none (404)      → upload this browser's records (one-time
 *                                 migration of existing browser data)
 *  - 403 (restricted, e.g. HR)  → drop any local copy this user shouldn't hold
 * Pushes are enabled only after this finishes.
 * @param extraNames raw storage keys to include (e.g. the user's own aims_attendance_<id>)
 */
export async function initialSync(extraNames: string[] = []): Promise<InitialSyncResult> {
  const out: InitialSyncResult = { changed: [], uploaded: [], errors: [] };
  if (!apiEnabled || !getToken()) { syncReady = true; return out; }

  // A browser that previously loaded the sample dataset holds demo records.
  // They must never reach the shared database: the server copy replaces them
  // where one exists, and domains with no server copy are cleared locally.
  const hadDemo = demoMode();
  if (hadDemo) setDemoMode(false);

  const names = [...SYNCABLE_NAMES.filter((n) => isSyncEnabled(n)), ...extraNames];

  // ── Fast path: every domain in ONE request ──
  // Each domain used to be its own GET /collections/:name. On a link with
  // ~0.5 s of latency that is twenty round trips before the app is usable,
  // which is what made startup look stuck. GET /collections?data=1 returns
  // them all in a single query.
  const bulk = await apiRequest<{
    collections: { name: string; records: unknown; updatedAt: string }[];
    denied?: string[];
    missing?: string[];
  }>(`/collections?data=1&names=${encodeURIComponent(names.map(storageKeyFor).join(','))}`, { auth: true });

  if (bulk.ok && Array.isArray(bulk.data?.collections)) {
    const rows = new Map(bulk.data.collections.map((c) => [c.name, c]));
    const denied = new Set(bulk.data.denied ?? []);
    const missing = new Set(bulk.data.missing ?? []);

    for (const name of names) {
      const key = storageKeyFor(name);
      const row = rows.get(key);
      if (row) {
        const server: CollectionData = isCollectionData(row.records) ? row.records : [];
        const local = localRecords(name);
        if (JSON.stringify(local ?? []) !== JSON.stringify(server)) {
          writeLocal(name, server);
          out.changed.push(name);
        }
        rememberBase(name, server);
        setMeta(name, { serverUpdatedAt: row.updatedAt, lastPulledAt: new Date().toISOString() });
        verified.add(name);
        continue;
      }
      if (denied.has(key)) {
        // Restricted for this role: drop any local copy the browser still holds.
        if (localRecords(name) !== null) {
          try { localStorage.removeItem(key); } catch { /* ignore */ }
          out.changed.push(name);
        }
        continue;
      }
      if (missing.has(key)) {
        // No server copy yet.
        verified.add(name);
        const local = localRecords(name);
        if (hadDemo) {
          if (local !== null) {
            try { localStorage.removeItem(key); } catch { /* ignore */ }
            out.changed.push(name);
          }
          continue;
        }
        if (hasContent(local)) {
          const pushed = await pushRecords(name, local as CollectionData);
          if (pushed.ok) out.uploaded.push(name);
          else out.errors.push(`${name}: ${pushed.error ?? 'upload failed'}`);
        }
        continue;
      }
      // The server answered but said nothing about this domain: leave it
      // unverified so a save is never pushed over an unknown server copy.
      out.errors.push(`${name}: not in the bulk response`);
    }

    syncReady = true;
    return out;
  }

  // ── Fallback: one request per domain ──
  // Reached when the bulk read is unavailable (older API, 5xx, timeout) —
  // startup must still work, just slower.
  await Promise.all(names.map(async (name) => {
    const key = storageKeyFor(name);
    const res = await apiRequest<{ name: string; records: CollectionData; updatedAt: string }>(
      `/collections/${encodeURIComponent(key)}`,
      { auth: true }
    );
    if (res.ok) {
      const server: CollectionData = isCollectionData(res.data.records) ? res.data.records : [];
      const local = localRecords(name);
      if (JSON.stringify(local ?? []) !== JSON.stringify(server)) {
        writeLocal(name, server);
        out.changed.push(name);
      }
      rememberBase(name, server);
      setMeta(name, { serverUpdatedAt: res.data.updatedAt, lastPulledAt: new Date().toISOString() });
      verified.add(name);
      return;
    }
    if (res.status === 404) {
      verified.add(name);
      const local = localRecords(name);
      if (hadDemo) {
        if (local !== null) {
          try { localStorage.removeItem(key); } catch { /* ignore */ }
          out.changed.push(name);
        }
        return;
      }
      if (hasContent(local)) {
        const pushed = await pushRecords(name, local as CollectionData);
        if (pushed.ok) out.uploaded.push(name);
        else out.errors.push(`${name}: ${pushed.error ?? 'upload failed'}`);
      }
      return;
    }
    if (res.status === 403) {
      if (localRecords(name) !== null) {
        try { localStorage.removeItem(key); } catch { /* ignore */ }
        out.changed.push(name);
      }
      return;
    }
    out.errors.push(`${name}: ${res.error}`);
  }));

  syncReady = true;
  return out;
}

/**
 * Cheap check for colleagues' edits: compares the server's collection list
 * timestamps with what this browser last saw. Returns names with newer data.
 */
export async function checkRemoteUpdates(extraNames: string[] = []): Promise<string[]> {
  if (!apiEnabled || !getToken() || !syncReady) return [];
  const res = await apiRequest<{ collections: { name: string; updated_at: string }[] }>('/collections', { auth: true });
  if (!res.ok) return [];
  const tracked = new Map<string, string>();
  for (const n of [...SYNCABLE_NAMES.filter((x) => isSyncEnabled(x)), ...extraNames]) tracked.set(storageKeyFor(n), n);
  const newer: string[] = [];
  for (const row of res.data.collections ?? []) {
    const name = tracked.get(row.name);
    if (!name) continue;
    const seen = metaFor(name).serverUpdatedAt;
    if (!seen || new Date(row.updated_at).getTime() > new Date(seen).getTime()) newer.push(name);
  }
  return newer;
}

/**
 * Pull every enabled domain. A domain is pulled when:
 *  - the browser has no local copy, OR
 *  - the server copy is newer than the last successful push from this browser
 *    (someone else edited it), OR
 *  - restoreAll() / explicit pull is requested.
 */
export async function pullEnabledDomains(): Promise<string[]> {
  if (!apiEnabled || !getToken()) return [];
  const changed: string[] = [];
  for (const name of SYNCABLE_NAMES) {
    if (!isSyncEnabled(name)) continue;
    const local = localRecords(name);
    const entry = metaFor(name);
    const shouldPull =
      local === null || local.length === 0
        ? true
        : Boolean(entry.serverUpdatedAt && entry.lastPushedAt && entry.serverUpdatedAt > entry.lastPushedAt);
    if (!shouldPull) continue;
    const out = await pullDomain(name);
    if (out.pulled) changed.push(name);
  }
  return changed;
}

/** Restore every syncable domain from the server (Data Vault → Restore). */
export async function restoreAllFromServer(): Promise<{ restored: string[]; errors: string[] }> {
  const restored: string[] = [];
  const errors: string[] = [];
  for (const name of SYNCABLE_NAMES) {
    const out = await pullDomain(name);
    if (out.pulled) restored.push(name);
    else if (out.error) errors.push(`${name}: ${out.error}`);
  }
  return { restored, errors };
}

/** Back up every syncable domain with local data to the server (Data Vault → Backup). */
export async function backupAllToServer(): Promise<{ pushed: string[]; conflicts: string[]; errors: string[] }> {
  const pushed: string[] = [];
  const conflicts: string[] = [];
  const errors: string[] = [];
  for (const name of SYNCABLE_NAMES) {
    const records = localRecords(name);
    if (!records || records.length === 0) continue;
    const out = await pushRecords(name, records);
    if (out.ok) pushed.push(name);
    else if (out.conflict) conflicts.push(name);
    else errors.push(`${name}: ${out.error ?? 'failed'}`);
  }
  return { pushed, conflicts, errors };
}
