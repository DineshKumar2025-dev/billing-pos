import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { mondayIso } from '../../model/ShiftsModel';
import { employeeApi, type RosterPayload } from '../../model/OperationsModel';
import { AppModal } from '../../../../shared/AppModal';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { indicated, WorkButton, WorkField, WorkTitle, workStyles } from '../shared/workUi';

type SchedulingPanelProps = { schemaName: string; storeId: number };

export function SchedulingPanel({ schemaName, storeId }: SchedulingPanelProps) {
  const [offset, setOffset] = useState(0);
  const week = mondayIso(offset);
  const rosterQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'roster', week),
    queryFn: () => employeeApi<RosterPayload>('GET', '/employees/roster', schemaName, storeId, '', undefined, { week }),
    enabled: storeId > 0,
  });
  const data = rosterQuery.data ?? null;
  const [message, setMessage] = useState('');
  const loadMessage = rosterQuery.error instanceof Error ? rosterQuery.error.message : '';
  const [selected, setSelected] = useState<{ staffId: number; name: string; date: string } | null>(null);
  const [shiftId, setShiftId] = useState(0);
  const [weeklyOff, setWeeklyOff] = useState(false);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [fillShiftId, setFillShiftId] = useState(0);
  function save(confirm: boolean, clear = false) {
    if (!selected) return;
    void employeeApi('POST', '/employees/roster/assign', schemaName, storeId, '', {
      staff_id: selected.staffId,
      work_date: selected.date,
      shift_id: weeklyOff || clear ? null : shiftId || null,
      weekly_off: weeklyOff,
      clear,
      note,
      reason,
      confirm,
    }).then(() => { setMessage(''); setSelected(null); void refreshEmployees(schemaName, storeId); }).catch(error => confirmOr(error, () => save(true, clear), setMessage));
  }

  function copyWeek() {
    void employeeApi('POST', '/employees/roster/copy', schemaName, storeId, '', { week }).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not copy the week.'));
  }

  function publish(confirm: boolean) {
    void employeeApi<{ published?: number }>('POST', '/employees/roster/publish', schemaName, storeId, '', { week, confirm }).then(result => {
      const count = Number(result?.published || 0);
      if (count) {
        setMessage(`Published ${count} days.`);
      } else {
        const drafts = (data?.cells || []).filter(cell => cell.status === 'draft').length;
        const published = (data?.cells || []).filter(cell => cell.status === 'published').length;
        setMessage(
          drafts
            ? 'Draft shifts are still syncing. Wait a moment, then publish again.'
            : published
              ? 'This week is already published. Change a day to create a new draft, then publish.'
              : 'No draft shifts to publish. Assign a shift first.',
        );
      }
      void refreshEmployees(schemaName, storeId);
    }).catch(error => confirmOr(error, () => publish(true), setMessage));
  }

  function fillWeek() {
    const shift = (data?.shifts || []).find(item => item.id === fillShiftId);
    if (!shift) {
      setMessage('Choose the shift to assign to everyone.');
      return;
    }
    void employeeApi('POST', '/employees/roster/fill', schemaName, storeId, '', {
      week,
      shift_id: shift.id,
      shift_name: shift.name,
    }).then(() => {
      setMessage(`${shift.name} is assigned for this week and next week. Weekly offs stay weekly offs.`);
      void refreshEmployees(schemaName, storeId);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not assign the week.'));
  }

  const cellFor = (staffId: number, date: string) => data?.cells.find(cell => cell.staff_id === staffId && cell.work_date === date);
  const cellStatus = (status?: string) => {
    if (status === 'published') return 'Published';
    if (status === 'leave') return 'Leave';
    if (status === 'holiday') return 'Holiday';
    if (status === 'weekly_off') return 'Weekly off';
    return status ? 'Draft' : '';
  };

  return (
    <ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle title="Scheduling" subtitle="Assign a defined shift to an employee and a date. The same day next week gets that shift too, unless it is their weekly off." />
      {message || loadMessage ? <Text style={loadMessage || message.startsWith('CONFIRM') ? workStyles.error : message.startsWith('Published') || message.startsWith('No draft') || message.startsWith('This week is already') || message.startsWith('Draft shifts are still') || message.includes('is assigned') ? workStyles.meta : workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}
      <View style={workStyles.row}>
        <WorkButton label="Previous week" onPress={() => setOffset(value => value - 1)} />
        <Text style={workStyles.meta}>{data?.week_start || week} to {data?.week_end || ''}</Text>
        <WorkButton label="This week" onPress={() => setOffset(0)} />
        <WorkButton label="Next week" onPress={() => setOffset(value => value + 1)} />
        <WorkButton label="Copy previous week" onPress={copyWeek} />
        <WorkButton label="Publish" onPress={() => publish(false)} primary />
      </View>
      {/* <View style={workStyles.card}>
        <Text style={workStyles.section}>Same shift for everyone</Text>
        <Text style={workStyles.meta}>Fills every day this week and next week. Each employee’s weekly off stays a weekly off.</Text>
        <View style={workStyles.row}>
          {(data?.shifts || []).map(shift => (
            <Pressable key={shift.id} accessibilityRole="button" accessibilityState={{ selected: fillShiftId === shift.id }} onPress={() => setFillShiftId(shift.id)} style={indicated([buttonStyles.soft, fillShiftId === shift.id && buttonStyles.selected])}>
              <Text style={[buttonStyles.softText, fillShiftId === shift.id && buttonStyles.selectedText]}>{shift.code || shift.name}</Text>
            </Pressable>
          ))}
          <WorkButton label="Assign all week" primary onPress={fillWeek} />
        </View>
      </View> */}
      <Text style={workStyles.meta}>{data?.coverage.scheduled || 0} assigned shifts · {data?.employees.length || 0} employees · {data?.conflicts.length || 0} conflicts</Text>
      {(data?.conflicts || []).slice(0, 6).map(item => <Text key={`${item.staff_id}-${item.work_date}-${item.message}`} style={workStyles.error}>{item.message}</Text>)}
      <ScrollView horizontal>
        <View>
          <View style={workStyles.row}>
            <Text style={[workStyles.label, { width: 160 }]}>Employee</Text>
            {(data?.days || []).map(day => <Text key={day.date} style={[workStyles.label, { width: 88 }]}>{day.label}</Text>)}
          </View>
          {(data?.employees || []).map(person => (
            <View key={person.id} style={workStyles.row}>
              <Text style={[workStyles.cell, { width: 160 }]}>{person.name}</Text>
              {(data?.days || []).map(day => {
                const cell = cellFor(person.id, day.date);
                const chosen = selected?.staffId === person.id && selected.date === day.date;
                return (
                  <Pressable key={day.date} accessibilityRole="button" accessibilityLabel={`${person.name} ${day.label} ${cell?.label || 'Empty'}`} onPress={() => { setSelected({ staffId: person.id, name: person.name, date: day.date }); setShiftId(cell?.shift_id || 0); setWeeklyOff(Boolean(cell?.weekly_off)); setNote(cell?.note || ''); setReason(''); }} style={indicated([buttonStyles.secondary, { width: 88 }, chosen && buttonStyles.selected])}>
                    <Text style={[buttonStyles.secondaryText, chosen && buttonStyles.selectedText]}>{cell?.label || '—'}</Text>
                    <Text style={workStyles.meta}>{cellStatus(cell?.status)}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <Text style={workStyles.meta}>Select a day to assign a shift. One shift per employee per date. Split shifts are not in this roster.</Text>
      <AppModal visible={selected !== null} title={selected ? `${selected.name} · ${selected.date}` : 'Assign shift'} onClose={() => setSelected(null)}>
        <View style={workStyles.row}>
          <Pressable accessibilityRole="button" onPress={() => { setWeeklyOff(false); setShiftId(0); }} style={indicated([buttonStyles.soft, !weeklyOff && shiftId === 0 && buttonStyles.selected])}><Text style={[buttonStyles.softText, !weeklyOff && shiftId === 0 && buttonStyles.selectedText]}>Choose shift</Text></Pressable>
          {(data?.shifts || []).map(shift => (
            <Pressable key={shift.id} accessibilityRole="button" onPress={() => { setShiftId(shift.id); setWeeklyOff(false); }} style={indicated([buttonStyles.soft, shiftId === shift.id && buttonStyles.selected])}>
              <Text style={[buttonStyles.softText, shiftId === shift.id && buttonStyles.selectedText]}>{shift.code || shift.name}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" onPress={() => { setWeeklyOff(true); setShiftId(0); }} style={indicated([buttonStyles.soft, weeklyOff && buttonStyles.selected])}><Text style={[buttonStyles.softText, weeklyOff && buttonStyles.selectedText]}>Weekly off</Text></Pressable>
        </View>
        <WorkField label="Note" value={note} onChangeText={setNote} />
        <WorkField label="Reason for a published change" value={reason} onChangeText={setReason} />
        <View style={workStyles.row}>
          <WorkButton label="Save draft" primary onPress={() => save(false)} />
          <WorkButton label="Clear day" onPress={() => save(false, true)} />
        </View>
      </AppModal>
    </ScrollView>
  );
}

export function confirmOr(error: unknown, retry: () => void, setMessage: (value: string) => void) {
  const text = error instanceof Error ? error.message : 'Could not save.';
  if (text.startsWith('CONFIRM:')) {
    const detail = text.slice('CONFIRM:'.length).trim();
    setMessage(detail);
    Alert.alert('Continue?', detail, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', onPress: retry },
    ]);
    return;
  }
  setMessage(text);
}
