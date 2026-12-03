import { deleteRow, notifyOutbox, readOutbox, readRow, upsertRow } from '../../../data/local/database';
import { apiFetch, queueSync, subscribeSyncResult } from '../../../data/net/apiClient';
import { adjustLocalItemQuantity, applyItemAvailability, peekInventory } from './InventoryModel';

const API = 'http://127.0.0.1:8000';

export type RawMaterial = {
  id: number;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  reorder_level: number;
  unit_cost: number;
  supplier_name: string;
  created_at: string;
  expiry_date?: string;
  stock_value: number;
  low: boolean;
  out_of_stock: boolean;
};

export type PrepLine = {
  material_id: number;
  material_name?: string;
  quantity: number;
  unit: string;
};

export type MaterialShortage = {
  material_name: string;
  unit: string;
  required: number;
  available: number;
  shortage: number;
};

function query(schemaName: string, storeId: number) {
  return `schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`;
}

async function fail(response: Response, fallback: string): Promise<never> {
  const body = await response.json().catch(() => ({}));
  const detail = body.detail;
  if (response.status === 409 && detail && typeof detail === 'object') {
    const error = new Error(detail.message || fallback) as Error & { shortages?: MaterialShortage[] };
    error.shortages = detail.shortages || [];
    throw error;
  }
  throw new Error(typeof detail === 'string' ? detail : fallback);
}

const materialCache = new Map<string, RawMaterial[]>();
const materialListeners = new Set<() => void>();
let materialEpoch = 0;
let materialWrites = 0;

function materialKey(schemaName: string, storeId: number) {
  return `${schemaName}:${storeId}`;
}

const UNIT_FACTORS: Record<string, [string, number]> = {
  g: ['weight', 1],
  gram: ['weight', 1],
  grams: ['weight', 1],
  kg: ['weight', 1000],
  kilogram: ['weight', 1000],
  kilograms: ['weight', 1000],
  ml: ['volume', 1],
  milliliter: ['volume', 1],
  milliliters: ['volume', 1],
  l: ['volume', 1000],
  liter: ['volume', 1000],
  litre: ['volume', 1000],
  liters: ['volume', 1000],
  litres: ['volume', 1000],
  pcs: ['count', 1],
  pc: ['count', 1],
  piece: ['count', 1],
  pieces: ['count', 1],
};

function toBase(quantity: number, unit: string) {
  const factor = UNIT_FACTORS[(unit || '').trim().toLowerCase()];
  if (!factor) {
    return { family: (unit || '').trim().toLowerCase(), base: quantity };
  }
  return { family: factor[0], base: quantity * factor[1] };
}

function fromBase(base: number, unit: string) {
  const factor = UNIT_FACTORS[(unit || '').trim().toLowerCase()];
  if (!factor) {
    return Math.round(base * 1000) / 1000;
  }
  return Math.round((base / factor[1]) * 1000) / 1000;
}

type StoredRecipes = { inventory_id: number; lines: PrepLine[] }[];

const recipeCache = new Map<string, Map<number, PrepLine[]>>();

function recipeMap(schemaName: string, storeId: number) {
  const key = materialKey(schemaName, storeId);
  let rows = recipeCache.get(key);
  if (!rows) {
    rows = new Map();
    const saved = readRow<{ id: string; payload?: string }>('Recipes', key);
    if (saved?.payload) {
      try {
        const parsed = JSON.parse(saved.payload) as StoredRecipes;
        parsed.forEach(group => rows?.set(group.inventory_id, group.lines || []));
      } catch {
        // Keep an empty recipe list until the server copy arrives.
      }
    }
    recipeCache.set(key, rows);
  }
  return rows;
}

export function rememberRecipe(schemaName: string, storeId: number, itemId: number, lines: PrepLine[]) {
  const rows = recipeMap(schemaName, storeId);
  rows.set(itemId, lines);
  const stored: StoredRecipes = Array.from(rows, ([inventory_id, recipeLines]) => ({
    inventory_id,
    lines: recipeLines,
  }));
  upsertRow('Recipes', { id: materialKey(schemaName, storeId), payload: JSON.stringify(stored) });
  void fetch('http://127.0.0.1:47331/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema_name: schemaName,
      store_id: storeId,
      payload: { merge: 'recipes', recipes: stored, schema_name: schemaName, store_id: storeId },
    }),
  }).catch(() => undefined);
}

async function recipesFromRealm(schemaName: string, storeId: number) {
  try {
    const response = await fetch(
      `http://127.0.0.1:47331/catalog?schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`,
    );
    if (!response.ok) {
      return;
    }
    const body = await response.json();
    if (!Array.isArray(body.recipes) || body.recipes.length === 0) {
      return;
    }
    const rows = recipeMap(schemaName, storeId);
    body.recipes.forEach((group: { inventory_id: number; lines?: PrepLine[] }) => {
      if (!rows.has(group.inventory_id)) {
        rows.set(group.inventory_id, group.lines || []);
      }
    });
    const stored: StoredRecipes = Array.from(rows, ([inventory_id, recipeLines]) => ({
      inventory_id,
      lines: recipeLines,
    }));
    upsertRow('Recipes', { id: materialKey(schemaName, storeId), payload: JSON.stringify(stored) });
  } catch {
    // The recipe already kept on this device stays in use.
  }
}

export async function loadRecipes(schemaName: string, storeId: number) {
  if (!schemaName || !storeId) {
    return;
  }
  recipeMap(schemaName, storeId);
  await recipesFromRealm(schemaName, storeId);
  try {
    const response = await apiFetch(`${API}/materials/recipes?${query(schemaName, storeId)}`);
    if (!response.ok || stockWritesPending()) {
      return;
    }
    const groups = (await response.json()) as StoredRecipes;
    if (!Array.isArray(groups)) {
      return;
    }
    groups.forEach(group => rememberRecipe(schemaName, storeId, group.inventory_id, group.lines || []));
  } catch {
    // The sale still uses recipes already stored on this device.
  }
}

function applyLocalSale(
  schemaName: string,
  storeId: number,
  lines: { inventory_id: number; quantity: number }[],
) {
  const recipes = recipeMap(schemaName, storeId);
  const usage = new Map<number, number>();
  lines.forEach(line => {
    const recipe = recipes.get(line.inventory_id) || [];
    if (recipe.length === 0) {
      adjustLocalItemQuantity(schemaName, storeId, line.inventory_id, -line.quantity);
      return;
    }
    recipe.forEach(part => {
      const need = toBase(part.quantity * line.quantity, part.unit);
      const current = usage.get(part.material_id) || 0;
      usage.set(part.material_id, current + need.base);
    });
  });
  if (usage.size === 0) {
    return;
  }
  const next = updateMaterials(schemaName, storeId, rows => rows.map(row => {
    const used = usage.get(row.id);
    if (!used) {
      return row;
    }
    const have = toBase(row.quantity, row.unit);
    return decorateMaterial({ ...row, quantity: fromBase(have.base - used, row.unit) });
  }));
  const availability = lines
    .map(line => {
      const recipe = recipes.get(line.inventory_id) || [];
      if (recipe.length === 0) {
        return null;
      }
      const missing = recipe.flatMap(part => {
        const material = next.find(row => row.id === part.material_id);
        if (!material) {
          return ['Material'];
        }
        const need = toBase(part.quantity, part.unit);
        const have = toBase(material.quantity, material.unit);
        if (need.family !== have.family || have.base + 1e-9 < need.base) {
          return [material.name];
        }
        return [];
      });
      return { id: line.inventory_id, missing };
    })
    .filter((row): row is { id: number; missing: string[] } => row !== null);
  applyItemAvailability(schemaName, storeId, availability);
}

subscribeSyncResult((job, responseText) => {
  let sent: { client_id?: number; schema_name?: string; store_id?: number } = {};
  let saved: Partial<RawMaterial> = {};
  try {
    const path = new URL(job.url).pathname;
    if (job.method !== 'POST' || path !== '/materials') {
      return;
    }
    sent = JSON.parse(job.body || '{}');
    saved = JSON.parse(responseText || '{}');
  } catch {
    return;
  }
  const clientId = Number(sent.client_id);
  const serverId = Number(saved.id);
  if (!(clientId < 0) || !(serverId > 0) || !sent.schema_name || !sent.store_id) {
    return;
  }
  updateMaterials(sent.schema_name, Number(sent.store_id), rows => rows.map(row => (
    row.id === clientId ? decorateMaterial({ ...row, ...saved, id: serverId }) : row
  )));
});

function decorateMaterial(row: Partial<RawMaterial>): RawMaterial {
  const quantity = Number(row.quantity) || 0;
  const reorder = Number(row.reorder_level) || 0;
  const cost = Number(row.unit_cost) || 0;
  return {
    id: Number(row.id) || 0,
    name: row.name || '',
    category: row.category || 'General',
    unit: row.unit || 'pcs',
    quantity,
    reorder_level: reorder,
    unit_cost: cost,
    supplier_name: row.supplier_name || '',
    created_at: row.created_at || '',
    expiry_date: row.expiry_date || '',
    stock_value: Number(row.stock_value) || quantity * cost,
    low: quantity > 0 && reorder > 0 && quantity <= reorder,
    out_of_stock: quantity <= 0,
  };
}

function rememberMaterials(schemaName: string, storeId: number, rows: RawMaterial[]) {
  materialEpoch += 1;
  materialCache.set(materialKey(schemaName, storeId), rows);
  materialListeners.forEach(listener => listener());
  void fetch('http://127.0.0.1:47331/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema_name: schemaName,
      store_id: storeId,
      payload: { merge: 'materials', materials: rows, schema_name: schemaName, store_id: storeId },
    }),
  }).catch(() => undefined);
  return rows;
}

export function peekMaterials(schemaName: string, storeId: number) {
  return materialCache.get(materialKey(schemaName, storeId)) || null;
}

export function subscribeMaterials(listener: () => void) {
  materialListeners.add(listener);
  return () => {
    materialListeners.delete(listener);
  };
}

export function updateMaterials(
  schemaName: string,
  storeId: number,
  update: (rows: RawMaterial[]) => RawMaterial[],
) {
  const current = materialCache.get(materialKey(schemaName, storeId)) || [];
  return rememberMaterials(schemaName, storeId, update(current));
}

export function holdMaterialWrite() {
  materialWrites += 1;
  return () => {
    materialWrites = Math.max(0, materialWrites - 1);
  };
}

async function materialsFromRealm(schemaName: string, storeId: number) {
  try {
    const response = await fetch(
      `http://127.0.0.1:47331/catalog?schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`,
    );
    if (!response.ok) {
      return null;
    }
    const body = await response.json();
    if (!Array.isArray(body.materials) || body.materials.length === 0) {
      return null;
    }
    return body.materials.map(decorateMaterial);
  } catch {
    return null;
  }
}

function stockWritesPending() {
  return readOutbox().some(job => job.url.includes('/materials') || job.url.includes('/inventory'));
}

async function materialsFromApi(schemaName: string, storeId: number) {
  const epoch = materialEpoch;
  const response = await apiFetch(`${API}/materials?${query(schemaName, storeId)}`);
  if (!response.ok) {
    return fail(response, 'Could not load raw materials.');
  }
  const key = materialKey(schemaName, storeId);
  if (epoch !== materialEpoch || materialWrites > 0 || stockWritesPending()) {
    return materialCache.get(key) || [];
  }
  const rows = ((await response.json()) as RawMaterial[]).map(decorateMaterial);
  return rememberMaterials(schemaName, storeId, rows);
}

export async function loadMaterials(schemaName: string, storeId: number, q = '') {
  const key = materialKey(schemaName, storeId);
  let rows = materialCache.get(key) || null;
  if (!rows) {
    rows = await materialsFromRealm(schemaName, storeId);
    if (rows) {
      materialCache.set(key, rows);
    }
  }
  if (!rows) {
    rows = await materialsFromApi(schemaName, storeId);
  } else {
    void materialsFromApi(schemaName, storeId).catch(() => undefined);
  }
  const needle = q.trim().toLowerCase();
  if (!needle) {
    return rows;
  }
  return rows.filter(row =>
    row.name.toLowerCase().includes(needle)
    || row.category.toLowerCase().includes(needle)
    || row.supplier_name.toLowerCase().includes(needle),
  );
}

export function saveMaterial(
  schemaName: string,
  storeId: number,
  material: Partial<RawMaterial>,
  materialId = 0,
) {
  const creating = materialId <= 0;
  queueSync(creating ? `${API}/materials` : `${API}/materials/${materialId}`, creating ? 'POST' : 'PUT', {
    ...material,
    schema_name: schemaName,
    store_id: storeId,
    client_id: creating ? materialId : undefined,
  });
  return Promise.resolve(decorateMaterial({ ...material, id: creating ? 0 : materialId }));
}

export function dropQueuedClient(clientId: number) {
  readOutbox().forEach(job => {
    try {
      const body = JSON.parse(job.body || '{}') as { client_id?: number };
      if (Number(body.client_id) === clientId) {
        deleteRow('Outbox', job.id);
      }
    } catch {
      // Leave a row that is not one of these queued creates.
    }
  });
  notifyOutbox();
}

export function removeMaterial(schemaName: string, storeId: number, materialId: number) {
  queueSync(`${API}/materials/${materialId}?${query(schemaName, storeId)}`, 'DELETE', {});
  return Promise.resolve();
}

export function wasteMaterial(schemaName: string, storeId: number, materialId: number, quantity: number, remark = '') {
  queueSync(`${API}/materials/${materialId}/adjust`, 'POST', {
    mode: 'waste',
    quantity,
    remark,
    schema_name: schemaName,
    store_id: storeId,
  });
  return Promise.resolve({ ok: true });
}

export type MaterialUse = {
  inventory_id: number;
  item_name: string;
  quantity: number;
  unit: string;
};

export async function loadMaterialUses(schemaName: string, storeId: number, materialId: number) {
  const response = await apiFetch(`${API}/materials/${materialId}/uses?${query(schemaName, storeId)}`);
  if (!response.ok) {
    return fail(response, 'Could not load items for this material.');
  }
  return response.json() as Promise<MaterialUse[]>;
}

export async function assignMaterialUse(
  schemaName: string,
  storeId: number,
  materialId: number,
  inventoryId: number,
  quantity: number,
) {
  const response = await apiFetch(`${API}/materials/${materialId}/uses`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inventory_id: inventoryId, quantity, schema_name: schemaName, store_id: storeId }),
  });
  if (!response.ok) {
    return fail(response, 'Could not add this ingredient.');
  }
  return response.json();
}

export async function clearMaterialUse(schemaName: string, storeId: number, materialId: number, inventoryId: number) {
  const response = await apiFetch(`${API}/materials/${materialId}/uses/${inventoryId}?${query(schemaName, storeId)}`, {
    method: 'DELETE',
  });
  if (!response.ok && response.status !== 204) {
    return fail(response, 'Could not remove this ingredient.');
  }
}

export type PurchaseOrder = {
  id: number;
  po_no: string;
  supplier_name: string;
  material_id: number;
  material_name: string;
  quantity: number;
  unit: string;
  unit_cost: number;
  status: string;
  created_at: string;
  received_at: string;
};

export async function loadPurchaseOrders(schemaName: string, storeId: number) {
  const response = await apiFetch(`${API}/purchase-orders?${query(schemaName, storeId)}`);
  if (!response.ok) {
    return fail(response, 'Could not load purchase orders.');
  }
  return response.json() as Promise<PurchaseOrder[]>;
}

export async function createPurchaseOrder(
  schemaName: string,
  storeId: number,
  materialId: number,
  quantity: number,
  unitCost: number,
  supplierName: string,
) {
  const response = await apiFetch(`${API}/purchase-orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      material_id: materialId,
      quantity,
      unit_cost: unitCost,
      supplier_name: supplierName,
      schema_name: schemaName,
      store_id: storeId,
    }),
  });
  if (!response.ok) {
    return fail(response, 'Could not create the purchase order.');
  }
  return response.json();
}

export async function receivePurchaseOrder(schemaName: string, storeId: number, orderId: number) {
  const response = await apiFetch(`${API}/purchase-orders/${orderId}/receive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schema_name: schemaName, store_id: storeId }),
  });
  if (!response.ok) {
    return fail(response, 'Could not receive this order.');
  }
  return response.json();
}

export function adjustMaterial(
  schemaName: string,
  storeId: number,
  materialId: number,
  mode: 'in' | 'waste' | 'set',
  quantity: number,
) {
  queueSync(`${API}/materials/${materialId}/adjust`, 'POST', {
    mode,
    quantity,
    schema_name: schemaName,
    store_id: storeId,
  });
  return Promise.resolve({ ok: true });
}

export function purchaseMaterial(
  schemaName: string,
  storeId: number,
  materialId: number,
  quantity: number,
  unitCost: number,
  supplierName: string,
) {
  queueSync(`${API}/materials/purchase`, 'POST', {
    material_id: materialId,
    quantity,
    unit_cost: unitCost,
    supplier_name: supplierName,
    schema_name: schemaName,
    store_id: storeId,
  });
  return Promise.resolve({ ok: true });
}

export async function loadPreparation(schemaName: string, storeId: number, itemId: number) {
  await recipesFromRealm(schemaName, storeId);
  const saved = recipeMap(schemaName, storeId).get(itemId);
  if (saved) {
    return { stock_mode: 'direct' as const, lines: saved };
  }
  const response = await apiFetch(`${API}/inventory/${itemId}/preparation?${query(schemaName, storeId)}`);
  if (!response.ok) {
    return fail(response, 'Could not load preparation materials.');
  }
  return response.json() as Promise<{ stock_mode: 'produced' | 'direct'; lines: PrepLine[] }>;
}

export function savePreparation(
  schemaName: string,
  storeId: number,
  itemId: number,
  stockMode: 'produced' | 'direct',
  lines: PrepLine[],
) {
  rememberRecipe(schemaName, storeId, itemId, lines);
  queueSync(`${API}/inventory/${itemId}/preparation`, 'PUT', {
    stock_mode: stockMode,
    lines,
    schema_name: schemaName,
    store_id: storeId,
  });
  return Promise.resolve({ inventory_id: itemId, stock_mode: stockMode, lines });
}

export async function quoteMaterials(schemaName: string, storeId: number, inventoryId: number, quantity: number) {
  const response = await apiFetch(`${API}/materials/quote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inventory_id: inventoryId, quantity, schema_name: schemaName, store_id: storeId }),
  });
  if (!response.ok) {
    return fail(response, 'Could not calculate materials.');
  }
  return response.json() as Promise<{ ok: boolean; lines: MaterialShortage[] }>;
}

export async function produceProduct(
  schemaName: string,
  storeId: number,
  inventoryId: number,
  quantity: number,
  allowNegative = false,
  idempotencyKey = '',
) {
  const response = await apiFetch(`${API}/materials/produce`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      inventory_id: inventoryId,
      quantity,
      idempotency_key: idempotencyKey,
      allow_negative: allowNegative,
      schema_name: schemaName,
      store_id: storeId,
    }),
  });
  if (!response.ok) {
    return fail(response, 'Could not produce this product.');
  }
  return response.json();
}

export function applyConsumedMaterials(
  schemaName: string,
  storeId: number,
  lines: { kind?: string; material_id?: number; balance?: number }[],
) {
  const used = (lines || []).filter(line => line.kind === 'material' && Number(line.material_id) > 0);
  if (used.length === 0) {
    return;
  }
  updateMaterials(schemaName, storeId, rows => rows.map(row => {
    const hit = [...used].reverse().find(line => Number(line.material_id) === row.id);
    if (!hit) {
      return row;
    }
    return decorateMaterial({ ...row, quantity: Number(hit.balance) });
  }));
}

export function saleAdjustmentNotes(
  schemaName: string,
  storeId: number,
  lines: { inventory_id: number; quantity: number }[],
) {
  const recipes = recipeMap(schemaName, storeId);
  const materials = peekMaterials(schemaName, storeId) || [];
  const items = peekInventory(schemaName, storeId)?.items || [];
  const materialUse = new Map<number, number>();
  const notes: {
    target_kind: 'material' | 'item';
    target_id: number;
    target_name: string;
    category: string;
    unit: string;
    quantity: number;
    unit_cost: number;
    reason: string;
  }[] = [];
  lines.forEach(line => {
    const recipe = recipes.get(line.inventory_id) || [];
    if (recipe.length === 0) {
      const item = items.find(row => row.id === line.inventory_id);
      notes.push({
        target_kind: 'item',
        target_id: line.inventory_id,
        target_name: item?.name || 'Item',
        category: item?.category || 'Menu Item',
        unit: item?.unit || 'pcs',
        quantity: -line.quantity,
        unit_cost: Number(item?.unit_cost) || 0,
        reason: 'Customer purchase',
      });
      return;
    }
    recipe.forEach(part => {
      const need = toBase(part.quantity * line.quantity, part.unit);
      materialUse.set(part.material_id, (materialUse.get(part.material_id) || 0) + need.base);
    });
  });
  materialUse.forEach((base, materialId) => {
    const material = materials.find(row => row.id === materialId);
    if (!material) {
      return;
    }
    notes.push({
      target_kind: 'material',
      target_id: materialId,
      target_name: material.name,
      category: 'Raw Material',
      unit: material.unit,
      quantity: -fromBase(base, material.unit),
      unit_cost: material.unit_cost,
      reason: 'Customer purchase',
    });
  });
  return notes;
}

export function consumeSale(
  schemaName: string,
  storeId: number,
  saleId: string,
  lines: { inventory_id: number; quantity: number }[],
  allowNegative = false,
) {
  applyLocalSale(schemaName, storeId, lines);
  queueSync(`${API}/materials/consume-sale`, 'POST', {
    sale_id: saleId,
    lines,
    allow_negative: allowNegative,
    schema_name: schemaName,
    store_id: storeId,
  });
  return Promise.resolve({ sale_id: saleId, lines: [], duplicate: false });
}

export async function restoreSale(schemaName: string, storeId: number, saleId: string) {
  const response = await apiFetch(`${API}/materials/restore-sale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sale_id: saleId, schema_name: schemaName, store_id: storeId }),
  });
  if (!response.ok) {
    return fail(response, 'Could not restore stock.');
  }
  return response.json();
}

export async function loadMaterialReport(schemaName: string, storeId: number) {
  const response = await apiFetch(`${API}/materials/report?${query(schemaName, storeId)}`);
  if (!response.ok) {
    return fail(response, 'Could not load the material report.');
  }
  return response.json();
}
