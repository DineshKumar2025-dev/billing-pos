import { useState } from 'react';
import { useAppRecords } from '../../../shared/storeData';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { Chip, PageHead, SummaryCard } from '../../../shared/ui';

const filters = ['All', 'Present', 'Absent', 'Leave', 'Permission', 'Holiday'];

type StaffRow = {
  name: string;
  role: string;
  shift: string;
  phone: string;
  status: string;
  hours: string;
  salary: number;
  loss: number;
};

export function StaffView() {
  const [rows, setRows] = useAppRecords<StaffRow>('staff');
  const [filter, setFilter] = useState('All');
  const [name, setName] = useState('');
  const [role, setRole] = useState('Server');
  const shown = rows.filter(row => filter === 'All' || row.status === filter);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead title="Time & Attendance" subtitle="Role, shift, hours, salary, and today’s status" />
      <View style={styles.summaryRow}>
        <SummaryCard label="Staff" value={String(rows.length)} />
        <SummaryCard label="Present" value={String(rows.filter(row => row.status === 'Present').length)} accent />
        <SummaryCard label="Leave" value={String(rows.filter(row => row.status === 'Leave').length)} />
        <SummaryCard label="Permission" value={String(rows.filter(row => row.status === 'Permission').length)} />
      </View>
      <View style={styles.filters}>
        {filters.map(label => (
          <Chip key={label} label={label} selected={filter === label} onPress={() => setFilter(label)} />
        ))}
      </View>
      {shown.map(row => (
        <View key={row.name} style={styles.row}>
          <View style={styles.grow}>
            <Text style={styles.title}>{row.name} · {row.role}</Text>
            <Text style={styles.meta}>{row.shift} · {row.phone} · {row.status}</Text>
          </View>
          <View>
            <Text style={styles.title}>{row.hours}h</Text>
            <Text style={styles.meta}>Pay ₹{(row.salary - row.loss).toLocaleString('en-IN')}</Text>
          </View>
        </View>
      ))}
      <View style={styles.add}>
        <Text style={styles.title}>Add staff</Text>
        <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor="#98a2b3" style={styles.input} />
        <TextInput value={role} onChangeText={setRole} placeholder="Roster job" placeholderTextColor="#98a2b3" style={styles.input} />
        <Pressable
          style={styles.save}
          onPress={() => {
            const next = name.trim();
            if (!next) {
              return;
            }
            setRows(current => [...current, { name: next, role: role.trim() || 'Server', shift: 'Lunch', phone: '—', status: 'Present', hours: '0', salary: 0, loss: 0 }]);
            setName('');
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
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { alignItems: 'center', backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', padding: 12 },
  grow: { flex: 1, marginRight: 8 },
  title: { color: AQUA.ink, fontWeight: '700' },
  meta: { color: AQUA.muted, fontSize: 12, marginTop: 4 },
  add: { backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 14 },
  input: { backgroundColor: '#f8faf8', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, color: AQUA.ink, height: 44, paddingHorizontal: 12 },
  save: { alignSelf: 'flex-start', backgroundColor: '#111111', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10 },
  saveText: { color: '#fff', fontWeight: '700' },
});
