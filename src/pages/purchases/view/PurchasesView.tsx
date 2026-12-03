import { useState } from 'react';
import { useAppRecords } from '../../../shared/storeData';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { PageHead, SummaryCard } from '../../../shared/ui';

type PurchaseRow = { id: string; supplier: string; category: string; amount: number; status: string };

export function PurchasesView() {
  const [rows, setRows] = useAppRecords<PurchaseRow>('purchases');
  const [supplier, setSupplier] = useState('');
  const [invoice, setInvoice] = useState('');
  const [category, setCategory] = useState('Groceries');
  const [amount, setAmount] = useState('');

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead title="Purchases" subtitle="Supplier invoices that bring stock back" />
      <View style={styles.summaryRow}>
        <SummaryCard label="This month" value={`₹${rows.reduce((sum, row) => sum + row.amount, 0).toLocaleString('en-IN')}`} accent />
        <SummaryCard label="Pending" value={String(rows.filter(row => row.status !== 'Received').length)} />
        <SummaryCard label="Received" value={String(rows.filter(row => row.status === 'Received').length)} />
      </View>
      <View style={styles.chart}>
        {Object.entries(rows.reduce<Record<string, number>>((groups, row) => {
          groups[row.category] = (groups[row.category] || 0) + row.amount / 100;
          return groups;
        }, {})).map(([label, width]) => (
          <View key={String(label)} style={styles.barRow}>
            <Text style={styles.meta}>{label}</Text>
            <View style={[styles.bar, { width: Number(width) }]} />
          </View>
        ))}
      </View>
      {rows.map(row => (
        <View key={row.id} style={styles.row}>
          <View style={styles.grow}>
            <Text style={styles.title}>{row.id} · {row.supplier}</Text>
            <Text style={styles.meta}>{row.category} · ₹{row.amount.toLocaleString('en-IN')}</Text>
          </View>
          <Pressable
            onPress={() => setRows(current => current.map(item => item.id === row.id ? { ...item, status: 'Received' } : item))}
            style={styles.badge}
          >
            <Text style={styles.badgeText}>{row.status}</Text>
          </Pressable>
        </View>
      ))}
      <View style={styles.add}>
        <Text style={styles.title}>Record invoice</Text>
        <TextInput value={supplier} onChangeText={setSupplier} placeholder="Supplier" placeholderTextColor="#98a2b3" style={styles.input} />
        <TextInput value={invoice} onChangeText={setInvoice} placeholder="Invoice number" placeholderTextColor="#98a2b3" style={styles.input} />
        <TextInput value={category} onChangeText={setCategory} placeholder="Category" placeholderTextColor="#98a2b3" style={styles.input} />
        <TextInput value={amount} onChangeText={setAmount} placeholder="Amount" keyboardType="numeric" placeholderTextColor="#98a2b3" style={styles.input} />
        <Pressable
          style={styles.save}
          onPress={() => {
            if (!supplier.trim() || !invoice.trim()) {
              return;
            }
            setRows(current => [{ id: invoice.trim(), supplier: supplier.trim(), category: category.trim() || 'Groceries', amount: Number(amount) || 0, status: 'Pending' }, ...current]);
            setSupplier('');
            setInvoice('');
            setAmount('');
          }}
        >
          <Text style={styles.saveText}>Add</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 12, padding: 16 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  chart: { backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 14 },
  barRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  bar: { backgroundColor: '#111111', borderRadius: 6, height: 10 },
  row: { alignItems: 'center', backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', padding: 12 },
  grow: { flex: 1 },
  title: { color: AQUA.ink, fontWeight: '700' },
  meta: { color: AQUA.muted, fontSize: 12, marginTop: 4, width: 80 },
  badge: { backgroundColor: '#f3f3f3', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  badgeText: { color: '#111111', fontWeight: '700' },
  add: { backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 14 },
  input: { backgroundColor: '#f8faf8', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, color: AQUA.ink, height: 44, paddingHorizontal: 12 },
  save: { alignSelf: 'flex-start', backgroundColor: '#111111', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10 },
  saveText: { color: '#fff', fontWeight: '700' },
});
