import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import {
  createInventoryCategory,
  deleteInventoryItem,
  loadInventory,
  loadInventorySummary,
  localCategories,
  localInventory,
  pickInventoryImage,
  persistInventoryItem,
  subscribeInventory,
  type InventoryCategory,
  type InventoryItem,
  type InventoryItemInput,
  type InventorySummary,
} from '../model/InventoryModel';
import { readLogin } from '../../../data/local/database';
import { noteAdjustment } from '../model/AdjustmentsModel';
import { loadMaterials, loadPreparation, savePreparation, type RawMaterial } from '../model/MaterialsModel';

const emptySummary: InventorySummary = {
  items: 0,
  low_stock: 0,
  stock_value: 0,
  categories: 0,
  schema_name: '',
};

const emptyForm = {
  name: '',
  sku: '',
  category: 'Waffles',
  quantity: '0',
  unit: 'pcs',
  reorderLevel: '0',
  unitCost: '0',
  prepMinutes: '0',
  imageUrl: '',
  notes: '',
};

export type InventorySort = 'name-asc' | 'name-desc' | 'stock-asc' | 'stock-desc';

export class InventoryScreenModel extends BaseViewModel {
  load(schemaName: string, storeId: number) {
    const shared = { kind: 'load' as const };
    return Promise.all([
      this.executeApi(() => loadInventory(schemaName, storeId, 'all', ''), { ...shared, key: 'inventory-items', dedupeKey: `inventory-items:${schemaName}:${storeId}` }),
      this.executeApi(() => loadInventorySummary(schemaName, storeId), { ...shared, key: 'inventory-summary', dedupeKey: `inventory-summary:${schemaName}:${storeId}` }),
    ]);
  }
}

function parseForm(form: typeof emptyForm): InventoryItemInput | string {
  const name = form.name.trim();
  if (!name) {
    return 'Enter an item name.';
  }
  const quantity = Number(form.quantity);
  const reorder_level = Number(form.reorderLevel);
  const unit_cost = Number(form.unitCost);
  const prep_minutes = Number(form.prepMinutes);
  if (Number.isNaN(quantity) || quantity < 0) {
    return 'Enter a valid stock quantity.';
  }
  if (Number.isNaN(reorder_level) || reorder_level < 0) {
    return 'Enter a valid reorder level.';
  }
  if (Number.isNaN(unit_cost) || unit_cost < 0) {
    return 'Enter a valid unit cost.';
  }
  if (Number.isNaN(prep_minutes) || prep_minutes < 0) {
    return 'Enter a valid prep time.';
  }
  if (!form.category.trim()) {
    return 'Choose a category.';
  }
  return {
    name,
    sku: form.sku.trim(),
    category: form.category.trim(),
    quantity,
    unit: form.unit.trim() || 'pcs',
    reorder_level,
    unit_cost,
    notes: form.notes.trim(),
    prep_minutes,
    image_url: form.imageUrl.trim(),
    supplier_id: 0,
  };
}

export function useInventoryViewModel(schemaName: string, storeId: number) {
  const screenModel = useMemo(() => new InventoryScreenModel(), []);
  useEffect(() => () => screenModel.dispose(), [screenModel]);
  const [allItems, setAllItems] = useState<InventoryItem[]>([]);
  const [summary, setSummary] = useState<InventorySummary>(emptySummary);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<InventorySort>('name-asc');
  const [extraCategories, setExtraCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState<'idle' | 'create' | 'edit' | 'category'>('idle');
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [categoryName, setCategoryName] = useState('');
  const [categoryType, setCategoryType] = useState<'item' | 'material'>('item');
  const [categoryRows, setCategoryRows] = useState<InventoryCategory[]>(() => localCategories(schemaName, storeId));
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [stockMode, setStockMode] = useState<'produced' | 'direct'>('direct');
  const [recipe, setRecipe] = useState<{ material_id: number; quantity: string; unit: string }[]>([]);
  const [usesMaterials, setUsesMaterials] = useState(false);
  const [recipeReady, setRecipeReady] = useState(true);
  const recipeLoad = useRef(0);

  useEffect(() => subscribeInventory(() => {
    setCategoryRows(localCategories(schemaName, storeId));
  }), [schemaName, storeId]);

  const categories = useMemo(() => {
    const names = new Set<string>(extraCategories);
    categoryRows.forEach(row => {
      if ((row.stock_type || 'item') === 'item' && row.category_name) {
        names.add(row.category_name);
      }
    });
    allItems.forEach(item => {
      if (item.category) {
        names.add(item.category);
      }
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [allItems, categoryRows, extraCategories]);

  const items = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = allItems.filter(item => {
      if (filter === 'low' && !item.low && !item.out_of_stock) {
        return false;
      }
      if (filter !== 'all' && filter !== 'low' && item.category !== filter) {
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
    return filtered.sort((a, b) => {
      if (sort === 'name-desc') {
        return b.name.localeCompare(a.name);
      }
      if (sort === 'stock-asc') {
        return a.quantity - b.quantity;
      }
      if (sort === 'stock-desc') {
        return b.quantity - a.quantity;
      }
      return a.name.localeCompare(b.name);
    });
  }, [allItems, filter, query, sort]);

  const refresh = useCallback(async () => {
    if (!schemaName || !storeId) {
      setAllItems([]);
      setSummary(emptySummary);
      setError('No store assigned to this session.');
      setLoading(false);
      return;
    }
    const savedFirst = localInventory(schemaName, storeId);
    if (savedFirst && savedFirst.items.length > 0) {
      setAllItems(savedFirst.items);
      setSummary(savedFirst.summary);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');
    const [itemsResult, summaryResult] = await screenModel.load(schemaName, storeId);
    if (itemsResult.ok && summaryResult.ok) {
      setAllItems(itemsResult.data);
      setSummary(summaryResult.data);
    } else {
      const saved = localInventory(schemaName, storeId);
      if (saved) {
        setAllItems(saved.items);
        setSummary(saved.summary);
        setError('');
      } else {
        setAllItems([]);
        setSummary(emptySummary);
        setError(itemsResult.ok ? summaryResult.ok ? '' : summaryResult.error.userMessage : itemsResult.error.userMessage);
      }
    }
    setLoading(false);
  }, [schemaName, screenModel, storeId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function patchForm(patch: Partial<typeof emptyForm>) {
    setForm(current => ({ ...current, ...patch }));
  }

  function resetRecipe() {
    setStockMode('direct');
    setUsesMaterials(false);
    setRecipe([]);
    setRecipeReady(true);
  }

  function setMaterialUse(enabled: boolean) {
    recipeLoad.current += 1;
    setUsesMaterials(enabled);
    setRecipeReady(true);
    setFormError('');
    if (!enabled) {
      setRecipe([]);
    }
  }

  function addIngredient(materialId: number, quantity: string, unit: string) {
    const amount = Number(quantity);
    if (!materialId || !(amount > 0)) {
      setFormError('Choose a raw material and enter how much one item uses.');
      return;
    }
    setFormError('');
    recipeLoad.current += 1;
    setRecipeReady(true);
    setRecipe(current => {
      const next = current.filter(line => line.material_id !== materialId);
      next.push({ material_id: materialId, quantity: String(amount), unit });
      return next;
    });
  }

  function removeIngredient(materialId: number) {
    recipeLoad.current += 1;
    setRecipeReady(true);
    setRecipe(current => current.filter(line => line.material_id !== materialId));
  }

  function openCreate() {
    setSelected(null);
    setForm({
      ...emptyForm,
      category: filter !== 'all' && filter !== 'low' ? filter : categories[0] || 'General',
    });
    resetRecipe();
    setFormError('');
    setMode('create');
    void loadMaterials(schemaName, storeId).then(setMaterials).catch(() => setMaterials([]));
  }

  function openEdit(item: InventoryItem) {
    setSelected(item);
    setForm({
      name: item.name,
      sku: item.sku || '',
      category: item.category,
      quantity: String(item.quantity),
      unit: item.unit || 'pcs',
      reorderLevel: String(item.reorder_level),
      unitCost: String(item.unit_cost),
      prepMinutes: String(item.prep_minutes || 0),
      imageUrl: item.image_url || '',
      notes: item.notes || '',
    });
    const loadId = recipeLoad.current + 1;
    recipeLoad.current = loadId;
    setRecipeReady(false);
    setUsesMaterials(false);
    setStockMode('direct');
    setFormError('');
    setMode('edit');
    void loadMaterials(schemaName, storeId).then(setMaterials).catch(() => setMaterials([]));
    void loadPreparation(schemaName, storeId, item.id).then(saved => {
      if (recipeLoad.current !== loadId) {
        return;
      }
      const lines = saved.lines.map(line => ({
        material_id: line.material_id,
        quantity: String(line.quantity),
        unit: line.unit,
      }));
      setRecipe(lines);
      setUsesMaterials(lines.length > 0);
      setRecipeReady(true);
    }).catch(() => {
      if (recipeLoad.current === loadId) {
        setRecipeReady(true);
      }
    });
  }

  function closeModal() {
    setMode('idle');
    setFormError('');
    setCategoryName('');
  }

  async function saveItem() {
    const parsed = parseForm(form);
    if (typeof parsed === 'string') {
      setFormError(parsed);
      return;
    }
    const recipeLines = usesMaterials
      ? recipe.map(line => ({
          material_id: line.material_id,
          quantity: Number(line.quantity) || 0,
          unit: line.unit,
        })).filter(line => line.material_id > 0 && line.quantity > 0)
      : [];
    if (usesMaterials && recipeLines.length === 0) {
      setFormError('Add at least one raw material, or turn raw materials off.');
      return;
    }
    if (usesMaterials) {
      parsed.quantity = 0;
      parsed.reorder_level = 0;
    }
    setSaving(true);
    setFormError('');
    try {
      const creating = !(mode === 'edit' && selected);
      const saved = await persistInventoryItem(schemaName, storeId, parsed, creating ? 0 : selected.id);
      if (creating) {
        noteAdjustment(schemaName, storeId, {
          client_id: `added-item-${saved.id}`,
          target_kind: 'item',
          target_id: saved.id,
          target_name: saved.name,
          category: saved.category || 'Menu Item',
          unit: saved.unit,
          adjust_type: 'Added',
          quantity: Number(saved.quantity) || 0,
          reason: 'New item',
          actor: readLogin()?.email || '',
          unit_cost: Number(saved.unit_cost) || 0,
        });
      }
      if (recipeReady) {
        await savePreparation(schemaName, storeId, saved.id, 'direct', recipeLines);
      }
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save item.');
    } finally {
      setSaving(false);
    }
  }

  async function removeItem() {
    if (!selected) {
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      await deleteInventoryItem(schemaName, storeId, selected.id);
      closeModal();
      await refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not delete item.');
    } finally {
      setSaving(false);
    }
  }

  async function uploadImage() {
    setUploading(true);
    setFormError('');
    try {
      const imageUrl = await pickInventoryImage();
      if (imageUrl) {
        patchForm({ imageUrl });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not upload the image.');
    } finally {
      setUploading(false);
    }
  }

  function addCategory() {
    const name = categoryName.trim();
    if (!name) {
      setFormError('Enter a category name.');
      return;
    }
    if (categoryType === 'item') {
      setExtraCategories(current =>
        current.some(item => item.toLowerCase() === name.toLowerCase())
          ? current
          : [...current, name],
      );
      setFilter(name);
    }
    setCategoryName('');
    setFormError('');
    setMode('idle');
    void createInventoryCategory(schemaName, storeId, name, categoryType).catch(() => undefined);
  }

  return {
    items,
    summary,
    categories,
    filter,
    setFilter,
    query,
    setQuery,
    sort,
    setSort,
    loading,
    error,
    formError,
    saving,
    uploading,
    mode,
    form,
    categoryName,
    setCategoryName,
    patchForm,
    openCreate,
    openEdit,
    openCategory: () => {
      setFormError('');
      setCategoryType('item');
      setMode('category');
    },
    categoryType,
    setCategoryType,
    closeModal,
    materials,
    usesMaterials,
    setMaterialUse,
    recipeReady,
    stockMode,
    setStockMode,
    recipe,
    setRecipe,
    addIngredient,
    removeIngredient,
    saveItem,
    removeItem,
    uploadImage,
    addCategory,
    refresh,
  };
}
