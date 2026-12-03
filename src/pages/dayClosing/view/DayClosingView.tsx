import { useAppRecords } from '../../../shared/storeData';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AQUA } from '../../../shared/theme';
import { PageHead } from '../../../shared/ui';

export function DayClosingView() {
  const [rows] = useAppRecords<{ title: string; detail: string }>('day-closing');
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead title="Day Closing" subtitle="End-of-day sales and cash summaries" />
      {rows.map(row => (
        <View key={row.title} style={styles.card}>
          <Text style={styles.title}>{row.title}</Text>
          <Text style={styles.detail}>{row.detail}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 10, padding: 16 },
  card: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
  },
  title: { color: AQUA.ink, fontSize: 16, fontWeight: '600' },
  detail: { color: AQUA.muted, marginTop: 4 },
});
