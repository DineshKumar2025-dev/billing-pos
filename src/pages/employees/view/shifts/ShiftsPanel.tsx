import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useBootstrap } from '../../../../shared/bootstrap';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { loadDirectoryOptions } from '../../model/EmployeeDirectoryModel';
import { shiftsStyles as styles } from '../../employeesstyles';
import {
  draftFromShift,
  emptyDraft,
  loadShift,
  loadShiftEmployees,
  loadShiftHistory,
  loadShiftPreview,
  loadShifts,
  loadShiftSummary,
  mondayIso,
  saveShift,
  setShiftActive,
  validateShiftDraft,
  type ShiftDraft,
  type ShiftListItem,
} from '../../model/ShiftsModel';
import { ShiftForm } from './ShiftForm';
import { indicated } from '../shared/workUi';

type ShiftsPanelProps = {
  schemaName: string;
  storeId: number;
  onSchedule: () => void;
};

type PanelMode = 'create' | 'edit' | 'view' | 'employees' | 'history' | null;

export function ShiftsPanel({ schemaName, storeId, onSchedule }: ShiftsPanelProps) {
  const { phone } = useBootstrap();
  const [weekOffset, setWeekOffset] = useState(0);
  const week = mondayIso(weekOffset);
  const summaryQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'shifts', 'summary', week),
    queryFn: () => loadShiftSummary(schemaName, storeId, week),
    enabled: storeId > 0,
  });
  const listQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'shifts', 'list'),
    queryFn: () => loadShifts(schemaName, storeId),
    enabled: storeId > 0,
  });
  const previewQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'shifts', 'preview', week),
    queryFn: () => loadShiftPreview(schemaName, storeId, week),
    enabled: storeId > 0,
  });
  const optionsQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'directory', 'options'),
    queryFn: () => loadDirectoryOptions(schemaName, storeId),
    enabled: storeId > 0,
  });
  const summary = summaryQuery.data ?? null;
  const items = listQuery.data?.items ?? [];
  const preview = previewQuery.data ?? null;
  const options = optionsQuery.data ?? null;
  const [message, setMessage] = useState('');
  const [menuId, setMenuId] = useState<number | null>(null);
  const [mode, setMode] = useState<PanelMode>(null);
  const [draft, setDraft] = useState<ShiftDraft>(emptyDraft());
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [detailTitle, setDetailTitle] = useState('');
  const [people, setPeople] = useState<{ id: number; staff_code: string; name: string; how: string }[]>([]);
  const [versions, setVersions] = useState<{ version_no: number; effective_from: string; effective_to: string; time_label: string; note: string; unpaid_break_minutes: number; paid_break_minutes: number }[]>([]);
  const [events, setEvents] = useState<{ event: string; note: string; changed_at: string }[]>([]);
  const loadMessage = listQuery.error instanceof Error ? listQuery.error.message : summaryQuery.error instanceof Error ? summaryQuery.error.message : listQuery.data && !listQuery.data.ready ? listQuery.data.message : '';

  function startCreate() {
    setDraft(emptyDraft());
    setEditingId(null);
    setFormError('');
    setMode('create');
    setMenuId(null);
  }

  function openShift(item: ShiftListItem, next: 'view' | 'edit') {
    setMenuId(null);
    setFormError('');
    void loadShift(schemaName, storeId, item.id).then(result => {
      setDraft(draftFromShift(result));
      setEditingId(result.id);
      setDetailTitle(result.name);
      setMode(next);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not open this shift.'));
  }

  function duplicate(item: ShiftListItem) {
    setMenuId(null);
    void loadShift(schemaName, storeId, item.id).then(result => {
      const copy = draftFromShift(result);
      copy.name = `${result.name} copy`;
      copy.code = `${result.code}2`.slice(0, 12);
      setDraft(copy);
      setEditingId(null);
      setFormError('');
      setMode('create');
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not duplicate this shift.'));
  }

  function showPeople(item: ShiftListItem) {
    setMenuId(null);
    setDetailTitle(item.name);
    void loadShiftEmployees(schemaName, storeId, item.id).then(result => {
      setPeople(result.items);
      setMode('employees');
      if (!result.ready && result.message) setMessage(result.message);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not load assigned employees.'));
  }

  function showHistory(item: ShiftListItem) {
    setMenuId(null);
    setDetailTitle(item.name);
    void loadShiftHistory(schemaName, storeId, item.id).then(result => {
      setVersions(result.versions);
      setEvents(result.events);
      setMode('history');
      if (!result.ready && result.message) setMessage(result.message);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not load shift history.'));
  }

  function confirmActive(item: ShiftListItem, active: boolean) {
    setMenuId(null);
    Alert.alert(
      active ? 'Activate shift' : 'Deactivate shift',
      active
        ? `${item.name} can be assigned again.`
        : `${item.name} will not be offered for new assignments. Published rosters and attendance stay as they are. Shifts that were used are not deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: active ? 'Activate' : 'Deactivate',
          onPress: () => {
            void setShiftActive(schemaName, storeId, item.id, active).then(() => {
              void refreshEmployees(schemaName, storeId);
            }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not update this shift.'));
          },
        },
      ],
    );
  }

  function save(confirm = false) {
    const problem = validateShiftDraft(draft);
    if (problem) {
      setFormError(problem);
      return;
    }
    setSaving(true);
    setFormError('');
    void saveShift(schemaName, storeId, draft, mode === 'edit' ? editingId : null, confirm).then(() => {
      setSaving(false);
      setMode(null);
      void refreshEmployees(schemaName, storeId);
    }).catch(error => {
      setSaving(false);
      const text = error instanceof Error ? error.message : 'Could not save this shift.';
      if (text.startsWith('CONFIRM:')) {
        Alert.alert('Save this shift?', text.slice('CONFIRM:'.length).trim(), [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save', onPress: () => save(true) },
        ]);
        return;
      }
      setFormError(text);
    });
  }

  const ready = Boolean(summary?.ready);
  const roster = preview?.people || [];
  const showForm = mode === 'create' || mode === 'edit' || mode === 'view';
  const showList = !phone || !mode;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={styles.grow}>
          <Text style={styles.title}>Shift Management</Text>
          <Text style={styles.meta}>Create and manage reusable shift timings. Assign them to dates in Scheduling.</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={startCreate} style={indicated(buttonStyles.primary)}>
          <Text style={buttonStyles.primaryText}>Add Shift</Text>
        </Pressable>
      </View>
      {message || loadMessage ? <Text style={styles.error}>{message || loadMessage}</Text> : null}
      {/* <View style={styles.summary}>
        <Count label="Total shifts" value={summary ? (ready ? String(summary.total) : '—') : '…'} hint={summary && ready ? `${summary.active} active · ${summary.inactive} inactive` : 'Active and inactive'} background="#e7eefc" />
        <Count label="Employees assigned" value={summary ? (summary.assigned_ready ? String(summary.assigned) : '—') : '…'} hint="Default shift or a roster entry this month" background="#e5f6ec" />
        <Pressable accessibilityRole="button" accessibilityLabel="Schedule coverage. Opens Scheduling." onPress={onSchedule} style={[styles.count, { backgroundColor: '#efe8ff' }]}>
          <Text style={styles.countLabel}>Schedule coverage</Text>
          <Text style={styles.countValue}>{summary ? (summary.coverage_ready && summary.coverage != null ? `${summary.coverage}%` : '—') : '…'}</Text>
          <Text style={styles.meta}>For this week. Opens Scheduling.</Text>
        </Pressable>
        <Count label="Shift changes" value={summary ? (summary.changes_ready ? String(summary.changes) : '—') : '…'} hint="Definition changes this week" background="#fff3df" />
      </View> */}
      {/* <View style={styles.weekRow}>
        <Pressable accessibilityRole="button" onPress={() => setWeekOffset(value => value - 1)} style={indicated(styles.secondary)}>
          <Text style={styles.secondaryText}>Previous week</Text>
        </Pressable>
        <Text style={styles.meta}>{summary?.week_start || week} to {summary?.week_end || ''}</Text>
        <Pressable accessibilityRole="button" onPress={() => setWeekOffset(0)} style={indicated(styles.secondary)}>
          <Text style={styles.secondaryText}>This week</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setWeekOffset(value => value + 1)} style={indicated(styles.secondary)}>
          <Text style={styles.secondaryText}>Next week</Text>
        </Pressable>
      </View> */}
      <View style={styles.columns}>
        {showList ? (
          <View style={styles.column}>
            <View style={styles.listCard}>
              <Text style={styles.sectionTitle}>Shift definitions</Text>
              <Text style={styles.meta}>{ready ? `${summary?.active || 0} active` : 'Waiting for the shift tables.'}</Text>
              {items.length === 0 ? <Text style={styles.meta}>No shifts yet. Add the first shift for this branch. It can then be assigned to many employees in Scheduling.</Text> : null}
              {items.map(item => (
                <View key={item.id} style={[styles.shiftCard, { borderLeftColor: item.color }]}>
                  <View style={styles.shiftTop}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`View ${item.name}`} onPress={() => openShift(item, 'view')} style={styles.grow}>
                      <Text style={styles.shiftName}>{item.name}</Text>
                      <Text style={styles.meta}>{item.code || 'No code'} · {item.time_label}</Text>
                      <Text style={styles.meta}>{item.detail}</Text>
                      <Text style={styles.meta}>{item.assigned} default {item.assigned === 1 ? 'assignment' : 'assignments'}</Text>
                      <Text style={styles.meta}>
                        {item.overtime_eligible
                          ? (item.overtime_after_hours ? `OT after ${item.overtime_after_hours}h` : 'OT on')
                          : 'OT off'}
                      </Text>
                      {item.applies_from ? <Text style={styles.meta}>New times apply from {item.applies_from}</Text> : null}
                    </Pressable>
                    <View style={[styles.status, item.is_active ? styles.statusOn : styles.statusOff]}>
                      <Text style={styles.statusText}>{item.is_active ? 'Active' : 'Inactive'}</Text>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${item.name}`} onPress={() => setMenuId(current => current === item.id ? null : item.id)} style={indicated(buttonStyles.secondary)}>
                      <Text style={buttonStyles.secondaryText}>Actions</Text>
                    </Pressable>
                  </View>
                  {menuId === item.id ? (
                    <View style={buttonStyles.row}>
                      <MenuItem label="View details" onPress={() => openShift(item, 'view')} />
                      <MenuItem label="Edit shift" onPress={() => openShift(item, 'edit')} />
                      <MenuItem label="Duplicate shift" onPress={() => duplicate(item)} />
                      <MenuItem label="View assigned employees" onPress={() => showPeople(item)} />
                      <MenuItem label={item.is_active ? 'Deactivate shift' : 'Activate shift'} tone={item.is_active ? 'danger' : 'good'} onPress={() => confirmActive(item, !item.is_active)} />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}
        {!phone || mode ? (
          <View style={styles.column}>
            {showForm ? (
              <ShiftForm
                title={mode === 'create' ? 'Add shift' : mode === 'edit' ? 'Edit shift' : detailTitle || 'Shift details'}
                draft={draft}
                options={options}
                readOnly={mode === 'view'}
                saving={saving}
                error={formError}
                onChange={setDraft}
                onSave={() => save(false)}
                onEdit={() => setMode('edit')}
                onClose={() => setMode(null)}
              />
            ) : null}
            {mode === 'employees' ? (
              <View style={styles.listCard}>
                <Text style={styles.sectionTitle}>{detailTitle}</Text>
                <Text style={styles.meta}>Default assignments and published roster days. Change a person’s day in Scheduling.</Text>
                {people.length === 0 ? <Text style={styles.meta}>Nobody is assigned to this shift yet.</Text> : null}
                {people.map(person => (
                  <Text key={`${person.id}-${person.how}`} style={styles.meta}>{person.name} · {person.staff_code || 'No ID'} · {person.how}</Text>
                ))}
                <Pressable accessibilityRole="button" onPress={() => setMode(null)} style={indicated(buttonStyles.secondary)}>
                  <Text style={buttonStyles.secondaryText}>Close</Text>
                </Pressable>
              </View>
            ) : null}
            {mode === 'history' ? (
              <View style={styles.listCard}>
                <Text style={styles.sectionTitle}>{detailTitle} history</Text>
                {versions.length === 0 ? <Text style={styles.meta}>No saved versions yet.</Text> : null}
                {versions.map(version => (
                  <Text key={version.version_no} style={styles.meta}>
                    Version {version.version_no} · {version.time_label} · {version.effective_from}{version.effective_to ? ` to ${version.effective_to}` : ' onward'} · Unpaid {version.unpaid_break_minutes} min · {version.note}
                  </Text>
                ))}
                {events.map(event => (
                  <Text key={`${event.changed_at}-${event.event}`} style={styles.meta}>{event.changed_at.slice(0, 16).replace('T', ' ')} · {event.event} · {event.note}</Text>
                ))}
                <Pressable accessibilityRole="button" onPress={() => setMode(null)} style={indicated(buttonStyles.secondary)}>
                  <Text style={buttonStyles.secondaryText}>Close</Text>
                </Pressable>
              </View>
            ) : null}
            {mode == null && !phone ? (
              <View style={styles.listCard}>
                <Text style={styles.sectionTitle}>Add or edit a shift</Text>
                <Text style={styles.meta}>Choose a shift on the left, or add one. A shift defined here is reused. It does not place anyone on a date.</Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      {/* <View style={styles.columns}>
        <View style={styles.column}>
          <View style={styles.listCard}>
            <View style={styles.shiftTop}>
              <Text style={styles.sectionTitle}>Weekly schedule preview</Text>
              <Pressable accessibilityRole="button" onPress={onSchedule}>
                <Text style={styles.link}>View full schedule</Text>
              </Pressable>
            </View>
            <Text style={styles.meta}>This is the published roster for the selected week. Edit it in Scheduling, not here.</Text>
            {!preview?.ready ? <Text style={styles.meta}>The preview appears after the employee tables are ready.</Text> : null}
            {preview?.ready && roster.length === 0 ? <Text style={styles.meta}>No roster is published for this week.</Text> : null}
            {roster.length > 0 && preview ? (
              <View>
                <View style={styles.previewRow}>
                  <Text style={[styles.previewCell, styles.previewName]}>Employee</Text>
                  {preview.days.map(day => <Text key={day.date} style={styles.previewCell}>{day.label}</Text>)}
                </View>
                {roster.map((person, personIndex) => (
                  <View key={`${person.name}-${personIndex}`} style={styles.previewRow}>
                    <Text style={[styles.previewCell, styles.previewName]}>{person.name}</Text>
                    {person.cells.map((cell, index) => <Text key={`${personIndex}-${index}`} style={styles.previewCell}>{cell || '—'}</Text>)}
                  </View>
                ))}
                {preview.more > 0 ? <Text style={styles.meta}>{preview.more} more employees are on this week’s roster.</Text> : null}
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.column}>
          <View style={styles.rules}>
            <Text style={styles.sectionTitle}>Shift rules</Text>
            <Rule text="A shift code is unique in this branch." />
            <Rule text="An end time before the start needs Ends next day, so overnight shifts calculate across midnight." />
            <Rule text="Breaks must sit inside the shift. Unpaid breaks reduce working hours. Paid breaks do not." />
            <Rule text="A shift that was used is deactivated, not deleted. Past attendance and published days stay." />
            <Rule text="Changing times starts a new version. Already published days keep the previous times." />
            <Rule text="Who works this shift on a date is decided in Scheduling." />
          </View>
        </View>
      </View> */}
    </ScrollView>
  );
}

function Count({ label, value, hint, background }: { label: string; value: string; hint: string; background: string }) {
  return (
    <View accessibilityLabel={`${label} ${value}. ${hint}`} style={[styles.count, { backgroundColor: background }]}>
      <Text style={styles.countLabel}>{label}</Text>
      <Text style={styles.countValue}>{value}</Text>
      <Text style={styles.meta}>{hint}</Text>
    </View>
  );
}

function MenuItem({ label, onPress, tone = 'default' }: { label: string; onPress: () => void; tone?: 'default' | 'danger' | 'good' }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={indicated(tone === 'danger' ? buttonStyles.danger : tone === 'good' ? buttonStyles.good : buttonStyles.soft)}>
      <Text style={tone === 'danger' ? buttonStyles.dangerText : tone === 'good' ? buttonStyles.goodText : buttonStyles.softText}>{label}</Text>
    </Pressable>
  );
}

function Rule({ text }: { text: string }) {
  return <Text style={styles.rule}>• {text}</Text>;
}
