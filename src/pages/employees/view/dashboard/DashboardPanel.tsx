import { Pressable, ScrollView, Text, View } from 'react-native';
import { useBootstrap } from '../../../../shared/bootstrap';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { indicated } from '../shared/workUi';
import type { EmployeeFocus, EmployeeTabId } from '../../employeeTabs';
import { dashboardStyles as styles } from '../../employeesstyles';
import type { ActivityRow, DepartmentRow, UpcomingShift, WeekDay } from '../../model/EmployeeDashboardModel';
import { useEmployeeDashboard, type CountSlot, type ListSlot } from '../../viewmodel/EmployeeDashboardViewModel';

type DashboardPanelProps = {
  schemaName: string;
  storeId: number;
  onOpen: (tab: EmployeeTabId, focus?: EmployeeFocus) => void;
};

const actions: { label: string; tab: EmployeeTabId; focus?: EmployeeFocus }[] = [
  { label: 'Add Employee', tab: 'employees' },
  { label: 'Assign Shift', tab: 'shifts', focus: 'roster' },
  { label: 'Mark Attendance', tab: 'attendance', focus: 'attendance' },
  { label: 'Approve Leave', tab: 'attendance', focus: 'leave' },
  { label: 'View Reports', tab: 'reports' },
];

function countText(slot: CountSlot) {
  if (slot.loading && slot.value == null) {
    return '…';
  }
  if (slot.value == null) {
    return '—';
  }
  return String(slot.value);
}

function shareOfStaff(part: number | null, total: number | null) {
  if (part == null || total == null || total <= 0) {
    return '';
  }
  const pct = (part / total) * 100;
  const text = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
  return `${text}% of staff`;
}

function whoLine(names: string[], total: number | null) {
  if (!names.length) {
    return '';
  }
  const shown = names.slice(0, 3);
  const rest = Math.max((total ?? names.length) - shown.length, 0);
  if (!rest) {
    return shown.join(', ');
  }
  return `${shown.join(', ')} and ${rest} more`;
}

function localDate(iso: string) {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function dayLabel(iso: string) {
  const date = localDate(iso);
  const today = new Date();
  const sameDay = date.getFullYear() === today.getFullYear()
    && date.getMonth() === today.getMonth()
    && date.getDate() === today.getDate();
  if (sameDay) {
    return 'Today';
  }
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function whenLabel(iso: string) {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) {
    return '';
  }
  const minutes = Math.round((Date.now() - then.getTime()) / 60000);
  if (minutes < 1) {
    return 'Just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours} hr ago`;
  }
  return then.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function waiting(slot: { ready: boolean; message: string }) {
  if (slot.ready || !slot.message) {
    return '';
  }
  if (slot.message.includes('ensure-schema')) {
    return 'Waiting for the employee tables.';
  }
  return slot.message;
}

function noticeFor(slots: Array<{ message: string }>) {
  const unique = [...new Set(slots.map(slot => slot.message.trim()).filter(Boolean))];
  return unique[0] || '';
}

export function DashboardPanel({ schemaName, storeId, onOpen }: DashboardPanelProps) {
  const layout = useBootstrap();
  const dashboard = useEmployeeDashboard(schemaName, storeId);
  const notice = noticeFor([
    dashboard.total,
    dashboard.present,
    dashboard.onLeave,
    dashboard.week,
    dashboard.shifts,
    dashboard.departmentList,
    dashboard.activity,
  ]);
  const staffTotal = dashboard.total.value;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.toolbar}>
        <Text style={styles.section}>Today</Text>
        <Pressable accessibilityRole="button" onPress={dashboard.reload} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Refresh</Text>
        </Pressable>
      </View>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      <View style={styles.summaryRow}>
        <StatCard label="Total employees" value={countText(dashboard.total)} hint="" names="" tone="blue" />
        <StatCard
          label="Present today"
          value={countText(dashboard.present)}
          hint={shareOfStaff(dashboard.present.value, staffTotal)}
          names=""
          tone="green"
        />
        <StatCard
          label="Absent today"
          value={countText(dashboard.absent)}
          hint={shareOfStaff(dashboard.absent.value, staffTotal)}
          names={whoLine(dashboard.absentNames, dashboard.absent.value)}
          tone="red"
        />
        <StatCard
          label="On leave today"
          value={countText(dashboard.onLeave)}
          hint={shareOfStaff(dashboard.onLeave.value, staffTotal)}
          names={whoLine(dashboard.leaveNames, dashboard.onLeave.value)}
          tone="amber"
        />
        <StatCard
          label="Day off today"
          value={countText(dashboard.dayOff)}
          hint={shareOfStaff(dashboard.dayOff.value, staffTotal)}
          names={whoLine(dashboard.dayOffNames, dashboard.dayOff.value)}
          tone="gray"
        />
      </View>
      {/* <View style={[styles.split, layout.phone && styles.stack]}>
        <WeekChart slot={dashboard.week} />
        <ShiftList slot={dashboard.shifts} onOpen={() => onOpen('shifts', 'roster')} />
      </View> */}
      <View style={[styles.split, layout.phone && styles.stack]}>
        <DepartmentList slot={dashboard.departmentList} />
        <ActivityList slot={dashboard.activity} />
      </View>
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Quick actions</Text>
        <View style={styles.actions}>
          {actions.map(action => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              onPress={() => onOpen(action.tab, action.focus)}
              style={indicated(buttonStyles.soft)}>
              <Text style={buttonStyles.softText}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

function StatCard({
  label,
  value,
  hint,
  names,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  names: string;
  tone: 'blue' | 'green' | 'red' | 'amber' | 'gray';
}) {
  const spoken = [label, value, hint, names].filter(Boolean).join(', ');
  return (
    <View accessibilityLabel={spoken} style={[styles.stat, styles[tone]]}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
      {names ? <Text style={styles.statNames}>{names}</Text> : null}
    </View>
  );
}

function WeekChart({ slot }: { slot: ListSlot<WeekDay> }) {
  const peak = Math.max(1, ...slot.items.map(day => Math.max(day.present, day.absent, day.on_leave)));
  const recorded = slot.items.some(day => day.present || day.absent || day.on_leave);
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Attendance overview</Text>
      <Text style={styles.panelMeta}>Last 7 days. In each day, left to right: present, absent, on leave.</Text>
      <View style={styles.legend}>
        <Legend swatch={styles.presentBar} label="Present" />
        <Legend swatch={styles.absentBar} label="Absent" />
        <Legend swatch={styles.leaveBar} label="On leave" />
      </View>
      {slot.loading && slot.items.length === 0 ? <Text style={styles.empty}>Loading this week…</Text> : null}
      {!slot.loading && !slot.ready ? <Text style={styles.empty}>{waiting(slot)}</Text> : null}
      {!slot.loading && slot.ready && !recorded ? (
        <Text style={styles.empty}>No attendance or leave recorded for these days.</Text>
      ) : null}
      {slot.items.length > 0 ? (
        <View style={styles.chart}>
          {slot.items.map(day => (
            <View
              key={day.date}
              accessibilityLabel={`${day.label}: ${day.present} present, ${day.absent} absent, ${day.on_leave} on leave`}
              style={styles.dayCol}>
              <View style={styles.bars}>
                <View style={[styles.bar, styles.presentBar, { height: barHeight(day.present, peak) }]} />
                <View style={[styles.bar, styles.absentBar, { height: barHeight(day.absent, peak) }]} />
                <View style={[styles.bar, styles.leaveBar, { height: barHeight(day.on_leave, peak) }]} />
              </View>
              <Text style={styles.dayLabel}>{day.label}</Text>
              <Text style={styles.dayCounts}>{day.present} · {day.absent} · {day.on_leave}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function barHeight(value: number, peak: number) {
  if (value <= 0) {
    return 0;
  }
  return Math.max(8, Math.round((value / peak) * 72));
}

function Legend({ swatch, label }: { swatch: object; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.swatch, swatch]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

function ShiftList({ slot, onOpen }: { slot: ListSlot<UpcomingShift>; onOpen: () => void }) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHead}>
        <Text style={styles.panelTitle}>Upcoming shifts</Text>
        <Pressable accessibilityRole="button" onPress={onOpen}>
          <Text style={styles.link}>View schedule</Text>
        </Pressable>
      </View>
      <Text style={styles.panelMeta}>Next 7 days</Text>
      {slot.loading && slot.items.length === 0 ? <Text style={styles.empty}>Loading shifts…</Text> : null}
      {!slot.loading && !slot.ready ? <Text style={styles.empty}>{waiting(slot)}</Text> : null}
      {!slot.loading && slot.ready && slot.items.length === 0 ? (
        <Text style={styles.empty}>No shifts assigned for the next 7 days.</Text>
      ) : null}
      {slot.items.map(item => {
        const timing = item.start_time ? `${item.start_time} – ${item.end_time}` : '';
        return (
          <View key={`${item.employee_name}-${item.work_date}-${item.shift_name}`} style={styles.row}>
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{item.employee_name}</Text>
              {item.designation ? <Text style={styles.rowMeta}>{item.designation}</Text> : null}
            </View>
            <View style={styles.shiftSide}>
              <Text style={styles.shiftName}>{item.shift_name}</Text>
              <Text style={styles.rowMeta}>{[timing, dayLabel(item.work_date)].filter(Boolean).join(' · ')}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function DepartmentList({ slot }: { slot: ListSlot<DepartmentRow> }) {
  const peak = Math.max(1, ...slot.items.map(item => item.count));
  const total = slot.items.reduce((sum, item) => sum + item.count, 0);
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Departments</Text>
      <Text style={styles.panelMeta}>How the team is split</Text>
      {slot.loading && slot.items.length === 0 ? <Text style={styles.empty}>Loading departments…</Text> : null}
      {!slot.loading && !slot.ready ? <Text style={styles.empty}>{waiting(slot)}</Text> : null}
      {!slot.loading && slot.ready && slot.items.length === 0 ? (
        <Text style={styles.empty}>No active employees yet.</Text>
      ) : null}
      {slot.items.map(item => {
        const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return (
          <View key={item.name} accessibilityLabel={`${item.name}, ${item.count} employees, ${pct}%`} style={styles.dept}>
            <View style={styles.deptHead}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <Text style={styles.rowTitle}>{item.count} · {pct}%</Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(item.count > 0 ? 8 : 0, (item.count / peak) * 100)}%` }]} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function ActivityList({ slot }: { slot: ListSlot<ActivityRow> }) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>Recent activity</Text>
      <Text style={styles.panelMeta}>Check-in, check-out, leave, and schedule changes</Text>
      {slot.loading && slot.items.length === 0 ? <Text style={styles.empty}>Loading activity…</Text> : null}
      {!slot.loading && !slot.ready ? <Text style={styles.empty}>{waiting(slot)}</Text> : null}
      {!slot.loading && slot.ready && slot.items.length === 0 ? (
        <Text style={styles.empty}>No check-ins, leave requests, or schedule changes yet.</Text>
      ) : null}
      {slot.items.map((item, index) => (
        <View key={`${item.kind}-${item.at}-${index}`} style={styles.row}>
          <View style={styles.grow}>
            <Text style={styles.kind}>{kindLabel(item.kind)}</Text>
            <Text style={styles.rowTitle}>{item.text}</Text>
            {item.detail ? <Text style={styles.rowMeta}>{item.detail}</Text> : null}
          </View>
          <Text style={styles.rowMeta}>{whenLabel(item.at)}</Text>
        </View>
      ))}
    </View>
  );
}

function kindLabel(kind: string) {
  if (kind === 'check_in') {
    return 'In';
  }
  if (kind === 'check_out') {
    return 'Out';
  }
  if (kind === 'leave') {
    return 'Leave';
  }
  return 'Roster';
}
