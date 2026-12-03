import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { SyncButton } from '../../../shared/ui';
import { AdjustmentsPanel } from './AdjustmentsPanel';
import { MaterialsPanel } from './MaterialsPanel';
import {
  useInventoryViewModel,
  type InventorySort,
} from '../viewmodel/InventoryViewModel';

type InventoryViewProps = {
  schemaName?: string;
  storeId: number;
};

const sorts: { key: InventorySort; label: string }[] = [
  { key: 'name-asc', label: 'Item Name (A-Z)' },
  { key: 'name-desc', label: 'Item Name (Z-A)' },
  { key: 'stock-asc', label: 'Stock (Low to High)' },
  { key: 'stock-desc', label: 'Stock (High to Low)' },
];

function imageUri(value: string) {
  if (!value) {
    return '';
  }
  if (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('file:')) {
    return value;
  }
  return `file:///${encodeURI(value.replace(/\\/g, '/'))}`;
}

function noteOptions(notes: string) {
  return notes
    .split(/\r?\n|,/)
    .map(option => option.trim())
    .filter((option, index, all) => option && all.findIndex(item => item.toLowerCase() === option.toLowerCase()) === index);
}

function itemStatus(item: { out_of_stock: boolean; low: boolean; quantity: number; uses_materials?: boolean }) {
  if (item.out_of_stock || (!item.uses_materials && item.quantity <= 0)) {
    return { label: 'Out of Stock', badge: '#FFDAD6', ink: '#93000A', value: '#BA1A1A' };
  }
  if (item.low) {
    return { label: 'Low Stock', badge: '#FEF3C7', ink: '#78350F', value: '#B45309' };
  }
  return { label: 'In Stock', badge: '#DCFCE7', ink: '#14532D', value: '#15803D' };
}

const unitLabels: Record<string, string> = {
  kg: 'Kilogram',
  g: 'Gram',
  ml: 'Milliliter',
  l: 'Liter',
  pcs: 'Piece',
};

function unitCode(unit: string) {
  const key = unit.trim().toLowerCase();
  if (key === 'kilogram' || key === 'kilograms' || key === 'kg') {
    return 'kg';
  }
  if (key === 'gram' || key === 'grams' || key === 'g') {
    return 'g';
  }
  if (key === 'milliliter' || key === 'milliliters' || key === 'ml') {
    return 'ml';
  }
  if (key === 'liter' || key === 'litre' || key === 'liters' || key === 'litres' || key === 'l') {
    return 'l';
  }
  if (key === 'piece' || key === 'pieces' || key === 'pc' || key === 'pcs') {
    return 'pcs';
  }
  return key || 'pcs';
}

function unitChoicesFor(unit: string) {
  const code = unitCode(unit);
  if (code === 'kg' || code === 'g') {
    return [
      { code: 'kg', label: 'Kilogram' },
      { code: 'g', label: 'Gram' },
    ];
  }
  if (code === 'l' || code === 'ml') {
    return [
      { code: 'l', label: 'Liter' },
      { code: 'ml', label: 'Milliliter' },
    ];
  }
  return [{ code: 'pcs', label: 'Piece' }];
}

function unitLabel(unit: string) {
  const code = unitCode(unit);
  return unitLabels[code] || unit;
}

function money(value: number) {
  return `₹${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function InventoryView({ schemaName = '', storeId }: InventoryViewProps) {
  const inventory = useInventoryViewModel(schemaName, storeId);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [section, setSection] = useState<'items' | 'materials' | 'adjustments'>('items');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [ingredientId, setIngredientId] = useState(0);
  const [ingredientQty, setIngredientQty] = useState('');
  const [ingredientUnit, setIngredientUnit] = useState('g');
  const [materialOpen, setMaterialOpen] = useState(false);
  const [unitOpen, setUnitOpen] = useState(false);
  const notes = noteOptions(inventory.form.notes);
  const busy = inventory.loading || inventory.saving;
  useEffect(() => {
    setCategoryOpen(false);
    setMaterialOpen(false);
    setIngredientId(0);
    setIngredientUnit('g');
    setUnitOpen(false);
    setNoteDraft('');
  }, [inventory.mode]);

  const busyLabel = inventory.saving ? 'Saving...' : 'Loading inventory...';

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <View style={styles.headText}>
            <Text style={styles.title}>Inventory</Text>
            <Text style={styles.subtitle}>
              Manage your stock, track low items, and keep your menu always ready.
            </Text>
          </View>
          <View style={styles.headActions}>
            <Pressable style={styles.primaryButton} onPress={inventory.openCreate}>
              <Text style={styles.primaryButtonText}>+ Add Item</Text>
            </Pressable>
            <Pressable style={styles.ghostButton} onPress={inventory.openCategory}>
              <Text style={styles.ghostButtonText}>+ Add Category</Text>
            </Pressable>
            <SyncButton />
            <Pressable style={styles.ghostButton} onPress={() => { void inventory.refresh(); }}>
              <Text style={styles.ghostButtonText}>{inventory.refreshing ? 'Refreshing' : 'Refresh'}</Text>
            </Pressable>
          </View>
        </View>
        {section === 'adjustments' ? null : (
        <View style={styles.summaryRow}>
          <Summary label="Total Items" value={String(inventory.summary.items)} hint="Menu & stock" />
          <Summary label="Low Stock Items" value={String(inventory.summary.low_stock)} hint="Needs reorder" alert />
          <Summary label="Total Stock Value" value={money(inventory.summary.stock_value)} />
          <Summary label="Items in This List" value={String(inventory.items.length)} hint="Showing now" />
        </View>
        )}

        <View style={styles.toolbar}>
          <View style={styles.tabTrack}>
            {([
              ['items', 'Items'],
              ['materials', 'Raw Materials'],
              ['adjustments', 'Adjustments'],
            ] as const).map(([key, label]) => (
              <Pressable key={key} onPress={() => setSection(key)} style={[styles.tab, section === key && styles.tabOn]}>
                <Text style={[styles.tabText, section === key && styles.tabTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {section === 'items' ? (
            <TextInput
              value={inventory.query}
              onChangeText={inventory.setQuery}
              placeholder="Search by item name, SKU or category..."
              placeholderTextColor="#77767B"
              style={styles.search}
            />
          ) : null}
          {section === 'items' ? (
            <View style={styles.sortRow}>
              {sorts.map(option => (
                <Pressable
                  key={option.key}
                  onPress={() => inventory.setSort(option.key)}
                  style={[styles.sortChip, inventory.sort === option.key && styles.sortChipOn]}>
                  <Text style={[styles.sortChipText, inventory.sort === option.key && styles.sortChipTextOn]}>
                    {option.label.replace('Item Name ', '').replace('Stock ', '')}
                  </Text>
                </Pressable>
              ))}
              <Pressable onPress={() => setViewMode('grid')} style={[styles.viewBtn, viewMode === 'grid' && styles.viewBtnOn]}>
                <Text style={styles.viewBtnText}>Grid</Text>
              </Pressable>
              <Pressable onPress={() => setViewMode('list')} style={[styles.viewBtn, viewMode === 'list' && styles.viewBtnOn]}>
                <Text style={styles.viewBtnText}>List</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {section === 'materials' ? (
          <MaterialsPanel schemaName={schemaName} storeId={storeId} />
        ) : null}
        {section === 'adjustments' ? (
          <AdjustmentsPanel schemaName={schemaName} storeId={storeId} />
        ) : null}

        {section === 'items' ? <>
        <View style={styles.chips}>
          <Chip label="All" selected={inventory.filter === 'all'} onPress={() => inventory.setFilter('all')} />
          <Chip label="Low Stock" selected={inventory.filter === 'low'} onPress={() => inventory.setFilter('low')} />
          {inventory.categories.map(name => (
            <Chip
              key={name}
              label={name}
              selected={inventory.filter === name}
              onPress={() => inventory.setFilter(name)}
            />
          ))}
        </View>

        {inventory.error ? <Text style={styles.error}>{inventory.error}</Text> : null}

        {viewMode === 'grid' ? (
          <View style={styles.grid}>
            {inventory.items.map(item => {
              const status = itemStatus(item);
              const fromMaterials = Boolean(item.uses_materials);
              const missing = item.missing_materials || [];
              return (
                <View key={item.id} style={styles.card}>
                  {item.image_url ? (
                    <Image source={{ uri: imageUri(item.image_url) }} style={styles.photo} resizeMode="cover" />
                  ) : (
                    <View style={styles.photoEmpty}>
                      <Text style={styles.photoEmptyText}>No image</Text>
                    </View>
                  )}
                  <View style={styles.cardHead}>
                    <View style={styles.cardTitle}>
                      <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                      <Text style={styles.itemCategory}>{item.category} · {item.sku || '—'}</Text>
                    </View>
                    <Text style={[styles.statusBadge, { backgroundColor: status.badge, color: status.ink }]}>{status.label}</Text>
                  </View>
                  {fromMaterials && missing.length > 0 ? (
                    <View style={styles.tagRow}>
                      {missing.map(name => (
                        <Text key={name} style={styles.missingTag}>{name}</Text>
                      ))}
                    </View>
                  ) : null}
                  <View style={styles.statRow}>
                    {fromMaterials ? (
                      <View>
                        <Text style={styles.statLabel}>Stock</Text>
                        <Text style={[styles.statValue, { color: status.value }]}>From raw materials</Text>
                      </View>
                    ) : (
                      <View>
                        <Text style={styles.statLabel}>Stock</Text>
                        <Text style={[styles.statValue, { color: status.value }]}>{item.quantity}</Text>
                      </View>
                    )}
                    <View>
                      <Text style={styles.statLabel}>Prep</Text>
                      <Text style={styles.statPlain}>{item.prep_minutes} min</Text>
                    </View>
                    {fromMaterials ? null : (
                      <View>
                        <Text style={styles.statLabel}>Reorder</Text>
                        <Text style={styles.statPlain}>{item.reorder_level}</Text>
                      </View>
                    )}
                  </View>
                  <Pressable style={styles.modify} onPress={() => inventory.openEdit(item)}>
                    <Text style={styles.modifyText}>Modify</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.listCard}>
            <View style={styles.listHead}>
              <Text style={[styles.listCol, styles.listName]}>Item</Text>
              <Text style={styles.listCol}>SKU</Text>
              <Text style={styles.listCol}>Category</Text>
              <Text style={styles.listCol}>Status</Text>
              <Text style={styles.listCol}>Stock</Text>
              <Text style={styles.listCol}>Prep</Text>
              <Text style={styles.listCol}>Reorder</Text>
            </View>
            {inventory.items.map(item => {
              const status = itemStatus(item);
              return (
                <View key={item.id} style={styles.listRow}>
                  <Text style={[styles.listNameText, styles.listName]}>{item.name}</Text>
                  <Text style={styles.listCol}>{item.sku || '—'}</Text>
                  <Text style={styles.listCol}>{item.category}</Text>
                  <Text style={[styles.statusBadge, { backgroundColor: status.badge, color: status.ink }]}>{status.label}</Text>
                  <View style={styles.listCol}>
                    {item.uses_materials ? (
                      item.out_of_stock ? (
                        <View style={styles.tagRow}>
                          {(item.missing_materials || []).map(name => (
                            <Text key={name} style={styles.missingTag}>{name}</Text>
                          ))}
                        </View>
                      ) : (
                        <Text style={{ color: status.value }}>From raw materials</Text>
                      )
                    ) : (
                      <Text style={{ color: status.value }}>{item.quantity}</Text>
                    )}
                  </View>
                  <Text style={styles.listCol}>{item.prep_minutes} min</Text>
                  <Text style={styles.listCol}>{item.uses_materials ? '—' : item.reorder_level}</Text>
                  <Pressable onPress={() => inventory.openEdit(item)}><Text style={styles.modifyText}>Modify</Text></Pressable>
                </View>
              );
            })}
          </View>
        )}
        {!inventory.loading && inventory.items.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.itemName}>No matching items</Text>
            <Text style={styles.itemCategory}>Try clearing your search or selecting another category filter.</Text>
          </View>
        ) : null}
        </> : null}
      </ScrollView>

      {inventory.mode !== 'idle' ? (
        <View style={styles.overlay}>
          <View style={styles.modal}>
            {inventory.mode === 'category' ? (
              <>
                <Text style={[styles.modalTitle, styles.modalTitleSpace]}>Add Category</Text>
                <Field label="Category name">
                  <TextInput
                    value={inventory.categoryName}
                    onChangeText={inventory.setCategoryName}
                    placeholder="Ice Creams"
                    placeholderTextColor="#9aa3af"
                    style={styles.input}
                  />
                </Field>
                <Text style={styles.fieldLabel}>Category for</Text>
                <View style={styles.formRow}>
                  <Pressable onPress={() => inventory.setCategoryType('item')} style={[styles.chip, inventory.categoryType === 'item' && styles.chipOn]}>
                    <Text style={[styles.chipText, inventory.categoryType === 'item' && styles.chipTextOn]}>Item stock</Text>
                  </Pressable>
                  <Pressable onPress={() => inventory.setCategoryType('material')} style={[styles.chip, inventory.categoryType === 'material' && styles.chipOn]}>
                    <Text style={[styles.chipText, inventory.categoryType === 'material' && styles.chipTextOn]}>Raw material stock</Text>
                  </Pressable>
                </View>
                {inventory.formError ? <Text style={styles.error}>{inventory.formError}</Text> : null}
                <View style={styles.modalActions}>
                  <Pressable style={styles.ghostButton} onPress={inventory.closeModal}>
                    <Text style={styles.ghostButtonText}>Cancel</Text>
                  </Pressable>
                  <Pressable style={styles.primaryButton} onPress={inventory.addCategory}>
                    <Text style={styles.primaryButtonText}>Add</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={styles.modalHead}>
                  <Text style={styles.modalTitle}>
                    {inventory.mode === 'edit' ? 'Edit Item' : 'Add Item'}
                  </Text>
                  <View style={styles.toggleRow}>
                    <Text style={styles.toggleLabel}>{inventory.usesMaterials ? 'Raw materials' : 'Item stock'}</Text>
                    <Switch
                      value={inventory.usesMaterials}
                      onValueChange={inventory.setMaterialUse}
                      trackColor={{ false: '#D0D0D0', true: '#111111' }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </View>
                <Text style={styles.imageHint}>
                  {inventory.usesMaterials
                    ? 'This item is made from raw materials. Add those below. A sale reduces the raw materials.'
                    : 'This item uses its own stock. A sale reduces the quantity you enter.'}
                </Text>
                <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalBody}>
                  <View style={styles.formRow}>
                    <Field label="Name" grow>
                      <TextInput value={inventory.form.name} onChangeText={value => inventory.patchForm({ name: value })} style={styles.input} />
                    </Field>
                    <Field label="SKU" grow>
                      <TextInput value={inventory.form.sku} onChangeText={value => inventory.patchForm({ sku: value })} style={styles.input} />
                    </Field>
                  </View>
                  <Field label="Category">
                    <Pressable onPress={() => setCategoryOpen(open => !open)} style={styles.select}>
                      <Text style={inventory.form.category ? styles.selectValue : styles.selectPlaceholder}>
                        {inventory.form.category || 'Select category'}
                      </Text>
                      <Text style={styles.caret}>{categoryOpen ? '▲' : '▼'}</Text>
                    </Pressable>
                    {categoryOpen ? (
                      <View style={styles.dropdown}>
                        {inventory.categories.length === 0 ? (
                          <Text style={styles.imageHint}>Add a category first.</Text>
                        ) : (
                          inventory.categories.map(name => {
                            const selected = name === inventory.form.category;
                            return (
                              <Pressable
                                key={name}
                                onPress={() => {
                                  inventory.patchForm({ category: name });
                                  setCategoryOpen(false);
                                }}
                                style={[styles.option, selected && styles.optionOn]}
                              >
                                <Text style={[styles.optionText, selected && styles.optionTextOn]}>{name}</Text>
                              </Pressable>
                            );
                          })
                        )}
                      </View>
                    ) : null}
                  </Field>
                  {inventory.usesMaterials ? (
                    <Field label="Unit">
                      <TextInput value={inventory.form.unit} onChangeText={value => inventory.patchForm({ unit: value })} style={styles.input} />
                    </Field>
                  ) : (
                    <View style={styles.formRow}>
                      <Field label="Stock" grow>
                        <TextInput value={inventory.form.quantity} onChangeText={value => inventory.patchForm({ quantity: value })} keyboardType="numeric" style={styles.input} />
                      </Field>
                      <Field label="Unit" grow>
                        <TextInput value={inventory.form.unit} onChangeText={value => inventory.patchForm({ unit: value })} style={styles.input} />
                      </Field>
                    </View>
                  )}
                  <View style={styles.formRow}>
                    {inventory.usesMaterials ? null : (
                      <Field label="Reorder" grow>
                        <TextInput value={inventory.form.reorderLevel} onChangeText={value => inventory.patchForm({ reorderLevel: value })} keyboardType="numeric" style={styles.input} />
                      </Field>
                    )}
                    <Field label="Unit cost" grow>
                      <TextInput value={inventory.form.unitCost} onChangeText={value => inventory.patchForm({ unitCost: value })} keyboardType="numeric" style={styles.input} />
                    </Field>
                    <Field label="Prep min" grow>
                      <TextInput value={inventory.form.prepMinutes} onChangeText={value => inventory.patchForm({ prepMinutes: value })} keyboardType="numeric" style={styles.input} />
                    </Field>
                  </View>
                  <Text style={styles.fieldLabel}>Note options</Text>
                  <Text style={styles.imageHint}>Add choices for this item, such as spicy, salty, or normal.</Text>
                  <View style={styles.noteRow}>
                    <TextInput
                      value={noteDraft}
                      onChangeText={setNoteDraft}
                      placeholder="Spicy"
                      placeholderTextColor="#9aa3af"
                      style={[styles.input, styles.noteInput]}
                    />
                    <Pressable
                      style={styles.ghostButton}
                      onPress={() => {
                        const next = noteDraft.trim();
                        if (!next || notes.some(option => option.toLowerCase() === next.toLowerCase())) {
                          setNoteDraft('');
                          return;
                        }
                        inventory.patchForm({ notes: [...notes, next].join('\n') });
                        setNoteDraft('');
                      }}
                    >
                      <Text style={styles.ghostButtonText}>Add</Text>
                    </Pressable>
                  </View>
                  {notes.length > 0 ? (
                    <View style={styles.noteList}>
                      {notes.map(option => (
                        <View key={option} style={styles.noteChip}>
                          <Text style={styles.noteChipText}>{option}</Text>
                          <Pressable
                            onPress={() => inventory.patchForm({
                              notes: notes.filter(item => item.toLowerCase() !== option.toLowerCase()).join('\n'),
                            })}
                          >
                            <Text style={styles.noteRemove}>Remove</Text>
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {inventory.usesMaterials ? (
                    <>
                  <Text style={styles.fieldLabel}>Raw materials for one item</Text>
                  <Text style={styles.imageHint}>Pick a raw material, then choose its unit. Chocolate in kilos can be used as 0.2 kilogram or 200 grams. Milk can be 0.1 liter or 100 milliliters.</Text>
                  <Pressable onPress={() => setMaterialOpen(open => !open)} style={styles.select}>
                    <Text style={ingredientId ? styles.selectValue : styles.selectPlaceholder}>
                      {inventory.materials.find(material => material.id === ingredientId)?.name || 'Select raw material'}
                    </Text>
                    <Text style={styles.caret}>{materialOpen ? '▲' : '▼'}</Text>
                  </Pressable>
                  {materialOpen ? (
                    <View style={styles.dropdown}>
                      {inventory.materials.filter(material => !inventory.recipe.some(line => line.material_id === material.id)).length === 0 ? (
                        <Text style={styles.imageHint}>Add raw materials first.</Text>
                      ) : (
                        inventory.materials.filter(material => !inventory.recipe.some(line => line.material_id === material.id)).map(material => (
                          <Pressable
                            key={material.id}
                            onPress={() => {
                              setIngredientId(material.id);
                              setIngredientUnit(unitCode(material.unit));
                              setMaterialOpen(false);
                              setUnitOpen(false);
                            }}
                            style={[styles.option, ingredientId === material.id && styles.optionOn]}
                          >
                            <Text style={[styles.optionText, ingredientId === material.id && styles.optionTextOn]}>
                              {material.name} · stock kept in {unitLabel(material.unit)}
                            </Text>
                          </Pressable>
                        ))
                      )}
                    </View>
                  ) : null}
                  <View style={styles.noteRow}>
                    <TextInput
                      value={ingredientQty}
                      onChangeText={setIngredientQty}
                      placeholder="Qty for one item"
                      placeholderTextColor="#9aa3af"
                      keyboardType="decimal-pad"
                      style={[styles.input, styles.noteInput]}
                    />
                    <View style={styles.unitPick}>
                      <Pressable onPress={() => setUnitOpen(open => !open)} style={styles.select}>
                        <Text style={styles.selectValue}>{unitLabel(ingredientUnit)}</Text>
                        <Text style={styles.caret}>{unitOpen ? '▲' : '▼'}</Text>
                      </Pressable>
                      {unitOpen ? (
                        <View style={styles.dropdown}>
                          {unitChoicesFor(inventory.materials.find(row => row.id === ingredientId)?.unit || ingredientUnit).map(choice => (
                            <Pressable
                              key={choice.code}
                              onPress={() => {
                                setIngredientUnit(choice.code);
                                setUnitOpen(false);
                              }}
                              style={[styles.option, ingredientUnit === choice.code && styles.optionOn]}
                            >
                              <Text style={[styles.optionText, ingredientUnit === choice.code && styles.optionTextOn]}>{choice.label}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                    </View>
                    <Pressable
                      style={styles.ghostButton}
                      onPress={() => {
                        const material = inventory.materials.find(row => row.id === ingredientId);
                        if (!material) {
                          return;
                        }
                        inventory.addIngredient(material.id, ingredientQty, ingredientUnit);
                        setIngredientQty('');
                        setIngredientId(0);
                        setMaterialOpen(false);
                        setUnitOpen(false);
                      }}
                    >
                      <Text style={styles.ghostButtonText}>Add</Text>
                    </Pressable>
                  </View>
                  {inventory.recipe.length === 0 ? (
                    <Text style={styles.imageHint}>No raw materials yet. Add oranges, sugar, or ice from Raw materials first, then attach them here.</Text>
                  ) : (
                    inventory.recipe.map(line => (
                      <View key={line.material_id} style={styles.noteChip}>
                        <Text style={styles.noteChipText}>
                          {inventory.materials.find(item => item.id === line.material_id)?.name || 'Material'} · {line.quantity} {unitLabel(line.unit)}
                        </Text>
                        <Pressable onPress={() => inventory.removeIngredient(line.material_id)}>
                          <Text style={styles.noteRemove}>Remove</Text>
                        </Pressable>
                      </View>
                    ))
                  )}
                    </>
                  ) : null}
                  <Text style={styles.fieldLabel}>Image</Text>
                  <View style={styles.imageRow}>
                    {inventory.form.imageUrl ? (
                      <Image source={{ uri: imageUri(inventory.form.imageUrl) }} style={styles.preview} resizeMode="cover" />
                    ) : (
                      <View style={styles.previewEmpty}>
                        <Text style={styles.photoEmptyText}>No image</Text>
                      </View>
                    )}
                    <View style={styles.imageActions}>
                      <Pressable style={styles.primaryButton} onPress={inventory.uploadImage} disabled={inventory.uploading}>
                        <Text style={styles.primaryButtonText}>{inventory.uploading ? 'Opening...' : 'Choose image'}</Text>
                      </Pressable>
                      {inventory.form.imageUrl ? (
                        <Pressable style={styles.ghostButton} onPress={() => inventory.patchForm({ imageUrl: '' })}>
                          <Text style={styles.ghostButtonText}>Remove</Text>
                        </Pressable>
                      ) : null}
                      <Text style={styles.imageHint}>The photo stays on this form until you tap Save.</Text>
                    </View>
                  </View>
                </ScrollView>
                {inventory.formError ? <Text style={styles.error}>{inventory.formError}</Text> : null}
                <View style={styles.modalActions}>
                  {inventory.mode === 'edit' ? (
                    <Pressable style={styles.dangerButton} onPress={inventory.removeItem} disabled={inventory.saving || inventory.uploading}>
                      <Text style={styles.primaryButtonText}>Delete</Text>
                    </Pressable>
                  ) : null}
                  <Pressable style={styles.ghostButton} onPress={inventory.closeModal}>
                    <Text style={styles.ghostButtonText}>Cancel</Text>
                  </Pressable>
                  <Pressable style={styles.primaryButton} onPress={inventory.saveItem} disabled={inventory.saving || inventory.uploading || !inventory.recipeReady}>
                    <Text style={styles.primaryButtonText}>{inventory.saving ? 'Saving...' : 'Save'}</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      ) : null}

      {busy ? (
        <Pressable style={styles.busy} onPress={() => undefined}>
          <View style={styles.busyCard}>
            <ActivityIndicator color={AQUA.primary} size="large" />
            <Text style={styles.busyText}>{busyLabel}</Text>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

function Summary({ label, value, hint, alert }: { label: string; value: string; hint?: string; alert?: boolean }) {
  return (
    <View style={styles.summaryCard}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, alert && styles.alertValue]}>{value}</Text>
      {hint ? <Text style={[styles.summaryHint, alert && styles.alertHint]}>{hint}</Text> : null}
    </View>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Field({ label, children, grow }: { label: string; children: ReactNode; grow?: boolean }) {
  return (
    <View style={[styles.field, grow && styles.fieldGrow]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#F7F3F2', flex: 1 },
  content: { gap: 14, padding: 16 },
  head: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  headText: { flex: 1 },
  title: { color: AQUA.ink, fontSize: 26, fontWeight: '700' },
  subtitle: { color: AQUA.muted, fontSize: 13, marginTop: 4 },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryButton: { backgroundColor: AQUA.primary, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  primaryButtonText: { color: '#fff', fontWeight: '700' },
  ghostButton: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  ghostButtonText: { color: AQUA.ink, fontWeight: '700' },
  dangerButton: { backgroundColor: '#111111', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  summaryCard: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 16, borderWidth: 1, flexGrow: 1, minWidth: 160, padding: 16 },
  summaryLabel: { color: AQUA.muted, fontSize: 13, fontWeight: '600' },
  summaryValue: { color: AQUA.ink, fontSize: 28, fontWeight: '500', marginTop: 8 },
  summaryHint: { color: '#47464B', fontSize: 12, fontWeight: '600', marginTop: 6 },
  alertValue: { color: '#B45309' },
  alertHint: { backgroundColor: '#FEF3C7', borderRadius: 12, color: '#78350F', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  tabTrack: { backgroundColor: '#F1EDED', borderColor: '#C8C5CB', borderRadius: 20, borderWidth: 1, flexDirection: 'row', gap: 4, padding: 4 },
  tab: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6 },
  tabOn: { backgroundColor: '#fff' },
  tabText: { color: '#47464B', fontWeight: '700' },
  tabTextOn: { color: '#1C1B1C' },
  viewBtn: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  viewBtnOn: { backgroundColor: '#fff' },
  viewBtnText: { color: '#1C1B1C', fontWeight: '700' },
  cardHead: { alignItems: 'flex-start', flexDirection: 'row', gap: 8, justifyContent: 'space-between' },
  cardTitle: { flex: 1 },
  statusBadge: { borderRadius: 12, fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
  statRow: { borderTopColor: '#F1EDED', borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', paddingTop: 8 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  missingTag: { backgroundColor: '#FFDAD6', borderRadius: 10, color: '#93000A', fontSize: 11, fontWeight: '700', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3 },
  statLabel: { color: '#77767B', fontSize: 11, fontWeight: '600' },
  statValue: { fontWeight: '700' },
  statPlain: { color: '#1C1B1C', fontSize: 13 },
  listCard: { backgroundColor: '#fff', borderColor: '#C8C5CB', borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  listHead: { backgroundColor: '#F7F3F2', flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  listRow: { alignItems: 'center', borderTopColor: '#F1EDED', borderTopWidth: 1, flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 12 },
  listCol: { color: '#47464B', flex: 1, fontSize: 13 },
  listName: { flex: 1.3 },
  listNameText: { color: '#1C1B1C', fontWeight: '700' },
  empty: { alignItems: 'center', backgroundColor: '#fff', borderColor: '#C8C5CB', borderRadius: 16, borderWidth: 1, gap: 6, padding: 28 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 4 },
  chip: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 18, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: AQUA.primary, borderColor: AQUA.primary },
  chipText: { color: AQUA.ink, fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  toolbar: { alignItems: 'center', backgroundColor: '#fff', borderColor: '#C8C5CB', borderRadius: 16, borderWidth: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', padding: 12 },
  search: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, color: AQUA.ink, paddingHorizontal: 12, paddingVertical: 10 },
  sortLabel: { color: AQUA.muted, fontSize: 12, fontWeight: '600' },
  sortRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sortChip: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 14, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6 },
  sortChipOn: { backgroundColor: AQUA.soft, borderColor: AQUA.primary },
  sortChipText: { color: AQUA.ink, fontSize: 12 },
  sortChipTextOn: { color: AQUA.header, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 16, borderWidth: 1, minWidth: 180, padding: 12, width: '18%' },
  photo: { backgroundColor: '#F1EDED', borderRadius: 12, height: 128, width: '100%' },
  photoEmpty: { alignItems: 'center', backgroundColor: '#F1EDED', borderRadius: 12, height: 128, justifyContent: 'center' },
  photoEmptyText: { color: '#98a2b3', fontSize: 12, fontWeight: '600' },
  itemName: { color: AQUA.ink, fontSize: 15, fontWeight: '700', marginTop: 10 },
  itemCategory: { color: AQUA.muted, fontSize: 12, marginTop: 2 },
  itemNotes: { color: AQUA.ink, fontSize: 12, marginTop: 6 },
  modalHead: { alignItems: 'center', flexDirection: 'row', gap: 12, justifyContent: 'space-between' },
  toggleRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  toggleLabel: { color: '#1C1B1C', fontSize: 13, fontWeight: '700' },
  noteRow: { alignItems: 'flex-start', flexDirection: 'row', gap: 8, marginBottom: 8 },
  unitPick: { minWidth: 150 },
  noteInput: { flex: 1 },
  noteList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  noteChip: { alignItems: 'center', backgroundColor: '#f3f3f3', borderRadius: 16, flexDirection: 'row', gap: 8, paddingHorizontal: 10, paddingVertical: 6 },
  ingredientOn: { borderColor: '#111111', borderWidth: 1 },
  noteChipText: { color: AQUA.ink, fontWeight: '700' },
  noteRemove: { color: AQUA.muted, fontSize: 12, fontWeight: '700' },
  metaRow: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 8 },
  meta: { color: AQUA.ink, fontSize: 12, marginTop: 2 },
  lowBadge: { backgroundColor: '#f3f3f3', borderRadius: 8, color: '#111111', fontSize: 11, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2 },
  outBadge: { backgroundColor: '#f3f3f3', borderRadius: 8, color: '#111111', fontSize: 11, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2 },
  modify: { marginTop: 10 },
  modifyText: { color: AQUA.primary, fontWeight: '700' },
  info: { color: AQUA.muted, textAlign: 'center' },
  error: { color: '#111111', fontWeight: '600' },
  overlay: { alignItems: 'center', backgroundColor: 'rgba(20,24,32,0.35)', bottom: 0, justifyContent: 'center', left: 0, position: 'absolute', right: 0, top: 0, zIndex: 20 },
  modal: { backgroundColor: '#fff', borderRadius: 18, maxHeight: '88%', maxWidth: 680, padding: 20, width: 640 },
  modalTitle: { color: AQUA.ink, flex: 1, fontSize: 22, fontWeight: '700' },
  modalTitleSpace: { marginBottom: 8 },
  modalScroll: { flexGrow: 0 },
  modalBody: { paddingBottom: 4, paddingTop: 8 },
  field: { marginBottom: 14 },
  fieldGrow: { flex: 1 },
  fieldLabel: { color: AQUA.muted, fontSize: 13, fontWeight: '600', marginBottom: 6 },
  input: { backgroundColor: '#f8faf8', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, color: AQUA.ink, height: 44, paddingHorizontal: 12 },
  select: { alignItems: 'center', backgroundColor: '#f8faf8', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, flexDirection: 'row', height: 44, justifyContent: 'space-between', paddingHorizontal: 12 },
  selectValue: { color: AQUA.ink, fontWeight: '600' },
  selectPlaceholder: { color: '#9aa3af' },
  caret: { color: AQUA.ink, fontSize: 12 },
  dropdown: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, marginTop: 6, overflow: 'hidden' },
  option: { paddingHorizontal: 12, paddingVertical: 10 },
  optionOn: { backgroundColor: '#111111' },
  optionText: { color: AQUA.ink, fontWeight: '600' },
  optionTextOn: { color: '#fff' },
  formRow: { flexDirection: 'row', gap: 12 },
  imageRow: { alignItems: 'center', flexDirection: 'row', gap: 14, marginBottom: 8 },
  imageActions: { flex: 1, gap: 8 },
  imageHint: { color: AQUA.muted, fontSize: 12, lineHeight: 18 },
  preview: { backgroundColor: '#f3f6f4', borderRadius: 12, height: 120, width: 160 },
  previewEmpty: { alignItems: 'center', backgroundColor: '#f3f6f4', borderRadius: 12, height: 120, justifyContent: 'center', width: 160 },
  modalActions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 8 },
  busy: { alignItems: 'center', backgroundColor: 'rgba(20,24,32,0.45)', bottom: 0, justifyContent: 'center', left: 0, position: 'absolute', right: 0, top: 0, zIndex: 40 },
  busyCard: { alignItems: 'center', backgroundColor: '#fff', borderRadius: 16, gap: 12, minWidth: 180, paddingHorizontal: 28, paddingVertical: 22 },
  busyText: { color: AQUA.ink, fontSize: 14, fontWeight: '700' },
});
