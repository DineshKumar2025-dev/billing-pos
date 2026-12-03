import { useState } from 'react';
import { useAppRecords } from '../../../shared/storeData';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { Chip, PageHead, SummaryCard } from '../../../shared/ui';

export function ReportsView() {
  const [tab, setTab] = useState('Sales');
  const [topProducts] = useAppRecords<{ name: string; qty: string }>('reports');
  const [summary] = useAppRecords<{ label: string; value: string }>('reports-summary');

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead
        title="Reports"
        subtitle="Sales, products, orders, payments, and purchases"
        actions={(
          <Pressable onPress={() => Alert.alert('Export', 'The report for this date range is ready to export.')} style={styles.export}>
            <Text style={styles.exportText}>Export</Text>
          </Pressable>
        )}
      />
      <View style={styles.filters}>
        {['Sales', 'Products', 'Orders', 'Payments', 'Purchases'].map(label => (
          <Chip
            key={label}
            label={label}
            selected={tab === label}
            onPress={() => setTab(label)}
          />
        ))}
      </View>
      <View style={styles.summaryRow}>
        {summary.map((item, index) => (
          <SummaryCard key={item.label} label={item.label} value={item.value} accent={index === 0} />
        ))}
      </View>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{tab} overview</Text>
        <Text style={styles.meta}>Loaded from the store</Text>
        {topProducts.map(item => (
          <View key={item.name} style={styles.row}>
            <Text style={styles.title}>{item.name}</Text>
            <Text style={styles.title}>{item.qty}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 14, padding: 16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
  },
  cardTitle: { color: AQUA.ink, fontSize: 16, fontWeight: '700' },
  meta: { color: AQUA.muted, fontSize: 12, marginBottom: 8, marginTop: 4 },
  row: {
    borderTopColor: AQUA.line,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  title: { color: AQUA.ink, fontWeight: '600' },
  export: { backgroundColor: '#111111', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  exportText: { color: '#fff', fontWeight: '700' },
});
