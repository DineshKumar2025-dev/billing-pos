import { useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View, type ReactNode } from 'react-native';
import { subscribeOutbox } from '../data/local/database';
import { pendingSyncCount, readLogin, syncOfflineFor } from '../data/net/apiClient';
import { subscribeSyncActivity, syncActivity } from './syncActivity';
import { AQUA } from './theme';

let manualSync = false;
let syncToken = 0;
const manualSyncListeners = new Set<() => void>();

function setManualSync(value: boolean) {
  manualSync = value;
  manualSyncListeners.forEach(listener => listener());
}

export function subscribeManualSync(listener: () => void) {
  manualSyncListeners.add(listener);
  return () => {
    manualSyncListeners.delete(listener);
  };
}

export function manualSyncing() {
  return manualSync;
}

/** Send queued offline changes in the background. With nothing queued, show an alert. */
export async function runManualSync() {
  if (manualSync) {
    return;
  }
  const current = readLogin();
  if (!current) {
    return;
  }
  if (pendingSyncCount(current.email) === 0) {
    Alert.alert('No data to sync');
    return;
  }
  const token = syncToken + 1;
  syncToken = token;
  setManualSync(true);
  const stopped = () => syncToken !== token;
  try {
    await syncOfflineFor(current.email, stopped, true);
  } catch {
    // Rows that did not reach the server stay in the count.
  } finally {
    if (!stopped()) {
      setManualSync(false);
    }
  }
}

export function SyncButton() {
  const login = readLogin();
  const email = login?.email || '';
  const count = useSyncExternalStore(subscribeOutbox, () => pendingSyncCount(email));
  const syncing = useSyncExternalStore(subscribeManualSync, manualSyncing);
  const background = useSyncExternalStore(subscribeSyncActivity, syncActivity);

  return (
    <Pressable accessibilityRole="button" onPress={() => { void runManualSync(); }} style={styles.refresh}>
      <Text style={styles.refreshText}>Sync</Text>
      {syncing || background ? <ActivityIndicator color="#111111" size="small" style={styles.syncSpinner} /> : null}
      {count > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{count > 99 ? '99+' : String(count)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return <View style={styles.page}>{children}</View>;
}

export function PageHead({
  title,
  subtitle,
  onRefresh,
  leading,
  actions,
}: {
  title: string;
  subtitle: string;
  onRefresh?: () => void;
  leading?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <View style={styles.head}>
      <View style={styles.titleMark}>
        <View style={styles.titleBox} />
      </View>
      <View style={styles.headText}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
      <View style={styles.headActions}>
        {leading}
        <SyncButton />
        {onRefresh ? (
          <Pressable
            accessibilityRole="button"
            onPress={onRefresh}
            style={styles.refresh}>
            <Text style={styles.refreshText}>Refresh</Text>
          </Pressable>
        ) : null}
        {actions}
      </View>
    </View>
  );
}

export function SummaryCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <View style={[styles.summaryCard, accent && styles.summaryAccent]}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={[styles.summaryValue, accent && styles.summaryValueAccent]}>
        {value}
      </Text>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1, padding: 16 },
  head: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  titleMark: {
    alignItems: 'center',
    backgroundColor: AQUA.soft,
    borderRadius: 10,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  titleBox: {
    backgroundColor: AQUA.primary,
    borderRadius: 3,
    height: 14,
    width: 14,
  },
  headText: { flex: 1 },
  title: { color: AQUA.ink, fontSize: 22, fontWeight: '700' },
  subtitle: { color: AQUA.muted, fontSize: 13, marginTop: 2 },
  headActions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  refresh: {
    alignItems: 'center',
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  refreshText: { color: AQUA.ink, fontWeight: '600' },
  syncSpinner: { height: 14, width: 14 },
  badge: {
    alignItems: 'center',
    backgroundColor: '#111111',
    borderRadius: 9,
    minWidth: 18,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  badgeText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  summaryCard: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    flexGrow: 1,
    minWidth: 140,
    padding: 14,
  },
  summaryAccent: { backgroundColor: AQUA.soft, borderColor: '#cfe9d7' },
  summaryLabel: { color: AQUA.muted, fontSize: 12, fontWeight: '600' },
  summaryValue: {
    color: AQUA.ink,
    fontSize: 22,
    fontWeight: '700',
    marginTop: 8,
  },
  summaryValueAccent: { color: AQUA.primary },
  chip: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: AQUA.primary, borderColor: AQUA.primary },
  chipText: { color: AQUA.ink, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: AQUA.onPrimary },
  card: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
  },
});
