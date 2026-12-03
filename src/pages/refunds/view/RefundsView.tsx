import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppRecords } from '../../../shared/storeData';
import { AQUA } from '../../../shared/theme';
import { Chip, PageHead, SummaryCard } from '../../../shared/ui';

type RefundRow = { id: string; method: string; amount: string; reason: string; customer: string };

export function RefundsView() {
  const [rows] = useAppRecords<RefundRow>('refunds');
  const total = rows.reduce((sum, row) => sum + Number(row.amount.replace(/[^\d.]/g, '') || 0), 0);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead title="Refunds" subtitle="Returned payments and reasons" />
      <View style={styles.summaryRow}>
        <SummaryCard label="Refunds" value={String(rows.length)} />
        <SummaryCard label="Total" value={`₹${total.toLocaleString('en-IN')}`} accent />
      </View>
      <View style={styles.filters}>
        <Chip label="All" selected />
        <Chip label="UPI" />
        <Chip label="Cash" />
        <Chip label="Card" />
      </View>
      {rows.map(row => (
        <View key={row.id} style={styles.row}>
          <View>
            <Text style={styles.title}>{row.id}</Text>
            <Text style={styles.meta}>
              {row.customer} · {row.method} · {row.reason}
            </Text>
          </View>
          <Text style={styles.amount}>{row.amount}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 12, padding: 16 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: {
    alignItems: 'center',
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 14,
  },
  title: { color: AQUA.ink, fontWeight: '700' },
  meta: { color: AQUA.muted, fontSize: 12, marginTop: 4 },
  amount: { color: '#b42318', fontWeight: '700' },
});
