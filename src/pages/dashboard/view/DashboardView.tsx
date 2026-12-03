import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppRecords } from '../../../shared/storeData';
import type { ScreenName } from '../../../shared/ScreenName';
import { AQUA } from '../../../shared/theme';
import { Card, Chip, PageHead, SummaryCard } from '../../../shared/ui';

type DashboardViewProps = {
  onOpen?: (name: ScreenName) => void;
};

export function DashboardView({ onOpen }: DashboardViewProps) {
  const [recentOrders] = useAppRecords<{ id: string; type: string; table: string; amount: string; status: string }>('dashboard-orders');
  const [lowStock] = useAppRecords<{ name: string; stock: string }>('dashboard-stock');
  const [summary] = useAppRecords<{ label: string; value: string }>('dashboard-summary');
  const [glance] = useAppRecords<{ label: string; value: string }>('dashboard-glance');
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead
        title="Dashboard"
        subtitle="Real-time overview of your restaurant business"
      />
      <View style={styles.summaryRow}>
        {summary.map((item, index) => (
          <SummaryCard key={item.label} label={item.label} value={item.value} accent={index === 0} />
        ))}
      </View>

      <View style={styles.split}>
        <Card>
          <Text style={styles.cardTitle}>Today at a Glance</Text>
          <View style={styles.glanceGrid}>
            {glance.map(item => (
              <Glance key={item.label} label={item.label} value={item.value} />
            ))}
          </View>
        </Card>
        <Card>
          <Text style={styles.cardTitle}>Quick Actions</Text>
          <View style={styles.actions}>
            <Chip label="Tables" onPress={() => onOpen?.('Tables')} />
            <Chip label="Billing" onPress={() => onOpen?.('Billing')} />
            <Chip label="Kitchen" onPress={() => onOpen?.('Kitchen')} />
            <Chip label="Orders" onPress={() => onOpen?.('Orders')} />
            <Chip label="Inventory" onPress={() => onOpen?.('Inventory')} />
            <Chip label="Reports" onPress={() => onOpen?.('Reports')} />
          </View>
        </Card>
      </View>

      <View style={styles.split}>
        <View style={styles.grow}>
          <Card>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>Recent Orders</Text>
              <Pressable onPress={() => onOpen?.('Orders')}>
                <Text style={styles.link}>View All →</Text>
              </Pressable>
            </View>
            {recentOrders.map(order => (
              <View key={order.id} style={styles.row}>
                <View style={styles.grow}>
                  <Text style={styles.rowTitle}>{order.id}</Text>
                  <Text style={styles.rowMeta}>
                    {order.type} · {order.table}
                  </Text>
                </View>
                <View>
                  <Text style={styles.rowTitle}>{order.amount}</Text>
                  <Text style={styles.rowMeta}>{order.status}</Text>
                </View>
              </View>
            ))}
          </Card>
        </View>
        <View style={styles.side}>
          <Card>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>Low Stock</Text>
              <Pressable onPress={() => onOpen?.('Inventory')}>
                <Text style={styles.link}>Inventory →</Text>
              </Pressable>
            </View>
            {lowStock.map(item => (
              <View key={item.name} style={styles.row}>
                <Text style={styles.rowTitle}>{item.name}</Text>
                <Text style={styles.alert}>{item.stock}</Text>
              </View>
            ))}
          </Card>
        </View>
      </View>
    </ScrollView>
  );
}

function Glance({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.glance}>
      <Text style={styles.glanceValue}>{value}</Text>
      <Text style={styles.glanceLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 16, padding: 16 },
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  split: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  grow: { flexGrow: 1, flexBasis: '58%', minWidth: 280 },
  side: { flexGrow: 1, flexBasis: '34%', minWidth: 240 },
  cardTitle: { color: AQUA.ink, fontSize: 16, fontWeight: '700', marginBottom: 12 },
  cardHead: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  link: { color: AQUA.primary, fontSize: 13, fontWeight: '600' },
  glanceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  glance: {
    backgroundColor: AQUA.soft,
    borderRadius: 10,
    flexGrow: 1,
    minWidth: 110,
    padding: 12,
  },
  glanceValue: { color: AQUA.primary, fontSize: 20, fontWeight: '700' },
  glanceLabel: { color: AQUA.muted, fontSize: 12, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: {
    alignItems: 'center',
    borderTopColor: AQUA.line,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  rowTitle: { color: AQUA.ink, fontSize: 14, fontWeight: '600' },
  rowMeta: { color: AQUA.muted, fontSize: 12, marginTop: 2 },
  alert: { color: '#b42318', fontSize: 13, fontWeight: '700' },
});
