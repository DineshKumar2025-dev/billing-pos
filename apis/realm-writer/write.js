const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const source = process.argv[2];
const target = process.argv[3];

const schema = [
  {
    name: 'Store',
    primaryKey: 'id',
    properties: {
      id: 'int',
      schemaName: 'string',
      itemCount: 'int',
      lowStock: 'int',
      stockValue: 'double',
      categories: 'int',
    },
  },
  {
    name: 'InventoryItem',
    primaryKey: 'id',
    properties: {
      id: 'int',
      name: 'string',
      sku: 'string',
      category: 'string',
      quantity: 'double',
      unit: 'string',
      reorderLevel: 'double',
      unitCost: 'double',
      prepMinutes: 'int',
      imageUrl: 'string',
      notes: 'string',
      status: 'string',
      createdAt: 'string',
      stock: 'string',
      reorder: 'string',
      value: 'double',
      low: 'bool',
      outOfStock: 'bool',
      schemaName: 'string',
      supplierId: 'int',
      supplierName: 'string',
    },
  },
  {
    name: 'StoreModule',
    primaryKey: 'name',
    properties: {
      name: 'string',
      payload: 'string',
    },
  },
  {
    name: 'Unit',
    primaryKey: 'id',
    properties: {
      id: 'int',
      unitName: 'string',
      symbol: 'string',
      type: 'string',
    },
  },
  {
    name: 'OfflineChange',
    primaryKey: 'id',
    properties: {
      id: 'string',
      url: 'string',
      method: 'string',
      body: 'string',
      email: 'string',
      createdAt: 'string',
    },
  },
  {
    name: 'Category',
    primaryKey: 'id',
    properties: {
      id: 'int',
      categoryName: 'string',
      stockType: { type: 'string', default: 'item' },
    },
  },
  {
    name: 'Supplier',
    primaryKey: 'id',
    properties: {
      id: 'int',
      supplierName: 'string',
      contactPerson: 'string',
      phone: 'string',
      email: 'string',
      address: 'string',
      gstNumber: 'string',
      isActive: 'bool',
    },
  },
  {
    name: 'InventoryMovement',
    primaryKey: 'id',
    properties: {
      id: 'int',
      inventoryId: 'int',
      changeQty: 'double',
      balanceAfter: 'double',
      reason: 'string',
      createdAt: 'string',
    },
  },
  {
    name: 'RawMaterial',
    primaryKey: 'id',
    properties: {
      id: 'int',
      name: 'string',
      category: 'string',
      unit: 'string',
      quantity: 'double',
      reorderLevel: 'double',
      unitCost: 'double',
      supplierName: 'string',
      stockValue: 'double',
      createdAt: 'string',
      expiryDate: 'string',
    },
  },
  {
    name: 'PurchaseOrder',
    primaryKey: 'id',
    properties: {
      id: 'int',
      poNo: 'string',
      supplierName: 'string',
      materialName: 'string',
      quantity: 'double',
      unit: 'string',
      status: 'string',
      createdAt: 'string',
    },
  },
  {
    name: 'ItemRecipe',
    primaryKey: 'id',
    properties: {
      id: 'int',
      linesJson: 'string',
    },
  },
  {
    name: 'StockAdjustment',
    primaryKey: 'id',
    properties: {
      id: 'int',
      clientId: 'string',
      targetKind: 'string',
      targetId: 'int',
      targetName: 'string',
      category: 'string',
      unit: 'string',
      adjustType: 'string',
      quantity: 'double',
      reason: 'string',
      actor: 'string',
      unitCost: 'double',
      createdAt: 'string',
    },
  },
  {
    name: 'MaterialTxn',
    primaryKey: 'id',
    properties: {
      id: 'int',
      materialName: 'string',
      txnType: 'string',
      quantity: 'double',
      previousQty: 'double',
      balanceAfter: 'double',
      referenceType: 'string',
      referenceId: 'string',
      actor: 'string',
      createdAt: 'string',
    },
  },
  {
    name: 'LocalRecord',
    primaryKey: 'key',
    properties: {
      key: 'string',
      table: 'string',
      rowId: 'string',
      payload: 'string',
      updatedAt: 'string',
    },
  },
];

function text(value) {
  return value == null ? '' : String(value);
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function categoryKey(name, stockType) {
  const value = `${text(name)}|${text(stockType || 'item')}`;
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 1000000000;
  }
  return hash || 1;
}

let openRealm = null;
let openPath = '';
let lastWrite = '';
let writeChain = Promise.resolve();

async function realmFor(targetPath) {
  const Realm = require('realm');
  const resolved = path.resolve(targetPath);
  if (openRealm && openPath === resolved && !openRealm.isClosed) {
    return openRealm;
  }
  if (openRealm && !openRealm.isClosed) {
    openRealm.close();
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const keyPath = `${resolved}.key`;
  if (!fs.existsSync(keyPath)) {
    fs.writeFileSync(keyPath, crypto.randomBytes(64), { mode: 0o600 });
  }
  const encryptionKey = fs.readFileSync(keyPath);
  fs.writeFileSync(`${keyPath}.hex`, encryptionKey.toString('hex'), { mode: 0o600 });
  openRealm = await Realm.open({
    path: resolved,
    schema,
    schemaVersion: 11,
    encryptionKey,
    onMigration: () => undefined,
  });
  openPath = resolved;
  return openRealm;
}

function inventoryItem(item) {
  return {
    id: num(item.id),
    name: text(item.name),
    sku: text(item.sku),
    category: text(item.category),
    quantity: num(item.quantity),
    unit: text(item.unit),
    reorderLevel: num(item.reorder_level),
    unitCost: num(item.unit_cost),
    prepMinutes: num(item.prep_minutes),
    imageUrl: text(item.image_url),
    notes: text(item.notes),
    status: text(item.status),
    createdAt: text(item.created_at),
    stock: text(item.stock),
    reorder: text(item.reorder),
    value: num(item.value),
    low: Boolean(item.low),
    outOfStock: Boolean(item.out_of_stock),
    schemaName: text(item.schema_name),
    supplierId: num(item.supplier_id),
    supplierName: text(item.supplier_name),
  };
}

function replaceItems(realm, rows) {
  realm.delete(realm.objects('InventoryItem'));
  for (const item of rows || []) {
    if (!num(item.id)) {
      continue;
    }
    realm.create('InventoryItem', inventoryItem(item));
  }
}

function adjustmentRecord(row) {
  return {
    id: num(row.id),
    clientId: text(row.client_id),
    targetKind: text(row.target_kind),
    targetId: num(row.target_id),
    targetName: text(row.target_name),
    category: text(row.category),
    unit: text(row.unit),
    adjustType: text(row.adjust_type),
    quantity: num(row.quantity),
    reason: text(row.reason),
    actor: text(row.actor),
    unitCost: num(row.unit_cost),
    createdAt: text(row.created_at),
  };
}

function replaceAdjustments(realm, rows) {
  realm.delete(realm.objects('StockAdjustment'));
  for (const row of rows || []) {
    const record = adjustmentRecord(row);
    if (!record.id) {
      continue;
    }
    realm.create('StockAdjustment', record);
  }
}

function upsertAdjustments(realm, rows) {
  const Realm = require('realm');
  for (const row of rows || []) {
    const record = adjustmentRecord(row);
    if (!record.id) {
      continue;
    }
    realm.create('StockAdjustment', record, Realm.UpdateMode.Modified);
  }
}

function replaceRecipes(realm, rows) {
  realm.delete(realm.objects('ItemRecipe'));
  for (const row of rows || []) {
    const id = num(row.inventory_id);
    if (!id) {
      continue;
    }
    realm.create('ItemRecipe', {
      id,
      linesJson: JSON.stringify(row.lines || []),
    });
  }
}

function replaceCategories(realm, rows) {
  realm.delete(realm.objects('Category'));
  for (const category of rows || []) {
    const stockType = text(category.stock_type || 'item') === 'material' ? 'material' : 'item';
    const categoryId = num(category.id) || categoryKey(category.category_name, stockType);
    realm.create('Category', {
      id: categoryId,
      categoryName: text(category.category_name),
      stockType,
    });
  }
}

function replaceMaterials(realm, rows) {
  realm.delete(realm.objects('RawMaterial'));
  for (const material of rows) {
    const materialId = num(material.id);
    if (!materialId) {
      continue;
    }
    realm.create('RawMaterial', {
      id: materialId,
      name: text(material.name),
      category: text(material.category),
      unit: text(material.unit),
      quantity: num(material.quantity),
      reorderLevel: num(material.reorder_level),
      unitCost: num(material.unit_cost),
      supplierName: text(material.supplier_name),
      stockValue: num(material.stock_value),
      createdAt: text(material.created_at),
      expiryDate: text(material.expiry_date),
    });
  }
}

function replaceOffline(realm, rows) {
  realm.delete(realm.objects('OfflineChange'));
  for (const row of rows || []) {
    if (!row || !row.id) {
      continue;
    }
    realm.create('OfflineChange', {
      id: text(row.id),
      url: text(row.url),
      method: text(row.method),
      body: text(row.body),
      email: text(row.email),
      createdAt: text(row.createdAt || row.created_at),
    });
  }
}

async function writeRealm(data, targetPath) {
  const resolved = path.resolve(targetPath);
  if (data.merge === 'offline') {
    const realm = await realmFor(targetPath);
    realm.write(() => replaceOffline(realm, data.offline));
    return resolved;
  }
  if (data.merge === 'materials') {
    const realm = await realmFor(targetPath);
    realm.write(() => replaceMaterials(realm, data.materials || []));
    return resolved;
  }
  if (data.merge === 'categories') {
    const realm = await realmFor(targetPath);
    realm.write(() => replaceCategories(realm, data.categories || []));
    return resolved;
  }
  if (data.merge === 'adjustments') {
    const realm = await realmFor(targetPath);
    realm.write(() => {
      if (data.upsert) {
        upsertAdjustments(realm, data.adjustments || []);
      } else {
        replaceAdjustments(realm, data.adjustments || []);
      }
    });
    return resolved;
  }
  if (data.merge === 'recipes') {
    const realm = await realmFor(targetPath);
    realm.write(() => replaceRecipes(realm, data.recipes || []));
    return resolved;
  }
  if (data.merge === 'items') {
    const realm = await realmFor(targetPath);
    realm.write(() => replaceItems(realm, data.inventory || []));
    return resolved;
  }
  const fingerprint = resolved + '\n' + JSON.stringify(data);
  if (fingerprint === lastWrite) {
    return resolved;
  }
  const realm = await realmFor(targetPath);
  const summary = data.summary || {};
  realm.write(() => {
    realm.delete(realm.objects('InventoryItem'));
    realm.delete(realm.objects('Store'));
    realm.delete(realm.objects('StoreModule'));
    realm.delete(realm.objects('Category'));
    realm.delete(realm.objects('Unit'));
    realm.delete(realm.objects('Supplier'));
    if (Array.isArray(data.movements)) {
      realm.delete(realm.objects('InventoryMovement'));
    }
    if (Array.isArray(data.materials)) {
      realm.delete(realm.objects('RawMaterial'));
    }
    if (Array.isArray(data.purchase_orders)) {
      realm.delete(realm.objects('PurchaseOrder'));
    }
    if (Array.isArray(data.transactions)) {
      realm.delete(realm.objects('MaterialTxn'));
    }
    if (Array.isArray(data.adjustments)) {
      realm.delete(realm.objects('StockAdjustment'));
    }
    if (Array.isArray(data.recipes)) {
      realm.delete(realm.objects('ItemRecipe'));
    }
    realm.create('Store', {
      id: num(data.store_id),
      schemaName: text(data.schema_name || summary.schema_name),
      itemCount: num(summary.items),
      lowStock: num(summary.low_stock),
      stockValue: num(summary.stock_value),
      categories: num(summary.categories),
    });
    replaceItems(realm, data.inventory || []);
    const modules = data.store || {};
    for (const name of Object.keys(modules)) {
      realm.create('StoreModule', {
        name,
        payload: JSON.stringify(modules[name] ?? null),
      });
    }
    replaceCategories(realm, data.categories || []);
    for (const unit of data.units || []) {
      realm.create('Unit', {
        id: num(unit.id),
        unitName: text(unit.unit_name),
        symbol: text(unit.symbol),
        type: text(unit.type),
      });
    }
    for (const supplier of data.suppliers || []) {
      realm.create('Supplier', {
        id: num(supplier.id),
        supplierName: text(supplier.supplier_name),
        contactPerson: text(supplier.contact_person),
        phone: text(supplier.phone),
        email: text(supplier.email),
        address: text(supplier.address),
        gstNumber: text(supplier.gst_number),
        isActive: supplier.is_active !== false,
      });
    }
    if (Array.isArray(data.materials)) {
      replaceMaterials(realm, data.materials);
    }
    for (const order of data.purchase_orders || []) {
      const orderId = num(order.id);
      if (!orderId) {
        continue;
      }
      realm.create('PurchaseOrder', {
        id: orderId,
        poNo: text(order.po_no),
        supplierName: text(order.supplier_name),
        materialName: text(order.material_name),
        quantity: num(order.quantity),
        unit: text(order.unit),
        status: text(order.status),
        createdAt: text(order.created_at),
      });
    }
    for (const txn of data.transactions || []) {
      const txnId = num(txn.id);
      if (!txnId) {
        continue;
      }
      realm.create('MaterialTxn', {
        id: txnId,
        materialName: text(txn.material_name),
        txnType: text(txn.txn_type),
        quantity: num(txn.quantity),
        previousQty: num(txn.previous),
        balanceAfter: num(txn.balance),
        referenceType: text(txn.reference_type),
        referenceId: text(txn.reference_id),
        actor: text(txn.actor),
        createdAt: text(txn.created_at),
      });
    }
    if (Array.isArray(data.adjustments)) {
      replaceAdjustments(realm, data.adjustments);
    }
    if (Array.isArray(data.recipes)) {
      replaceRecipes(realm, data.recipes);
    }
    for (const movement of data.movements || []) {
      const movementId = num(movement.id);
      if (!movementId) {
        continue;
      }
      realm.create('InventoryMovement', {
        id: movementId,
        inventoryId: num(movement.inventory_id),
        changeQty: num(movement.change_qty),
        balanceAfter: num(movement.balance_after),
        reason: text(movement.reason),
        createdAt: text(movement.created_at),
      });
    }
    replaceOffline(realm, data.offline);
  });
  lastWrite = fingerprint;
  return resolved;
}

function enqueueWrite(data, targetPath) {
  const run = writeChain.then(() => writeRealm(data, targetPath));
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function catalogFrom(realm) {
  return {
    items: Array.from(realm.objects('InventoryItem')).map(item => ({
      id: item.id,
      name: item.name,
      sku: item.sku,
      category: item.category,
      quantity: item.quantity,
      unit: item.unit,
      reorder_level: item.reorderLevel,
      unit_cost: item.unitCost,
      prep_minutes: item.prepMinutes,
      image_url: item.imageUrl,
      notes: item.notes,
      status: item.status,
      created_at: item.createdAt,
      stock: item.stock,
      reorder: item.reorder,
      value: item.value,
      low: item.low,
      out_of_stock: item.outOfStock,
      schema_name: item.schemaName,
      supplier_id: item.supplierId,
      supplier_name: item.supplierName,
    })),
    categories: Array.from(realm.objects('Category')).map(row => ({
      id: row.id,
      category_name: row.categoryName,
      stock_type: row.stockType || 'item',
    })),
    units: Array.from(realm.objects('Unit')).map(row => ({
      id: row.id,
      unit_name: row.unitName,
      symbol: row.symbol,
      type: row.type,
    })),
    suppliers: Array.from(realm.objects('Supplier')).map(row => ({
      id: row.id,
      supplier_name: row.supplierName,
      contact_person: row.contactPerson,
      phone: row.phone,
      email: row.email,
      address: row.address,
      gst_number: row.gstNumber,
      is_active: row.isActive,
    })),
    movements: Array.from(realm.objects('InventoryMovement')).map(row => ({
      id: row.id,
      inventory_id: row.inventoryId,
      change_qty: row.changeQty,
      balance_after: row.balanceAfter,
      reason: row.reason,
      created_at: row.createdAt,
    })),
    materials: Array.from(realm.objects('RawMaterial')).map(row => ({
      id: row.id,
      name: row.name,
      category: row.category,
      unit: row.unit,
      quantity: row.quantity,
      reorder_level: row.reorderLevel,
      unit_cost: row.unitCost,
      supplier_name: row.supplierName,
      stock_value: row.stockValue,
      created_at: row.createdAt,
      expiry_date: row.expiryDate,
    })),
    purchase_orders: Array.from(realm.objects('PurchaseOrder')).map(row => ({
      id: row.id,
      po_no: row.poNo,
      supplier_name: row.supplierName,
      material_name: row.materialName,
      quantity: row.quantity,
      unit: row.unit,
      status: row.status,
      created_at: row.createdAt,
    })),
    recipes: Array.from(realm.objects('ItemRecipe')).map(row => {
      let lines = [];
      try {
        lines = JSON.parse(row.linesJson || '[]');
      } catch (error) {
        lines = [];
      }
      return { inventory_id: row.id, lines };
    }),
    adjustments: Array.from(realm.objects('StockAdjustment')).map(row => ({
      id: row.id,
      client_id: row.clientId,
      target_kind: row.targetKind,
      target_id: row.targetId,
      target_name: row.targetName,
      category: row.category,
      unit: row.unit,
      adjust_type: row.adjustType,
      quantity: row.quantity,
      reason: row.reason,
      actor: row.actor,
      unit_cost: row.unitCost,
      created_at: row.createdAt,
    })),
    transactions: Array.from(realm.objects('MaterialTxn')).map(row => ({
      id: row.id,
      material_name: row.materialName,
      txn_type: row.txnType,
      quantity: row.quantity,
      previous: row.previousQty,
      balance: row.balanceAfter,
      reference_type: row.referenceType,
      reference_id: row.referenceId,
      actor: row.actor,
      created_at: row.createdAt,
    })),
  };
}

async function readCatalog(targetPath) {
  if (!fs.existsSync(targetPath)) {
    return { items: [], categories: [], units: [], suppliers: [] };
  }
  const realm = await realmFor(targetPath);
  return catalogFrom(realm);
}

function realmTarget(body) {
  if (body.target) {
    return body.target;
  }
  const safe = text(body.schema_name || 'store').replace(/[^A-Za-z0-9_-]+/g, '_');
  return path.resolve(__dirname, '..', 'data', 'realm', `${safe}-${num(body.store_id)}.realm`);
}

function clientStateTarget() {
  return path.resolve(__dirname, '..', 'data', 'realm', 'client-state.realm');
}

async function readLocalRecords() {
  const realm = await realmFor(clientStateTarget());
  return Array.from(realm.objects('LocalRecord')).map(row => ({
    table: row.table,
    row: JSON.parse(row.payload),
  }));
}

async function changeLocalRecord(body) {
  const realm = await realmFor(clientStateTarget());
  const table = text(body.table);
  const row = body.row && typeof body.row === 'object' ? body.row : {};
  const rowId = text(row.id || body.row_id);
  realm.write(() => {
    if (body.operation === 'clear') {
      realm.delete(realm.objects('LocalRecord').filtered('table == $0', table));
      return;
    }
    const key = `${table}:${rowId}`;
    if (body.operation === 'delete') {
      const current = realm.objectForPrimaryKey('LocalRecord', key);
      if (current) realm.delete(current);
      return;
    }
    if (!table || !rowId) {
      throw new Error('A local record needs a table and row id.');
    }
    realm.create('LocalRecord', {
      key,
      table,
      rowId,
      payload: JSON.stringify(row),
      updatedAt: new Date().toISOString(),
    }, 'modified');
  });
  return { ok: true };
}

let pickerProcess = null;
let pickerQueue = Promise.resolve();
const pickerPending = [];
const pickerBuffered = [];

function takeLine() {
  if (pickerBuffered.length) {
    return Promise.resolve(pickerBuffered.shift());
  }
  return new Promise(resolve => {
    pickerPending.push(resolve);
  });
}

function pushLine(line) {
  const waiter = pickerPending.shift();
  if (waiter) {
    waiter(line);
    return;
  }
  pickerBuffered.push(line);
}

function startPicker() {
  const { spawn } = require('child_process');
  if (pickerProcess && !pickerProcess.killed) {
    return Promise.resolve(pickerProcess);
  }
  const child = spawn(
    'powershell',
    ['-NoProfile', '-STA', '-File', path.join(__dirname, 'pick-image.ps1')],
  );
  pickerProcess = child;
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk.toString();
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      pushLine(buffer.slice(0, newline).replace(/\r$/, ''));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  });
  child.on('exit', () => {
    if (pickerProcess === child) {
      pickerProcess = null;
    }
    pushLine('');
  });
  return takeLine().then(line => {
    if (line !== 'ready') {
      throw new Error('Could not open the image picker.');
    }
    return child;
  });
}

function pickImage() {
  const run = pickerQueue.then(async () => {
    const child = await startPicker();
    child.stdin.write('pick\n');
    const chosen = await takeLine();
    const marker = await takeLine();
    if (marker !== 'END') {
      throw new Error('Could not open the image picker.');
    }
    return chosen.trim();
  });
  pickerQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function serve() {
  const http = require('http');
  const server = http.createServer((request, response) => {
    if (request.method === 'POST' && request.url === '/pick-image') {
      pickImage()
        .then(chosen => {
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ path: chosen || '' }));
        })
        .catch(error => {
          response.writeHead(500);
          response.end(error && error.message ? error.message : String(error));
        });
      return;
    }
    if (request.method === 'GET' && request.url.startsWith('/catalog')) {
      const query = new URL(request.url, 'http://127.0.0.1').searchParams;
      readCatalog(realmTarget({
        schema_name: query.get('schema_name') || '',
        store_id: query.get('store_id') || 0,
      }))
        .then(catalog => {
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(catalog));
        })
        .catch(error => {
          response.writeHead(500);
          response.end(error && error.message ? error.message : String(error));
        });
      return;
    }
    if (request.method === 'GET' && request.url === '/local-records') {
      readLocalRecords()
        .then(rows => {
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ rows }));
        })
        .catch(error => {
          response.writeHead(500);
          response.end(error && error.message ? error.message : String(error));
        });
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(404);
      response.end();
      return;
    }
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch (error) {
        response.writeHead(400);
        response.end(String(error));
        return;
      }
      if (request.url === '/local-records') {
        changeLocalRecord(body)
          .then(result => {
            response.writeHead(200, { 'Content-Type': 'application/json' });
            response.end(JSON.stringify(result));
          })
          .catch(error => {
            response.writeHead(500);
            response.end(error && error.stack ? error.stack : String(error));
          });
        return;
      }
      enqueueWrite(body.payload || {}, realmTarget(body))
        .then(written => {
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify({ path: written }));
        })
        .catch(error => {
          response.writeHead(500);
          response.end(error && error.stack ? error.stack : String(error));
        });
    });
  });
  server.listen(47331, '127.0.0.1', () => {
    void startPicker();
  });
}

if (source === '--serve') {
  serve();
} else if (!source || !target) {
  console.error('Usage: node write.js <data.json> <file.realm>');
  process.exit(1);
} else {
  writeRealm(JSON.parse(fs.readFileSync(source, 'utf8')), target)
    .then(written => {
      console.log(written);
      process.exit(0);
    })
    .catch(error => {
      console.error(error && error.stack ? error.stack : error);
      process.exit(1);
    });
}
