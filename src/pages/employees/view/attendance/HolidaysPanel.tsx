import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { ScrollView, Text, View } from 'react-native';
import { employeeApi, type HolidayPayload } from '../../model/OperationsModel';
import { DateField, OptionField, PickerScope, WeekdaysField } from '../shared/pickers';
import { WorkButton, WorkField, WorkTitle, workStyles } from '../shared/workUi';

type HolidaysPanelProps = { schemaName: string; storeId: number };

export function HolidaysPanel({ schemaName, storeId }: HolidaysPanelProps) {
  const holidayQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'holidays'),
    queryFn: () => employeeApi<HolidayPayload>('GET', '/employees/holidays', schemaName, storeId),
    enabled: storeId > 0,
  });
  const data = holidayQuery.data ?? null;
  const [message, setMessage] = useState('');
  const loadMessage = holidayQuery.error instanceof Error ? holidayQuery.error.message : '';
  const [name, setName] = useState('');
  const [holidayDate, setHolidayDate] = useState('');
  const [kind, setKind] = useState('public');
  const [staffId, setStaffId] = useState(0);
  const [weeklyOff, setWeeklyOff] = useState('');
  const [exceptionDate, setExceptionDate] = useState('');
  const [reason, setReason] = useState('');
  const [isOff, setIsOff] = useState(true);

  return (
    <PickerScope><ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle title="Holidays and weekly offs" subtitle="Holidays are branch closures. A weekly off is the employee’s usual non-working day. Neither is leave." />
      {message || loadMessage ? <Text style={workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}
      <View style={workStyles.card}>
        <Text style={workStyles.section}>Add holiday</Text>
        <View style={workStyles.row}>
          <WorkField label="Name" value={name} onChangeText={setName} />
          <DateField id="holiday-date" label="Date" value={holidayDate} onChange={setHolidayDate} />
          <OptionField id="holiday-kind" label="Category" value={kind} options={[{ value: 'public', label: 'Public' }, { value: 'festival', label: 'Festival' }, { value: 'branch', label: 'Branch' }]} onChange={setKind} />
        </View>
        <WorkButton label="Save holiday" primary onPress={() => {
          void employeeApi('POST', '/employees/holidays', schemaName, storeId, '', { name, holiday_date: holidayDate, kind, is_paid: true }).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the holiday.'));
        }} />
        {(data?.holidays || []).filter(item => item.is_active).map(item => (
          <View key={item.id} style={workStyles.row}>
            <Text style={workStyles.cell}>{item.holiday_date} · {item.name} · {item.kind} · {item.is_paid ? 'Paid' : 'Unpaid'}</Text>
            <WorkButton label="Deactivate" onPress={() => {
              void employeeApi('POST', `/employees/holidays/${item.id}/deactivate`, schemaName, storeId).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not deactivate the holiday.'));
            }} />
          </View>
        ))}
      </View>
      <View style={workStyles.card}>
        <Text style={workStyles.section}>Weekly off pattern</Text>
        <Text style={workStyles.meta}>Use a weekday name such as Sunday. A one-date exception does not change the pattern.</Text>
        <OptionField id="weekly-employee" label="Employee" value={staffId ? String(staffId) : ''} placeholder="Select employee" options={(data?.patterns || []).map(person => ({ value: String(person.id), label: person.weekly_off ? `${person.name} · ${person.weekly_off}` : person.name }))} onChange={value => { const id = Number(value || 0); const person = (data?.patterns || []).find(item => item.id === id); setStaffId(id); setWeeklyOff(person?.weekly_off || ''); }} />
        <WeekdaysField id="weekly-days" label="Weekly off" value={weeklyOff} onChange={setWeeklyOff} />
        <WorkButton label="Save pattern" primary onPress={() => {
          void employeeApi('POST', '/employees/holidays/weekly-off', schemaName, storeId, '', { staff_id: staffId, weekly_off: weeklyOff }).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the weekly off.'));
        }} />
        <DateField id="exception-date" label="Exception date" value={exceptionDate} onChange={setExceptionDate} />
        <WorkField label="Reason" value={reason} onChangeText={setReason} />
        <View style={workStyles.row}>
          <WorkButton label="This date is off" primary={isOff} onPress={() => setIsOff(true)} />
          <WorkButton label="This date is working" primary={!isOff} onPress={() => setIsOff(false)} />
          <WorkButton label="Save exception" onPress={() => {
            void employeeApi('POST', '/employees/holidays/exceptions', schemaName, storeId, '', { staff_id: staffId, work_date: exceptionDate, is_off: isOff, reason }).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the exception.'));
          }} />
        </View>
        {(data?.exceptions || []).map(item => <Text key={`${item.staff_id}-${item.work_date}`} style={workStyles.meta}>{item.work_date} · {item.is_off ? 'Off' : 'Working'} · {item.reason}</Text>)}
      </View>
    </ScrollView></PickerScope>
  );
}
