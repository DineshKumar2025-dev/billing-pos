import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import type { KotStatus } from '../model/KitchenModel';
import { kotDateLabel, useKitchenViewModel } from '../viewmodel/KitchenViewModel';

const tones: Record<KotStatus, { head: string; wash: string }> = {
  New: { head: '#111111', wash: '#f5f5f5' },
  Preparing: { head: '#404040', wash: '#f5f5f5' },
  Ready: { head: '#262626', wash: '#f5f5f5' },
  Serve: { head: '#525252', wash: '#f5f5f5' },
  Completed: { head: '#737373', wash: '#fafafa' },
};

const nextLabel: Partial<Record<KotStatus, string>> = {
  New: 'Start Preparing',
  Preparing: 'Ready',
  Ready: 'Serve',
  Serve: 'Complete',
};

export function KitchenView() {
  const kitchen = useKitchenViewModel();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const pickedOutside = !kitchen.dates.includes(kitchen.date);

  return (
    <View style={styles.page}>
      <View style={styles.head}>
        <View>
          <Text style={styles.title}>KOT (Kitchen Order Tickets)</Text>
          <Text style={styles.subtitle}>Track and manage kitchen orders from preparation to completion.</Text>
        </View>
        <View style={styles.toggle}>
          <Pressable onPress={() => kitchen.setLayout('board')} style={[styles.toggleBtn, kitchen.layout === 'board' && styles.toggleOn]}>
            <Text style={[styles.toggleText, kitchen.layout === 'board' && styles.toggleTextOn]}>Kanban Board</Text>
          </Pressable>
          <Pressable onPress={() => kitchen.setLayout('table')} style={[styles.toggleBtn, kitchen.layout === 'table' && styles.toggleOn]}>
            <Text style={[styles.toggleText, kitchen.layout === 'table' && styles.toggleTextOn]}>Table View</Text>
          </Pressable>
        </View>
        <TextInput
          value={kitchen.query}
          onChangeText={kitchen.setQuery}
          placeholder="Search KOT, item or table..."
          placeholderTextColor="#98a2b3"
          style={styles.search}
        />
      </View>
      <View style={styles.dates}>
        {kitchen.dates.map(day => (
          <Pressable key={day} onPress={() => kitchen.setDate(day)} style={[styles.stat, kitchen.date === day && styles.statOn]}>
            <Text style={[styles.statLabel, kitchen.date === day && styles.statTextOn]}>{kotDateLabel(day)}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setCalendarOpen(open => !open)} style={[styles.stat, (calendarOpen || pickedOutside) && styles.statOn]}>
          <Text style={[styles.statLabel, (calendarOpen || pickedOutside) && styles.statTextOn]}>
            {pickedOutside ? kotDateLabel(kitchen.date) : 'Calendar'}
          </Text>
        </Pressable>
        <Text style={styles.completedCount}>{kitchen.completedOnDate} completed</Text>
      </View>
      {calendarOpen ? (
        <KotCalendar
          selected={kitchen.date}
          counts={kitchen.orderCounts}
          onSelect={day => {
            kitchen.setDate(day);
            setCalendarOpen(false);
          }}
        />
      ) : null}
      {kitchen.notice ? <Text style={styles.notice}>{kitchen.notice}</Text> : null}
      <View style={styles.stats}>
        <Stat label="All" value={String(kitchen.total)} selected={kitchen.status === 'All'} onPress={() => kitchen.setStatus('All')} />
        {kitchen.columns.map(column => (
          <Stat
            key={column.status}
            label={column.status}
            value={String(column.cards.length)}
            selected={kitchen.status === column.status}
            onPress={() => kitchen.setStatus(column.status)}
          />
        ))}
        {kitchen.kinds.filter(kind => kind !== 'All').map(kind => (
          <Stat key={kind} label={kind} value="" selected={kitchen.kind === kind} onPress={() => kitchen.setKind(kitchen.kind === kind ? 'All' : kind)} />
        ))}
      </View>
      {kitchen.layout === 'board' ? (
        <ScrollView horizontal style={styles.boardScroll} contentContainerStyle={styles.board}>
          {kitchen.visibleColumns.map(column => (
            <View key={column.status} style={[styles.column, { backgroundColor: tones[column.status].wash }]}>
              <View style={[styles.columnHead, { backgroundColor: tones[column.status].head }]}>
                <Text style={styles.columnTitle}>{column.status}</Text>
                <View style={styles.count}><Text style={styles.countText}>{column.cards.length}</Text></View>
              </View>
              <ScrollView style={styles.columnScroll} contentContainerStyle={styles.columnBody}>
                {column.cards.length === 0 ? (
                  <Text style={styles.empty}>No tickets in {column.status.toLowerCase()}.</Text>
                ) : column.cards.map(card => (
                  <View key={card.key} style={styles.ticket}>
                    <View style={styles.ticketTop}>
                      <Text style={styles.ticketId}>{card.code}</Text>
                      <Text style={styles.place}>{card.ticket.place}</Text>
                    </View>
                    <Text style={styles.meta}>{card.code === card.ticket.id ? card.ticket.type : card.ticket.id} · {card.ticket.place}</Text>
                    {card.items.map(item => (
                      <View key={item.id} style={styles.itemRow}>
                        <Text style={styles.item}>{item.qty} × {item.name}</Text>
                        {column.status !== 'Serve' && column.status !== 'Completed' && nextLabel[item.status] ? (
                          <Pressable onPress={() => kitchen.advanceItem(card.ticket.id, item.id)} style={styles.itemButton}>
                            <Text style={styles.itemButtonText}>{nextLabel[item.status]}</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ))}
                    {card.allServed ? (
                      <Pressable onPress={() => kitchen.complete(card.ticket.id)} style={styles.actionButton}>
                        <Text style={styles.action}>Complete</Text>
                      </Pressable>
                    ) : null}
                    {column.status === 'Completed' ? (
                      <Text style={styles.done}>Completed{card.ticket.doneAt ? ` · ${card.ticket.doneAt}` : ''}</Text>
                    ) : null}
                  </View>
                ))}
              </ScrollView>
            </View>
          ))}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {kitchen.visibleColumns.flatMap(column => column.cards).map(card => (
            <View key={card.key} style={styles.listRow}>
              <Text style={styles.ticketId}>{card.code}</Text>
              <Text style={styles.meta}>{columnStatus(card.items[0]?.status)}</Text>
              <Text style={styles.meta}>{card.ticket.place || card.ticket.type}</Text>
              <Text style={styles.meta}>{card.items.map(item => `${item.name} · ${item.code}`).join(', ')}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function KotCalendar({
  selected,
  counts,
  onSelect,
}: {
  selected: string;
  counts: Record<string, number>;
  onSelect: (iso: string) => void;
}) {
  const [year, month] = selected.split('-').map(Number);
  const [cursor, setCursor] = useState(() => new Date(year, (month || 1) - 1, 1));
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const lead = monthStart.getDay();
  const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const cells = [...Array(lead).fill(''), ...Array.from({ length: daysInMonth }, (_, index) => String(index + 1))];
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const title = monthStart.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  return (
    <View style={styles.calendar}>
      <View style={styles.calendarHead}>
        <Pressable onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} style={styles.calendarNav}>
          <Text style={styles.calendarNavText}>‹</Text>
        </Pressable>
        <Text style={styles.calendarTitle}>{title}</Text>
        <Pressable onPress={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} style={styles.calendarNav}>
          <Text style={styles.calendarNavText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.calendarWeek}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(label => (
          <Text key={label} style={styles.calendarWeekText}>{label}</Text>
        ))}
      </View>
      <View style={styles.calendarGrid}>
        {cells.map((day, index) => {
          if (!day) {
            return <View key={`blank-${index}`} style={styles.calendarDay} />;
          }
          const iso = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
          const on = iso === selected;
          const future = iso > todayIso;
          return (
            <Pressable key={iso} disabled={future} onPress={() => onSelect(iso)} style={[styles.calendarDay, on && styles.calendarDayOn]}>
              <Text style={[styles.calendarDayText, on && styles.calendarDayTextOn, future && styles.calendarDayOff]}>{day}</Text>
              {counts[iso] ? <Text style={[styles.calendarMark, on && styles.calendarDayTextOn]}>{counts[iso]}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function columnStatus(status?: KotStatus) {
  return status ?? '';
}

function Stat({ label, value, selected, onPress }: { label: string; value: string; selected?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.stat, selected && styles.statOn]}>
      {value ? <Text style={[styles.statValue, selected && styles.statTextOn]}>{value}</Text> : null}
      <Text style={[styles.statLabel, selected && styles.statTextOn]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1, padding: 14 },
  head: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  title: { color: AQUA.ink, fontSize: 22, fontWeight: '800' },
  subtitle: { color: AQUA.muted, fontSize: 12, marginTop: 2 },
  toggle: { backgroundColor: '#fff', borderRadius: 18, flexDirection: 'row', padding: 4 },
  toggleBtn: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  toggleOn: { backgroundColor: AQUA.header },
  toggleText: { color: AQUA.ink, fontWeight: '700' },
  toggleTextOn: { color: '#fff' },
  search: { backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, color: AQUA.ink, flexGrow: 1, height: 40, minWidth: 180, paddingHorizontal: 12 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 12 },
  dates: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 12 },
  calendar: { alignSelf: 'flex-start', backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 16, borderWidth: 1, marginTop: 8, padding: 12, width: 320 },
  calendarHead: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  calendarTitle: { color: '#111111', fontWeight: '800' },
  calendarNav: { paddingHorizontal: 10, paddingVertical: 4 },
  calendarNavText: { color: '#111111', fontSize: 20, fontWeight: '700' },
  calendarWeek: { flexDirection: 'row', marginTop: 8 },
  calendarWeekText: { color: '#737373', flex: 1, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarDay: { alignItems: 'center', height: 40, justifyContent: 'center', width: '14.28%' },
  calendarDayOn: { backgroundColor: '#111111', borderRadius: 10 },
  calendarDayText: { color: '#111111', fontWeight: '700' },
  calendarDayTextOn: { color: '#ffffff' },
  calendarDayOff: { color: '#d4d4d4' },
  calendarMark: { color: '#737373', fontSize: 9, fontWeight: '700' },
  completedCount: { color: '#111111', fontWeight: '800', marginLeft: 4 },
  notice: { color: '#111111', marginTop: 8 },
  stat: { alignItems: 'center', backgroundColor: '#fff', borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
  statOn: { backgroundColor: '#111111', borderColor: '#111111' },
  statValue: { color: AQUA.ink, fontWeight: '800' },
  statLabel: { color: AQUA.muted, fontSize: 12 },
  statTextOn: { color: '#ffffff' },
  boardScroll: { flex: 1 },
  board: { flexGrow: 1, gap: 12, paddingBottom: 12 },
  column: { borderRadius: 16, width: 240 },
  columnScroll: { flex: 1 },
  columnHead: { alignItems: 'center', borderTopLeftRadius: 16, borderTopRightRadius: 16, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 10 },
  columnTitle: { color: '#fff', fontWeight: '800' },
  count: { backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  countText: { color: '#fff', fontWeight: '800' },
  columnBody: { gap: 8, padding: 10 },
  empty: { color: AQUA.muted, padding: 12, textAlign: 'center' },
  ticket: { backgroundColor: '#fff', borderRadius: 14, padding: 12 },
  ticketTop: { flexDirection: 'row', justifyContent: 'space-between' },
  ticketId: { color: AQUA.ink, fontWeight: '800' },
  place: { color: AQUA.muted, fontSize: 12 },
  meta: { color: AQUA.muted, fontSize: 12, marginTop: 4 },
  itemRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  item: { color: AQUA.ink, flex: 1, fontSize: 13 },
  itemButton: { borderColor: '#111111', borderRadius: 8, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 4 },
  itemButtonText: { color: '#111111', fontSize: 11, fontWeight: '700' },
  actionButton: { alignSelf: 'flex-start', borderColor: '#111111', borderRadius: 12, borderWidth: 1, marginTop: 8, paddingHorizontal: 10, paddingVertical: 6 },
  action: { color: AQUA.primary, fontWeight: '700' },
  progress: { color: '#111111', fontWeight: '700', marginTop: 8 },
  ready: { color: AQUA.header, fontWeight: '700', marginTop: 8 },
  done: { color: AQUA.primary, fontSize: 12, marginTop: 8 },
  list: { gap: 8, paddingBottom: 16 },
  listRow: { backgroundColor: '#fff', borderRadius: 12, gap: 4, padding: 12 },
});
