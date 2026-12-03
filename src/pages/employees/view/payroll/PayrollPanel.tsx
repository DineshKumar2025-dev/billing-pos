import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { ScrollView, Text, View } from 'react-native';
import { employeeApi, type PayrollPayload, type SettingsPayload } from '../../model/OperationsModel';
import { DateField, PickerScope } from '../shared/pickers';
import { WorkButton, WorkField, WorkTitle, workStyles } from '../shared/workUi';

type PanelProps = { schemaName: string; storeId: number; role: string };

function monthBounds(day = new Date()) {
  const start = new Date(day.getFullYear(), day.getMonth(), 1);
  const end = new Date(day.getFullYear(), day.getMonth() + 1, 0);
  const stamp = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  return { start: stamp(start), end: stamp(end) };
}

export function PayrollPanel({ schemaName, storeId, role }: PanelProps) {
  const initial = monthBounds();
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const payrollQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'payroll', role, start, end),
    queryFn: () =>
      employeeApi<PayrollPayload>('GET', '/employees/payroll', schemaName, storeId, role, undefined, {
        period_start: start,
        period_end: end,
      }),
    enabled: storeId > 0 && !!start && !!end,
  });
  const settingsQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'settings', role),
    queryFn: () => employeeApi<SettingsPayload>('GET', '/employees/settings', schemaName, storeId, role),
    enabled: storeId > 0,
  });
  const data = payrollQuery.data ?? null;
  const [message, setMessage] = useState('');
  const loadMessage = payrollQuery.error instanceof Error ? payrollQuery.error.message : '';
  const [otRate, setOtRate] = useState('');

  useEffect(() => {
    const saved = String(settingsQuery.data?.settings?.overtime_hourly_rate || '');
    setOtRate(saved);
  }, [settingsQuery.data?.settings?.overtime_hourly_rate]);

  function setStatus(id: number, status: string) {
    void employeeApi('POST', `/employees/payroll/runs/${id}/status`, schemaName, storeId, role, { status }).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not update the payroll run.'));
  }

  function saveOtRate() {
    void employeeApi('POST', '/employees/settings/values', schemaName, storeId, role, {
      key: 'overtime_hourly_rate',
      value: otRate,
    }).then(() => {
      setMessage(otRate.trim() ? `Overtime hourly rate saved as ${otRate}.` : 'Overtime hourly rate cleared.');
      void refreshEmployees(schemaName, storeId);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the overtime rate.'));
  }

  return (
    <PickerScope><ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle title="Payroll" subtitle="Every employee: salary + OT money = total income for the period." />
      {message || loadMessage ? <Text style={message.toLowerCase().includes('saved') || message.toLowerCase().includes('rate') || message.toLowerCase().includes('draft') ? workStyles.meta : workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}
      <View style={workStyles.row}>
        <DateField id="pay-start" label="Period start" value={start} onChange={setStart} />
        <DateField id="pay-end" label="Period end" value={end} onChange={setEnd} />
        <WorkButton label="Create draft" primary onPress={() => {
          void employeeApi('POST', '/employees/payroll/runs', schemaName, storeId, role, { period_start: start, period_end: end }).then(() => {
            setMessage('Draft created. Each slip shows salary + OT = total income.');
            void refreshEmployees(schemaName, storeId);
          }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not create the run.'));
        }} />
      </View>
      <View style={workStyles.card}>
        <Text style={workStyles.section}>Employee income</Text>
        <Text style={workStyles.meta}>
          {start && end ? `${start} to ${end}` : 'Pick a period'} · salary from pay structure · OT from OT Scheduling
        </Text>
        {(data?.employees || []).length === 0 ? (
          <Text style={workStyles.meta}>No employees with an active salary structure for this period.</Text>
        ) : null}
        {(data?.employees || []).map(person => (
          <View key={person.staff_id} style={workStyles.card}>
            <Text style={workStyles.cell}>{person.name}</Text>
            <Text style={workStyles.meta}>Salary {Number(person.salary || 0).toFixed(2)}</Text>
            <Text style={workStyles.meta}>OT {Number(person.ot_pay || 0).toFixed(2)}</Text>
            <Text style={workStyles.section}>Total income {Number(person.total_income || 0).toFixed(2)}</Text>
            <Text style={workStyles.meta}>
              Deductions {Number(person.deductions || 0).toFixed(2)} · Net {Number(person.net || 0).toFixed(2)}
            </Text>
          </View>
        ))}
      </View>
      <View style={workStyles.card}>
        <Text style={workStyles.section}>Fallback overtime rate</Text>
        <Text style={workStyles.meta}>Used only if an OT slot has no rate. Prefer setting pay when you assign OT.</Text>
        <View style={workStyles.row}>
          <WorkField label="Overtime hourly rate" value={otRate} placeholder="Optional fallback" onChangeText={setOtRate} />
          <WorkButton label="Save OT rate" primary onPress={saveOtRate} />
        </View>
      </View>
      {(data?.runs || []).map(run => (
        <View key={run.id} style={workStyles.card}>
          <Text style={workStyles.cell}>{run.period_start} to {run.period_end} · {run.status}</Text>
          <View style={workStyles.row}>
            {run.status === 'draft' ? <WorkButton label="Approve" primary onPress={() => setStatus(run.id, 'approved')} /> : null}
            {run.status === 'approved' ? <WorkButton label="Mark paid" primary onPress={() => setStatus(run.id, 'paid')} /> : null}
            {run.status === 'draft' ? <WorkButton label="Discard draft" onPress={() => setStatus(run.id, 'discarded')} /> : null}
          </View>
        </View>
      ))}
      {(data?.slips || []).length ? <Text style={workStyles.section}>Payslip drafts</Text> : null}
      {(data?.slips || []).map(slip => {
        const salary = Number(slip.salary ?? Math.max(Number(slip.gross || 0) - Number(slip.ot_pay || 0), 0));
        const otPay = Number(slip.ot_pay || 0);
        return (
          <View key={slip.id} style={workStyles.card}>
            <Text style={workStyles.cell}>{slip.name} · {slip.status}</Text>
            <Text style={workStyles.meta}>Salary {salary.toFixed(2)}</Text>
            <Text style={workStyles.meta}>OT {otPay.toFixed(2)}</Text>
            <Text style={workStyles.section}>Total income {(salary + otPay).toFixed(2)}</Text>
            <Text style={workStyles.meta}>Deductions {Number(slip.deductions || 0).toFixed(2)} · Net {Number(slip.net || 0).toFixed(2)}</Text>
            {slip.explanation ? <Text style={workStyles.meta}>{slip.explanation}</Text> : null}
          </View>
        );
      })}
    </ScrollView></PickerScope>
  );
}
