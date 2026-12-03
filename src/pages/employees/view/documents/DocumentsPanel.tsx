import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { ScrollView, Text, View } from 'react-native';
import { employeeApi, type DocumentPayload } from '../../model/OperationsModel';
import { DateField, OptionField, PickerScope } from '../shared/pickers';
import { WorkButton, WorkField, WorkTitle, workStyles } from '../shared/workUi';

type PanelProps = { schemaName: string; storeId: number; role: string };

export function DocumentsPanel({ schemaName, storeId, role }: PanelProps) {
  const documentsQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'documents', role),
    queryFn: () => employeeApi<DocumentPayload>('GET', '/employees/documents', schemaName, storeId, role),
    enabled: storeId > 0,
  });
  const data = documentsQuery.data ?? null;
  const [message, setMessage] = useState('');
  const loadMessage = documentsQuery.error instanceof Error ? documentsQuery.error.message : '';
  const [staffId, setStaffId] = useState(0);
  const [docType, setDocType] = useState('id_proof');
  const [title, setTitle] = useState('');
  const [expiry, setExpiry] = useState('');

  return (
    <PickerScope><ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle title="Documents and training" subtitle="Identity documents and training records are limited to managers. Expired and due dates are labeled." />
      {message || loadMessage ? <Text style={workStyles.error}>{message || loadMessage}</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message}</Text> : null}
      <View style={workStyles.row}>
        <OptionField id="document-employee" label="Employee" value={staffId ? String(staffId) : ''} placeholder="Select employee" options={(data?.employees || []).map(person => ({ value: String(person.id), label: person.name }))} onChange={value => setStaffId(Number(value || 0))} />
        <OptionField id="document-type" label="Record type" value={docType} options={[{ value: 'id_proof', label: 'ID proof' }, { value: 'agreement', label: 'Agreement' }, { value: 'certificate', label: 'Certificate' }, { value: 'training', label: 'Training' }, { value: 'other', label: 'Other' }]} onChange={setDocType} />
        <WorkField label="Title" value={title} onChangeText={setTitle} />
        <DateField id="document-expiry" label="Expiry" value={expiry} allowEmpty onChange={setExpiry} />
        <WorkButton label="Save record" primary onPress={() => {
          void employeeApi('POST', '/employees/documents', schemaName, storeId, role, { staff_id: staffId, doc_type: docType, title, expiry_date: expiry }).then(() => { void refreshEmployees(schemaName, storeId); }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the record.'));
        }} />
      </View>
      {(data?.items || []).map(item => (
        <Text key={item.id} style={workStyles.meta}>{item.name} · {item.doc_type} · {item.title} · {item.expiry_date || 'no expiry'} · {item.status}</Text>
      ))}
    </ScrollView></PickerScope>
  );
}
