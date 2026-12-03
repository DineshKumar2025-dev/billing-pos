import { clearTable, deleteRow, notifyOutbox, readCache, readOutbox, readRow, readRows, upsertRow } from '../../../data/local/database';
import { apiFetch, queueSync, subscribeSyncResult } from '../../../data/net/apiClient';

const API = 'http://127.0.0.1:8000';

export type InventoryItem = {
  id: number;
  name: string;
  sku: string;
  category: string;
  quantity: number;
  unit: string;
  reorder_level: number;
  unit_cost: number;
  notes: string;
  prep_minutes: number;
  image_url: string;
  out_of_stock: boolean;
  status: string;
  created_at: string;
  stock: string;
  reorder: string;
  value: number;
  low: boolean;
  schema_name: string;
  supplier_id: number;
  supplier_name: string;
  stock_mode?: 'produced' | 'direct';
  uses_materials?: boolean;
  missing_materials?: string[];
  makeable?: number;
};

export type InventoryUnit = {
  id: number;
  unit_name: string;
  symbol: string;
  type: string;
};

export type Supplier = {
  id: number;
  supplier_name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  gst_number: string;
  is_active: boolean;
};

export type InventoryCategory = {
  id: number;
  category_name: string;
  stock_type?: 'item' | 'material';
};

export type InventorySummary = {
  items: number;
  low_stock: number;
  stock_value: number;
  categories: number;
  schema_name: string;
};

export type InventoryMovement = {
  id: number;
  inventory_id: number;
  change_qty: number;
  balance_after: number;
  reason: string;
  created_at: string;
};

export type InventoryFilter = 'all' | 'low' | string;

export type InventoryItemInput = {
  name: string;
  sku: string;
  category: string;
  quantity: number;
  unit: string;
  reorder_level: number;
  unit_cost: number;
  notes: string;
  prep_minutes: number;
  image_url: string;
  supplier_id: number;
};

export type SupplierInput = Omit<Supplier, 'id' | 'is_active'>;

function storeQuery(schemaName: string, storeId: number) {
  return `schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`;
}

type InventorySnapshot = {
  id: string;
  items: InventoryItem[];
  summary: InventorySummary;
  units: InventoryUnit[];
  suppliers: Supplier[];
  categories: InventoryCategory[];
};

const inventorySyncs = new Map<string, Promise<InventorySnapshot>>();
const inventorySyncToken = new Map<string, number>();
let inventoryPull = 0;
const inventoryListeners = new Set<() => void>();
const EMPTY_SNAPSHOT: InventorySnapshot = {
  id: '',
  items: [],
  units: [],
  suppliers: [],
  categories: [],
  summary: { items: 0, low_stock: 0, stock_value: 0, categories: 0, schema_name: '' },
};
let snapshotRevision = 0;

export function subscribeInventory(listener: () => void) {
  inventoryListeners.add(listener);
  return () => {
    inventoryListeners.delete(listener);
  };
}

/** In-memory copy already saved for this store. Same object until the copy changes. */
export function peekInventory(schemaName: string, storeId: number) {
  return readSnapshot(schemaName, storeId) ?? EMPTY_SNAPSHOT;
}

function snapshotId(schemaName: string, storeId: number) {
  return `${schemaName}:${storeId}`;
}

function readSnapshot(schemaName: string, storeId: number) {
  return readRow<InventorySnapshot>('Inventory', snapshotId(schemaName, storeId));
}

function cachedJson<T>(url: string): T | null {
  const row = readCache(`GET ${url}`);
  if (!row || row.status < 200 || row.status >= 300 || !row.body) {
    return null;
  }
  try {
    return JSON.parse(row.body) as T;
  } catch {
    return null;
  }
}

/** Saved inventory for this store, including the last successful response kept by the HTTP cache. */
export function localInventory(schemaName: string, storeId: number) {
  const saved = readSnapshot(schemaName, storeId);
  if (saved?.items) {
    return saved;
  }
  const items = cachedJson<InventoryItem[]>(`${API}/inventory?${storeQuery(schemaName, storeId)}`);
  if (!items) {
    return null;
  }
  const summary = cachedJson<InventorySummary>(`${API}/inventory/summary?${storeQuery(schemaName, storeId)}`)
    || summaryFor(schemaName, items);
  const units = cachedJson<InventoryUnit[]>(`${API}/inventory/units?store_id=${storeId}`) || [];
  const suppliers = cachedJson<Supplier[]>(`${API}/inventory/suppliers?store_id=${storeId}`) || [];
  const categories = cachedJson<InventoryCategory[]>(`${API}/inventory/categories?${storeQuery(schemaName, storeId)}`) || [];
  return saveSnapshot(schemaName, storeId, items, units, suppliers, summary, categories);
}

function summaryFor(schemaName: string, items: InventoryItem[]): InventorySummary {
  const categories = new Set(items.map(item => item.category).filter(Boolean));
  return {
    items: items.length,
    low_stock: items.filter(item => item.low || item.out_of_stock).length,
    stock_value: items.reduce((sum, item) => sum + Number(item.value || item.quantity * item.unit_cost || 0), 0),
    categories: categories.size,
    schema_name: schemaName,
  };
}

function saveSnapshot(
  schemaName: string,
  storeId: number,
  items: InventoryItem[],
  units: InventoryUnit[],
  suppliers: Supplier[],
  summary?: InventorySummary,
  categories: InventoryCategory[] = [],
) {
  const row: InventorySnapshot = {
    id: snapshotId(schemaName, storeId),
    items,
    units,
    suppliers,
    categories,
    summary: summary || summaryFor(schemaName, items),
  };
  upsertRow('Inventory', row);
  inventoryListeners.forEach(listener => listener());
  void fetch('http://127.0.0.1:47331/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema_name: schemaName,
      store_id: storeId,
      payload: { merge: 'items', inventory: items, schema_name: schemaName, store_id: storeId },
    }),
  }).catch(() => undefined);
  return row;
}

/** Fill the screen from the local Realm file when the in-memory copy is still empty. */
export async function hydrateInventoryFromRealm(schemaName: string, storeId: number) {
  const current = readSnapshot(schemaName, storeId);
  if (current && current.items.length > 0) {
    return current;
  }
  if (!schemaName || !storeId) {
    return current;
  }
  const response = await fetch(
    `http://127.0.0.1:47331/catalog?schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`,
  );
  if (!response.ok) {
    return current;
  }
  const body = (await response.json()) as Partial<InventorySnapshot>;
  const latest = readSnapshot(schemaName, storeId);
  if (latest && latest.items.length > 0) {
    return latest;
  }
  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return latest;
  }
  return saveSnapshot(
    schemaName,
    storeId,
    items,
    Array.isArray(body.units) ? body.units : [],
    Array.isArray(body.suppliers) ? body.suppliers : [],
    body.summary,
    Array.isArray(body.categories) ? body.categories : [],
  );
}

export function adjustLocalItemQuantity(schemaName: string, storeId: number, itemId: number, delta: number) {
  const existing = readSnapshot(schemaName, storeId)?.items.find(row => row.id === itemId);
  if (!existing || existing.uses_materials) {
    return;
  }
  const quantity = Math.max(0, Math.round((Number(existing.quantity) + delta) * 1000) / 1000);
  const reorder = Number(existing.reorder_level) || 0;
  rememberItem(schemaName, storeId, {
    ...existing,
    quantity,
    out_of_stock: quantity <= 0,
    low: quantity > 0 && reorder > 0 && quantity <= reorder,
    stock: `${quantity} ${existing.unit}`,
    value: Math.round(quantity * Number(existing.unit_cost) * 100) / 100,
  });
}

export function applyItemAvailability(
  schemaName: string,
  storeId: number,
  rows: { id: number; missing: string[] }[],
) {
  if (rows.length === 0) {
    return;
  }
  const current = readSnapshot(schemaName, storeId);
  if (!current) {
    return;
  }
  const byId = new Map(rows.map(row => [row.id, row.missing]));
  const items = current.items.map(item => {
    const missing = byId.get(item.id);
    if (!missing) {
      return item;
    }
    const out = missing.length > 0;
    return {
      ...item,
      uses_materials: true,
      quantity: 0,
      reorder_level: 0,
      out_of_stock: out,
      low: false,
      missing_materials: missing,
      stock: out ? `Out: ${missing.join(', ')}` : 'From raw materials',
      value: 0,
    };
  });
  saveSnapshot(schemaName, storeId, items, current.units, current.suppliers, summaryFor(schemaName, items), current.categories);
}

function rememberItem(schemaName: string, storeId: number, item: InventoryItem) {
  snapshotRevision += 1;
  const current = readSnapshot(schemaName, storeId);
  const items = (current?.items || []).filter(row => row.id !== item.id);
  items.push(item);
  return saveSnapshot(
    schemaName,
    storeId,
    items,
    current?.units || [],
    current?.suppliers || [],
    summaryFor(schemaName, items),
    current?.categories || [],
  );
}

function publishCategories(schemaName: string, storeId: number, categories: InventoryCategory[]) {
  void fetch('http://127.0.0.1:47331/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema_name: schemaName,
      store_id: storeId,
      payload: { merge: 'categories', categories, schema_name: schemaName, store_id: storeId },
    }),
  }).catch(() => undefined);
}

function rememberCategory(schemaName: string, storeId: number, category: InventoryCategory) {
  snapshotRevision += 1;
  const current = readSnapshot(schemaName, storeId);
  const categories = [...(current?.categories || [])];
  const kind = category.stock_type || 'item';
  const index = categories.findIndex(
    row => row.category_name.toLowerCase() === category.category_name.toLowerCase()
      && (row.stock_type || 'item') === kind,
  );
  if (index >= 0) {
    categories[index] = category;
  } else {
    categories.push(category);
  }
  const saved = saveSnapshot(
    schemaName,
    storeId,
    current?.items || [],
    current?.units || [],
    current?.suppliers || [],
    current?.summary,
    categories,
  );
  publishCategories(schemaName, storeId, categories);
  return saved;
}

function forgetItem(schemaName: string, storeId: number, itemId: number) {
  snapshotRevision += 1;
  const current = readSnapshot(schemaName, storeId);
  if (!current) {
    return;
  }
  saveSnapshot(
    schemaName,
    storeId,
    current.items.filter(row => row.id !== itemId),
    current.units,
    current.suppliers,
    summaryFor(schemaName, current.items.filter(row => row.id !== itemId)),
    current.categories || [],
  );
}

function loadInventoryExtras(schemaName: string, storeId: number, pull: number) {
  void Promise.all([
    apiFetch(`${API}/inventory/units?store_id=${storeId}`),
    apiFetch(`${API}/inventory/suppliers?store_id=${storeId}`),
    apiFetch(`${API}/inventory/categories?${storeQuery(schemaName, storeId)}`),
  ]).then(async ([unitsResponse, suppliersResponse, categoriesResponse]) => {
    if (pull !== inventoryPull) {
      return;
    }
    const current = readSnapshot(schemaName, storeId);
    if (!current) {
      return;
    }
    const units = unitsResponse.ok ? ((await unitsResponse.json()) as InventoryUnit[]) : current.units;
    const suppliers = suppliersResponse.ok ? ((await suppliersResponse.json()) as Supplier[]) : current.suppliers;
    const categories = categoriesResponse.ok
      ? ((await categoriesResponse.json()) as InventoryCategory[])
      : current.categories || [];
    if (pull !== inventoryPull) {
      return;
    }
    applyServerItems(schemaName, storeId, current.items, units, suppliers, current.summary, categories);
  }).catch(() => undefined);
}

async function fetchInventory(schemaName: string, storeId: number, pull: number) {
  const itemsResponse = await apiFetch(`${API}/inventory?${storeQuery(schemaName, storeId)}`);
  if (!itemsResponse.ok) {
    const saved = localInventory(schemaName, storeId);
    if (saved) {
      return saved;
    }
    throw new Error(await readError(itemsResponse, 'Could not load inventory.'));
  }
  const items = (await itemsResponse.json()) as InventoryItem[];
  if (pull !== inventoryPull) {
    return localInventory(schemaName, storeId) || EMPTY_SNAPSHOT;
  }
  const current = readSnapshot(schemaName, storeId);
  const shown = applyServerItems(
    schemaName,
    storeId,
    items,
    current?.units || [],
    current?.suppliers || [],
    summaryFor(schemaName, items),
    current?.categories || [],
  );
  loadInventoryExtras(schemaName, storeId, pull);
  return shown;
}

const pendingDeletes = new Set<string>();

function deleteKey(schemaName: string, storeId: number, itemId: number) {
  return `${schemaName}:${storeId}:${itemId}`;
}
function applyServerItems(
  schemaName: string,
  storeId: number,
  serverItems: InventoryItem[],
  units: InventoryUnit[],
  suppliers: Supplier[],
  summary: InventorySummary | undefined,
  categories: InventoryCategory[],
) {
  const serverIds = new Set(serverItems.map(item => item.id));
  Array.from(pendingDeletes).forEach(key => {
    const id = Number(key.slice(key.lastIndexOf(':') + 1));
    const prefix = `${schemaName}:${storeId}:`;
    if (key.startsWith(prefix) && !serverIds.has(id)) {
      pendingDeletes.delete(key);
    }
  });
  const visible = serverItems.filter(item => !pendingDeletes.has(deleteKey(schemaName, storeId, item.id)));
  const pending = (readSnapshot(schemaName, storeId)?.items || []).filter(
    item => !serverIds.has(item.id) && item.id > 1_000_000_000_000 && !pendingDeletes.has(deleteKey(schemaName, storeId, item.id)),
  );
  const items = [...visible, ...pending];
  return saveSnapshot(
    schemaName,
    storeId,
    items,
    units,
    suppliers,
    summary && pending.length === 0 && visible.length === serverItems.length ? summary : summaryFor(schemaName, items),
    categories,
  );
}

export function clearInventoryCache() {
  inventorySyncs.clear();
  clearTable('Inventory');
}

/** A new refresh must not stay attached to a pull that is still waiting. */
export function beginInventoryRefresh() {
  inventoryPull += 1;
  return inventoryPull;
}

export function inventoryRefreshMark() {
  return inventoryPull;
}

/** Pull inventory once for this login. An empty saved copy does not hide the server list. */
export function syncInventory(schemaName: string, storeId: number, force = false) {
  const id = snapshotId(schemaName, storeId);
  const token = force ? inventoryPull : 0;
  const pending = inventorySyncs.get(id);
  if (pending && inventorySyncToken.get(id) === token) {
    return pending;
  }
  if (!force && pending) {
    return pending;
  }
  const saved = localInventory(schemaName, storeId);
  if (!force && saved && saved.items.length > 0) {
    return Promise.resolve(saved);
  }
  const pull = inventoryPull;
  const job = fetchInventory(schemaName, storeId, pull).catch(error => {
    const latest = localInventory(schemaName, storeId);
    if (latest) {
      return latest;
    }
    throw error;
  }).finally(() => {
    if (inventorySyncs.get(id) === job) {
      inventorySyncs.delete(id);
      inventorySyncToken.delete(id);
    }
  });
  inventorySyncToken.set(id, token);
  inventorySyncs.set(id, job);
  return job;
}

async function readError(response: Response, fallback: string) {
  try {
    const body = await response.json();
    return body.detail || fallback;
  } catch {
    return fallback;
  }
}

export async function loadInventory(
  schemaName: string,
  storeId: number,
  filter: InventoryFilter = 'all',
  query = '',
  force = false,
): Promise<InventoryItem[]> {
  const saved = await syncInventory(schemaName, storeId, force);
  const needle = query.trim().toLowerCase();
  return saved.items.filter(item => {
    if (filter === 'low' && !item.low && !item.out_of_stock) {
      return false;
    }
    if ((filter === 'ingredients' || filter === 'packaged') && item.category !== filter) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return (
      item.name.toLowerCase().includes(needle) ||
      item.sku.toLowerCase().includes(needle) ||
      item.category.toLowerCase().includes(needle)
    );
  });
}

export async function loadInventorySummary(
  schemaName: string,
  storeId: number,
  force = false,
): Promise<InventorySummary> {
  const saved = await syncInventory(schemaName, storeId, force);
  return saved.summary;
}

export async function loadInventoryItem(
  schemaName: string,
  storeId: number,
  itemId: number,
): Promise<InventoryItem> {
  const saved = await syncInventory(schemaName, storeId);
  const item = saved.items.find(row => row.id === itemId);
  if (!item) {
    throw new Error('Could not load item.');
  }
  return item;
}

export async function loadInventoryMovements(
  schemaName: string,
  storeId: number,
  itemId: number,
): Promise<InventoryMovement[]> {
  const response = await apiFetch(
    `${API}/inventory/${itemId}/movements?${storeQuery(schemaName, storeId)}`,
  );
  if (!response.ok) {
    throw new Error(await readError(response, 'Could not load movements.'));
  }
  return response.json();
}

function localItem(schemaName: string, storeId: number, item: InventoryItemInput, id = Date.now()): InventoryItem {
  const quantity = Number(item.quantity) || 0;
  const reorder = Number(item.reorder_level) || 0;
  const unitCost = Number(item.unit_cost) || 0;
  return {
    id,
    name: item.name,
    sku: item.sku,
    category: item.category,
    quantity,
    unit: item.unit,
    reorder_level: reorder,
    unit_cost: unitCost,
    notes: item.notes,
    prep_minutes: item.prep_minutes,
    image_url: item.image_url,
    out_of_stock: quantity <= 0,
    status: 'active',
    created_at: new Date().toISOString(),
    stock: `${quantity} ${item.unit}`,
    reorder: `${reorder} ${item.unit}`,
    value: Math.round(quantity * unitCost * 100) / 100,
    low: quantity > 0 && quantity <= reorder,
    schema_name: schemaName,
    supplier_id: item.supplier_id,
    supplier_name: '',
  };
}

export function createInventoryItem(
  schemaName: string,
  storeId: number,
  item: InventoryItemInput,
): { item: InventoryItem; done: Promise<boolean> } {
  const created = localItem(schemaName, storeId, item);
  const supplier = readSnapshot(schemaName, storeId)?.suppliers.find(row => row.id === item.supplier_id);
  if (supplier) {
    created.supplier_name = supplier.supplier_name;
  }
  rememberItem(schemaName, storeId, created);
  queueSync(`${API}/inventory`, 'POST', {
    ...item,
    schema_name: schemaName,
    store_id: storeId,
    client_id: created.id,
  });
  return { item: created, done: Promise.resolve(true) };
}

export async function createInventoryCategory(
  schemaName: string,
  storeId: number,
  name: string,
  stockType: 'item' | 'material' = 'item',
): Promise<InventoryCategory> {
  const optimistic: InventoryCategory = {
    id: -Date.now(),
    category_name: name.trim(),
    stock_type: stockType,
  };
  rememberCategory(schemaName, storeId, optimistic);
  queueSync(`${API}/inventory/categories`, 'POST', {
    category_name: optimistic.category_name,
    stock_type: stockType,
    schema_name: schemaName,
    store_id: storeId,
    client_id: optimistic.id,
  });
  return optimistic;
}

export function localCategories(schemaName: string, storeId: number) {
  return readSnapshot(schemaName, storeId)?.categories || [];
}

export function updateInventoryItem(
  schemaName: string,
  storeId: number,
  itemId: number,
  item: InventoryItemInput,
): { item: InventoryItem; done: Promise<boolean> } {
  const existing = readSnapshot(schemaName, storeId)?.items.find(row => row.id === itemId);
  const updated = localItem(schemaName, storeId, item, itemId);
  if (existing) {
    updated.created_at = existing.created_at;
    updated.supplier_name = existing.supplier_name;
  }
  const supplier = readSnapshot(schemaName, storeId)?.suppliers.find(row => row.id === item.supplier_id);
  if (supplier) {
    updated.supplier_name = supplier.supplier_name;
  }
  rememberItem(schemaName, storeId, updated);
  const done = apiFetch(`${API}/inventory/${itemId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...item, schema_name: schemaName, store_id: storeId }),
  }).then(async response => {
    if (!response.ok) {
      return false;
    }
    const offline = response.headers.get('X-Offline') === '1';
    if (!offline) {
      rememberItem(schemaName, storeId, (await response.json()) as InventoryItem);
    }
    return offline;
  }).catch(() => false);
  return { item: updated, done };
}

export function persistInventoryItem(
  schemaName: string,
  storeId: number,
  item: InventoryItemInput,
  itemId = 0,
): Promise<InventoryItem> {
  const id = itemId || Date.now();
  const saved = localItem(schemaName, storeId, item, id);
  const existing = readSnapshot(schemaName, storeId)?.items.find(row => row.id === id);
  if (existing) {
    saved.created_at = existing.created_at;
    saved.supplier_name = existing.supplier_name;
    saved.uses_materials = existing.uses_materials;
    saved.missing_materials = existing.missing_materials;
  }
  const supplier = readSnapshot(schemaName, storeId)?.suppliers.find(row => row.id === item.supplier_id);
  if (supplier) {
    saved.supplier_name = supplier.supplier_name;
  }
  if (saved.uses_materials) {
    saved.quantity = 0;
    saved.reorder_level = 0;
    saved.value = 0;
    saved.stock = existing?.stock || 'From raw materials';
  }
  rememberItem(schemaName, storeId, saved);
  queueSync(itemId ? `${API}/inventory/${itemId}` : `${API}/inventory`, itemId ? 'PUT' : 'POST', {
    ...item,
    schema_name: schemaName,
    store_id: storeId,
    client_id: itemId ? undefined : id,
  });
  return Promise.resolve(saved);
}

export async function adjustInventoryStock(
  schemaName: string,
  storeId: number,
  itemId: number,
  mode: 'in' | 'out' | 'set',
  amount: number,
  reason = '',
): Promise<InventoryItem> {
  const response = await apiFetch(`${API}/inventory/${itemId}/adjust`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      amount,
      reason,
      schema_name: schemaName,
      store_id: storeId,
    }),
  });
  if (!response.ok) {
    throw new Error(await readError(response, 'Could not adjust stock.'));
  }
  const updated = (await response.json()) as InventoryItem;
  rememberItem(schemaName, storeId, updated);
  return updated;
}

export function deleteInventoryItem(
  schemaName: string,
  storeId: number,
  itemId: number,
): Promise<boolean> {
  pendingDeletes.add(deleteKey(schemaName, storeId, itemId));
  forgetItem(schemaName, storeId, itemId);
  if (itemId > 1_000_000_000_000) {
    readOutbox().forEach(job => {
      try {
        const body = JSON.parse(job.body || '{}') as { client_id?: number };
        if (Number(body.client_id) === itemId) {
          deleteRow('Outbox', job.id);
        }
      } catch {
        // Leave unrelated queued changes.
      }
    });
    notifyOutbox();
    return Promise.resolve(true);
  }
  queueSync(`${API}/inventory/${itemId}?${storeQuery(schemaName, storeId)}`, 'DELETE', {});
  return Promise.resolve(true);
}

async function imagePickerReady() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300);
  try {
    const response = await fetch('http://127.0.0.1:47332/health', { signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function pickInventoryImage(): Promise<string> {
  if (await imagePickerReady()) {
    const direct = await fetch('http://127.0.0.1:47332/pick', { method: 'POST' }).catch(() => null);
    if (direct) {
      if (!direct.ok) {
        return '';
      }
      const body = await direct.json().catch(() => ({}));
      return typeof body.path === 'string' ? body.path : '';
    }
  }
  const response = await fetch(`${API}/inventory/pick-image`, { method: 'POST' });
  if (!response.ok) {
    throw new Error('Could not open the image folder.');
  }
  const body = await response.json();
  if (typeof body.path === 'string' && body.path) {
    return body.path;
  }
  return typeof body.image_url === 'string' ? body.image_url : '';
}

function snapshotForStore(storeId: number) {
  return readRows<InventorySnapshot>('Inventory').find(row => row.id.endsWith(`:${storeId}`)) || null;
}

export async function loadInventoryUnits(storeId: number): Promise<InventoryUnit[]> {
  const saved = snapshotForStore(storeId);
  if (saved) {
    return saved.units;
  }
  const response = await apiFetch(`${API}/inventory/units?store_id=${storeId}`);
  if (!response.ok) {
    throw new Error(await readError(response, 'Could not load inventory units.'));
  }
  return response.json();
}

export async function loadSuppliers(storeId: number): Promise<Supplier[]> {
  const saved = snapshotForStore(storeId);
  if (saved) {
    return saved.suppliers;
  }
  const response = await apiFetch(`${API}/inventory/suppliers?store_id=${storeId}`);
  if (!response.ok) {
    throw new Error(await readError(response, 'Could not load suppliers.'));
  }
  return response.json();
}

export async function createSupplier(
  storeId: number,
  supplier: SupplierInput,
): Promise<Supplier> {
  const response = await apiFetch(`${API}/inventory/suppliers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...supplier, store_id: storeId }),
  });
  if (!response.ok) {
    throw new Error(await readError(response, 'Could not create supplier.'));
  }
  const created = (await response.json()) as Supplier;
  const saved = snapshotForStore(storeId);
  if (saved) {
    const schema = saved.id.slice(0, saved.id.lastIndexOf(':'));
    saveSnapshot(
      schema,
      storeId,
      saved.items,
      saved.units,
      [...saved.suppliers.filter(row => row.id !== created.id), created],
      saved.summary,
      saved.categories || [],
    );
  }
  return created;
}

subscribeSyncResult((job, responseText) => {
  let path = '';
  try {
    path = new URL(job.url).pathname;
  } catch {
    return;
  }
  if (job.method !== 'POST') {
    return;
  }
  let sent: { client_id?: number; schema_name?: string; store_id?: number; category_name?: string } = {};
  let saved: Partial<InventoryItem & InventoryCategory> = {};
  try {
    sent = JSON.parse(job.body || '{}');
    saved = JSON.parse(responseText || '{}');
  } catch {
    return;
  }
  const schemaName = String(sent.schema_name || '');
  const storeId = Number(sent.store_id || 0);
  if (!schemaName || !storeId) {
    return;
  }
  if (path === '/inventory' && Number(sent.client_id) > 0 && Number(saved.id) > 0) {
    forgetItem(schemaName, storeId, Number(sent.client_id));
    rememberItem(schemaName, storeId, { ...(saved as InventoryItem), schema_name: schemaName });
    return;
  }
  if (path === '/inventory/categories' && Number(sent.client_id) < 0 && Number(saved.id) > 0) {
    const current = readSnapshot(schemaName, storeId);
    const savedCategory: InventoryCategory = {
      id: Number(saved.id),
      category_name: String(saved.category_name || sent.category_name || ''),
      stock_type: saved.stock_type === 'material' ? 'material' : 'item',
    };
    const categories = (current?.categories || []).filter(row => row.id !== Number(sent.client_id));
    categories.push(savedCategory);
    saveSnapshot(
      schemaName,
      storeId,
      current?.items || [],
      current?.units || [],
      current?.suppliers || [],
      current?.summary,
      categories,
    );
    publishCategories(schemaName, storeId, categories);
  }
});
