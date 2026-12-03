import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { todayIso } from '../../model/ShiftsModel';
import { employeeApi, type LeavePayload } from '../../model/OperationsModel';
import { DateField, OptionField, PickerScope, SegmentField, TimeField } from '../shared/pickers';
import { indicated, WorkField, WorkTitle, workStyles } from '../shared/workUi';
import { otSchedulingStyles as styles } from '../../employeesstyles';

type OtSchedulingPanelProps = {
  schemaName: string;
  storeId: number;
};

type OtEmployee = { id: number; staff_code: string; name: string };
type OtPayMode = 'hourly' | 'fixed';
type PermissionKind = 'late' | 'early' | 'window';

type OtPayload = {
  ready: boolean;
  message: string;
  work_date: string;
  work_label: string;
  employees: OtEmployee[];
  items: {
    id: number;
    staff_id: number;
    name: string;
    staff_code: string;
    start_time: string;
    end_time: string;
    minutes: number;
    label: string;
    pay_mode: OtPayMode | string;
    hourly_rate: number;
    fixed_amount: number;
    amount: number;
    note: string;
  }[];
};

type PermissionSchedule = {
  staff_id: number;
  shift_id: number;
  is_weekly_off: boolean;
  shift_name: string;
  shift_code: string;
  start_time: string;
  end_time: string;
  label: string;
  ready: boolean;
};

type PermissionPayload = {
  ready: boolean;
  message: string;
  work_date: string;
  work_label: string;
  employees: OtEmployee[];
  schedules: Record<string, PermissionSchedule>;
  items: {
    id: number;
    staff_id: number;
    name: string;
    staff_code: string;
    kind: PermissionKind | string;
    kind_label: string;
    start_time: string;
    end_time: string;
    minutes: number;
    shift_id: number;
    shift_name: string;
    label: string;
    note: string;
  }[];
};

function minutesLabel(value: number) {
  if (value < 60) return `${value} min`;
  const hours = value / 60;
  if (value % 60 === 0) {
    const whole = value / 60;
    return whole === 1 ? '1 hour' : `${whole} hours`;
  }
  return `${hours.toFixed(1).replace(/\.0$/, '')} hours`;
}

function personLabel(person: OtEmployee) {
  return person.staff_code ? `${person.name} · ${person.staff_code}` : person.name;
}

function payModeLabel(mode: string) {
  return mode === 'fixed' ? 'Total OT salary' : 'Hourly based';
}

function successTone(text: string) {
  const lower = text.toLowerCase();
  return lower.includes('assigned') || lower.includes('removed') || lower.includes('permission');
}

export function OtSchedulingPanel({ schemaName, storeId }: OtSchedulingPanelProps) {
  const today = todayIso();
  const [workDate, setWorkDate] = useState(today);
  const [staffId, setStaffId] = useState(0);
  const [startTime, setStartTime] = useState('04:00 PM');
  const [endTime, setEndTime] = useState('05:00 PM');
  const [payMode, setPayMode] = useState<OtPayMode>('hourly');
  const [hourlyRate, setHourlyRate] = useState('');
  const [fixedAmount, setFixedAmount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const [permStaffId, setPermStaffId] = useState(0);
  const [permKind, setPermKind] = useState<PermissionKind>('late');
  const [arriveTime, setArriveTime] = useState('10:00 AM');
  const [leaveTime, setLeaveTime] = useState('11:00 AM');
  const [permStart, setPermStart] = useState('10:00 AM');
  const [permEnd, setPermEnd] = useState('12:00 PM');
  const [permNote, setPermNote] = useState('');
  const [permSaving, setPermSaving] = useState(false);
  const [permMessage, setPermMessage] = useState('');

  const otQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'ot', workDate),
    queryFn: () => employeeApi<OtPayload>('GET', '/employees/ot', schemaName, storeId, '', undefined, { work_date: workDate }),
    enabled: storeId > 0 && Boolean(workDate),
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const permissionQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'permissions', today),
    queryFn: () => employeeApi<PermissionPayload>('GET', '/employees/permissions', schemaName, storeId, '', undefined, { work_date: today }),
    enabled: storeId > 0,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const peopleQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'leave'),
    queryFn: () => employeeApi<LeavePayload>('GET', '/employees/leave', schemaName, storeId),
    enabled: storeId > 0,
    staleTime: 30_000,
  });

  const data = otQuery.data ?? null;
  const permissionData = permissionQuery.data ?? null;
  const employees = useMemo(() => {
    const fromOt = data?.employees || [];
    if (fromOt.length) return fromOt;
    const fromPerm = permissionData?.employees || [];
    if (fromPerm.length) return fromPerm;
    return (peopleQuery.data?.employees || []).map(person => ({
      id: person.id,
      staff_code: person.staff_code || '',
      name: person.name,
    }));
  }, [data?.employees, permissionData?.employees, peopleQuery.data?.employees]);
  const items = data?.items || [];
  const permissionItems = permissionData?.items || [];
  const schedules = permissionData?.schedules || {};
  const loadMessage = otQuery.error instanceof Error
    ? otQuery.error.message
    : peopleQuery.error instanceof Error && employees.length === 0
      ? peopleQuery.error.message
      : '';
  const permLoadMessage = permissionQuery.error instanceof Error ? permissionQuery.error.message : '';
  const selectedEmployee = useMemo(() => employees.find(item => item.id === staffId) || null, [employees, staffId]);
  const selectedPermEmployee = useMemo(
    () => employees.find(item => item.id === permStaffId) || null,
    [employees, permStaffId],
  );
  const selectedSchedule = permStaffId ? schedules[String(permStaffId)] : undefined;
  const employeeOptions = useMemo(
    () => employees.map(person => ({ value: String(person.id), label: personLabel(person) })),
    [employees],
  );

  useEffect(() => {
    if (!staffId) return;
    if (employees.some(item => item.id === staffId)) return;
    setStaffId(0);
  }, [employees, staffId]);

  useEffect(() => {
    if (!permStaffId) return;
    if (employees.some(item => item.id === permStaffId)) return;
    setPermStaffId(0);
  }, [employees, permStaffId]);

  function assign() {
    if (!staffId) {
      setMessage('Choose an employee.');
      return;
    }
    if (!startTime || !endTime) {
      setMessage('Choose OT start and end times.');
      return;
    }
    const startMatch = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(startTime.trim());
    const endMatch = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(endTime.trim());
    if (!startMatch || !endMatch) {
      setMessage('Choose valid OT start and end times.');
      return;
    }
    const toMinutes = (match: RegExpExecArray) => {
      let hour = Number(match[1]);
      const minute = Number(match[2]);
      const period = match[3].toUpperCase();
      if (period === 'AM') hour = hour === 12 ? 0 : hour;
      else hour = hour === 12 ? 12 : hour + 12;
      return hour * 60 + minute;
    };
    if (toMinutes(endMatch) <= toMinutes(startMatch)) {
      setMessage('OT end must be after OT start on the same day.');
      return;
    }
    const rate = Number(hourlyRate);
    const total = Number(fixedAmount);
    if (payMode === 'hourly' && (!hourlyRate.trim() || !Number.isFinite(rate) || rate <= 0)) {
      setMessage('Enter the OT hourly rate.');
      return;
    }
    if (payMode === 'fixed' && (!fixedAmount.trim() || !Number.isFinite(total) || total <= 0)) {
      setMessage('Enter the total OT salary.');
      return;
    }
    setSaving(true);
    setMessage('');
    void employeeApi('POST', '/employees/ot/assign', schemaName, storeId, '', {
      staff_id: staffId,
      work_date: workDate,
      start_time: startTime,
      end_time: endTime,
      pay_mode: payMode,
      hourly_rate: payMode === 'hourly' ? rate : 0,
      fixed_amount: payMode === 'fixed' ? total : 0,
      note,
    })
      .then(async result => {
        const label = String((result as { label?: string })?.label || `${startTime} – ${endTime}`);
        const amount = Number((result as { amount?: number })?.amount || 0);
        const employeeName = selectedEmployee?.name || 'employee';
        setMessage(
          amount
            ? `Assigned OT ${label} to ${employeeName} · pay ${amount}.`
            : `Assigned OT ${label} to ${employeeName}.`,
        );
        setStaffId(0);
        setStartTime('04:00 PM');
        setEndTime('05:00 PM');
        setPayMode('hourly');
        setHourlyRate('');
        setFixedAmount('');
        setNote('');
        await refreshEmployees(schemaName, storeId);
        await otQuery.refetch();
        setSaving(false);
      })
      .catch(error => {
        setSaving(false);
        setMessage(error instanceof Error ? error.message : 'Could not assign OT.');
      });
  }

  function remove(item: OtPayload['items'][number]) {
    setMessage('');
    void employeeApi('POST', `/employees/ot/${item.id}/remove`, schemaName, storeId, '')
      .then(() => {
        setMessage(`Removed OT ${item.label} for ${item.name}.`);
        void refreshEmployees(schemaName, storeId);
        void otQuery.refetch();
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Could not remove OT.'));
  }

  function requestPermission() {
    if (!permStaffId) {
      setPermMessage('Choose an employee.');
      return;
    }
    if (!selectedSchedule?.ready) {
      setPermMessage(selectedSchedule?.is_weekly_off
        ? 'This employee is on weekly off today.'
        : 'This employee has no same-day shift scheduled for today.');
      return;
    }
    const body: Record<string, string | number> = {
      staff_id: permStaffId,
      work_date: today,
      kind: permKind,
      note: permNote,
    };
    if (permKind === 'late') {
      if (!arriveTime) {
        setPermMessage('Enter the arrival time.');
        return;
      }
      body.arrive_time = arriveTime;
    } else if (permKind === 'early') {
      if (!leaveTime) {
        setPermMessage('Enter the leave time.');
        return;
      }
      body.leave_time = leaveTime;
    } else {
      if (!permStart || !permEnd) {
        setPermMessage('Enter permission from and to times.');
        return;
      }
      body.start_time = permStart;
      body.end_time = permEnd;
    }
    setPermSaving(true);
    setPermMessage('');
    void employeeApi('POST', '/employees/permissions/assign', schemaName, storeId, '', body)
      .then(async result => {
        const label = String((result as { label?: string })?.label || '');
        const kindLabel = String((result as { kind_label?: string })?.kind_label || 'Permission');
        const employeeName = selectedPermEmployee?.name || 'employee';
        setPermMessage(`${kindLabel} ${label} granted for ${employeeName}.`);
        setPermStaffId(0);
        setPermKind('late');
        setArriveTime('10:00 AM');
        setLeaveTime('11:00 AM');
        setPermStart('10:00 AM');
        setPermEnd('12:00 PM');
        setPermNote('');
        await refreshEmployees(schemaName, storeId);
        await permissionQuery.refetch();
        setPermSaving(false);
      })
      .catch(error => {
        setPermSaving(false);
        setPermMessage(error instanceof Error ? error.message : 'Could not grant permission.');
      });
  }

  function removePermission(item: PermissionPayload['items'][number]) {
    setPermMessage('');
    void employeeApi('POST', `/employees/permissions/${item.id}/remove`, schemaName, storeId, '')
      .then(() => {
        setPermMessage(`Removed ${item.kind_label || 'permission'} ${item.label} for ${item.name}.`);
        void refreshEmployees(schemaName, storeId);
        void permissionQuery.refetch();
      })
      .catch(error => setPermMessage(error instanceof Error ? error.message : 'Could not remove permission.'));
  }

  return (
    <PickerScope>
      <ScrollView contentContainerStyle={workStyles.content} keyboardShouldPersistTaps="handled">
        <WorkTitle
          title="OT scheduling"
          subtitle="Assign OT for payroll, or grant a same-day permission against today's scheduled shift."
        />
        <View style={styles.summary}>
          <SummaryCard label="OT slots" value={String(items.length)} tone="blue" />
          <SummaryCard
            label="People"
            value={String(new Set(items.map(item => item.staff_id)).size)}
            tone="green"
          />
          <SummaryCard
            label="Total OT"
            value={minutesLabel(items.reduce((sum, item) => sum + Number(item.minutes || 0), 0))}
            tone="amber"
          />
          <SummaryCard
            label="Permissions"
            value={String(permissionItems.length)}
            tone="green"
          />
        </View>

        {message || loadMessage ? (
          <Text style={successTone(message || loadMessage) ? workStyles.meta : workStyles.error}>
            {message || loadMessage}
          </Text>
        ) : null}
        {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}

        <View style={styles.formsRow}>
          <View style={styles.assignCard}>
            <Text style={workStyles.section}>Assign OT time</Text>
            <Text style={workStyles.meta}>Pick date, employee, time window, and how OT is paid.</Text>
            <View style={workStyles.row}>
              <DateField id="ot-date" label="Date" value={workDate} min={today} onChange={value => { setWorkDate(value || today); setMessage(''); }} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Use today"
                onPress={() => { setWorkDate(today); setMessage(''); }}
                style={indicated(buttonStyles.soft)}
              >
                <Text style={buttonStyles.softText}>Today</Text>
              </Pressable>
            </View>
            <OptionField
              id="ot-employee"
              label="Employee"
              value={staffId ? String(staffId) : ''}
              placeholder={otQuery.isPending || peopleQuery.isPending ? 'Loading employees…' : 'Search employee'}
              searchPlaceholder="Search name or staff code"
              searchable
              options={employeeOptions}
              onChange={value => setStaffId(Number(value || 0))}
            />
            {!otQuery.isPending && !peopleQuery.isPending && employees.length === 0 ? (
              <Text style={workStyles.error}>No employees available for OT.</Text>
            ) : null}
            <View style={styles.timeRow}>
              <TimeField id="ot-start" label="From" value={startTime} onChange={setStartTime} />
              <TimeField id="ot-end" label="To" value={endTime} onChange={setEndTime} />
            </View>
            <SegmentField
              label="OT payroll"
              value={payMode}
              options={[
                { value: 'hourly', label: 'Hourly based' },
                { value: 'fixed', label: 'Total OT salary' },
              ]}
              onChange={value => setPayMode(value === 'fixed' ? 'fixed' : 'hourly')}
            />
            {payMode === 'hourly' ? (
              <WorkField
                label="OT hourly rate"
                value={hourlyRate}
                onChangeText={setHourlyRate}
                placeholder="e.g. 150"
              />
            ) : (
              <WorkField
                label="Total OT salary"
                value={fixedAmount}
                onChangeText={setFixedAmount}
                placeholder="e.g. 500"
              />
            )}
            <Text style={workStyles.meta}>
              {payMode === 'hourly'
                ? 'Pay = hourly rate × OT hours. Used in the month payroll total.'
                : 'Pay = this fixed total for the OT slot, regardless of hours. Used in the month payroll total.'}
            </Text>
            <WorkField label="Note (optional)" value={note} onChangeText={setNote} placeholder="Kitchen close / event cover" />
            <Pressable
              accessibilityRole="button"
              disabled={saving || !staffId}
              onPress={assign}
              style={indicated([buttonStyles.primary, (saving || !staffId) && buttonStyles.disabled])}
            >
              <Text style={[buttonStyles.primaryText, (saving || !staffId) && buttonStyles.disabledText]}>
                {saving ? 'Assigning…' : 'Assign OT'}
              </Text>
            </Pressable>
          </View>

          <View style={[styles.assignCard, styles.permissionCard]}>
            <Text style={workStyles.section}>Permission request</Text>
            <Text style={workStyles.meta}>
              Late arrival, early leave, or a mid-shift window against today’s scheduled shift. Date is always today.
            </Text>
            <View style={styles.todayBadge}>
              <Text style={styles.todayLabel}>Date</Text>
              <Text style={styles.todayValue}>{permissionData?.work_label || 'Today'}</Text>
            </View>
            <OptionField
              id="perm-employee"
              label="Employee"
              value={permStaffId ? String(permStaffId) : ''}
              placeholder={permissionQuery.isPending || peopleQuery.isPending ? 'Loading employees…' : 'Search employee'}
              searchPlaceholder="Search name or staff code"
              searchable
              options={employeeOptions}
              onChange={value => {
                setPermStaffId(Number(value || 0));
                setPermMessage('');
              }}
            />
            {permStaffId ? (
              selectedSchedule?.ready ? (
                <Text style={styles.shiftHint}>Today’s shift: {selectedSchedule.label}</Text>
              ) : (
                <Text style={workStyles.error}>
                  {selectedSchedule?.is_weekly_off
                    ? 'Weekly off today — permission is not available.'
                    : selectedSchedule?.label
                      ? `Scheduled as ${selectedSchedule.label}, but shift times are not usable for permission.`
                      : 'No shift scheduled for today. Assign a roster shift first.'}
                </Text>
              )
            ) : null}
            <SegmentField
              label="Permission type"
              value={permKind}
              options={[
                { value: 'late', label: 'Late arrival' },
                { value: 'early', label: 'Early leave' },
                { value: 'window', label: 'Mid-shift' },
              ]}
              onChange={value => setPermKind(value === 'early' ? 'early' : value === 'window' ? 'window' : 'late')}
            />
            {permKind === 'late' ? (
              <TimeField id="perm-arrive" label="Arrive at" value={arriveTime} onChange={setArriveTime} />
            ) : null}
            {permKind === 'early' ? (
              <TimeField id="perm-leave" label="Leave at" value={leaveTime} onChange={setLeaveTime} />
            ) : null}
            {permKind === 'window' ? (
              <View style={styles.timeRow}>
                <TimeField id="perm-from" label="From" value={permStart} onChange={setPermStart} />
                <TimeField id="perm-to" label="To" value={permEnd} onChange={setPermEnd} />
              </View>
            ) : null}
            <Text style={workStyles.meta}>
              {permKind === 'late'
                ? 'Example: shift 8:00 AM–1:00 PM, arrive at 10:00 AM (late minutes from shift start).'
                : permKind === 'early'
                  ? 'Example: shift 8:00 AM–1:00 PM, leave at 11:00 AM (early minutes until shift end).'
                  : 'Example: shift 8:00 AM–1:00 PM, permission 10:00 AM–12:00 PM inside the shift.'}
            </Text>
            <WorkField
              label="Note (optional)"
              value={permNote}
              onChangeText={setPermNote}
              placeholder="Doctor visit / family emergency"
            />
            {permMessage || permLoadMessage ? (
              <Text style={successTone(permMessage || permLoadMessage) ? workStyles.meta : workStyles.error}>
                {permMessage || permLoadMessage}
              </Text>
            ) : null}
            {permissionData && !permissionData.ready ? (
              <Text style={workStyles.meta}>{permissionData.message}</Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={permSaving || !permStaffId || !selectedSchedule?.ready}
              onPress={requestPermission}
              style={indicated([
                buttonStyles.primary,
                (permSaving || !permStaffId || !selectedSchedule?.ready) && buttonStyles.disabled,
              ])}
            >
              <Text
                style={[
                  buttonStyles.primaryText,
                  (permSaving || !permStaffId || !selectedSchedule?.ready) && buttonStyles.disabledText,
                ]}
              >
                {permSaving ? 'Saving…' : 'Request permission'}
              </Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.formsRow}>
          <View style={styles.listCard}>
            <View style={styles.listHead}>
              <Text style={workStyles.section}>{data?.work_label || workDate}</Text>
              <Text style={workStyles.meta}>{items.length} OT {items.length === 1 ? 'slot' : 'slots'}</Text>
            </View>
            {otQuery.isPending ? <Text style={workStyles.meta}>Loading OT…</Text> : null}
            {!otQuery.isPending && items.length === 0 ? (
              <Text style={workStyles.meta}>No OT assigned for this day yet. Add a time window above.</Text>
            ) : null}
            {items.map(item => (
              <View key={item.id} style={styles.itemRow}>
                <View style={styles.grow}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={workStyles.meta}>
                    {item.staff_code || 'No ID'} · {item.label} · {minutesLabel(item.minutes)} · {payModeLabel(item.pay_mode)}
                    {item.pay_mode === 'fixed'
                      ? (item.fixed_amount || item.amount ? ` · total ${item.fixed_amount || item.amount}` : '')
                      : (item.hourly_rate ? ` · rate ${item.hourly_rate}` : '')}
                    {item.amount ? ` · pay ${item.amount}` : ''}
                  </Text>
                  {item.note ? <Text style={workStyles.meta}>{item.note}</Text> : null}
                </View>
                <Pressable accessibilityRole="button" onPress={() => remove(item)} style={indicated(buttonStyles.danger)}>
                  <Text style={buttonStyles.dangerText}>Remove</Text>
                </Pressable>
              </View>
            ))}
          </View>

          <View style={styles.listCard}>
            <View style={styles.listHead}>
              <Text style={workStyles.section}>Today’s permissions</Text>
              <Text style={workStyles.meta}>
                {permissionItems.length} {permissionItems.length === 1 ? 'request' : 'requests'}
              </Text>
            </View>
            {permissionQuery.isPending ? <Text style={workStyles.meta}>Loading permissions…</Text> : null}
            {!permissionQuery.isPending && permissionItems.length === 0 ? (
              <Text style={workStyles.meta}>No permissions granted for today yet.</Text>
            ) : null}
            {permissionItems.map(item => (
              <View key={item.id} style={styles.itemRow}>
                <View style={styles.grow}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={workStyles.meta}>
                    {item.staff_code || 'No ID'} · {item.kind_label} · {item.label} · {minutesLabel(item.minutes)}
                    {item.shift_name ? ` · ${item.shift_name}` : ''}
                  </Text>
                  {item.note ? <Text style={workStyles.meta}>{item.note}</Text> : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => removePermission(item)}
                  style={indicated(buttonStyles.danger)}
                >
                  <Text style={buttonStyles.dangerText}>Remove</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </PickerScope>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: string; tone: 'blue' | 'green' | 'amber' }) {
  const background = tone === 'green' ? '#e5f6ec' : tone === 'amber' ? '#fef3c7' : '#e7eefc';
  return (
    <View style={[styles.summaryCard, { backgroundColor: background }]}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}
