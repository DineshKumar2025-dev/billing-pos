import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useEffect, useState } from 'react';
import { clearTable, getTableSeat, tablePressIgnored, type TableSeat } from '../model/TablesModel';
import { bookingDateLabel, bookingInstant, isBookingToday, useTablesViewModel } from '../viewmodel/TablesViewModel';

type TablesViewProps = {
  onOpenBilling?: (tableId: string) => void;
};

function money(value: number) {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function TablesView({ onOpenBilling }: TablesViewProps) {
  const floor = useTablesViewModel();

  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>Table View</Text>
          <Text style={styles.floorName}>{floor.floor} • {floor.summary.total} tables — Manage floor seating, active KOTs, and reservations.</Text>
        </View>
        <View style={styles.headActions}>
          <Pressable onPress={floor.bookingOpen ? floor.closeBooking : floor.openBooking} style={styles.primary}>
            <Text style={styles.primaryText}>{floor.bookingOpen ? 'Close booking' : '+ Book Table'}</Text>
          </Pressable>
          <Pressable disabled={floor.merged} onPress={floor.transfer} style={[styles.ghostBtn, floor.merged && styles.actionOff]}>
            <Text style={[styles.ghostBtnText, floor.merged && styles.actionTextOff]}>Transfer Table</Text>
          </Pressable>
          <Pressable disabled={floor.merged} onPress={floor.merge} style={[styles.ghostBtn, floor.merged && styles.actionOff]}>
            <Text style={[styles.ghostBtnText, floor.merged && styles.actionTextOff]}>Merge Bill</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.stats}>
        <Stat label="Total Tables" value={String(floor.summary.total)} hint="On this floor" />
        <Stat label="Occupied" value={`${floor.summary.occupied} (${floor.summary.percent}%)`} />
        <Stat label="Vacant" value={String(floor.summary.vacant)} hint="Ready" good />
        <Stat label="Pending KOTs" value={`${floor.summary.kots} Active`} />
      </View>

      <View style={styles.toolbar}>
        <View style={styles.floors}>
          {floor.floors.map(level => (
            <Pressable key={level} onPress={() => floor.setFloor(level)} style={[styles.floorChip, floor.floor === level && styles.floorChipOn]}>
              <Text style={[styles.floorChipText, floor.floor === level && styles.floorChipTextOn]}>{level}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.legend}>
          <Legend color="#C8C5CB" label="Empty" />
          <Legend color="#111111" label="Saved" />
          <Legend color="#B45309" label="KOT" />
          <Legend color="#BA1A1A" label="Needs cleaning" />
        </View>
      </View>

      {floor.notice ? <Text style={styles.notice}>{floor.notice}</Text> : null}

      <View style={styles.body}>
      <ScrollView contentContainerStyle={styles.grid} style={styles.floorScroll}>
        {floor.tables.map(table => (
          <TableCard
            key={`${table.id}-${table.phase}`}
            table={table}
            booking={floor.bookingOn(table.id)}
            onOpen={() => {
              if (tablePressIgnored()) {
                return;
              }
              const phase = getTableSeat(table.id)?.phase ?? table.phase;
              if (phase === 'done') {
                Alert.alert(`Clean ${table.id}?`, 'Accept to make this table empty and available.', [
                  { text: 'Not now', style: 'cancel' },
                  { text: 'Clean table', onPress: () => clearTable(table.id) },
                ]);
                return;
              }
              onOpenBilling?.(table.orderId
                ? floor.tables.find(item => item.orderId === table.orderId)?.id ?? table.id
                : table.id);
            }}
          />
        ))}
      </ScrollView>
      <View style={styles.bookings}>
        <View style={styles.bookHead}>
          <Text style={styles.bookTitle}>Pre-book</Text>
          <Pressable onPress={floor.bookingOpen ? floor.closeBooking : floor.openBooking} style={styles.bookAdd}>
            <Text style={styles.bookAddText}>{floor.bookingOpen ? 'Close' : '+ Book'}</Text>
          </Pressable>
        </View>
        <ScrollView style={styles.bookScroll} contentContainerStyle={styles.bookScrollContent}>
            <View style={styles.choiceRow}>
              {floor.dates.map(day => (
                <Pressable key={day} onPress={() => floor.setDate(day)} style={[styles.choice, floor.date === day && styles.choiceOn]}>
                  <Text style={[styles.choiceText, floor.date === day && styles.choiceTextOn]}>{bookingDateLabel(day)}</Text>
                </Pressable>
              ))}
            </View>
            {floor.bookingOpen ? (
          <View style={styles.form}>
            <TextInput value={floor.name} onChangeText={floor.setName} placeholder="Customer name" placeholderTextColor="#98a2b3" style={styles.input} />
            <TextInput value={floor.phone} onChangeText={floor.setPhone} placeholder="Phone" keyboardType="phone-pad" placeholderTextColor="#98a2b3" style={styles.input} />
            <TextInput value={floor.guests} onChangeText={floor.setGuests} placeholder="Guests" keyboardType="number-pad" placeholderTextColor="#98a2b3" style={styles.input} />
            <TextInput value={floor.note} onChangeText={floor.setNote} placeholder="Note" placeholderTextColor="#98a2b3" style={styles.input} />
            <View style={styles.choiceRow}>
              {floor.times.length === 0 ? <Text style={styles.bookMeta}>No times left today.</Text> : null}
              {floor.times.map(slot => (
                <Pressable key={slot} onPress={() => floor.setTime(slot)} style={[styles.choice, floor.time === slot && styles.choiceOn]}>
                  <Text style={[styles.choiceText, floor.time === slot && styles.choiceTextOn]}>{slot}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.bookMeta}>{floor.floor} tables · {floor.chosenSeats} seats selected</Text>
            <View style={styles.choiceRow}>
              {floor.availableTables.length === 0 ? <Text style={styles.bookMeta}>No {floor.floor} table is free at this time.</Text> : null}
              {floor.availableTables.map(table => {
                const on = floor.pickedIds.includes(table.id);
                return (
                  <Pressable key={table.id} onPress={() => floor.toggleTable(table.id)} style={[styles.choice, on && styles.choiceOn]}>
                    <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{table.id} · {table.pax}</Text>
                  </Pressable>
                );
              })}
            </View>
            {floor.unavailablePicked.map(table => (
              <View key={table.id}>
                <Text style={styles.bookMeta}>{table.id} is not available right now. Select another table.</Text>
                <View style={styles.choiceRow}>
                  {floor.openTables.map(next => (
                    <Pressable key={next.id} onPress={() => floor.swapPicked(table.id, next.id)} style={styles.choice}>
                      <Text style={styles.choiceText}>{next.id} · {next.pax}</Text>
                    </Pressable>
                  ))}
                  {floor.openTables.length === 0 ? <Text style={styles.bookMeta}>No free table on {floor.floor}.</Text> : null}
                </View>
              </View>
            ))}
            {floor.seatsShort > 0 ? (
              <Text style={styles.bookMeta}>Select more {floor.floor} tables. {floor.seatsShort} seats still needed.</Text>
            ) : null}
            <Pressable onPress={floor.saveBooking} style={styles.save}>
              <Text style={styles.saveText}>Save booking</Text>
            </Pressable>
          </View>
        ) : null}
        {floor.bookings.length === 0 ? <Text style={styles.bookMeta}>No reservations on {bookingDateLabel(floor.date)}.</Text> : null}
        {floor.bookings.map(item => (
          <View key={item.id} style={styles.bookCard}>
            <Text style={styles.bookName}>{item.name}</Text>
            <Text style={styles.bookMeta}>
              {bookingDateLabel(item.date)} · {[item.tableId, ...(item.extraTableIds ?? [])].join(' + ')} · {item.time} · {item.guests} guests
            </Text>
            {item.note ? <Text style={styles.bookMeta}>{item.note}</Text> : null}
            {floor.blockedTables(item.id).map(table => (
              <View key={table.id}>
                <Text style={styles.bookMeta}>{table.id} is not available right now. Select another table.</Text>
                <View style={styles.choiceRow}>
                  {floor.freeTablesFor(item.id, true).map(next => (
                    <Pressable key={next.id} onPress={() => floor.replaceTable(item.id, table.id, next.id)} style={styles.choice}>
                      <Text style={styles.choiceText}>{next.id} · {next.pax}</Text>
                    </Pressable>
                  ))}
                  {floor.freeTablesFor(item.id, true).length === 0 ? <Text style={styles.bookMeta}>No free table on this floor.</Text> : null}
                </View>
              </View>
            ))}
            {floor.needsAnotherTable(item.id) ? (
              <>
                <Text style={styles.bookMeta}>More guests than seats. Add another table.</Text>
                <View style={styles.choiceRow}>
                  {floor.freeTablesFor(item.id, isBookingToday(item.date)).map(table => (
                    <Pressable key={table.id} onPress={() => floor.addTable(item.id, table.id)} style={styles.choice}>
                      <Text style={styles.choiceText}>+ {table.id} · {table.pax}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
            <View style={styles.bookActions}>
              <Pressable
                onPress={() => {
                  const tableId = floor.seatBooking(item.id);
                  if (tableId) {
                    onOpenBilling?.(tableId);
                  }
                }}
                style={styles.bookAdd}
              >
                <Text style={styles.bookAddText}>Seat</Text>
              </Pressable>
              <Pressable onPress={() => floor.cancelBooking(item.id)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        ))}
        </ScrollView>
      </View>
      </View>

    </View>
  );
}

function TableCard({ table, booking, onOpen }: { table: TableSeat; booking?: { date: string; time: string; name: string }; onOpen?: () => void }) {
  const saved = table.phase === 'saved';
  const kot = table.phase === 'kot';
  const done = table.phase === 'done';
  const status = done ? 'Needs cleaning' : kot ? 'KOT' : saved ? 'Saved' : 'Empty';
  const action = done ? 'Mark Clean' : kot ? 'View KOT' : saved ? 'Settle' : 'Open';
  const dot = done ? '#BA1A1A' : kot ? '#B45309' : saved ? '#111111' : '#C8C5CB';
  const badge = done
    ? { backgroundColor: '#FFDAD6', color: '#93000A' }
    : kot
      ? { backgroundColor: '#FEF3C7', color: '#78350F' }
      : saved
        ? { backgroundColor: '#E5E1E3', color: '#1C1B1C' }
        : { backgroundColor: '#F1EDED', color: '#47464B' };
  const countdown = useCountdown(booking?.date, booking?.time);
  return (
    <Pressable onPress={onOpen} style={styles.card}>
      <View style={styles.cardTop}>
        <View>
          <Text style={styles.tableId}>{table.id}</Text>
          <Text style={styles.pax}>{table.pax} Pax</Text>
        </View>
        <View style={[styles.blankDot, { backgroundColor: dot }]} />
      </View>
      <View style={styles.activeFoot}>
        <View>
          <Text style={[styles.badge, badge]}>{status}</Text>
          {table.phase !== 'empty' && table.amount > 0 ? <Text style={styles.amount}>{money(table.amount)}</Text> : null}
          {booking && table.phase === 'empty' ? <Text style={styles.vacant}>{booking.name} · {countdown}</Text> : null}
        </View>
        <View style={styles.open}><Text style={styles.openText}>{action}</Text></View>
      </View>
    </Pressable>
  );
}

function useCountdown(date?: string, time?: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!date || !time) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [date, time]);
  if (!date || !time) {
    return '';
  }
  const left = bookingInstant(date, time) - now;
  if (left <= 0) {
    return 'Due now';
  }
  const total = Math.floor(left / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours >= 48) {
    return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  }
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function Stat({ label, value, hint, good }: { label: string; value: string; hint?: string; good?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, good && styles.good]}>{value}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: '#F7F3F2', flex: 1, gap: 16, padding: 16 },
  head: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  titleBlock: { flexShrink: 1, gap: 4 },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primary: { backgroundColor: '#111111', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  primaryText: { color: '#FFFFFF', fontWeight: '600' },
  ghostBtn: { backgroundColor: '#FFFFFF', borderColor: '#C8C5CB', borderRadius: 999, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10 },
  ghostBtnText: { color: '#1C1B1C', fontWeight: '600' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  toolbar: { alignItems: 'center', backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', padding: 12 },
  floors: { backgroundColor: '#F1EDED', borderColor: '#E4E1E7', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 4, padding: 4 },
  floorChip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  floorChipOn: { backgroundColor: '#111111' },
  floorChipText: { color: '#47464B', fontWeight: '600' },
  floorChipTextOn: { color: '#FFFFFF' },
  body: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  floorScroll: { flexGrow: 1, minWidth: 260 },
  bookings: { alignSelf: 'stretch', backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, minWidth: 220, padding: 16, width: 280 },
  bookScroll: { flex: 1 },
  bookScrollContent: { gap: 8, paddingBottom: 8 },
  bookTitle: { color: '#1c2430', fontWeight: '800' },
  bookHead: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  bookAdd: { backgroundColor: '#111111', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  bookAddText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  form: { gap: 8 },
  input: { backgroundColor: '#f8faf8', borderColor: '#e6ebf2', borderRadius: 10, borderWidth: 1, color: '#1c2430', height: 40, paddingHorizontal: 10 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { backgroundColor: '#f3f3f3', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6 },
  choiceOn: { backgroundColor: '#111111' },
  choiceText: { color: '#1c2430', fontSize: 11, fontWeight: '700' },
  choiceTextOn: { color: '#fff' },
  save: { alignSelf: 'flex-start', backgroundColor: '#111111', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  saveText: { color: '#fff', fontWeight: '700' },
  bookActions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  cancelText: { color: '#111111', fontWeight: '700', paddingVertical: 6 },
  bookCard: { borderTopColor: '#e6ebf2', borderTopWidth: 1, paddingTop: 8 },
  bookName: { color: '#1c2430', fontWeight: '700' },
  bookMeta: { color: '#667085', fontSize: 12, marginTop: 2 },
  countdown: { color: '#111111', fontSize: 12, fontWeight: '800', marginTop: 6 },
  title: { color: '#1C1B1C', fontSize: 28 },
  floorName: { color: '#47464B', fontSize: 14 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  dot: { borderRadius: 5, height: 10, width: 10 },
  legendText: { color: '#47464B', fontSize: 12, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, justifyContent: 'space-between', minHeight: 132, padding: 14, width: 180 },
  cardRunning: { backgroundColor: '#eef5ff', borderColor: '#c9ddff' },
  cardKot: { backgroundColor: '#fff7ea', borderColor: '#f6ddb0' },
  cardDone: { backgroundColor: '#fff1f2', borderColor: '#fecdd3' },
  cardTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  tableId: { color: '#1C1B1C', fontSize: 16, fontWeight: '600' },
  time: { color: '#3b82f6', fontWeight: '700' },
  kotBadge: { color: '#e39a12', fontSize: 12, fontWeight: '800' },
  blankDot: { borderRadius: 6, height: 10, width: 10 },
  pax: { color: '#47464B', fontSize: 13, marginTop: 2 },
  badge: { alignSelf: 'flex-start', borderRadius: 999, fontSize: 12, fontWeight: '600', overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 },
  paxRunning: { color: '#3b82f6' },
  paxKot: { color: '#e39a12' },
  paxDone: { color: '#e11d48' },
  vacant: { color: '#47464B', fontSize: 12, marginTop: 4 },
  open: { backgroundColor: '#F7F3F2', borderColor: '#C8C5CB', borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  openText: { color: '#1C1B1C', fontSize: 12, fontWeight: '600' },
  activeFoot: { alignItems: 'flex-end', borderTopColor: '#F1EDED', borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, paddingTop: 10 },
  order: { color: '#3b82f6', fontSize: 11, fontWeight: '700' },
  orderKot: { color: '#e39a12' },
  orderDone: { color: '#e11d48' },
  amount: { color: '#1c2430', fontSize: 13, fontWeight: '800', marginTop: 2 },
  amountKot: { color: '#1c2430' },
  arrow: { alignItems: 'center', backgroundColor: '#111111', borderRadius: 12, height: 24, justifyContent: 'center', width: 24 },
  arrowKot: { backgroundColor: '#f5a524' },
  arrowDone: { backgroundColor: '#e11d48' },
  arrowText: { color: '#fff', fontWeight: '800' },
  notice: { color: '#1C1B1C', fontWeight: '600' },
  stat: { backgroundColor: '#FFFFFF', borderColor: '#E4E1E7', borderRadius: 16, borderWidth: 1, flexBasis: 180, flexGrow: 1, gap: 4, padding: 16 },
  statLabel: { color: '#47464B', fontSize: 13 },
  statValue: { color: '#1C1B1C', fontSize: 28 },
  statHint: { color: '#47464B', fontSize: 12 },
  good: { color: '#15803D' },
  actionOff: { backgroundColor: '#F1EDED', borderColor: '#E5E5E5' },
  actionTextOff: { color: '#A3A3A3' },
});
