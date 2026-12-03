import { readOutbox } from '../../../data/local/database';
import { apiFetch, queueSync, subscribeSyncResult } from '../../../data/net/apiClient';

const API = 'http://127.0.0.1:8000';

export type AdjustType = 'Added' | 'Waste' | 'Sale';
export type AdjustTarget = 'material' | 'item';

export type StockAdjustment = {
  id: number;
  client_id: string;
  target_kind: AdjustTarget;
  target_id: number;
  target_name: string;
  category: string;
  unit: string;
  adjust_type: AdjustType;
  quantity: number;
  reason: string;
  actor: string;
  unit_cost: number;
  created_at: string;
};

const cache = new Map<string, StockAdjustment[]>();
const complete = new Set<string>();
const listeners = new Set<() => void>();

function keyOf(schemaName: string, storeId: number) {
  return `${schemaName}:${storeId}`;
}

function writeAdjustments(schemaName: string, storeId: number, rows: StockAdjustment[], upsert: boolean) {
  void fetch('http://127.0.0.1:47331/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema_name: schemaName,
      store_id: storeId,
      payload: {
        merge: 'adjustments',
        upsert,
        adjustments: rows,
        schema_name: schemaName,
        store_id: storeId,
      },
    }),
  }).catch(() => undefined);
}

function publish(schemaName: string, storeId: number, rows: StockAdjustment[], upsert = false) {
  cache.set(keyOf(schemaName, storeId), upsert ? mergeAdjustments(null, [], rows, cache.get(keyOf(schemaName, storeId)) || []) : rows);
  listeners.forEach(listener => listener());
  const saved = cache.get(keyOf(schemaName, storeId)) || rows;
  writeAdjustments(schemaName, storeId, upsert ? rows : saved, upsert);
  return saved;
}

function mergeAdjustments(
  server: StockAdjustment[] | null,
  realmRows: StockAdjustment[],
  local: StockAdjustment[],
  extra: StockAdjustment[] = [],
) {
  const byKey = new Map<string, StockAdjustment>();
  const add = (row: StockAdjustment) => {
    const key = row.client_id || `id:${row.id}`;
    const current = byKey.get(key);
    byKey.set(key, current ? { ...current, ...row, client_id: row.client_id || current.client_id } : row);
  };
  (server || []).forEach(add);
  realmRows.forEach(row => {
    const key = row.client_id || `id:${row.id}`;
    if (!byKey.has(key)) {
      add(row);
    }
  });
  [...local, ...extra].forEach(row => {
    const onServer = server?.some(item => item.client_id && item.client_id === row.client_id);
    if (!onServer) {
      add(row);
    }
  });
  return Array.from(byKey.values()).sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)));
}

export function peekAdjustments(schemaName: string, storeId: number) {
  return cache.get(keyOf(schemaName, storeId)) || null;
}

export function subscribeAdjustments(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function pendingAdjustments() {
  return readOutbox().some(job => job.url.includes('/stock/adjustments'));
}

async function fromRealm(schemaName: string, storeId: number) {
  try {
    const response = await fetch(
      `http://127.0.0.1:47331/catalog?schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`,
    );
    if (!response.ok) {
      return null;
    }
    const body = await response.json();
    if (!Array.isArray(body.adjustments)) {
      return null;
    }
    return body.adjustments as StockAdjustment[];
  } catch {
    return null;
  }
}

export async function loadAdjustments(schemaName: string, storeId: number) {
  const realmRows = (await fromRealm(schemaName, storeId)) || [];
  let serverRows: StockAdjustment[] | null = null;
  if (!pendingAdjustments()) {
    try {
      const response = await apiFetch(`${API}/stock/adjustments?schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`);
      if (response.ok) {
        serverRows = (await response.json()) as StockAdjustment[];
      }
    } catch {
      serverRows = null;
    }
  }
  const key = keyOf(schemaName, storeId);
  const merged = mergeAdjustments(serverRows, realmRows, cache.get(key) || []);
  complete.add(key);
  return publish(schemaName, storeId, merged, false);
}

/** Ledger only. Stock is already changed by the add, waste, or sale that created this row. */
let noteSerial = 0;

export function noteAdjustment(
  schemaName: string,
  storeId: number,
  input: Omit<StockAdjustment, 'id' | 'created_at'>,
) {
  const row: StockAdjustment = {
    ...input,
    id: -Date.now() - (noteSerial += 1),
    created_at: new Date().toISOString(),
  };
  const key = keyOf(schemaName, storeId);
  if (complete.has(key)) {
    const current = cache.get(key) || [];
    publish(schemaName, storeId, [row, ...current.filter(item => item.client_id !== row.client_id)], false);
  } else {
    publish(schemaName, storeId, [row], true);
  }
  queueSync(`${API}/stock/adjustments`, 'POST', {
    client_id: row.client_id,
    target_kind: row.target_kind,
    target_id: row.target_id,
    target_name: row.target_name,
    category: row.category,
    unit: row.unit,
    unit_cost: row.unit_cost,
    adjust_type: row.adjust_type,
    quantity: Math.abs(row.quantity),
    reason: row.reason,
    actor: row.actor,
    schema_name: schemaName,
    store_id: storeId,
  });
  return row;
}

subscribeSyncResult((job, responseText) => {
  let path = '';
  try {
    path = new URL(job.url).pathname;
  } catch {
    return;
  }
  if (job.method !== 'POST' || path !== '/stock/adjustments') {
    return;
  }
  try {
    const sent = JSON.parse(job.body || '{}') as { client_id?: string; schema_name?: string; store_id?: number };
    const saved = JSON.parse(responseText || '{}') as StockAdjustment;
    if (!sent.client_id || !sent.schema_name || !saved.id) {
      return;
    }
    publish(sent.schema_name, Number(sent.store_id), [{ ...saved, client_id: sent.client_id }], true);
  } catch {
    // The ledger row already shown stays until the next read.
  }
});

