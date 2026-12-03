import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { ScrollView, Text, View } from 'react-native';
import { employeeApi, type LeavePayload } from '../../model/OperationsModel';
import { todayIso } from '../../model/ShiftsModel';
import { DateField, OptionField, PickerScope } from '../shared/pickers';
import { WorkButton, WorkTitle, workStyles } from '../shared/workUi';

type LeavePanelProps = { schemaName: string; storeId: number };

export function LeavePanel({ schemaName, storeId }: LeavePanelProps) {
  const leaveQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'leave'),
    queryFn: () => employeeApi<LeavePayload>('GET', '/employees/leave', schemaName, storeId),
    enabled: storeId > 0,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const data = leaveQuery.data ?? null;
  const [message, setMessage] = useState('');
  const loadMessage = leaveQuery.error instanceof Error ? leaveQuery.error.message : '';
  const [staffId, setStaffId] = useState(0);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const today = todayIso();
  const fromMin = today;
  const toMin = start && start > today ? start : today;

  function decide(id: number, status: string) {
    if (id <= 0) {
      setMessage('This leave request is still saving. Wait a moment, then refresh and try again.');
      void refreshEmployees(schemaName, storeId);
      return;
    }
    void employeeApi('POST', `/employees/leave/requests/${id}/decide`, schemaName, storeId, '', { status }).then(() => {
      setMessage('');
      void refreshEmployees(schemaName, storeId);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not update this request.'));
  }

  function changeFrom(value: string) {
    setMessage('');
    if (value && value < today) {
      setMessage('The from date cannot be in the past.');
      return;
    }
    setStart(value);
    if (value && end && end < value) setEnd(value);
  }

  function changeTo(value: string) {
    setMessage('');
    if (value && value < today) {
      setMessage('The to date cannot be in the past.');
      return;
    }
    if (start && value && value < start) {
      setMessage('The to date cannot be before the from date.');
      return;
    }
    setEnd(value);
  }

  function submit() {
    if (!staffId) {
      setMessage('Choose an employee.');
      return;
    }
    if (!start || !end) {
      setMessage('Choose the from and to dates.');
      return;
    }
    if (start < today) {
      setMessage('The from date cannot be in the past.');
      return;
    }
    if (end < today) {
      setMessage('The to date cannot be in the past.');
      return;
    }
    if (end < start) {
      setMessage('The to date cannot be before the from date.');
      return;
    }
    void employeeApi('POST', '/employees/leave/requests', schemaName, storeId, '', {
      staff_id: staffId,
      start_date: start,
      end_date: end,
    }).then(() => {
      setMessage('');
      setStart('');
      setEnd('');
      void refreshEmployees(schemaName, storeId);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not add the request.'));
  }

  return (
    <PickerScope><ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle title="Leave" subtitle="From date cannot be in the past. To date cannot be before the from date." />
      {message || loadMessage ? <Text style={workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}
      <Text style={workStyles.meta}>Pending {data?.pending || 0}</Text>
      <View style={workStyles.card}>
        <Text style={workStyles.section}>New request</Text>
        <View style={workStyles.row}>
          <OptionField id="leave-employee" label="Employee" value={staffId ? String(staffId) : ''} placeholder="Select employee" options={(data?.employees || []).map(person => ({ value: String(person.id), label: person.name }))} onChange={value => setStaffId(Number(value || 0))} />
          <DateField id="leave-from" label="From" value={start} min={fromMin} onChange={changeFrom} />
          <DateField id="leave-to" label="To" value={end} min={toMin} onChange={changeTo} />
        </View>
        <Text style={workStyles.meta}>Past dates are blocked in the calendar. To starts from the from date.</Text>
        <WorkButton label="Submit request" primary onPress={submit} />
        {(data?.requests || []).map(item => (
          <View key={item.id} style={workStyles.card}>
            <Text style={workStyles.cell}>{item.name} · {item.start_date} to {item.end_date} · {item.days} days · {item.status}{item.id <= 0 ? ' · Saving…' : ''}</Text>
            <View style={workStyles.row}>
              {item.status === 'pending' && item.id > 0 ? <WorkButton label="Approve" primary onPress={() => decide(item.id, 'approved')} /> : null}
              {item.status === 'pending' && item.id > 0 ? <WorkButton label="Reject" onPress={() => decide(item.id, 'rejected')} /> : null}
              {item.status === 'pending' && item.id <= 0 ? <Text style={workStyles.meta}>Waiting for save before approve or reject.</Text> : null}
              {item.status === 'approved' && item.id > 0 ? <WorkButton label="Cancel" onPress={() => decide(item.id, 'cancelled')} /> : null}
            </View>
          </View>
        ))}
      </View>
    </ScrollView></PickerScope>
  );
}
