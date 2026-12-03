import { useState } from 'react';
import { useAppRecords } from '../../../shared/storeData';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { Chip, PageHead, SummaryCard } from '../../../shared/ui';

type ExpenseRow = { note: string; category: string; amount: number; when: string };

export function ExpensesView() {
  const [rows, setRows] = useAppRecords<ExpenseRow>('expenses');
  const [period, setPeriod] = useState('This month');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('Utilities');
  const [amount, setAmount] = useState('');
  const shown = rows.filter(row => {
    if (period === 'Today') {
      return row.when === 'today';
    }
    if (period === 'All') {
      return true;
    }
    return true;
  });

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead title="Expenses" subtitle="Spend that is not stock" />
      <View style={styles.filters}>
        {['Today', 'This month', 'All', 'Calendar'].map(label => (
          <Chip key={label} label={label} selected={period === label} onPress={() => setPeriod(label)} />
        ))}
      </View>
      <View style={styles.summaryRow}>
        <SummaryCard label="Today" value={`₹${rows.filter(row => row.when === 'today').reduce((sum, row) => sum + row.amount, 0).toLocaleString('en-IN')}`} accent />
        <SummaryCard label="This month" value={`₹${rows.reduce((sum, row) => sum + row.amount, 0).toLocaleString('en-IN')}`} />
        <SummaryCard label="Entries" value={String(shown.length)} />
      </View>
      {period === 'Calendar' ? <Text style={styles.meta}>Showing 17 Nov 2026.</Text> : null}
      {shown.map(row => (
        <View key={row.note} style={styles.row}>
          <View>
            <Text style={styles.title}>{row.note}</Text>
            <Text style={styles.meta}>{row.category}</Text>
          </View>
          <Text style={styles.title}>₹{row.amount.toLocaleString('en-IN')}</Text>
        </View>
      ))}
      <View style={styles.add}>
        <Text style={styles.title}>Add expense</Text>
        <TextInput value={note} onChangeText={setNote} placeholder="Note" placeholderTextColor="#98a2b3" style={styles.input} />
        <TextInput value={category} onChangeText={setCategory} placeholder="Category" placeholderTextColor="#98a2b3" style={styles.input} />
        <TextInput value={amount} onChangeText={setAmount} placeholder="Amount" keyboardType="numeric" placeholderTextColor="#98a2b3" style={styles.input} />
        <Pressable
          style={styles.save}
          onPress={() => {
            if (!note.trim()) {
              return;
            }
            setRows(current => [{ note: note.trim(), category: category.trim() || 'Utilities', amount: Number(amount) || 0, when: 'today' }, ...current]);
            setNote('');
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
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  row: { alignItems: 'center', backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', padding: 12 },
  title: { color: AQUA.ink, fontWeight: '700' },
  meta: { color: AQUA.muted, fontSize: 12, marginTop: 4 },
  add: { backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, gap: 8, padding: 14 },
  input: { backgroundColor: '#f8faf8', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, color: AQUA.ink, height: 44, paddingHorizontal: 12 },
  save: { alignSelf: 'flex-start', backgroundColor: '#111111', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10 },
  saveText: { color: '#fff', fontWeight: '700' },
});
