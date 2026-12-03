import { StyleSheet, View } from 'react-native';
import type { EmployeeTabId } from '../../employeeTabs';

const ink = '#111111';

export function EmployeeGlyph({ name }: { name: EmployeeTabId }) {
  if (name === 'dashboard') {
    return (
      <View style={styles.grid}>
        <View style={styles.cell} />
        <View style={styles.cell} />
        <View style={styles.cell} />
        <View style={styles.cell} />
      </View>
    );
  }
  if (name === 'employees') {
    return (
      <View style={styles.people}>
        <View style={styles.head} />
        <View style={styles.body} />
      </View>
    );
  }
  if (name === 'shifts') {
    return (
      <View style={styles.clock}>
        <View style={styles.clockHand} />
        <View style={styles.clockHandSide} />
      </View>
    );
  }
  if (name === 'attendance') {
    return (
      <View style={styles.checkWrap}>
        <View style={styles.check} />
      </View>
    );
  }
  if (name === 'payroll') {
    return (
      <View style={styles.card}>
        <View style={styles.cardLine} />
        <View style={styles.cardLineShort} />
      </View>
    );
  }
  if (name === 'documents') {
    return (
      <View style={styles.doc}>
        <View style={styles.docLine} />
        <View style={styles.docLine} />
      </View>
    );
  }
  if (name === 'reports') {
    return (
      <View style={styles.bars}>
        <View style={[styles.bar, styles.barShort]} />
        <View style={[styles.bar, styles.barMid]} />
        <View style={[styles.bar, styles.barTall]} />
      </View>
    );
  }
  return (
    <View style={styles.gear}>
      <View style={styles.gearHole} />
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, height: 16, width: 16 },
  cell: { backgroundColor: ink, borderRadius: 1, height: 7, width: 7 },
  people: { alignItems: 'center', height: 18, justifyContent: 'flex-end', width: 18 },
  head: { backgroundColor: ink, borderRadius: 5, height: 7, width: 7 },
  body: { backgroundColor: ink, borderTopLeftRadius: 6, borderTopRightRadius: 6, height: 6, marginTop: 1, width: 12 },
  clock: {
    alignItems: 'center',
    borderColor: ink,
    borderRadius: 8,
    borderWidth: 1.5,
    height: 16,
    justifyContent: 'flex-start',
    width: 16,
  },
  clockHand: { backgroundColor: ink, height: 5, marginTop: 3, width: 1.5 },
  clockHandSide: { backgroundColor: ink, height: 1.5, marginTop: -1, width: 4 },
  checkWrap: { alignItems: 'center', height: 16, justifyContent: 'center', width: 16 },
  check: {
    borderBottomWidth: 2,
    borderColor: ink,
    borderLeftWidth: 2,
    height: 6,
    transform: [{ rotate: '-45deg' }],
    width: 10,
  },
  card: { borderColor: ink, borderRadius: 2, borderWidth: 1.5, gap: 2, height: 14, justifyContent: 'center', paddingHorizontal: 2, width: 16 },
  cardLine: { backgroundColor: ink, height: 1.5, width: 10 },
  cardLineShort: { backgroundColor: ink, height: 1.5, width: 6 },
  doc: { borderColor: ink, borderRadius: 2, borderWidth: 1.5, gap: 2, height: 16, justifyContent: 'center', paddingLeft: 2, width: 14 },
  docLine: { backgroundColor: ink, height: 1.5, width: 8 },
  bars: { alignItems: 'flex-end', flexDirection: 'row', gap: 2, height: 16, width: 16 },
  bar: { backgroundColor: ink, borderRadius: 1, width: 3 },
  barShort: { height: 6 },
  barMid: { height: 10 },
  barTall: { height: 14 },
  gear: {
    alignItems: 'center',
    borderColor: ink,
    borderRadius: 8,
    borderWidth: 1.5,
    height: 16,
    justifyContent: 'center',
    width: 16,
  },
  gearHole: { borderColor: ink, borderRadius: 3, borderWidth: 1.5, height: 6, width: 6 },
});
