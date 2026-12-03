import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { buttonStyles } from '../../../shared/buttonStyles';
import { indicated } from './shared/workUi';
import { SyncButton } from '../../../shared/ui';
import { EMPLOYEE_TABS, type EmployeeFocus, type EmployeeTabId } from '../employeeTabs';
import { employeesViewStyles as styles } from '../employeesstyles';
import { DashboardPanel } from './dashboard/DashboardPanel';
import { EmployeesPanel } from './employees/EmployeesPanel';
import { EmployeeGlyph } from './shared/EmployeeGlyph';
import { ShiftsPanel } from './shifts/ShiftsPanel';
import { SchedulingPanel } from './shifts/SchedulingPanel';
import { OtSchedulingPanel } from './shifts/OtSchedulingPanel';
import { AttendancePanel } from './attendance/AttendancePanel';
import { AttendanceHistoryPanel } from './attendance/AttendanceHistoryPanel';
import { LeavePanel } from './attendance/LeavePanel';
import { HolidaysPanel } from './attendance/HolidaysPanel';
import { PayrollPanel } from './payroll/PayrollPanel';
import { DocumentsPanel } from './documents/DocumentsPanel';
import { ReportsPanel } from './reports/ReportsPanel';
import { SettingsPanel } from './settings/SettingsPanel';

type EmployeesViewProps = {
  schemaName: string;
  storeId: number;
  role: string;
};

function SectionButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={indicated([buttonStyles.soft, selected && buttonStyles.selected])}>
      <Text style={[buttonStyles.softText, selected && buttonStyles.selectedText]}>{label}</Text>
    </Pressable>
  );
}

function roleLabel(role: string) {
  const clean = role.trim().replace(/[_-]+/g, ' ');
  if (!clean) {
    return 'User';
  }
  return clean.replace(/\b[a-z]/g, letter => letter.toUpperCase());
}

export function EmployeesView({ schemaName, storeId, role }: EmployeesViewProps) {
  const [tab, setTab] = useState<EmployeeTabId>('dashboard');
  const [opened, setOpened] = useState<EmployeeTabId[]>(['dashboard']);
  const [shiftPart, setShiftPart] = useState<'setup' | 'ot' | 'roster'>('setup');
  const [timePart, setTimePart] = useState<'attendance' | 'history' | 'leave' | 'holidays'>('attendance');

  function openTab(next: EmployeeTabId, focus?: EmployeeFocus) {
    if (focus === 'roster') setShiftPart('roster');
    if (focus === 'ot') setShiftPart('ot');
    if (focus === 'attendance' || focus === 'history' || focus === 'leave' || focus === 'holidays') setTimePart(focus);
    setTab(next);
    setOpened(currentTabs => currentTabs.includes(next) ? currentTabs : [...currentTabs, next]);
  }

  return (
    <View style={styles.page}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.titleCopy}>
            <Text style={styles.title}>Employee Management</Text>
            <Text style={styles.subtitle}>Manage employees, shifts, attendance, leave and payroll.</Text>
          </View>
          <View style={styles.titleActions}>
            <SyncButton />
            <View style={styles.rolePill}>
              <Text style={styles.roleText}>{roleLabel(role)}</Text>
            </View>
          </View>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabs}
          style={styles.tabScroll}>
          {EMPLOYEE_TABS.map(item => {
            const selected = item.id === tab;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => openTab(item.id)}
                style={indicated([styles.tab, selected && styles.tabOn])}>
                <EmployeeGlyph name={item.id} />
                <Text style={[styles.tabLabel, selected && styles.tabLabelOn]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <View style={styles.body}>
        {opened.includes('dashboard') ? <View style={tab === 'dashboard' ? styles.panel : styles.hidden}><DashboardPanel schemaName={schemaName} storeId={storeId} onOpen={openTab} /></View> : null}
        {opened.includes('employees') ? <View style={tab === 'employees' ? styles.panel : styles.hidden}><EmployeesPanel schemaName={schemaName} storeId={storeId} role={role} /></View> : null}
        {opened.includes('shifts') ? (
          <View style={tab === 'shifts' ? styles.panel : styles.hidden}>
            <View style={styles.sections}>
              <SectionButton label="Shifts" selected={shiftPart === 'setup'} onPress={() => setShiftPart('setup')} />
              <SectionButton label="OT Scheduling" selected={shiftPart === 'ot'} onPress={() => setShiftPart('ot')} />
              <SectionButton label="Scheduling" selected={shiftPart === 'roster'} onPress={() => setShiftPart('roster')} />
            </View>
            <View style={shiftPart === 'setup' ? styles.fill : styles.hidden}>
              <ShiftsPanel schemaName={schemaName} storeId={storeId} onSchedule={() => setShiftPart('roster')} />
            </View>
            <View style={shiftPart === 'ot' ? styles.fill : styles.hidden}>
              <OtSchedulingPanel schemaName={schemaName} storeId={storeId} />
            </View>
            <View style={shiftPart === 'roster' ? styles.fill : styles.hidden}>
              <SchedulingPanel schemaName={schemaName} storeId={storeId} />
            </View>
          </View>
        ) : null}
        {opened.includes('attendance') ? (
          <View style={tab === 'attendance' ? styles.panel : styles.hidden}>
            <View style={styles.sections}>
              <SectionButton label="Attendance" selected={timePart === 'attendance'} onPress={() => setTimePart('attendance')} />
              <SectionButton label="History" selected={timePart === 'history'} onPress={() => setTimePart('history')} />
              <SectionButton label="Leave" selected={timePart === 'leave'} onPress={() => setTimePart('leave')} />
              <SectionButton label="Holidays" selected={timePart === 'holidays'} onPress={() => setTimePart('holidays')} />
            </View>
            <View style={timePart === 'attendance' ? styles.fill : styles.hidden}>
              <AttendancePanel schemaName={schemaName} storeId={storeId} />
            </View>
            <View style={timePart === 'history' ? styles.fill : styles.hidden}>
              <AttendanceHistoryPanel schemaName={schemaName} storeId={storeId} />
            </View>
            <View style={timePart === 'leave' ? styles.fill : styles.hidden}>
              <LeavePanel schemaName={schemaName} storeId={storeId} />
            </View>
            <View style={timePart === 'holidays' ? styles.fill : styles.hidden}>
              <HolidaysPanel schemaName={schemaName} storeId={storeId} />
            </View>
          </View>
        ) : null}
        {opened.includes('payroll') ? <View style={tab === 'payroll' ? styles.panel : styles.hidden}><PayrollPanel schemaName={schemaName} storeId={storeId} role={role} /></View> : null}
        {(opened as string[]).includes('documents') ? <View style={(tab as string) === 'documents' ? styles.panel : styles.hidden}><DocumentsPanel schemaName={schemaName} storeId={storeId} role={role} /></View> : null}
        {(opened as string[]).includes('reports') ? <View style={(tab as string) === 'reports' ? styles.panel : styles.hidden}><ReportsPanel schemaName={schemaName} storeId={storeId} role={role} /></View> : null}
        {opened.includes('settings') ? <View style={tab === 'settings' ? styles.panel : styles.hidden}><SettingsPanel schemaName={schemaName} storeId={storeId} role={role} /></View> : null}
      </View>
    </View>
  );
}
