import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { restoreSale } from '../../inventory/model/MaterialsModel';
import { currentStore } from '../../../shared/storeData';
import { AQUA } from '../../../shared/theme';
import { useOrdersViewModel } from '../viewmodel/OrdersViewModel';

const types = ['All', 'Dine-In', 'Pick-Up', 'Delivery'];

export function OrdersView() {
  const orders = useOrdersViewModel();
  const selected = orders.selected;
  const [restoreNote, setRestoreNote] = useState('');

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <View>
            <Text style={styles.title}>Order History</Text>
            <Text style={styles.subtitle}>Ordered, KOT, kitchen time, and payment for every bill</Text>
          </View>
          <Text style={styles.range}>06 Nov 2026 – 06 Nov 2026</Text>
          <TextInput
            value={orders.query}
            onChangeText={orders.setQuery}
            placeholder="Search by Order ID, Customer, Table..."
            placeholderTextColor="#98a2b3"
            style={styles.search}
          />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.types}>
          {types.map(type => (
            <Pressable key={type} onPress={() => orders.setType(type)} style={[styles.type, orders.type === type && styles.typeOn]}>
              <Text style={[styles.typeText, orders.type === type && styles.typeTextOn]}>{type}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View style={styles.summary}>
          <Card label="Total Orders" value={String(orders.summary.total)} />
          <Card label="Completed" value={String(orders.summary.completed)} />
          <Card label="Open" value={String(orders.summary.open)} />
          <Card label="Total Sales" value={orders.summary.sales} />
        </View>
        <ScrollView horizontal>
          <View>
            <View style={styles.headerRow}>
              {['Order ID', 'Order Type', 'Table', 'Customer', 'Ordered At', 'KOT', 'Payment', 'Kitchen Time', 'Total', 'Status', 'Action'].map(label => (
                <Text key={label} style={styles.headCell}>{label}</Text>
              ))}
            </View>
            {orders.orders.map(order => (
              <View key={order.id} style={styles.row}>
                <Text style={[styles.cell, styles.link]}>{order.id}</Text>
                <Text style={styles.cell}>{order.type}</Text>
                <Text style={styles.cell}>{order.table}</Text>
                <Text style={styles.cell}>{order.customer}</Text>
                <Text style={styles.cell}>{order.orderedAt}</Text>
                <Text style={styles.cell}>{order.kot}</Text>
                <Text style={styles.cell}>{order.payment}</Text>
                <Text style={styles.cell}>{order.kitchen}</Text>
                <Text style={styles.cell}>{order.total}</Text>
                <Text style={[styles.cell, order.status === 'Completed' ? styles.done : styles.open]}>{order.status}</Text>
                <Pressable onPress={() => orders.setSelected(order)} style={styles.viewBtn}>
                  <Text style={styles.viewText}>View</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </ScrollView>
      </ScrollView>
      {selected ? (
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Order Details – {selected.id}</Text>
              <Pressable onPress={() => orders.setSelected(null)}><Text style={styles.close}>×</Text></Pressable>
            </View>
            <View style={styles.modalGrid}>
              <Info label="Order ID" value={selected.id} />
              <Info label="Order Type" value={selected.type} />
              <Info label="Table" value={selected.table} />
              <Info label="Status" value={selected.status} />
            </View>
            <View style={styles.detailSplit}>
              <View style={styles.detailCard}>
                <Text style={styles.detailTitle}>Order Information</Text>
                <Info label="Customer" value={selected.customer} />
                <Info label="Ordered At" value={selected.orderedAt} />
                <Info label="KOT Time" value={selected.kot} />
                <Info label="Kitchen Time" value={selected.kitchen} />
                <Info label="Payment Mode" value={selected.payment} />
                <Info label="Bill Amount" value={selected.total} />
              </View>
              <View style={styles.detailCard}>
                <Text style={styles.detailTitle}>Items ({selected.items.length})</Text>
                {selected.items.length === 0 ? <Text style={styles.muted}>No items on this order.</Text> : selected.items.map(item => (
                  <Text key={item.name} style={styles.itemLine}>{item.name} ×{item.qty} · ₹{item.price.toFixed(2)}</Text>
                ))}
                <Text style={styles.total}>Total Amount {selected.total}</Text>
              </View>
            </View>
            <View style={styles.modalActions}>
              <Pressable
                style={styles.ghost}
                onPress={() => {
                  const store = currentStore();
                  void restoreSale(store.schemaName, store.storeId, selected.id)
                    .then(() => setRestoreNote('Stock restored for this sale.'))
                    .catch(err => setRestoreNote(err instanceof Error ? err.message : 'Could not restore stock.'));
                }}
              >
                <Text style={styles.ghostText}>Restore stock</Text>
              </Pressable>
              {restoreNote ? <Text style={styles.muted}>{restoreNote}</Text> : null}
              <Pressable style={styles.ghost}><Text style={styles.ghostText}>Print Bill</Text></Pressable>
              <Pressable style={styles.ghost}><Text style={styles.ghostText}>Download</Text></Pressable>
              <Pressable style={styles.primary} onPress={() => orders.setSelected(null)}><Text style={styles.primaryText}>Close</Text></Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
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

function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.info}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 12, padding: 14 },
  head: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  title: { color: AQUA.ink, fontSize: 22, fontWeight: '800' },
  subtitle: { color: AQUA.muted, fontSize: 12 },
  range: { backgroundColor: '#fff', borderRadius: 12, color: AQUA.ink, paddingHorizontal: 12, paddingVertical: 8 },
  search: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, color: AQUA.ink, flexGrow: 1, height: 40, minWidth: 200, paddingHorizontal: 12 },
  types: { gap: 8 },
  type: { backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  typeOn: { backgroundColor: AQUA.header },
  typeText: { color: AQUA.ink, fontWeight: '700' },
  typeTextOn: { color: '#fff' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: { backgroundColor: '#fff', borderRadius: 14, flexGrow: 1, minWidth: 140, padding: 14 },
  cardLabel: { color: AQUA.muted, fontSize: 12 },
  cardValue: { color: AQUA.ink, fontSize: 20, fontWeight: '800', marginTop: 4 },
  headerRow: { backgroundColor: AQUA.header, borderTopLeftRadius: 12, borderTopRightRadius: 12, flexDirection: 'row' },
  headCell: { color: '#fff', fontSize: 12, fontWeight: '700', padding: 10, width: 130 },
  row: { backgroundColor: '#fff', borderBottomColor: AQUA.line, borderBottomWidth: 1, flexDirection: 'row' },
  cell: { color: AQUA.ink, fontSize: 12, padding: 10, width: 130 },
  link: { color: AQUA.header, fontWeight: '700' },
  done: { color: AQUA.primary, fontWeight: '700' },
  open: { color: '#111111', fontWeight: '700' },
  viewBtn: { justifyContent: 'center', paddingHorizontal: 8 },
  viewText: { color: AQUA.primary, fontWeight: '700' },
  overlay: { alignItems: 'center', backgroundColor: 'rgba(20,24,32,0.45)', bottom: 0, justifyContent: 'center', left: 0, position: 'absolute', right: 0, top: 0 },
  modal: { backgroundColor: '#fff', borderRadius: 16, maxWidth: 760, padding: 16, width: '92%' },
  modalHead: { alignItems: 'center', backgroundColor: AQUA.header, borderRadius: 10, flexDirection: 'row', justifyContent: 'space-between', padding: 12 },
  modalTitle: { color: '#fff', fontWeight: '800' },
  close: { color: '#fff', fontSize: 22, fontWeight: '700' },
  modalGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  info: { minWidth: 140 },
  muted: { color: AQUA.muted, fontSize: 12 },
  infoValue: { color: AQUA.ink, fontWeight: '700', marginTop: 2 },
  detailSplit: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  detailCard: { backgroundColor: '#f7faf8', borderRadius: 12, flex: 1, minWidth: 240, padding: 12 },
  detailTitle: { color: AQUA.ink, fontWeight: '800', marginBottom: 8 },
  itemLine: { color: AQUA.ink, marginTop: 4 },
  total: { backgroundColor: AQUA.soft, borderRadius: 8, color: AQUA.header, fontWeight: '800', marginTop: 10, padding: 8 },
  modalActions: { flexDirection: 'row', gap: 8, justifyContent: 'flex-end', marginTop: 12 },
  ghost: { borderColor: AQUA.line, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  ghostText: { color: AQUA.ink, fontWeight: '700' },
  primary: { backgroundColor: AQUA.header, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 },
  primaryText: { color: '#fff', fontWeight: '700' },
});
