import { useRef } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLoyaltyCustomers } from '../../loyalty/model/LoyaltyModel';
import { moduleControlValue, useModuleControls } from '../../settings/model/SettingsModel';
import { useBillingViewModel } from '../viewmodel/BillingViewModel';

type BillingViewProps = {
  onBack?: () => void;
  orderKind?: 'takeaway' | 'table';
  tableId?: string;
};

function money(value: number) {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function BillingView({ onBack, orderKind = 'takeaway', tableId = '' }: BillingViewProps) {
  const bill = useBillingViewModel(orderKind, tableId);
  useModuleControls();
  const loyaltyCustomers = useLoyaltyCustomers();
  const loyaltyOn = moduleControlValue('Loyalty', 'enabled') !== false;
  const loyaltyGoal = Math.max(1, Number(moduleControlValue('Loyalty', 'visits')) || 10);
  const loyaltyReward = String(moduleControlValue('Loyalty', 'reward') || 'free item');
  const loyaltyVisits = loyaltyCustomers.find(row => row.phone === bill.phone)?.visits || 0;
  const loyaltyDue = loyaltyOn && bill.phone.length === 10 && (loyaltyVisits + 1) % loyaltyGoal === 0;
  const formTouch = useRef(0);

  function markForm() {
    formTouch.current = Date.now();
  }

  function leave() {
    if (Date.now() - formTouch.current < 600) {
      return;
    }
    const hasDetails =
      bill.lines.length > 0 ||
      bill.customer.trim() !== '' ||
      bill.phone.trim() !== '' ||
      bill.pay !== 'Not Paid' ||
      Number(bill.discountDraft) > 0 ||
      bill.appliedRaw > 0;
    if (!hasDetails) {
      onBack?.();
      return;
    }
    Alert.alert('Leave this order?', 'Cancel this order or save it.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Cancel this order', style: 'destructive', onPress: () => { bill.cancelOrder(); onBack?.(); } },
      {
        text: 'Save',
        onPress: () => {
          void bill.finish('save').then(ok => {
            if (ok) {
              onBack?.();
            }
          });
        },
      },
    ]);
  }

  return (
    <View style={styles.page}>
      <View style={styles.cats}>
        <Text style={styles.catsTitle}>Categories</Text>
        <ScrollView style={styles.catScroll}>
          <Pressable onPress={() => bill.setCategory('All')} style={[styles.cat, bill.category === 'All' && styles.catOn]}>
            <Text style={[styles.catText, bill.category === 'All' && styles.catTextOn]}>All</Text>
            <Text style={[styles.catCount, bill.category === 'All' && styles.catTextOn]}>
              {bill.categories.reduce((sum, item) => sum + item.count, 0)}
            </Text>
          </Pressable>
          {bill.categories.map(item => {
            const on = bill.category === item.name;
            return (
              <Pressable key={item.name} onPress={() => bill.setCategory(item.name)} style={[styles.cat, on && styles.catOn]}>
                <Text style={[styles.catText, on && styles.catTextOn]}>{item.name}</Text>
                <Text style={[styles.catCount, on && styles.catTextOn]}>{item.count}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.menu}>
        <View style={styles.toolbar}>
          <TextInput
            value={bill.query}
            onChangeText={bill.setQuery}
            placeholder="Search item by name or code..."
            placeholderTextColor="#98a2b3"
            style={styles.search}
          />
          <Pressable onPress={() => bill.setInStockOnly(!bill.inStockOnly)} style={[styles.iconBtn, bill.inStockOnly && styles.iconBtnOn]}>
            <Text style={[styles.iconBtnText, bill.inStockOnly && styles.iconBtnTextOn]}>Stock</Text>
          </Pressable>
          <Pressable onPress={() => bill.setLayout('grid')} style={[styles.iconBtn, bill.layout === 'grid' && styles.iconBtnOn]}>
            <Text style={[styles.iconBtnText, bill.layout === 'grid' && styles.iconBtnTextOn]}>Grid</Text>
          </Pressable>
          <Pressable onPress={() => bill.setLayout('list')} style={[styles.iconBtn, bill.layout === 'list' && styles.iconBtnOn]}>
            <Text style={[styles.iconBtnText, bill.layout === 'list' && styles.iconBtnTextOn]}>List</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={bill.layout === 'grid' ? styles.grid : styles.list}>
          {bill.products.map(item => (
            <View key={item.id} style={bill.layout === 'grid' ? styles.product : styles.productRow}>
              <Image source={{ uri: item.image }} style={bill.layout === 'grid' ? styles.photo : styles.photoSm} />
              <View style={bill.layout === 'list' ? styles.productBody : undefined}>
                <View style={styles.stockRow}>
                  <Text style={[styles.stock, item.tone === 'out' && styles.stockOut, item.tone === 'low' && styles.stockLow]}>{item.stock}</Text>
                  <Text style={styles.price}>{money(item.price)}</Text>
                </View>
                <Text style={styles.productName}>{item.name}</Text>
              </View>
              <Pressable disabled={item.tone === 'out'} onPress={() => bill.addItem(item)} style={[styles.add, item.tone === 'out' && styles.addOff]}>
                <Text style={[styles.addText, item.tone === 'out' && styles.addTextOff]}>{item.tone === 'out' ? 'Out of Stock' : '+ Add'}</Text>
              </Pressable>
            </View>
          ))}
          {bill.products.length === 0 ? <Text style={styles.empty}>No items in this category.</Text> : null}
        </ScrollView>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" style={styles.ticket} contentContainerStyle={styles.ticketBody}>
        <View onTouchStart={markForm}>
        <View style={styles.orderHead}>
          <View style={styles.orderTitle}>
            <Pressable onPress={leave} style={styles.back}>
              <Text style={styles.backText}>← Back</Text>
            </Pressable>
            <Text style={styles.orderNo}>{bill.mode === 'Dine-In' ? bill.bookedTable : 'Takeaway'}</Text>
            <Text style={styles.badge}>{bill.mode === 'Dine-In' ? 'Dine-In' : 'Takeaway'}</Text>
          </View>
          <View style={styles.lineHead}>
            <Text style={styles.section}>Order Items ({bill.lines.length})</Text>
            <Pressable onPress={bill.clear}><Text style={styles.clear}>Clear All</Text></Pressable>
          </View>
        </View>
        <View style={styles.pair}>
          <View style={styles.pairField}>
            <Text style={styles.label}>Phone Number</Text>
            <TextInput value={bill.phone} onChangeText={bill.setPhone} onFocus={markForm} blurOnSubmit={false} placeholder="10-digit phone" placeholderTextColor="#98a2b3" keyboardType="phone-pad" maxLength={10} style={styles.input} />
          </View>
          <View style={styles.pairField}>
            <Text style={styles.label}>Customer Name *</Text>
            <TextInput value={bill.customer} onChangeText={bill.setCustomer} onFocus={markForm} blurOnSubmit={false} placeholder="Customer name" placeholderTextColor="#98a2b3" style={styles.input} />
          </View>
        </View>
        {loyaltyOn && bill.phone.length === 10 ? (
          <Text style={styles.notice}>
            {loyaltyDue
              ? `Eligible for free ${loyaltyReward}`
              : `${loyaltyVisits} visits · ${loyaltyGoal - (loyaltyVisits % loyaltyGoal)} more for free ${loyaltyReward}`}
          </Text>
        ) : null}
        {bill.lines.length === 0 ? (
          <View style={styles.emptyCart}>
            <Text style={styles.emptyTitle}>No Items Selected</Text>
            <Text style={styles.empty}>Please select items from the menu to add to the order.</Text>
          </View>
        ) : (
          bill.lines.map(line => (
            <View key={line.id} style={styles.line}>
              <View style={styles.lineText}>
                <Text style={styles.lineName}>{line.name}</Text>
                {bill.kotLabel(line.id) ? <Text style={styles.kotState}>{bill.kotLabel(line.id)}</Text> : null}
                <Text style={styles.linePrice}>{money(line.price * line.qty)}</Text>
              </View>
              <View style={styles.qty}>
                {bill.doneCount(line.id) >= line.qty ? (
                  <Text style={styles.served}>Served</Text>
                ) : (
                  <Pressable onPress={() => bill.changeQty(line.id, -1)} style={styles.qtyBtn}><Text style={styles.qtyText}>−</Text></Pressable>
                )}
                <Text style={styles.qtyValue}>{line.qty}</Text>
                <Pressable onPress={() => bill.changeQty(line.id, 1)} style={styles.qtyBtn}><Text style={styles.qtyText}>+</Text></Pressable>
              </View>
            </View>
          ))
        )}
        <Text style={styles.section}>Payment Method</Text>
        <View style={styles.chips}>
          {['Not Paid', 'Cash', 'Card', 'UPI'].map(method => (
            <Pressable key={method} onPress={() => bill.setPay(method)} style={[styles.chip, bill.pay === method && styles.chipOn]}>
              <Text style={[styles.chipText, bill.pay === method && styles.chipTextOn]}>{method}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.discountHead}>
          <Text style={styles.label}>Discount</Text>
          <View style={styles.switch}>
            <Pressable onPress={() => bill.setDiscountMode('amount')} style={[styles.switchBtn, bill.discountMode === 'amount' && styles.switchOn]}>
              <Text style={[styles.switchText, bill.discountMode === 'amount' && styles.switchTextOn]}>Amount</Text>
            </Pressable>
            <Pressable onPress={() => bill.setDiscountMode('percent')} style={[styles.switchBtn, bill.discountMode === 'percent' && styles.switchOn]}>
              <Text style={[styles.switchText, bill.discountMode === 'percent' && styles.switchTextOn]}>Percentage</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.discountRow}>
          <TextInput
            value={bill.discountDraft}
            onChangeText={bill.setDiscountDraft}
            onFocus={markForm}
            blurOnSubmit={false}
            keyboardType="decimal-pad"
            style={[styles.input, styles.discountInput]}
          />
          <Text style={styles.discountUnit}>{bill.discountMode === 'percent' ? '%' : '₹'}</Text>
          <Pressable onPress={bill.applyDiscount} style={styles.apply}><Text style={styles.applyText}>Apply</Text></Pressable>
        </View>
        <View style={styles.gstBox}>
          <Text style={styles.label}>GST (5%)</Text>
          <Text style={styles.gst}>{money(bill.gst)}</Text>
        </View>
        <Text style={styles.applied}>
          Applied {bill.appliedMode === 'percent' ? `${bill.appliedRaw}%` : money(bill.appliedRaw)} · {money(bill.discountValue)}
        </Text>
        <View style={styles.totalBox}>
          <Text style={styles.totalLabel}>Total Amount</Text>
          <Text style={styles.totalValue}>{money(bill.total)}</Text>
        </View>
        {bill.notice ? <Text style={styles.notice}>{bill.notice}</Text> : null}
        {bill.canForceStock ? (
          <Pressable onPress={() => { void bill.finish('paid', true).then(ok => { if (ok) onBack?.(); }); }}>
            <Text style={styles.notice}>Allow negative stock and continue</Text>
          </Pressable>
        ) : null}
        <View style={styles.actions}>
          <Pressable style={styles.ghost} onPress={() => { void bill.finish('save').then(ok => { if (ok) onBack?.(); }); }}><Text style={styles.ghostText}>Save</Text></Pressable>
          <Pressable
            disabled={bill.kotLocked}
            style={[styles.ghost, bill.kotLocked && styles.ghostOff]}
            onPress={() => { void bill.finish('kot').then(ok => { if (ok) onBack?.(); }); }}
          >
            <Text style={[styles.ghostText, bill.kotLocked && styles.ghostTextOff]}>{bill.kotLocked ? 'KOT sent' : 'KOT'}</Text>
          </Pressable>
          <Pressable style={styles.paid} onPress={() => { void bill.finish('paid').then(ok => { if (ok) onBack?.(); }); }}><Text style={styles.paidText}>It's Paid</Text></Pressable>
        </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#F7F3F2', flex: 1, flexDirection: 'row', gap: 12, padding: 12 },
  cats: { alignSelf: 'stretch', backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, padding: 8, width: 200 },
  catScroll: { flex: 1 },
  catsTitle: { color: '#47464B', fontSize: 12, fontWeight: '600', marginBottom: 8, paddingHorizontal: 4 },
  cat: { alignItems: 'center', backgroundColor: '#F7F3F2', borderColor: '#E4E1E7', borderRadius: 10, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, paddingHorizontal: 10, paddingVertical: 8 },
  catOn: { backgroundColor: '#111111', borderColor: '#111111' },
  catText: { color: '#1C1B1C', flex: 1, fontSize: 13, fontWeight: '600' },
  catTextOn: { color: '#FFFFFF' },
  catCount: { color: '#47464B', fontSize: 12, fontWeight: '600' },
  menu: { backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, flex: 1, padding: 8 },
  toolbar: { alignItems: 'center', flexDirection: 'row', gap: 8, marginBottom: 8 },
  search: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 12, borderWidth: 1, color: '#1C1B1C', flex: 1, height: 36, paddingHorizontal: 12 },
  iconBtn: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  iconBtnOn: { backgroundColor: '#111111', borderColor: '#111111' },
  iconBtnText: { color: '#1C1B1C', fontSize: 12, fontWeight: '600' },
  iconBtnTextOn: { color: '#FFFFFF' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 },
  list: { gap: 8, paddingBottom: 12 },
  product: { backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, flexGrow: 1, maxWidth: '48%', minWidth: 200, padding: 10 },
  productRow: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 14, borderWidth: 1, flexDirection: 'row', gap: 10, padding: 8 },
  productBody: { flex: 1 },
  photo: { backgroundColor: '#F1EDED', borderRadius: 12, height: 120, width: '100%' },
  photoSm: { backgroundColor: '#F1EDED', borderRadius: 10, height: 58, width: 58 },
  stockRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  stock: { backgroundColor: '#F1EDED', borderRadius: 999, color: '#47464B', fontSize: 11, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  stockLow: { backgroundColor: '#FEF3C7', color: '#78350F' },
  stockOut: { backgroundColor: '#FFDAD6', color: '#93000A' },
  productName: { color: '#1C1B1C', fontWeight: '600', marginTop: 6 },
  price: { color: '#1C1B1C', fontSize: 12, fontWeight: '600' },
  add: { alignItems: 'center', backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 999, borderWidth: 1, marginTop: 8, paddingVertical: 7 },
  addOff: { backgroundColor: '#F1EDED', borderColor: '#E4E1E7' },
  addText: { color: '#1C1B1C', fontWeight: '600' },
  addTextOff: { color: '#47464B' },
  ticket: { alignSelf: 'stretch', backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, flexGrow: 0, flexShrink: 0, width: 380 },
  ticketBody: { padding: 14, paddingBottom: 24 },
  orderTitle: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  back: { height: 32, justifyContent: 'center', paddingHorizontal: 2 },
  backText: { color: '#47464B', fontSize: 14, fontWeight: '600' },
  modes: { flexDirection: 'row', gap: 8 },
  mode: { borderColor: '#e3ebe6', borderRadius: 18, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8 },
  modeOn: { backgroundColor: '#111111', borderColor: '#111111' },
  modeText: { color: '#1c2430', fontSize: 12, fontWeight: '700' },
  modeTextOn: { color: '#fff' },
  orderHead: { alignItems: 'center', borderBottomColor: '#F1EDED', borderBottomWidth: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', paddingBottom: 8 },
  orderNo: { color: '#1C1B1C', fontSize: 16, fontWeight: '600' },
  badge: { backgroundColor: '#F1EDED', borderRadius: 999, color: '#1C1B1C', fontSize: 11, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  pair: { flexDirection: 'row', gap: 8 },
  pairField: { flex: 1 },
  label: { color: '#667085', fontSize: 12, fontWeight: '700', marginTop: 10 },
  input: { backgroundColor: '#f8faf8', borderColor: '#e3ebe6', borderRadius: 10, borderWidth: 1, color: '#1c2430', height: 40, marginTop: 4, paddingHorizontal: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { borderColor: '#d9e5de', borderRadius: 14, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 5 },
  chipOn: { backgroundColor: '#111111', borderColor: '#111111' },
  chipText: { color: '#1C1B1C', fontSize: 12 },
  chipTextOn: { color: '#FFFFFF', fontWeight: '600' },
  lineHead: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  section: { color: '#1C1B1C', fontWeight: '600', marginTop: 0 },
  clear: { color: '#111111', fontWeight: '700' },
  emptyCart: { alignItems: 'center', paddingVertical: 16 },
  emptyTitle: { color: '#1c2430', fontWeight: '800' },
  empty: { color: '#667085', marginTop: 4, textAlign: 'center' },
  line: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  lineText: { flex: 1 },
  lineName: { color: '#1c2430', fontWeight: '700' },
  linePrice: { color: '#667085', fontSize: 12, marginTop: 2 },
  qty: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  qtyBtn: { alignItems: 'center', borderColor: '#d9e5de', borderRadius: 8, borderWidth: 1, height: 28, justifyContent: 'center', width: 28 },
  qtyText: { color: '#111111', fontWeight: '800' },
  qtyValue: { color: '#1c2430', fontWeight: '800', minWidth: 16, textAlign: 'center' },
  served: { color: '#15803D', fontSize: 12, fontWeight: '700' },
  kotState: { color: '#15803D', fontSize: 12, fontWeight: '700', marginTop: 2 },
  discountHead: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  switch: { backgroundColor: '#f3f6f4', borderRadius: 14, flexDirection: 'row', marginTop: 8, padding: 3 },
  switchBtn: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  switchOn: { backgroundColor: '#111111' },
  switchText: { color: '#1c2430', fontSize: 12, fontWeight: '700' },
  switchTextOn: { color: '#fff' },
  discountRow: { alignItems: 'center', flexDirection: 'row', gap: 6, marginTop: 6 },
  discountInput: { flex: 1, marginTop: 0 },
  discountUnit: { color: '#111111', fontWeight: '800' },
  apply: { backgroundColor: '#f3f3f3', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  applyText: { color: '#111111', fontWeight: '800' },
  gstBox: { alignItems: 'flex-end', marginTop: 8 },
  gst: { color: '#1c2430', fontWeight: '800', marginTop: 4 },
  applied: { color: '#667085', fontSize: 12, marginTop: 6 },
  totalBox: { alignItems: 'center', backgroundColor: '#F7F3F2', borderColor: '#E4E1E7', borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 12, paddingVertical: 12 },
  totalLabel: { color: '#111111', fontWeight: '700' },
  totalValue: { color: '#111111', fontSize: 20, fontWeight: '800' },
  notice: { color: '#111111', fontWeight: '700', marginTop: 8 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  ghost: { alignItems: 'center', borderColor: '#d9e5de', borderRadius: 22, borderWidth: 1, flex: 1, paddingVertical: 12 },
  ghostOff: { backgroundColor: '#f3f3f3', borderColor: '#e5e5e5' },
  ghostText: { color: '#1c2430', fontWeight: '800' },
  ghostTextOff: { color: '#a3a3a3' },
  paid: { alignItems: 'center', backgroundColor: '#111111', borderRadius: 22, flex: 1, paddingVertical: 12 },
  paidText: { color: '#fff', fontWeight: '800' },
});
