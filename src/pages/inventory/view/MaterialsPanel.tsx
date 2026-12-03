import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { readLogin } from '../../../data/local/database';
import { noteAdjustment } from '../model/AdjustmentsModel';
import { localCategories, subscribeInventory } from '../model/InventoryModel';
import {
  dropQueuedClient,
  holdMaterialWrite,
  loadMaterials,
  peekMaterials,
  purchaseMaterial,
  removeMaterial,
  saveMaterial,
  subscribeMaterials,
  updateMaterials,
  wasteMaterial,
  type RawMaterial,
} from '../model/MaterialsModel';

const unitChoices = [
  { code: 'kg', label: 'Kilogram' },
  { code: 'g', label: 'Gram' },
  { code: 'ml', label: 'Milliliter' },
  { code: 'l', label: 'Liter' },
  { code: 'pcs', label: 'Piece' },
];
const fallbackCategories = ['General'];

function unitName(code: string) {
  return unitChoices.find(unit => unit.code === code)?.label || code;
}

const emptyDraft = {
  name: '',
  category: 'General',
  unit: 'kg',
  quantity: '0',
  reorder_level: '0',
  unit_cost: '0',
  supplier_name: '',
};

function statusOf(row: RawMaterial) {
  if (row.out_of_stock || row.quantity <= 0) {
    return { label: 'Out of Stock', badge: '#FFDAD6', ink: '#93000A', value: '#BA1A1A' };
  }
  if (row.low || (row.reorder_level > 0 && row.quantity < row.reorder_level)) {
    return { label: 'Low Stock', badge: '#FEF3C7', ink: '#78350F', value: '#B45309' };
  }
  return { label: 'In Stock', badge: '#DCFCE7', ink: '#14532D', value: '#15803D' };
}

function money(value: number) {
  return `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function amount(value: number) {
  const rounded = Math.round((Number(value) || 0) * 1000) / 1000;
  return String(rounded);
}

function availableText(row: RawMaterial) {
  if (row.quantity <= 0) {
    return 'Nothing left';
  }
  return `${amount(row.quantity)} ${unitName(row.unit)} available`;
}

export function MaterialsPanel({
  schemaName,
  storeId,
}: {
  schemaName: string;
  storeId: number;
}) {
  const saved = peekMaterials(schemaName, storeId);
  const [rows, setRows] = useState<RawMaterial[]>(saved || []);
  const [loading, setLoading] = useState(!saved);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'low'>('all');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(emptyDraft);
  const [editing, setEditing] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [addingId, setAddingId] = useState(0);
  const [addQty, setAddQty] = useState('');
  const [wastingId, setWastingId] = useState(0);
  const [wasteQty, setWasteQty] = useState('');
  const [wasteRemark, setWasteRemark] = useState('');
  const dropped = useRef(new Set<number>());

  async function reload() {
    if (!peekMaterials(schemaName, storeId)) {
      setLoading(true);
    }
    const next = await loadMaterials(schemaName, storeId);
    setRows(next);
    setLoading(false);
  }

  useEffect(() => {
    const cached = peekMaterials(schemaName, storeId);
    if (cached) {
      setRows(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    void reload().catch(err => {
      setLoading(false);
      setError(err instanceof Error ? err.message : 'Could not load materials.');
    });
    return subscribeMaterials(() => {
      const next = peekMaterials(schemaName, storeId);
      if (next) {
        setRows(next);
        setLoading(false);
      }
    });
  }, [schemaName, storeId]);

  const [materialCategories, setMaterialCategories] = useState<string[]>(() => {
    const savedCategories = localCategories(schemaName, storeId)
      .filter(row => row.stock_type === 'material')
      .map(row => row.category_name);
    return savedCategories.length > 0 ? savedCategories : fallbackCategories;
  });
  useEffect(() => subscribeInventory(() => {
    const names = localCategories(schemaName, storeId)
      .filter(row => row.stock_type === 'material')
      .map(row => row.category_name);
    setMaterialCategories(names.length > 0 ? names : fallbackCategories);
  }), [schemaName, storeId]);

  const needle = query.trim().toLowerCase();
  const visible = rows.filter(row => {
    if (filter === 'low' && !(row.low || row.out_of_stock || row.quantity < row.reorder_level)) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return row.name.toLowerCase().includes(needle)
      || row.category.toLowerCase().includes(needle)
      || row.supplier_name.toLowerCase().includes(needle);
  });

  function save() {
    const name = draft.name.trim();
    if (!name) {
      setError('Enter a material name.');
      return;
    }
    const previousId = editing;
    const previous = previousId ? rows.find(row => row.id === previousId) || null : null;
    const entered = {
      name,
      category: draft.category,
      unit: draft.unit,
      quantity: Number(draft.quantity) || 0,
      reorder_level: Number(draft.reorder_level) || 0,
      unit_cost: Number(draft.unit_cost) || 0,
      supplier_name: draft.supplier_name.trim(),
    };
    const localId = previousId || -Date.now();
    const optimistic: RawMaterial = {
      id: localId,
      ...entered,
      created_at: previous?.created_at || '',
      stock_value: entered.quantity * entered.unit_cost,
      low: entered.quantity > 0 && entered.reorder_level > 0 && entered.quantity <= entered.reorder_level,
      out_of_stock: entered.quantity <= 0,
    };
    const release = holdMaterialWrite();
    setError('');
    setEditing(0);
    setDraft(emptyDraft);
    setFormOpen(false);
    updateMaterials(schemaName, storeId, current => {
      if (previousId) {
        return current.map(row => (row.id === previousId ? optimistic : row));
      }
      return [optimistic, ...current];
    });
    if (!previousId) {
      noteAdjustment(schemaName, storeId, {
        client_id: `added-material-${localId}`,
        target_kind: 'material',
        target_id: localId,
        target_name: optimistic.name,
        category: 'Raw Material',
        unit: optimistic.unit,
        adjust_type: 'Added',
        quantity: optimistic.quantity,
        reason: 'New raw material',
        actor: readLogin()?.email || '',
        unit_cost: optimistic.unit_cost,
      });
    }
    void saveMaterial(schemaName, storeId, entered, previousId > 0 ? previousId : 0)
      .then(saved => {
        const storedId = Number(saved.id) || 0;
        if (storedId <= 0) {
          return;
        }
        if (dropped.current.has(localId)) {
          dropped.current.delete(localId);
          if (storedId > 0) {
            void removeMaterial(schemaName, storeId, storedId);
          }
          return;
        }
        updateMaterials(schemaName, storeId, current => current.map(row => {
          if (row.id !== localId) {
            return row;
          }
          const edited = row.name !== entered.name
            || row.category !== entered.category
            || row.unit !== entered.unit
            || row.quantity !== entered.quantity
            || row.reorder_level !== entered.reorder_level
            || row.unit_cost !== entered.unit_cost
            || row.supplier_name !== entered.supplier_name;
          const stored: RawMaterial = {
            ...row,
            id: storedId,
            stock_value: row.quantity * row.unit_cost,
          };
          if (edited && storedId > 0) {
            void saveMaterial(schemaName, storeId, stored, storedId);
          }
          if (!edited) {
            return {
              ...stored,
              quantity: Number(saved.quantity) || 0,
              reorder_level: Number(saved.reorder_level) || 0,
              unit_cost: Number(saved.unit_cost) || 0,
              stock_value: Number(saved.stock_value) || 0,
              low: Boolean(saved.low),
              out_of_stock: Boolean(saved.out_of_stock),
            };
          }
          return stored;
        }));
      })
      .catch(err => {
        updateMaterials(schemaName, storeId, current => {
          if (previous && previousId) {
            return current.map(row => (row.id === localId ? previous : row));
          }
          return current.filter(row => row.id !== localId);
        });
        setDraft({
          name: entered.name,
          category: entered.category,
          unit: entered.unit,
          quantity: String(entered.quantity),
          reorder_level: String(entered.reorder_level),
          unit_cost: String(entered.unit_cost),
          supplier_name: entered.supplier_name,
        });
        setEditing(previousId);
        setFormOpen(true);
        setError(err instanceof Error ? err.message : 'Could not save.');
      })
      .finally(release);
  }

  function remove(row: RawMaterial) {
    setError('');
    if (editing === row.id) {
      setEditing(0);
      setDraft(emptyDraft);
      setFormOpen(false);
    }
    if (row.id < 0) {
      dropped.current.add(row.id);
      dropQueuedClient(row.id);
      updateMaterials(schemaName, storeId, current => current.filter(item => item.id !== row.id));
      return;
    }
    const release = holdMaterialWrite();
    updateMaterials(schemaName, storeId, current => current.filter(item => item.id !== row.id));
    void removeMaterial(schemaName, storeId, row.id)
      .catch(err => {
        updateMaterials(schemaName, storeId, current => [row, ...current.filter(item => item.id !== row.id)]);
        setError(err instanceof Error ? err.message : 'Could not delete.');
      })
      .finally(release);
  }

  function adjust(row: RawMaterial, delta: number) {
    if (row.id < 0 || (delta < 0 && row.quantity <= 0)) {
      return;
    }
    const quantity = Math.max(0, Math.round((row.quantity + delta) * 1000) / 1000);
    const next: RawMaterial = {
      ...row,
      quantity,
      stock_value: quantity * row.unit_cost,
      low: quantity > 0 && row.reorder_level > 0 && quantity <= row.reorder_level,
      out_of_stock: quantity <= 0,
    };
    const release = holdMaterialWrite();
    updateMaterials(schemaName, storeId, current => current.map(item => (item.id === row.id ? next : item)));
    const request = delta > 0
      ? purchaseMaterial(schemaName, storeId, row.id, delta, row.unit_cost, row.supplier_name)
      : wasteMaterial(schemaName, storeId, row.id, Math.abs(delta));
    void request
      .catch(err => {
        updateMaterials(schemaName, storeId, current => current.map(item => (item.id === row.id ? row : item)));
        setError(err instanceof Error ? err.message : 'Could not update stock.');
      })
      .finally(release);
  }

  function confirmAdd(row: RawMaterial) {
    const added = Number(addQty);
    if (!(added > 0)) {
      setError('Enter how much stock you added.');
      return;
    }
    setError('');
    setAddingId(0);
    setAddQty('');
    adjust(row, added);
  }

  function confirmWaste(row: RawMaterial) {
    const wasted = Number(wasteQty);
    const remark = wasteRemark.trim();
    if (!(wasted > 0)) {
      setError('Enter how much was wasted.');
      return;
    }
    if (!remark) {
      setError('Enter why it was wasted.');
      return;
    }
    if (row.id < 0) {
      return;
    }
    setError('');
    setWastingId(0);
    setWasteQty('');
    setWasteRemark('');
    const quantity = Math.max(0, Math.round((row.quantity - wasted) * 1000) / 1000);
    const next: RawMaterial = {
      ...row,
      quantity,
      stock_value: quantity * row.unit_cost,
      low: quantity > 0 && row.reorder_level > 0 && quantity <= row.reorder_level,
      out_of_stock: quantity <= 0,
    };
    const release = holdMaterialWrite();
    updateMaterials(schemaName, storeId, current => current.map(item => (item.id === row.id ? next : item)));
    noteAdjustment(schemaName, storeId, {
      client_id: `waste-${row.id}-${Date.now()}`,
      target_kind: 'material',
      target_id: row.id,
      target_name: row.name,
      category: 'Raw Material',
      unit: row.unit,
      adjust_type: 'Waste',
      quantity: -wasted,
      reason: remark,
      actor: readLogin()?.email || '',
      unit_cost: row.unit_cost,
    });
    void wasteMaterial(schemaName, storeId, row.id, wasted, remark)
      .catch(err => {
        updateMaterials(schemaName, storeId, current => current.map(item => (item.id === row.id ? row : item)));
        setError(err instanceof Error ? err.message : 'Could not record waste.');
      })
      .finally(release);
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.toolbar}>
        <View style={styles.filters}>
          <Pressable onPress={() => setFilter('all')} style={[styles.pill, filter === 'all' && styles.pillOn]}>
            <Text style={[styles.pillText, filter === 'all' && styles.pillTextOn]}>All</Text>
          </Pressable>
          <Pressable onPress={() => setFilter('low')} style={[styles.pill, filter === 'low' && styles.pillOn]}>
            <Text style={[styles.pillText, filter === 'low' && styles.pillTextOn]}>Low Stock</Text>
          </Pressable>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search materials or supplier..."
          placeholderTextColor="#77767B"
          style={styles.search}
        />
      </View>

      <Pressable
        style={styles.save}
        onPress={() => {
          if (formOpen && !editing) {
            setFormOpen(false);
            setDraft(emptyDraft);
            return;
          }
          setEditing(0);
          setDraft(emptyDraft);
          setFormOpen(true);
        }}
      >
        <Text style={styles.saveText}>{formOpen && !editing ? 'Hide form' : 'Add Raw Material'}</Text>
      </Pressable>
      {formOpen ? (
      <View style={styles.formCard}>
        <Text style={styles.formTitle}>{editing ? 'Edit Raw Material' : 'Add Raw Material'}</Text>
        <Text style={styles.formHint}>Fill these in order. The unit decides how this stock is counted.</Text>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Material name</Text>
          <TextInput value={draft.name} onChangeText={name => setDraft(current => ({ ...current, name }))} placeholder="Paneer, sugar, olive oil" placeholderTextColor="#77767B" style={styles.input} />
        </View>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Category</Text>
          <View style={styles.formRow}>
            {materialCategories.map(category => (
              <Pressable key={category} onPress={() => setDraft(current => ({ ...current, category }))} style={[styles.pill, draft.category === category && styles.pillOn]}>
                <Text style={[styles.pillText, draft.category === category && styles.pillTextOn]}>{category}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Unit</Text>
          <View style={styles.formRow}>
            {unitChoices.map(unit => (
              <Pressable key={unit.code} onPress={() => setDraft(current => ({ ...current, unit: unit.code }))} style={[styles.pill, draft.unit === unit.code && styles.pillOn]}>
                <Text style={[styles.pillText, draft.unit === unit.code && styles.pillTextOn]}>{unit.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <View style={styles.formRow}>
          <View style={[styles.field, styles.grow]}>
            <Text style={styles.fieldLabel}>Available stock</Text>
            <TextInput value={draft.quantity} onChangeText={quantity => setDraft(current => ({ ...current, quantity }))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#77767B" style={styles.input} />
          </View>
          <View style={[styles.field, styles.grow]}>
            <Text style={styles.fieldLabel}>Alert when below</Text>
            <TextInput value={draft.reorder_level} onChangeText={reorder_level => setDraft(current => ({ ...current, reorder_level }))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#77767B" style={styles.input} />
          </View>
          <View style={[styles.field, styles.grow]}>
            <Text style={styles.fieldLabel}>Cost per {unitName(draft.unit)}</Text>
            <TextInput value={draft.unit_cost} onChangeText={unit_cost => setDraft(current => ({ ...current, unit_cost }))} keyboardType="decimal-pad" placeholder="0" placeholderTextColor="#77767B" style={styles.input} />
          </View>
        </View>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Supplier</Text>
          <TextInput value={draft.supplier_name} onChangeText={supplier_name => setDraft(current => ({ ...current, supplier_name }))} placeholder="Who supplies this material" placeholderTextColor="#77767B" style={styles.input} />
        </View>
        <View style={styles.formRow}>
          <Pressable style={styles.save} onPress={() => { void save(); }}>
            <Text style={styles.saveText}>{editing ? 'Save changes' : 'Save Material'}</Text>
          </Pressable>
          <Pressable
            style={styles.action}
            onPress={() => {
              setFormOpen(false);
              setEditing(0);
              setDraft(emptyDraft);
            }}
          >
            <Text style={styles.actionText}>Hide</Text>
          </Pressable>
        </View>
      </View>
      ) : null}

      <View style={styles.tableCard}>
        <View style={styles.tableHead}>
          <Text style={styles.formTitle}>Raw Materials Stock</Text>
          <Text style={styles.count}>{visible.length}</Text>
          <Text style={styles.formHint}>Quick actions update stock immediately</Text>
        </View>
        <View style={styles.columns}>
          <Text style={[styles.col, styles.nameCol]}>Material</Text>
          <Text style={styles.col}>Supplier</Text>
          <Text style={[styles.col, styles.availableCol]}>Available stock</Text>
          <Text style={styles.col}>Alert below</Text>
          <Text style={styles.col}>Worth</Text>
          <Text style={[styles.col, styles.right]}>Actions</Text>
        </View>
        {visible.map(row => {
          const status = statusOf(row);
          return (
            <View key={row.id}>
            <View style={styles.line}>
              <View style={styles.nameCol}>
                <Text style={styles.name}>{row.name}</Text>
                <Text style={styles.meta}>{row.category}</Text>
              </View>
              <Text style={styles.meta}>{row.supplier_name || '—'}</Text>
              <View style={styles.availableCol}>
                <Text style={[styles.badge, { backgroundColor: status.badge, color: status.ink }]}>{status.label}</Text>
                <Text style={[styles.available, { color: status.value }]}>{availableText(row)}</Text>
              </View>
              <Text style={styles.meta}>{row.reorder_level > 0 ? `Reorder at ${amount(row.reorder_level)} ${unitName(row.unit)}` : 'No alert'}</Text>
              <Text style={styles.meta}>{money(row.stock_value)}</Text>
              <View style={styles.actions}>
                <Pressable onPress={() => {
                  setEditing(row.id);
                  setFormOpen(true);
                  setDraft({ name: row.name, category: row.category, unit: row.unit, quantity: String(row.quantity), reorder_level: String(row.reorder_level), unit_cost: String(row.unit_cost), supplier_name: row.supplier_name });
                }} style={styles.action}>
                  <Text style={styles.actionText}>Edit</Text>
                </Pressable>
                <Pressable onPress={() => { setAddingId(row.id); setAddQty(''); setWastingId(0); setError(''); }} style={styles.action}>
                  <Text style={styles.actionText}>Add</Text>
                </Pressable>
                <Pressable onPress={() => { setWastingId(row.id); setWasteQty(''); setWasteRemark(''); setAddingId(0); setError(''); }} style={styles.action}>
                  <Text style={styles.actionText}>Waste</Text>
                </Pressable>
                <Pressable onPress={() => remove(row)}>
                  <Text style={styles.delete}>Delete</Text>
                </Pressable>
              </View>
            </View>
            {addingId === row.id ? (
              <View style={styles.addForm}>
                <Text style={styles.fieldLabel}>How much {unitName(row.unit)} did you add?</Text>
                <TextInput
                  value={addQty}
                  onChangeText={setAddQty}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor="#77767B"
                  style={[styles.input, styles.addInput]}
                />
                <Pressable style={styles.save} onPress={() => confirmAdd(row)}>
                  <Text style={styles.saveText}>Add stock</Text>
                </Pressable>
                <Pressable style={styles.action} onPress={() => { setAddingId(0); setAddQty(''); }}>
                  <Text style={styles.actionText}>Cancel</Text>
                </Pressable>
              </View>
            ) : null}
            {wastingId === row.id ? (
              <View style={styles.addForm}>
                <Text style={styles.fieldLabel}>How much {unitName(row.unit)} was wasted?</Text>
                <TextInput
                  value={wasteQty}
                  onChangeText={setWasteQty}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor="#77767B"
                  style={[styles.input, styles.addInput]}
                />
                <TextInput
                  value={wasteRemark}
                  onChangeText={setWasteRemark}
                  placeholder="Why was it wasted?"
                  placeholderTextColor="#77767B"
                  style={[styles.input, styles.grow]}
                />
                <Pressable style={styles.save} onPress={() => confirmWaste(row)}>
                  <Text style={styles.saveText}>Record waste</Text>
                </Pressable>
                <Pressable style={styles.action} onPress={() => { setWastingId(0); setWasteQty(''); setWasteRemark(''); }}>
                  <Text style={styles.actionText}>Cancel</Text>
                </Pressable>
              </View>
            ) : null}
            </View>
          );
        })}
        {loading && visible.length === 0 ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#111111" />
            <Text style={styles.formHint}>Loading raw materials...</Text>
          </View>
        ) : null}
        {!loading && visible.length === 0 ? <Text style={styles.formHint}>No materials found. Add one above.</Text> : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  toolbar: { alignItems: 'center', backgroundColor: '#fff', borderColor: '#C8C5CB', borderRadius: 16, borderWidth: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', padding: 16 },
  filters: { flexDirection: 'row', gap: 8 },
  formCard: { backgroundColor: '#fff', borderColor: '#C8C5CB', borderRadius: 16, borderWidth: 1, gap: 12, padding: 20 },
  formTitle: { color: '#1C1B1C', fontSize: 18, fontWeight: '700' },
  formHint: { color: '#47464B', fontSize: 13 },
  field: { gap: 6 },
  fieldLabel: { color: '#1C1B1C', fontSize: 13, fontWeight: '700' },
  formRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grow: { flex: 1, minWidth: 160 },
  input: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 10, borderWidth: 1, color: '#1C1B1C', height: 40, minWidth: 90, paddingHorizontal: 12 },
  search: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 10, borderWidth: 1, color: '#1C1B1C', flex: 1, height: 40, minWidth: 220, paddingHorizontal: 12 },
  pill: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 20, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  pillOn: { backgroundColor: '#111111', borderColor: '#111111' },
  pillText: { color: '#1C1B1C', fontSize: 12, fontWeight: '700' },
  pillTextOn: { color: '#fff' },
  save: { backgroundColor: '#111111', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 },
  saveText: { color: '#fff', fontWeight: '700' },
  tableCard: { backgroundColor: '#fff', borderColor: '#C8C5CB', borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  tableHead: { alignItems: 'center', borderBottomColor: '#F1EDED', borderBottomWidth: 1, flexDirection: 'row', gap: 8, padding: 16 },
  count: { backgroundColor: '#F1EDED', borderRadius: 12, color: '#47464B', fontWeight: '700', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  columns: { backgroundColor: '#F7F3F2', flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  col: { color: '#47464B', flex: 1, fontSize: 12, fontWeight: '700' },
  nameCol: { flex: 1.4 },
  availableCol: { flex: 1.3, gap: 4 },
  right: { textAlign: 'right' },
  line: { alignItems: 'center', borderTopColor: '#F1EDED', borderTopWidth: 1, flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  addForm: { alignItems: 'center', backgroundColor: '#F7F3F2', flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  addInput: { maxWidth: 120 },
  name: { color: '#1C1B1C', fontWeight: '700' },
  meta: { color: '#47464B', flex: 1, fontSize: 13 },
  available: { fontSize: 14, fontWeight: '700' },
  badge: { alignSelf: 'flex-start', borderRadius: 12, fontSize: 12, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
  actions: { alignItems: 'center', flex: 1.6, flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' },
  action: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 8, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 6 },
  actionText: { color: '#1C1B1C', fontSize: 12, fontWeight: '700' },
  delete: { color: '#BA1A1A', fontSize: 12, fontWeight: '700' },
  error: { color: '#BA1A1A', fontWeight: '700', padding: 16 },
  loading: { alignItems: 'center', gap: 8, padding: 24 },
});
