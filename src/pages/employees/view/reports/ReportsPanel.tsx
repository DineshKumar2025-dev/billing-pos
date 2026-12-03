import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { employeeKey } from '../../../../data/net/queryClient';
import { ScrollView, Text, View } from 'react-native';
import { employeeApi, type ReportPayload } from '../../model/OperationsModel';
import { DateField, PickerScope } from '../shared/pickers';
import { WorkButton, WorkTitle, workStyles } from '../shared/workUi';

type PanelProps = { schemaName: string; storeId: number; role: string };

export function ReportsPanel({ schemaName, storeId, role }: PanelProps) {
  const [report, setReport] = useState('attendance');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const reportQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'reports', role, report, start, end),
    queryFn: () => employeeApi<ReportPayload>('GET', '/employees/reports', schemaName, storeId, role, undefined, { report, start, end }),
    enabled: storeId > 0,
  });
  const data = reportQuery.data ?? null;
  const [message, setMessage] = useState('');
  const loadMessage = reportQuery.error instanceof Error ? reportQuery.error.message : '';

  return (
    <PickerScope><ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle title="Reports" subtitle="Figures come from attendance, leave, the roster, and payroll. Payroll stays limited to managers." />
      {message || loadMessage ? <Text style={workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}
      <View style={workStyles.row}>
        {['attendance', 'leave', 'coverage', 'headcount', 'payroll'].map(item => <WorkButton key={item} label={item} primary={report === item} onPress={() => setReport(item)} />)}
      </View>
      <View style={workStyles.row}>
        <DateField id="report-from" label="From" value={start} allowEmpty onChange={setStart} />
        <DateField id="report-to" label="To" value={end} allowEmpty onChange={setEnd} />
        <WorkButton label="Apply dates" onPress={() => { void reportQuery.refetch(); }} />
      </View>
      {data?.rows.length ? (
        <View style={workStyles.card}>
          <Text style={workStyles.label}>{data.columns.join(' · ')}</Text>
          {data.rows.map((row, index) => <Text key={index} style={workStyles.meta}>{row.join(' · ')}</Text>)}
        </View>
      ) : data?.ready ? <Text style={workStyles.meta}>No rows for this report.</Text> : null}
    </ScrollView></PickerScope>
  );
}
