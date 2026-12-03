import type { CacheRow, LocalRow, LoginRow, OutboxRow, StoreRow } from './schemas';

type Memory = Record<string, Record<string, LocalRow>>;

let tables: Memory = {};
let openPromise: Promise<void> | null = null;
let persistChain: Promise<void> = Promise.resolve();
const REALM_BRIDGE = 'http://127.0.0.1:47331/local-records';

export function openDatabase() {
  if (!openPromise) {
    openPromise = fetch(REALM_BRIDGE)
      .then(async response => {
        if (!response.ok) return;
        const body = await response.json() as { rows?: { table?: string; row?: LocalRow }[] };
        const hydrated: Memory = {};
        (body.rows || []).forEach(item => {
          if (!item.table || !item.row?.id) return;
          if (!hydrated[item.table]) hydrated[item.table] = {};
          hydrated[item.table][item.row.id] = item.row;
        });
        tables = hydrated;
      })
      .catch(() => {
        // The app can still run in memory if the local Realm bridge is unavailable.
      });
  }
  return openPromise;
}

function persist(body: object) {
  const run = persistChain.then(async () => {
    const response = await fetch(REALM_BRIDGE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('Could not persist the local Realm record.');
  });
  persistChain = run.catch(() => undefined);
}

function bucket(table: string) {
  if (!tables[table]) {
    tables[table] = {};
  }
  return tables[table];
}

export function upsertRow<T extends LocalRow>(table: string, row: T) {
  bucket(table)[row.id] = row;
  persist({ operation: 'upsert', table, row });
  return row;
}

export function readRow<T extends LocalRow>(table: string, id: string) {
  return (tables[table]?.[id] as T | undefined) ?? null;
}

export function readRows<T extends LocalRow>(table: string) {
  return Object.values(tables[table] ?? {}) as T[];
}

export function deleteRow(table: string, id: string) {
  if (!tables[table]) {
    return;
  }
  delete tables[table][id];
  persist({ operation: 'delete', table, row_id: id });
}

export function clearTable(table: string) {
  delete tables[table];
  persist({ operation: 'clear', table });
}

export function saveLogin(row: Omit<LoginRow, 'id' | 'signed_in_at'> & { signed_in_at?: string }) {
  const saved: LoginRow = {
    id: 'current',
    ok: row.ok,
    email: row.email,
    role: row.role,
    schema_name: row.schema_name,
    store_id: row.store_id,
    signed_in_at: row.signed_in_at || new Date().toISOString(),
  };
  upsertRow('Login', saved);
  rememberUsername(saved.email);
  upsertRow<StoreRow>('Store', {
    id: String(row.store_id || row.schema_name || row.email),
    schema_name: row.schema_name,
    email: row.email,
    role: row.role,
  });
  return saved;
}

export function readLogin() {
  return readRow<LoginRow>('Login', 'current');
}

export function clearLogin() {
  deleteRow('Login', 'current');
}

export function rememberUsername(email: string) {
  const name = email.trim();
  if (!name) {
    return;
  }
  upsertRow('LastUser', { id: 'last', email: name });
}

export function readLastUsername() {
  return String(readRow<LocalRow>('LastUser', 'last')?.email || '');
}

export function readCache(id: string) {
  return readRow<CacheRow>('HttpCache', id);
}

export function writeCache(id: string, status: number, body: string) {
  upsertRow<CacheRow>('HttpCache', { id, status, body });
}

const outboxListeners = new Set<() => void>();

export function subscribeOutbox(listener: () => void) {
  outboxListeners.add(listener);
  return () => {
    outboxListeners.delete(listener);
  };
}

export function notifyOutbox() {
  outboxListeners.forEach(listener => listener());
}

export function enqueueOutbox(
  url: string,
  method: string,
  body: string,
  email = '',
  extra: { sync_after?: string; local_id?: number } = {},
) {
  upsertRow<OutboxRow>('Outbox', {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    url,
    method,
    body,
    email: email.trim(),
    created_at: new Date().toISOString(),
    ...extra,
  });
  notifyOutbox();
}

export function removeMatchingOutbox(url: string, method: string, body: string) {
  const matches = readOutbox().filter(job => job.url === url && job.method === method && job.body === body);
  if (matches.length === 0) {
    return;
  }
  matches.forEach(job => deleteRow('Outbox', job.id));
  notifyOutbox();
}

export function readOutbox() {
  return readRows<OutboxRow>('Outbox').sort((left, right) => left.created_at.localeCompare(right.created_at));
}
