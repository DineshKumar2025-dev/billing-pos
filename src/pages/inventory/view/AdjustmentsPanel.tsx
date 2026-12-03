import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { loadMaterials } from '../model/MaterialsModel';
import {
  loadAdjustments,
  peekAdjustments,
  subscribeAdjustments,
  type AdjustType,
  type StockAdjustment,
} from '../model/AdjustmentsModel';

const filters = ['All', 'Added', 'Waste', 'Sale'] as const;

function clock(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

function isToday(value: string) {
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
}

function tone(type: AdjustType) {
  if (type === 'Added') {
    return { badge: '#DCFCE7', ink: '#14532D', delta: '#15803D' };
  }
  if (type === 'Waste') {
    return { badge: '#FEF3C7', ink: '#78350F', delta: '#B45309' };
  }
  return { badge: '#E5E1E3', ink: '#1C1B1C', delta: '#1C1B1C' };
}

export function AdjustmentsPanel({ schemaName, storeId }: { schemaName: string; storeId: number }) {
  const saved = peekAdjustments(schemaName, storeId);
  const [rows, setRows] = useState<StockAdjustment[]>(saved || []);
  const [loading, setLoading] = useState(!saved);
  const [filter, setFilter] = useState<(typeof filters)[number]>('All');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void loadMaterials(schemaName, storeId).catch(() => undefined);
    void loadAdjustments(schemaName, storeId)
      .then(setRows)
      .finally(() => setLoading(false));
    return subscribeAdjustments(() => {
      const next = peekAdjustments(schemaName, storeId);
      if (next) {
        setRows(next);
        setLoading(false);
      }
    });
  }, [schemaName, storeId]);

  const needle = query.trim().toLowerCase();
  const visible = rows.filter(row => {
    if (filter !== 'All' && row.adjust_type !== filter) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return row.target_name.toLowerCase().includes(needle)
      || row.reason.toLowerCase().includes(needle)
      || row.actor.toLowerCase().includes(needle);
  });
  const today = rows.filter(row => isToday(row.created_at));
  const added = today.filter(row => row.adjust_type === 'Added').length;
  const wasted = today.filter(row => row.adjust_type === 'Waste').reduce((sum, row) => sum + row.quantity, 0);
  const sold = today.filter(row => row.adjust_type === 'Sale').reduce((sum, row) => sum + row.quantity, 0);

  return (
    <View style={styles.wrap}>
      <View style={styles.cards}>
        <Card label="Adjustments Today" value={String(today.length)} hint="Logged entries" />
        <Card label="Added" value={String(added)} hint="New items and materials" good />
        <Card label="Waste" value={String(wasted)} hint="Raw material waste" warn />
        <Card label="Sales" value={String(sold)} hint="Customer purchases" />
      </View>
      <View style={styles.toolbar}>
        <View style={styles.filters}>
          {filters.map(name => (
            <Pressable key={name} onPress={() => setFilter(name)} style={[styles.pill, filter === name && styles.pillOn]}>
              <Text style={[styles.pillText, filter === name && styles.pillTextOn]}>{name}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search item, reason, or staff..."
          placeholderTextColor="#77767B"
          style={styles.search}
        />
      </View>
      <View style={styles.tableCard}>
        <View style={styles.tableHead}>
          <Text style={styles.tableTitle}>Adjustment Ledger</Text>
          <Text style={styles.count}>{visible.length}</Text>
          <Text style={styles.tableHint}>Added, waste, and sales are recorded here</Text>
        </View>
        {loading ? <ActivityIndicator color="#111111" style={styles.spinner} /> : null}
        <View style={styles.columns}>
          <Text style={[styles.col, styles.time]}>Time</Text>
          <Text style={[styles.col, styles.grow]}>Item / Material</Text>
          <Text style={[styles.col, styles.type]}>Type</Text>
          <Text style={[styles.col, styles.change]}>Change</Text>
          <Text style={[styles.col, styles.grow]}>Reason</Text>
          <Text style={[styles.col, styles.who]}>Updated By</Text>
        </View>
        {visible.length === 0 && !loading ? (
          <Text style={styles.empty}>No adjustments yet. They appear when you add an item, waste a raw material, or complete a sale.</Text>
        ) : (
          visible.map(row => {
            const color = tone(row.adjust_type);
            const sign = row.quantity > 0 ? `+${row.quantity}` : String(row.quantity);
            return (
              <View key={row.client_id || String(row.id)} style={styles.line}>
                <Text style={[styles.cell, styles.time]}>{clock(row.created_at)}</Text>
                <View style={styles.grow}>
                  <Text style={styles.name}>{row.target_name}</Text>
                  <Text style={styles.meta}>{row.category}</Text>
                </View>
                <View style={styles.type}>
                  <Text style={[styles.badge, { backgroundColor: color.badge, color: color.ink }]}>{row.adjust_type}</Text>
                </View>
                <Text style={[styles.cell, styles.change, { color: color.delta }]}>{sign} {row.unit}</Text>
                <Text style={[styles.cell, styles.grow]}>{row.reason}</Text>
                <Text style={[styles.cell, styles.who]}>{row.actor || 'staff'}</Text>
              </View>
            );
          })
        )}
      </View>
    </View>
  );
}

function Card({ label, value, hint, good, warn }: { label: string; value: string; hint: string; good?: boolean; warn?: boolean }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={[styles.cardValue, good && styles.good, warn && styles.warn]}>{value}</Text>
      <Text style={styles.cardHint}>{hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { flexGrow: 1, flexBasis: 180, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E1E7', borderRadius: 16, padding: 16, gap: 6 },
  cardLabel: { color: '#47464B', fontSize: 13 },
  cardValue: { color: '#1C1B1C', fontSize: 28 },
  cardHint: { color: '#47464B', fontSize: 12 },
  good: { color: '#15803D' },
  warn: { color: '#B45309' },
  toolbar: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E1E7', borderRadius: 16, padding: 12, gap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { borderRadius: 999, borderWidth: 1, borderColor: '#C8C5CB', backgroundColor: '#F7F3F2', paddingHorizontal: 14, paddingVertical: 6 },
  pillOn: { backgroundColor: '#111111', borderColor: '#111111' },
  pillText: { color: '#1C1B1C', fontSize: 13, fontWeight: '600' },
  pillTextOn: { color: '#FFFFFF' },
  search: { minHeight: 40, borderRadius: 12, borderWidth: 1, borderColor: '#C8C5CB', backgroundColor: '#F7F3F2', paddingHorizontal: 12, color: '#1C1B1C' },
  tableCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E4E1E7', borderRadius: 16, overflow: 'hidden' },
  tableHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F1EDED' },
  tableTitle: { color: '#1C1B1C', fontSize: 16, fontWeight: '600' },
  count: { backgroundColor: '#F1EDED', color: '#47464B', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2, fontSize: 12 },
  tableHint: { marginLeft: 'auto', color: '#47464B', fontSize: 12 },
  columns: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: '#F7F3F2' },
  col: { color: '#47464B', fontSize: 12, fontWeight: '600' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#F1EDED' },
  cell: { color: '#47464B', fontSize: 14 },
  time: { width: 84 },
  grow: { flex: 1 },
  type: { width: 88 },
  change: { width: 110, textAlign: 'right' },
  who: { width: 140 },
  name: { color: '#1C1B1C', fontWeight: '600' },
  meta: { color: '#47464B', fontSize: 12 },
  badge: { alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, fontSize: 12, fontWeight: '600' },
  empty: { padding: 24, color: '#47464B' },
  spinner: { marginVertical: 16 },
});
