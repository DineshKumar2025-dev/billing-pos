import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { SyncButton } from '../../../shared/ui';
import { usePaymentsViewModel } from '../viewmodel/PaymentsViewModel';

function money(value: number) {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PaymentsView() {
  const payments = usePaymentsViewModel();
  const summary = payments.summary;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>Payments</Text>
          <Text style={styles.subtitle}>Customer bills, payment details, and refunds</Text>
        </View>
        <View style={styles.headActions}>
          <SyncButton />
          <Pressable style={styles.refresh} onPress={payments.refresh}>
            <Text style={styles.refreshText}>{payments.refreshing ? 'Refreshing' : 'Refresh'}</Text>
          </Pressable>
        </View>
      </View>
      <View style={styles.summary}>
        <Card label="Total Orders" value={String(summary.orders)} />
        <Card label="Total Paid" value={summary.paid} />
        <Card label="Total Refunded" value={summary.refunded} />
        <Card label="Net Sales" value={summary.net} />
      </View>
      <View style={styles.filters}>
        {([
          ['All', `${summary.orders}`],
          ['Cash', `${summary.cash}`],
          ['Card', `${summary.card}`],
          ['UPI', `${summary.upi}`],
        ] as const).map(([label, count]) => (
          <Pressable key={label} onPress={() => payments.setMethod(label)} style={[styles.filter, payments.method === label && styles.filterOn]}>
            <Text style={[styles.filterText, payments.method === label && styles.filterTextOn]}>{label} ({count})</Text>
          </Pressable>
        ))}
        <Text style={styles.dates}>All Dates</Text>
        <TextInput
          value={payments.query}
          onChangeText={payments.setQuery}
          placeholder="Search by Order ID, Customer, Phone, Table..."
          placeholderTextColor="#98a2b3"
          style={styles.search}
        />
      </View>
      <View style={styles.headerRow}>
        {['Order ID', 'Customer', 'Phone', 'Table', 'Payment Mode', 'Paid At', 'Amount', 'Status', 'Action'].map(label => (
          <Text key={label} style={styles.headCell}>{label}</Text>
        ))}
      </View>
      {payments.rows.map(row => {
        const open = payments.openId === row.id;
        return (
          <View key={row.id}>
            <Pressable onPress={() => payments.toggle(row.id)} style={styles.row}>
              <Text style={[styles.cell, styles.link]}>{open ? '▾' : '▸'} {row.id}</Text>
              <Text style={styles.cell}>{row.customer}</Text>
              <Text style={styles.cell}>{row.phone}</Text>
              <Text style={styles.cell}>{row.table}</Text>
              <Text style={styles.cell}>{row.mode}</Text>
              <Text style={styles.cell}>{row.paidAt}</Text>
              <Text style={styles.cell}>{row.amount}</Text>
              <Text style={[styles.cell, row.status === 'Refunded' ? styles.refunded : styles.paid]}>{row.status}</Text>
              <Text style={styles.cell}>···</Text>
            </Pressable>
            {open ? (
              <View style={styles.detail}>
                <View style={styles.detailCard}>
                  <Text style={styles.detailTitle}>Bill Details</Text>
                  <Line label="Order ID" value={row.id} />
                  <Line label="Customer" value={row.customer} />
                  <Line label="Table" value={row.table} />
                  <Line label="Payment Mode" value={row.mode} />
                  <Line label="Paid At" value={row.paidAt} />
                </View>
                <View style={styles.detailCard}>
                  <Text style={styles.detailTitle}>Items ({row.items.length})</Text>
                  {row.items.map(item => (
                    <Text key={item.name} style={styles.item}>{item.name} ×{item.qty} · {money(item.price)} · {money(item.price * item.qty)}</Text>
                  ))}
                </View>
                <View style={styles.detailCard}>
                  <Text style={styles.detailTitle}>Amount Summary</Text>
                  <Line label="Subtotal" value={money(row.subtotal)} />
                  <Line label="Discount" value={money(row.discount)} />
                  <Line label="GST (5%)" value={money(row.gst)} />
                  <Text style={styles.total}>Total Amount {row.amount}</Text>
                  <View style={styles.detailActions}>
                    <Text style={styles.action}>Refund</Text>
                    <Text style={styles.action}>Print Bill</Text>
                  </View>
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
      <Text style={styles.footer}>Showing 1 – {payments.rows.length} of {summary.orders} payments</Text>
    </ScrollView>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={styles.cardValue}>{value}</Text>
    </View>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.line}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.lineValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 10, padding: 14 },
  head: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  headActions: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  title: { color: AQUA.ink, fontSize: 22, fontWeight: '800' },
  subtitle: { color: AQUA.muted, fontSize: 12 },
  refresh: { borderColor: AQUA.line, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  refreshText: { color: AQUA.ink, fontWeight: '700' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { backgroundColor: '#fff', borderRadius: 14, flexGrow: 1, minWidth: 150, padding: 14 },
  cardLabel: { color: AQUA.muted, fontSize: 12 },
  cardValue: { color: AQUA.ink, fontSize: 18, fontWeight: '800', marginTop: 4 },
  filters: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { backgroundColor: '#fff', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  filterOn: { backgroundColor: AQUA.header },
  filterText: { color: AQUA.ink, fontWeight: '700' },
  filterTextOn: { color: '#fff' },
  dates: { color: AQUA.ink, fontWeight: '700' },
  search: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, color: AQUA.ink, flexGrow: 1, height: 40, minWidth: 220, paddingHorizontal: 12 },
  headerRow: { backgroundColor: AQUA.header, borderRadius: 10, flexDirection: 'row' },
  headCell: { color: '#fff', flex: 1, fontSize: 12, fontWeight: '700', padding: 8 },
  row: { backgroundColor: '#fff', borderBottomColor: AQUA.line, borderBottomWidth: 1, flexDirection: 'row' },
  cell: { color: AQUA.ink, flex: 1, fontSize: 12, padding: 8 },
  link: { color: AQUA.header, fontWeight: '700' },
  paid: { color: AQUA.primary, fontWeight: '700' },
  refunded: { color: '#111111', fontWeight: '700' },
  detail: { backgroundColor: '#f7faf8', flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 10 },
  detailCard: { backgroundColor: '#fff', borderRadius: 12, flex: 1, minWidth: 200, padding: 10 },
  detailTitle: { color: AQUA.ink, fontWeight: '800', marginBottom: 6 },
  line: { marginTop: 4 },
  muted: { color: AQUA.muted, fontSize: 11 },
  lineValue: { color: AQUA.ink, fontWeight: '700' },
  item: { color: AQUA.ink, marginTop: 4 },
  total: { backgroundColor: AQUA.soft, borderRadius: 8, color: AQUA.header, fontWeight: '800', marginTop: 8, padding: 8 },
  detailActions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  action: { color: AQUA.header, fontWeight: '700' },
  footer: { color: AQUA.muted, marginTop: 4 },
});
