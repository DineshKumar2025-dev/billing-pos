import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLoyaltyCustomers } from '../model/LoyaltyModel';
import { moduleControlValue, useModuleControls } from '../../settings/model/SettingsModel';
import { AQUA } from '../../../shared/theme';
import { PageHead } from '../../../shared/ui';

export function LoyaltyView() {
  useModuleControls();
  const customers = useLoyaltyCustomers();
  const enabled = moduleControlValue('Loyalty', 'enabled') !== false;
  const reward = String(moduleControlValue('Loyalty', 'reward') || 'free item');
  const goal = Math.max(1, Number(moduleControlValue('Loyalty', 'visits')) || 10);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead title="Loyalty" subtitle="Paid visits that earn a free item" />
      <View style={styles.card}>
        <Text style={styles.title}>{enabled ? 'Loyalty is on' : 'Loyalty is off'}</Text>
        <Text style={styles.detail}>
          {enabled
            ? `${goal} visits earn a free ${reward}. Change this in Settings, under Business & Billing.`
            : 'Turn on Enable loyalty in Settings to give a free item after the loyalty count.'}
        </Text>
      </View>
      {enabled
        ? customers.map(row => {
          const left = Math.max(0, goal - (row.visits % goal || goal));
          const due = row.visits > 0 && row.visits % goal === 0;
          return (
            <View key={row.phone} style={styles.card}>
              <Text style={styles.title}>{row.phone}</Text>
              <Text style={styles.detail}>
                {row.name ? `${row.name} · ` : ''}{row.visits} visits · {due ? `free ${reward} was due` : `${left} visits still to go`}
              </Text>
            </View>
          );
        })
        : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 10, padding: 16 },
  card: { backgroundColor: AQUA.card, borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, gap: 6, padding: 14 },
  title: { color: AQUA.ink, fontSize: 16, fontWeight: '700' },
  label: { color: AQUA.muted, fontSize: 12, fontWeight: '700', marginTop: 6 },
  detail: { color: AQUA.muted, marginTop: 4 },
  input: { backgroundColor: '#f8faf8', borderColor: AQUA.line, borderRadius: 10, borderWidth: 1, color: AQUA.ink, height: 44, paddingHorizontal: 12 },
  save: { alignSelf: 'flex-start', backgroundColor: '#111111', borderRadius: 16, marginTop: 8, paddingHorizontal: 16, paddingVertical: 10 },
  saveText: { color: '#fff', fontWeight: '700' },
});
