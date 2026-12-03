import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { todayIso } from '../../model/ShiftsModel';
import { employeeApi, type AttendancePayload } from '../../model/OperationsModel';
import { indicated, workStyles } from '../shared/workUi';
import { attendanceStyles as styles } from '../../employeesstyles';

type AttendancePanelProps = { schemaName: string; storeId: number };
type Mark = 'present' | 'absent' | '';

function prettyToday(iso: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function markFromStatus(status: string): Mark {
  const value = status.trim().toLowerCase();
  if (!value || value === '—' || value === '-') return '';
  if (value === 'absent') return 'absent';
  if (value === 'leave') return '';
  if (['present', 'late', 'incomplete', 'on_break', 'on break'].includes(value)) return 'present';
  return '';
}

function labelFor(mark: Mark, status: string) {
  if (status.trim().toLowerCase() === 'leave') return 'On leave';
  if (mark === 'present') return 'Present';
  if (mark === 'absent') return 'Absent';
  return 'Not marked';
}

export function AttendancePanel({ schemaName, storeId }: AttendancePanelProps) {
  const workDate = todayIso();
  const attendanceQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'attendance', workDate),
    queryFn: () => employeeApi<AttendancePayload>('GET', '/employees/attendance', schemaName, storeId, '', undefined, { work_date: workDate }),
    enabled: storeId > 0,
    refetchInterval: 60_000,
  });
  const data = attendanceQuery.data ?? null;
  const shifts = data?.shifts || [];
  const rows = data?.rows || [];
  const [message, setMessage] = useState('');
  const loadMessage = attendanceQuery.error instanceof Error ? attendanceQuery.error.message : '';
  const [search, setSearch] = useState('');
  const [shiftId, setShiftId] = useState(0);
  const [marks, setMarks] = useState<Record<number, Mark>>({});
  const [saving, setSaving] = useState(false);
  const locked = Boolean(data?.locked);

  useEffect(() => {
    if (!shifts.length) {
      setShiftId(0);
      return;
    }
    if (!shifts.some(shift => shift.id === shiftId)) {
      setShiftId(shifts[0].id);
    }
  }, [shifts, shiftId]);

  useEffect(() => {
    if (!data?.rows) return;
    const next: Record<number, Mark> = {};
    data.rows.forEach(row => {
      next[row.staff_id] = markFromStatus(row.status);
    });
    setMarks(next);
  }, [data?.work_date, data?.rows]);

  const shiftRows = useMemo(
    () => (shiftId ? rows.filter(row => Number(row.shift_id || 0) === shiftId) : []),
    [rows, shiftId],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return shiftRows;
    return shiftRows.filter(row => row.name.toLowerCase().includes(q) || row.staff_code.toLowerCase().includes(q));
  }, [shiftRows, search]);

  const presentCount = shiftRows.filter(row => marks[row.staff_id] === 'present').length;
  const absentCount = shiftRows.filter(row => marks[row.staff_id] === 'absent').length;
  const markedCount = presentCount + absentCount;
  const selectedShift = shifts.find(shift => shift.id === shiftId);

  function setMark(staffId: number, next: Mark) {
    if (locked) {
      setMessage('This attendance day is locked.');
      return;
    }
    setMarks(current => ({ ...current, [staffId]: current[staffId] === next ? '' : next }));
  }

  function save() {
    if (workDate !== todayIso()) {
      setMessage('Attendance can only be recorded for today.');
      return;
    }
    if (locked) {
      setMessage('This attendance day is locked.');
      return;
    }
    if (!shiftId) {
      setMessage('Choose a shift that is running now.');
      return;
    }
    const payload = shiftRows
      .map(row => ({
        staff_id: row.staff_id,
        status: marks[row.staff_id] || '',
        previous_status: markFromStatus(row.status),
      }))
      .filter(item => item.status === 'present' || item.status === 'absent');
    if (!payload.length) {
      setMessage('Mark at least one employee Present or Absent.');
      return;
    }
    setSaving(true);
    setMessage('');
    void employeeApi<{ written?: number; pending?: boolean }>('POST', '/employees/attendance/mark', schemaName, storeId, '', {
      work_date: workDate,
      marks: payload,
    }).then(result => {
      setSaving(false);
      const written = Number(result.written ?? payload.length);
      setMessage(
        written > 0
          ? `Saved ${written} attendance marks for ${selectedShift?.name || 'this shift'}${result.pending ? ' on this device' : ''}.`
          : 'No attendance marks were written. Check leave or weekly-off status.',
      );
      void refreshEmployees(schemaName, storeId);
    }).catch(error => {
      setSaving(false);
      setMessage(error instanceof Error ? error.message : 'Could not save attendance.');
    });
  }

  return (
    <ScrollView contentContainerStyle={workStyles.content}>
      <View style={styles.header}>
        <Text style={workStyles.title}>Mark Attendance</Text>
        <Text style={styles.todayLabel}>Today</Text>
        <Text style={workStyles.meta}>{prettyToday(workDate)}{data?.now ? ` · Now ${data.now}` : ''}</Text>
        <Text style={workStyles.meta}>Only shifts running at the current time are listed. Choose a shift, then mark Present or Absent. If a shift started more than 1 hour ago and someone is still unmarked, they are set Absent automatically.</Text>
      </View>
      {message || loadMessage ? <Text style={message.toLowerCase().includes('saved') ? workStyles.meta : workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}

      <View style={styles.summary}>
        <SummaryCard label="On this shift" value={String(shiftRows.length)} tone="blue" />
        <SummaryCard label="Present" value={String(presentCount)} tone="green" />
        <SummaryCard label="Absent" value={String(absentCount)} tone="red" />
      </View>

      <View style={styles.shiftCard}>
        <Text style={workStyles.section}>Shifts running now</Text>
        {shifts.length === 0 ? <Text style={workStyles.meta}>No shift is running at the current time.</Text> : null}
        <View style={buttonStyles.row}>
          {shifts.map(shift => {
            const selected = shiftId === shift.id;
            return (
              <Pressable
                key={shift.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setShiftId(shift.id)}
                style={indicated([buttonStyles.soft, selected && buttonStyles.selected])}>
                <Text style={[buttonStyles.softText, selected && buttonStyles.selectedText]}>
                  {shift.code || shift.name} · {shift.employee_count}
                </Text>
                <Text style={[styles.shiftTime, selected && buttonStyles.selectedText]}>{shift.time_label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <TextInput
        accessibilityLabel="Search employee name or ID"
        value={search}
        placeholder="Search employee name or ID"
        placeholderTextColor="#737373"
        onChangeText={setSearch}
        style={styles.search}
      />

      <View style={styles.listCard}>
        <View style={styles.listHead}>
          <Text style={workStyles.section}>{selectedShift ? selectedShift.name : 'Employee list'}</Text>
          <Text style={workStyles.meta}>{filtered.length} employees</Text>
        </View>
        {!shiftId ? <Text style={workStyles.meta}>Choose a shift above to mark attendance.</Text> : null}
        {shiftId && shiftRows.length === 0 ? <Text style={workStyles.meta}>No employees are on this shift right now.</Text> : null}
        {shiftId && shiftRows.length > 0 && filtered.length === 0 ? <Text style={workStyles.meta}>No employees on this shift match the search.</Text> : null}
        {filtered.map(row => {
          const onLeave = row.status.trim().toLowerCase() === 'leave';
          const mark = marks[row.staff_id] || '';
          return (
            <View key={row.staff_id} style={styles.employeeRow}>
              <View style={styles.employeeCopy}>
                <Text style={styles.employeeName}>{row.name}</Text>
                <Text style={workStyles.meta}>{row.staff_code || 'No ID'}{row.planned ? ` · ${row.planned}` : ''}</Text>
                <Text style={[styles.statusLabel, mark === 'present' && styles.statusPresent, mark === 'absent' && styles.statusAbsent, onLeave && styles.statusLeave]}>
                  {labelFor(mark, row.status)}
                </Text>
              </View>
              {onLeave ? (
                <Text style={workStyles.meta}>Approved leave</Text>
              ) : (
                <View style={styles.markButtons}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: mark === 'present', disabled: locked }}
                    disabled={locked}
                    onPress={() => setMark(row.staff_id, 'present')}
                    style={indicated([styles.markButton, styles.presentButton, mark === 'present' && styles.presentOn])}>
                    <Text style={[styles.markText, mark === 'present' && styles.markTextOn]}>✓ Present</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: mark === 'absent', disabled: locked }}
                    disabled={locked}
                    onPress={() => setMark(row.staff_id, 'absent')}
                    style={indicated([styles.markButton, styles.absentButton, mark === 'absent' && styles.absentOn])}>
                    <Text style={[styles.markText, mark === 'absent' && styles.markTextOn]}>✕ Absent</Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
      </View>

      <View style={styles.footer}>
        <Text style={workStyles.meta}>{markedCount} marked out of {shiftRows.length}</Text>
        <Pressable accessibilityRole="button" disabled={saving || locked || !shiftId} onPress={save} style={indicated([buttonStyles.primary, (saving || locked || !shiftId) && buttonStyles.disabled])}>
          <Text style={[buttonStyles.primaryText, (saving || locked || !shiftId) && buttonStyles.disabledText]}>{saving ? 'Saving…' : 'Save attendance'}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function SummaryCard({ label, value, tone }: { label: string; value: string; tone: 'blue' | 'green' | 'red' }) {
  const background = tone === 'green' ? '#e5f6ec' : tone === 'red' ? '#fdecec' : '#e7eefc';
  return (
    <View style={[styles.summaryCard, { backgroundColor: background }]}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}
