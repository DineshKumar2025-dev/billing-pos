import { useEffect, useState, useSyncExternalStore } from 'react';
import { clearTable, readOutbox, readRow, upsertRow } from '../data/local/database';
import { apiFetch } from '../data/net/apiClient';
import { beginSyncActivity, endSyncActivity } from './syncActivity';
import { clearInventoryCache, localInventory, syncInventory } from '../pages/inventory/model/InventoryModel';

const API = 'http://127.0.0.1:8000';

let schemaName = '';
let storeId = 0;
let persistEnabled = false;
let hydratePromise: Promise<Record<string, unknown>> | null = null;
let realmPath = '';
const realmListeners = new Set<() => void>();
const pendingSeeds = new Map<string, unknown>();

function publishRealmPath(path: string) {
  realmPath = path;
  realmListeners.forEach(listener => listener());
}

export function useRealmPath() {
  return useSyncExternalStore(
    listener => {
      realmListeners.add(listener);
      return () => realmListeners.delete(listener);
    },
    () => realmPath,
  );
}

export function setStoreContext(schema: string, id: number) {
  const nextSchema = schema || '';
  const nextId = id || 0;
  if (nextSchema !== schemaName || nextId !== storeId) {
    schemaName = nextSchema;
    storeId = nextId;
    hydratePromise = null;
    persistEnabled = false;
    publishRealmPath('');
  }
}

export function enableStorePersist() {
  persistEnabled = true;
  pendingSeeds.forEach((payload, module) => saveStoreModule(module, payload));
  pendingSeeds.clear();
}

export function storePersistEnabled() {
  return persistEnabled && Boolean(schemaName || storeId);
}

export function currentStore() {
  return { schemaName, storeId };
}

function query() {
  return `schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`;
}

export function ensureStoreLoaded() {
  if (!schemaName && !storeId) {
    return Promise.resolve({} as Record<string, unknown>);
  }
  if (!hydratePromise) {
    const schema = schemaName;
    const id = storeId;
    hydratePromise = apiFetch(`${API}/store-data?${query()}`)
      .then(async response => {
        const data = response.ok ? await response.json() : {};
        upsertRow('StoreData', { id: `${schema}:${id}`, payload: data });
        return data as Record<string, unknown>;
      })
      .catch(() => ({}));
  }
  return hydratePromise;
}

export function resetStoreCache() {
  schemaName = '';
  storeId = 0;
  persistEnabled = false;
  hydratePromise = null;
  pendingSeeds.clear();
  clearTable('StoreData');
  clearInventoryCache();
  recordInflight.clear();
  recordFreshUntil.clear();
  recordStamps = {};
  snapshotJob = null;
  publishRealmPath('');
}

const RECORD_MODULES = [
  'staff',
  'expenses',
  'purchases',
  'refunds',
  'shifts',
  'day-closing',
  'reports',
  'reports-summary',
  'loyalty',
  'dashboard-orders',
  'dashboard-stock',
  'dashboard-summary',
  'dashboard-glance',
  'home-stats',
  'home-bills',
  'orders',
  'payments',
  'bill-categories',
  'bill-products',
];

type RecordSnapshot = {
  modules?: Record<string, unknown>;
  stamps?: Record<string, string>;
};

const recordInflight = new Map<string, Promise<unknown[]>>();
const recordFreshUntil = new Map<string, number>();
let recordStamps: Record<string, string> = {};
let snapshotJob: Promise<void> | null = null;
const FRESH_MS = 30000;

function stampKey() {
  return `stamps:${schemaName}:${storeId}`;
}

function loadStamps() {
  const saved = readRow<{ id: string; stamps?: Record<string, string> }>('AppRecords', stampKey());
  recordStamps = saved?.stamps && typeof saved.stamps === 'object' ? saved.stamps : {};
}

function saveStamps(stamps: Record<string, string>) {
  recordStamps = stamps;
  upsertRow('AppRecords', { id: stampKey(), stamps });
}

function markFresh(module: string) {
  recordFreshUntil.set(recordKey(module), Date.now() + FRESH_MS);
}

/** Login opens the screen first. This syncs the store afterward and skips modules that have not changed. */
export async function writeLocalRealm() {
  if (!schemaName && !storeId) {
    return '';
  }
  const saved = localInventory(schemaName, storeId);
  if (!saved) {
    return '';
  }
  try {
    const response = await fetch('http://127.0.0.1:47331/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema_name: schemaName,
        store_id: storeId,
        payload: {
          schema_name: schemaName,
          store_id: storeId,
          inventory: saved.items,
          summary: saved.summary,
          categories: saved.categories || [],
          units: saved.units,
          suppliers: saved.suppliers,
          store: {},
          offline: readOutbox().map(row => ({
            id: row.id,
            url: row.url,
            method: row.method,
            body: row.body,
            email: row.email,
            createdAt: row.created_at,
          })),
        },
      }),
    });
    if (!response.ok) {
      return '';
    }
    const body = await response.json();
    const path = typeof body.path === 'string' ? body.path : '';
    if (path) {
      publishRealmPath(path);
    }
    return path;
  } catch {
    return '';
  }
}

export async function writeOfflineRealm() {
  if (!schemaName && !storeId) {
    return '';
  }
  const offline = readOutbox().map(row => ({
    id: row.id,
    url: row.url,
    method: row.method,
    body: row.body,
    email: row.email,
    createdAt: row.created_at,
  }));
  try {
    const response = await fetch('http://127.0.0.1:47331/write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema_name: schemaName,
        store_id: storeId,
        payload: { merge: 'offline', offline },
      }),
    });
    if (!response.ok) {
      return '';
    }
    const body = await response.json();
    const path = typeof body.path === 'string' ? body.path : '';
    if (path) {
      publishRealmPath(path);
    }
    return path;
  } catch {
    return '';
  }
}

export function rewriteRealm() {
  if (!schemaName && !storeId) {
    return Promise.resolve('');
  }
  return apiFetch(`${API}/local-data?${query()}`, { method: 'POST' })
    .then(async response => {
      if (!response.ok) {
        return '';
      }
      const body = await response.json();
      const path = typeof body.path === 'string' ? body.path : '';
      if (path) {
        publishRealmPath(path);
      }
      await writeOfflineRealm();
      return path;
    })
    .catch(async () => {
      await writeOfflineRealm();
      return '';
    });
}

let storeSync: Promise<string> | null = null;
let storeSyncKey = '';
let storeSyncAt = 0;

export async function syncStoreOnce(schema: string, id: number, forceInventory = false) {
  const key = `${schema}:${id}`;
  if (storeSync && storeSyncKey === key) {
    return storeSync;
  }
  if (!forceInventory && storeSyncKey === key && Date.now() - storeSyncAt < 20000) {
    return '';
  }
  storeSyncKey = key;
  storeSync = runStoreSync(schema, id, forceInventory).finally(() => {
    storeSync = null;
    storeSyncAt = Date.now();
  });
  return storeSync;
}

async function runStoreSync(schema: string, id: number, forceInventory = false) {
  beginSyncActivity();
  try {
    setStoreContext(schema, id);
    loadStamps();
    const since = encodeURIComponent(JSON.stringify(recordStamps));
    const records = pullRecordSnapshot(since);
    snapshotJob = records.finally(() => {
      snapshotJob = null;
    });
    await Promise.all([
      ensureStoreLoaded(),
      syncInventory(schema, id || 0, forceInventory),
      snapshotJob,
    ]);
    return await rewriteRealm();
  } finally {
    endSyncActivity();
  }
}

async function pullRecordSnapshot(since: string) {
  try {
    const response = await apiFetch(`${API}/app-records?module=*&${query()}&since=${since}`);
    if (response.ok) {
      const body = (await response.json()) as RecordSnapshot;
      if (body && !Array.isArray(body) && body.modules && typeof body.modules === 'object') {
        Object.entries(body.modules).forEach(([module, rows]) => {
          if (Array.isArray(rows)) {
            writeLocalRecords(module, rows);
          }
        });
        Object.keys(body.stamps || {}).forEach(markFresh);
        saveStamps({ ...recordStamps, ...(body.stamps || {}) });
        return;
      }
    }
  } catch {
    // Fall back to one request per module when the snapshot route is unavailable.
  }
  await Promise.all(RECORD_MODULES.map(module => fetchAppRecords(module, readLocalRecords(module))));
}

const EMPTY_ROWS: unknown[] = [];
const recordCache = new Map<string, unknown[]>();
const recordListeners = new Map<string, Set<() => void>>();

function recordKey(module: string) {
  return `${schemaName}:${storeId}:${module}`;
}

function readLocalRecords(module: string) {
  const saved = readRow<{ id: string; rows?: unknown[] }>('AppRecords', recordKey(module));
  return Array.isArray(saved?.rows) ? saved.rows : null;
}

function writeLocalRecords(module: string, rows: unknown[]) {
  const key = recordKey(module);
  upsertRow('AppRecords', { id: key, rows });
  recordCache.set(key, rows);
  recordListeners.get(key)?.forEach(listener => listener());
}

export async function reloadAppRecords<T>(module: string): Promise<T[]> {
  const key = recordKey(module);
  recordFreshUntil.delete(key);
  const local = readLocalRecords(module);
  const job = fetchAppRecords<T>(module, local);
  recordInflight.set(key, job);
  void job.finally(() => {
    if (recordInflight.get(key) === job) {
      recordInflight.delete(key);
    }
  });
  return job;
}

export async function loadAppRecords<T>(module: string): Promise<T[]> {
  if (snapshotJob) {
    await snapshotJob;
  }
  const key = recordKey(module);
  const local = readLocalRecords(module);
  if (local) {
    recordCache.set(key, local);
  }
  const freshUntil = recordFreshUntil.get(key) || 0;
  if (local && freshUntil > Date.now()) {
    return local as T[];
  }
  const pending = recordInflight.get(key);
  if (pending) {
    return pending as Promise<T[]>;
  }
  const job = fetchAppRecords<T>(module, local);
  recordInflight.set(key, job);
  void job.finally(() => {
    if (recordInflight.get(key) === job) {
      recordInflight.delete(key);
    }
  });
  return job;
}

async function fetchAppRecords<T>(module: string, local: unknown[] | null): Promise<T[]> {
  try {
    const response = await apiFetch(
      `${API}/app-records?module=${encodeURIComponent(module)}&${query()}`,
    );
    if (response.ok) {
      const rows = await response.json();
      if (Array.isArray(rows)) {
        writeLocalRecords(module, rows);
        markFresh(module);
        return rows as T[];
      }
    }
  } catch {
    // The saved copy stays on screen while the server is offline.
  }
  return (local || []) as T[];
}

export function saveAppRecords(module: string, rows: unknown[]) {
  writeLocalRecords(module, rows);
  void apiFetch(`${API}/app-records/${encodeURIComponent(module)}?${query()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rows }),
  });
}

function snapshotRecords(module: string) {
  const key = recordKey(module);
  const cached = recordCache.get(key);
  if (cached) {
    return cached;
  }
  const local = readLocalRecords(module);
  if (local) {
    recordCache.set(key, local);
    return local;
  }
  return EMPTY_ROWS;
}

export function useAppRecords<T>(module: string): [T[], (next: T[] | ((current: T[]) => T[])) => void] {
  const key = recordKey(module);
  const rows = useSyncExternalStore(
    listener => {
      const bucket = recordListeners.get(key) ?? new Set<() => void>();
      bucket.add(listener);
      recordListeners.set(key, bucket);
      return () => bucket.delete(listener);
    },
    () => snapshotRecords(module) as T[],
  );
  useEffect(() => {
    void loadAppRecords(module);
  }, [module, key]);
  const update = (next: T[] | ((current: T[]) => T[])) => {
    const current = (recordCache.get(key) as T[] | undefined) || [];
    const resolved = typeof next === 'function' ? next(current) : next;
    saveAppRecords(module, resolved);
  };
  return [rows, update];
}

export function saveStoreModule(module: string, payload: unknown) {
  if (!storePersistEnabled()) {
    pendingSeeds.set(module, payload);
    return;
  }
  void apiFetch(`${API}/store-data/${encodeURIComponent(module)}?${query()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ payload }),
  });
}

export function useServerState<T>(module: string, seed: T): [T, (value: T | ((current: T) => T)) => void] {
  const [value, setValue] = useState(seed);
  useEffect(() => {
    let alive = true;
    ensureStoreLoaded().then(all => {
      if (!alive) {
        return;
      }
      if (all[module] == null) {
        saveStoreModule(module, seed);
        return;
      }
      setValue(all[module] as T);
    });
    return () => {
      alive = false;
    };
  }, [module]);
  const update = (next: T | ((current: T) => T)) => {
    setValue(current => {
      const resolved = typeof next === 'function' ? (next as (value: T) => T)(current) : next;
      saveStoreModule(module, resolved);
      return resolved;
    });
  };
  return [value, update];
}
