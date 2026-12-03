import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { Alert, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useBootstrap } from '../../../../shared/bootstrap';
import { DateField } from '../shared/pickers';
import { AppModal } from '../../../../shared/AppModal';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { indicated } from '../shared/workUi';
import { employeesStyles as styles } from '../../employeesstyles';
import {
  deactivateEmployee,
  emptyFilters,
  exportDirectory,
  filterDirectoryItems,
  loadAttendanceCalendar,
  loadDirectoryCatalog,
  loadDirectoryOptions,
  loadDirectorySummary,
  loadEmployee,
  saveExistingEmployee,
  saveNewEmployee,
  setEmployeeAccess,
  updateEmployeeDefaultShift,
  updateEmployeeStatuses,
  type AttendanceCalendarDay,
  type DirectoryFilters,
  type DirectoryItem,
  type EmployeeProfile,
} from '../../model/EmployeeDirectoryModel';
import { EmployeeForm, draftFromProfile, emptyDraft, type EmployeeDraft } from './EmployeeForm';

type EmployeesPanelProps = {
  schemaName: string;
  storeId: number;
  role: string;
};

type DetailMode = 'list' | 'create' | 'edit' | 'view' | 'attendance' | 'salary' | 'shift' | 'status';

const statusFilters = [
  ['', 'All statuses'],
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['suspended', 'Suspended'],
  ['resigned', 'Resigned'],
] as const;

const joinChoices = [
  ['', 'Joining date'],
  ['month', 'This month'],
  ['quarter', 'Last 3 months'],
  ['year', 'This year'],
  ['custom', 'Custom range'],
] as const;

const pageSizes = [10, 25, 50] as const;

const bulkStatuses = [
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['suspended', 'Suspended'],
  ['resigned', 'Resigned'],
] as const;

function canViewPrivate(role: string) {
  return ['admin', 'storeadmin', 'store admin', 'superadmin', 'super admin', 'manager'].includes(role.trim().toLowerCase());
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  const letters = parts.map(part => part[0] || '').join('').toUpperCase();
  return letters || '•';
}

function photoUri(value: string) {
  if (!value) return '';
  if (value.startsWith('http://') || value.startsWith('https://') || value.startsWith('file:')) return value;
  return `file:///${encodeURI(value.replace(/\\/g, '/'))}`;
}

function documentsFrom(draft: EmployeeDraft) {
  return [
    { doc_type: 'id_proof', title: draft.id_proof, file_name: draft.id_proof },
    { doc_type: 'agreement', title: draft.agreement, file_name: draft.agreement },
    { doc_type: 'certificate', title: draft.certificates, file_name: draft.certificates },
  ].filter(item => item.title.trim());
}

function isoDate(value: Date) {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

function prettyDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value || '—';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function share(part: number, total: number) {
  if (!total) return '0% of staff';
  return `${Math.round((part / total) * 1000) / 10}% of staff`;
}

export function EmployeesPanel({ schemaName, storeId, role }: EmployeesPanelProps) {
  const layout = useBootstrap();
  const phone = layout.phone;
  const [filters, setFilters] = useState<DirectoryFilters>(emptyFilters);
  const summaryQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'directory', 'summary'),
    queryFn: () => loadDirectorySummary(schemaName, storeId),
    enabled: storeId > 0,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const optionsQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'directory', 'options'),
    queryFn: () => loadDirectoryOptions(schemaName, storeId),
    enabled: storeId > 0,
  });
  const listQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'directory', 'catalog'),
    queryFn: () => loadDirectoryCatalog(schemaName, storeId),
    enabled: storeId > 0,
  });
  const summary = summaryQuery.data ?? null;
  const options = optionsQuery.data ?? null;
  const catalog = listQuery.data?.items ?? [];
  const filtered = useMemo(() => filterDirectoryItems(catalog, filters), [catalog, filters]);
  const total = filtered.length;
  const profileReady = listQuery.data?.profile_ready ?? true;
  const loading = listQuery.isPending;
  const [message, setMessage] = useState('');
  const loadMessage = listQuery.error instanceof Error ? listQuery.error.message : summaryQuery.error instanceof Error ? summaryQuery.error.message : '';
  const [menu, setMenu] = useState<DirectoryItem | null>(null);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessProfile, setAccessProfile] = useState<EmployeeProfile | null>(null);
  const [accessEmail, setAccessEmail] = useState('');
  const [accessPassword, setAccessPassword] = useState('');
  const [accessRole, setAccessRole] = useState('Staff');
  const [accessMessage, setAccessMessage] = useState('');
  const [accessSaving, setAccessSaving] = useState(false);
  const [quickMessage, setQuickMessage] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<string | null>(null);
  const [pendingShiftId, setPendingShiftId] = useState<number | null>(null);
  const [mode, setMode] = useState<DetailMode>('list');
  const [draft, setDraft] = useState<EmployeeDraft>(emptyDraft);
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const [statusItem, setStatusItem] = useState<DirectoryItem | null>(null);
  const [focusShift, setFocusShift] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [selected, setSelected] = useState<number[]>([]);
  const [openFilter, setOpenFilter] = useState('');
  const [joinPreset, setJoinPreset] = useState('');
  const privateView = canViewPrivate(role);
  const pages = Math.max(1, Math.ceil(total / filters.page_size));
  const page = Math.min(filters.page, pages);
  const from = total === 0 ? 0 : (page - 1) * filters.page_size + 1;
  const to = Math.min(total, page * filters.page_size);
  const items = useMemo(
    () => filtered.slice((page - 1) * filters.page_size, page * filters.page_size),
    [filtered, page, filters.page_size],
  );
  const pageIds = items.map(item => item.id);
  const pageSelected = pageIds.length > 0 && pageIds.every(id => selected.includes(id));

  function updateFilters(patch: Partial<DirectoryFilters>) {
    const keys = Object.keys(patch);
    if (!(keys.length === 1 && keys[0] === 'page')) setSelected([]);
    setFilters(current => ({ ...current, page: 1, ...patch }));
    setOpenFilter('');
  }

  function closeMenu() {
    setMenu(null);
    setAccessOpen(false);
    setAccessProfile(null);
    setAccessMessage('');
    setQuickMessage('');
    setQuickSaving(false);
    setPendingStatus(null);
    setPendingShiftId(null);
  }

  function statusLabel(status: string) {
    const value = status.trim().toLowerCase();
    if (value === 'inactive' || value === 'deactivated') return 'Inactive';
    if (value === 'suspended') return 'Suspended';
    if (value === 'resigned') return 'Resigned';
    return 'Active';
  }

  function matchShiftId(shiftLabel: string) {
    const label = shiftLabel.trim().toLowerCase();
    if (!label || label === 'not set' || label === '—') return 0;
    const matched = (options?.shifts || []).find(shift => {
      const name = shift.name.trim().toLowerCase();
      return label === name || label.startsWith(`${name} (`) || label.startsWith(`${name}(`);
    });
    return matched?.id || 0;
  }

  function currentMenuStatus() {
    if (!menu) return 'active';
    const value = menu.status.trim().toLowerCase();
    return value === 'deactivated' ? 'inactive' : value;
  }

  function quickStatus(status: string) {
    if (!menu) return;
    if (!privateView) {
      setQuickMessage('Only a manager can change employment status.');
      return;
    }
    setQuickMessage('');
    setPendingStatus(status);
  }

  function quickShift(shiftId: number) {
    if (!menu) return;
    setQuickMessage('');
    setPendingShiftId(shiftId);
  }

  function saveQuickChanges() {
    if (!menu) return;
    const nextStatus = pendingStatus;
    const nextShiftId = pendingShiftId;
    const statusChanged = nextStatus !== null && nextStatus !== currentMenuStatus();
    const shiftChanged = nextShiftId !== null && nextShiftId !== matchShiftId(menu.shift);
    if (!statusChanged && !shiftChanged) {
      closeMenu();
      return;
    }
    setQuickSaving(true);
    setQuickMessage('');
    const statusTask = statusChanged
      ? updateEmployeeStatuses(schemaName, storeId, [menu.id], nextStatus!)
      : Promise.resolve();
    const shiftTask = shiftChanged
      ? updateEmployeeDefaultShift(
        schemaName,
        storeId,
        menu.id,
        nextShiftId || null,
        nextShiftId ? 'fixed' : 'flexible',
      )
      : Promise.resolve();
    void Promise.all([statusTask, shiftTask]).then(() => {
      setQuickSaving(false);
      void refreshEmployees(schemaName, storeId);
      closeMenu();
    }).catch(error => {
      setQuickSaving(false);
      setQuickMessage(error instanceof Error ? error.message : 'Could not save quick changes.');
    });
  }

  const quickDirty = Boolean(
    menu && (
      (pendingStatus !== null && pendingStatus !== currentMenuStatus())
      || (pendingShiftId !== null && pendingShiftId !== matchShiftId(menu.shift))
    ),
  );

  function openAccess(item: DirectoryItem) {
    setMenu(item);
    setAccessOpen(true);
    setAccessMessage('');
    setAccessPassword('');
    void loadEmployee(schemaName, storeId, item.id, role).then(result => {
      setAccessProfile(result);
      setAccessEmail(result.login_email || result.email || '');
      setAccessRole(result.login_role || 'Staff');
    }).catch(error => setAccessMessage(error instanceof Error ? error.message : 'Could not open login access.'));
  }

  function saveAccess(action: 'create' | 'grant' | 'revoke') {
    if (!menu) return;
    setAccessSaving(true);
    setAccessMessage('');
    void setEmployeeAccess(schemaName, storeId, role, menu.id, {
      action,
      email: accessEmail,
      password: accessPassword,
      role: accessRole,
    }).then(result => {
      setAccessSaving(false);
      setAccessProfile(result);
      setAccessPassword('');
      setAccessMessage(action === 'revoke' ? 'Login access revoked.' : action === 'grant' ? 'Login access granted.' : 'Login created.');
      void refreshEmployees(schemaName, storeId);
    }).catch(error => {
      setAccessSaving(false);
      setAccessMessage(error instanceof Error ? error.message : 'Could not update login access.');
    });
  }

  function openProfile(item: DirectoryItem, next: DetailMode, shift = false) {
    closeMenu();
    setFormError('');
    setFocusShift(shift);
    setStatusItem(item);
    void loadEmployee(schemaName, storeId, item.id, role).then(result => {
      setProfile(result);
      setDraft(draftFromProfile(result));
      setMode(shift ? 'edit' : next);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not open this employee.'));
  }

  function save() {
    if (!draft.name.trim()) {
      setFormError('Enter a name.');
      return;
    }
    setSaving(true);
    setFormError('');
    const body = {
      ...draft,
      designation: draft.designation,
      default_shift_id: draft.default_shift_id || null,
      salary_amount: draft.salary_amount === '' ? null : Number(draft.salary_amount),
      allowances: draft.allowances === '' ? null : Number(draft.allowances),
      documents: documentsFrom(draft),
    };
    const request = profile && mode === 'edit'
      ? saveExistingEmployee(schemaName, storeId, role, profile.id, body)
      : saveNewEmployee(schemaName, storeId, role, body);
    void request.then(() => {
      setSaving(false);
      setMode('list');
      void refreshEmployees(schemaName, storeId);
    }).catch(error => {
      setSaving(false);
      setFormError(error instanceof Error ? error.message : 'Could not save this employee.');
    });
  }

  function confirmDeactivate(item: DirectoryItem) {
    setMenu(null);
    if (!privateView) {
      setMessage('Only a manager can change employment status.');
      return;
    }
    Alert.alert(
      'Deactivate employee',
      `Deactivate ${item.name}? Past attendance and payroll stay on record. Future scheduling and POS access stop.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Deactivate',
          style: 'destructive',
          onPress: () => {
            void deactivateEmployee(schemaName, storeId, item.id).then(() => {
              void refreshEmployees(schemaName, storeId);
            }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not deactivate this employee.'));
          },
        },
      ],
    );
  }

  function exportRows(ids: number[]) {
    void exportDirectory(schemaName, storeId, filters, ids).then(result => {
      Alert.alert('Employee list exported', `${result.rows} rows saved to ${result.path}`);
    }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not export.'));
  }

  function confirmBulk(status: string, label: string) {
    if (!privateView) {
      setMessage('Only a manager can change employment status.');
      return;
    }
    Alert.alert(
      `Mark ${selected.length} ${label.toLowerCase()}`,
      'Attendance and payroll stay on record. Inactive and resigned employees also lose POS access until they are active again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: label,
          onPress: () => {
            void updateEmployeeStatuses(schemaName, storeId, selected, status).then(() => {
              setSelected([]);
              void refreshEmployees(schemaName, storeId);
            }).catch(error => setMessage(error instanceof Error ? error.message : 'Could not update these employees.'));
          },
        },
      ],
    );
  }

  function toggle(id: number) {
    setSelected(current => (current.includes(id) ? current.filter(value => value !== id) : [...current, id]));
  }

  function togglePage() {
    setSelected(current => {
      if (pageSelected) return current.filter(id => !pageIds.includes(id));
      return [...current, ...pageIds.filter(id => !current.includes(id))];
    });
  }

  function applyJoin(key: string) {
    setJoinPreset(key);
    if (key === 'custom') {
      setOpenFilter('');
      return;
    }
    if (!key) {
      updateFilters({ joined_from: '', joined_to: '' });
      return;
    }
    const today = new Date();
    const start = new Date(today);
    if (key === 'month') start.setDate(1);
    if (key === 'quarter') start.setMonth(start.getMonth() - 3);
    if (key === 'year') {
      start.setMonth(0);
      start.setDate(1);
    }
    updateFilters({ joined_from: isoDate(start), joined_to: isoDate(today) });
  }

  if (mode === 'create' || mode === 'edit') {
    return (
      <EmployeeForm
        title={mode === 'create' ? 'Add new employee' : focusShift ? 'Manage default shift' : 'Edit employee'}
        draft={draft}
        options={options || { profile_ready: false, departments: [], designations: [], shifts: [], roles: [] }}
        canViewPrivate={privateView}
        saving={saving}
        error={formError}
        focusShift={focusShift}
        onChange={setDraft}
        onSave={save}
        onCancel={() => setMode('list')}
      />
    );
  }

  if (mode === 'view' && profile) {
    return (
      <EmployeeProfileCard
        schemaName={schemaName}
        storeId={storeId}
        role={role}
        profile={profile}
        onBack={() => setMode('list')}
        onAttendance={() => setMode('attendance')}
        onSalary={() => setMode('salary')}
        onEdit={() => setMode('edit')}
      />
    );
  }

  if (mode === 'shift' && profile) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Shift assignment</Text>
        <Text style={styles.meta}>{profile.name} · {profile.staff_code}</Text>
        <Text style={styles.meta}>Preference: {profile.shift_preference || 'flexible'}</Text>
        <Text style={styles.meta}>Default shift: {profile.shift_name || 'Not set'}</Text>
        <Text style={styles.meta}>Weekly off: {profile.weekly_off || 'Not set'}</Text>
        <Text style={styles.meta}>Effective from: {prettyDate(profile.shift_effective_from)}</Text>
        <Text style={styles.meta}>This is the standing assignment. Today’s roster stays in Scheduling.</Text>
        <Pressable accessibilityRole="button" onPress={() => { setFocusShift(true); setMode('edit'); }} style={indicated(buttonStyles.primary)}>
          <Text style={buttonStyles.primaryText}>Change default shift</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setMode('list')} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Back to directory</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (mode === 'status' && profile && statusItem) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Status</Text>
        <Text style={styles.meta}>{profile.name} · {statusItem.display_status}</Text>
        {statusItem.on_leave ? (
          <Text style={styles.meta}>Approved leave: {statusItem.leave_label || 'Dates are not available yet.'}</Text>
        ) : null}
        {profile.exit_date ? <Text style={styles.meta}>Exit date {prettyDate(profile.exit_date)}</Text> : null}
        <Text style={styles.sectionTitle}>Status history</Text>
        {profile.status_history.length === 0 ? <Text style={styles.meta}>No status changes yet.</Text> : null}
        {profile.status_history.map(item => (
          <Text key={item.changed_at} style={styles.meta}>{item.changed_at.slice(0, 10)} · {item.status} · {item.note}</Text>
        ))}
        <Pressable accessibilityRole="button" onPress={() => setMode('list')} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Back to directory</Text>
        </Pressable>
      </ScrollView>
    );
  }

  if (mode === 'attendance' && profile) {
    return (
      <AttendanceHistoryCalendar
        schemaName={schemaName}
        storeId={storeId}
        profile={profile}
        onBack={() => setMode('list')}
      />
    );
  }

  if (mode === 'salary' && profile) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Salary details</Text>
        <Text style={styles.meta}>{profile.name}</Text>
        {profile.salary_hidden ? <Text style={styles.meta}>Salary is visible to managers only.</Text> : null}
        {!profile.salary_hidden && profile.salary_amount == null ? <Text style={styles.meta}>No salary structure yet.</Text> : null}
        {!profile.salary_hidden && profile.salary_amount != null ? (
          <Text style={styles.meta}>{profile.pay_basis} · {profile.salary_amount} · allowances {profile.allowances || 0}</Text>
        ) : null}
        <Pressable accessibilityRole="button" onPress={() => setMode('list')} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Back to directory</Text>
        </Pressable>
      </ScrollView>
    );
  }

  const designationNames = (options?.roles?.length ? options.roles : options?.designations || [])
    .map(item => item.name.trim())
    .filter(Boolean);
  const designationChoices: [string, string][] = [
    ['', 'Designation'],
    ...Array.from(new Set(designationNames)).map(name => [name, name] as [string, string]),
  ];
  const shiftChoices: [string, string][] = [
    ['', 'Shift'],
    ...(options?.shifts || []).map(item => [item.name, item.name] as [string, string]),
    ['rotational', 'Rotational'],
  ];
  const ready = Boolean(summary?.attendance_ready);
  const firstPage = Math.max(1, Math.min(page - 2, pages - 4));
  const pageNumbers = Array.from({ length: Math.min(5, pages) }, (_, index) => firstPage + index).filter(item => item >= 1 && item <= pages);

  return (
    <>
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View style={styles.grow}>
          <Text style={styles.title}>Employees</Text>
          <Text style={styles.meta}>Manage your branch staff efficiently</Text>
        </View>
        <View style={styles.tools}>
          <Pressable
            accessibilityRole="button"
            style={indicated(buttonStyles.primary)}
            onPress={() => {
              if (!profileReady) {
                setMessage('Run POST /employees/ensure-schema in Swagger before registering employees.');
                return;
              }
              setDraft(emptyDraft);
              setProfile(null);
              setFocusShift(false);
              setFormError('');
              setMode('create');
            }}>
            <Text style={buttonStyles.primaryText}>Add Employee</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={indicated(buttonStyles.secondary)} onPress={() => exportRows([])}>
            <Text style={buttonStyles.secondaryText}>Export</Text>
          </Pressable>
        </View>
      </View>
      {message || loadMessage ? <Text style={styles.error}>{message || loadMessage}</Text> : null}
      {!profileReady ? <Text style={styles.meta}>Full profiles need the employee tables. Run POST /employees/ensure-schema in Swagger, then refresh.</Text> : null}
      {/* <View style={styles.summary}>
        <Count label="Total employees" value={summary ? String(summary.total) : '…'} hint="All employees" background="#e7eefc" />
        <Count label="Present today" value={summary ? (ready ? String(summary.present) : '—') : '…'} hint={summary && ready ? `Marked present · ${share(summary.present, summary.total)}` : 'Marked present'} background="#e5f6ec" />
        <Count label="Absent today" value={summary ? (ready ? String(summary.absent) : '—') : '…'} hint={summary && ready ? `Marked absent or unmarked after 1 hour · ${share(summary.absent, summary.total)}` : 'Marked absent or unmarked after 1 hour'} background="#fdecec" />
        <Count label="On leave today" value={summary ? (ready ? String(summary.on_leave) : '—') : '…'} hint={summary && ready ? `Approved leave · ${share(summary.on_leave, summary.total)}` : 'Approved leave'} background="#fff3df" />
        <Count label="Day off today" value={summary ? (ready ? String(summary.day_off ?? 0) : '—') : '…'} hint={summary && ready ? `Weekly off · ${share(summary.day_off ?? 0, summary.total)}` : 'Weekly off'} background="#f3e8ff" />
      </View> */}
      {summary && !ready ? <Text style={styles.meta}>Present, absent, leave, and day-off counts appear after the employee tables are ready.</Text> : null}
      <View style={styles.filters}>
        <TextInput
          accessibilityLabel="Search by name, employee ID, or phone"
          value={filters.q}
          placeholder="Search by name, ID or phone"
          placeholderTextColor="#737373"
          onChangeText={q => updateFilters({ q })}
          style={styles.search}
        />
        <Dropdown label="Designation" value={filters.designation} options={designationChoices} open={openFilter === 'designation'} onOpen={() => setOpenFilter(current => current === 'designation' ? '' : 'designation')} onChange={designation => updateFilters({ designation })} />
        <Dropdown label="Employment status" value={filters.status} options={statusFilters} open={openFilter === 'status'} onOpen={() => setOpenFilter(current => current === 'status' ? '' : 'status')} onChange={status => updateFilters({ status })} />
        <Dropdown label="Shift" value={filters.shift} options={shiftChoices} open={openFilter === 'shift'} onOpen={() => setOpenFilter(current => current === 'shift' ? '' : 'shift')} onChange={shift => updateFilters({ shift })} />
        {/* <Dropdown label="Joining date" value={joinPreset} options={joinChoices} open={openFilter === 'joined'} onOpen={() => setOpenFilter(current => current === 'joined' ? '' : 'joined')} onChange={applyJoin} /> */}
        <Pressable
          accessibilityRole="button"
          onPress={() => { setJoinPreset(''); setFilters(emptyFilters); setSelected([]); setOpenFilter(''); }}
          style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Clear Filters</Text>
        </Pressable>
      </View>
      {joinPreset === 'custom' ? (
        <View style={styles.tools}>
          <DateField id="joined-from" label="Joined from" value={filters.joined_from} allowEmpty onChange={joined_from => updateFilters({ joined_from })} />
          <DateField id="joined-to" label="Joined to" value={filters.joined_to} allowEmpty onChange={joined_to => updateFilters({ joined_to })} />
        </View>
      ) : null}
      {selected.length > 0 ? (
        <View style={styles.bulk}>
          <Text style={styles.name}>{selected.length} selected</Text>
          <Pressable accessibilityRole="button" onPress={() => exportRows(selected)} style={indicated(buttonStyles.secondary)}>
            <Text style={buttonStyles.secondaryText}>Export selected</Text>
          </Pressable>
          {privateView ? bulkStatuses.map(([status, label]) => (
            <Pressable key={status} accessibilityRole="button" onPress={() => confirmBulk(status, label)} style={indicated(buttonStyles.secondary)}>
              <Text style={buttonStyles.secondaryText}>Mark {label}</Text>
            </Pressable>
          )) : <Text style={styles.meta}>Status updates are limited to managers.</Text>}
          <Pressable accessibilityRole="button" onPress={() => setSelected([])} style={indicated(buttonStyles.secondary)}>
            <Text style={buttonStyles.secondaryText}>Clear selection</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.directory}>
        <View style={styles.directoryHead}>
          <Text style={styles.sectionTitle}>Employee Directory</Text>
          <Text style={styles.meta}>Showing {from}–{to} of {total}</Text>
        </View>
        {loading ? <Text style={styles.meta}>Loading employees…</Text> : null}
        {!loading && phone ? (
          items.length === 0 ? (
            <Text style={styles.empty}>No records</Text>
          ) : (
            items.map(item => (
              <EmployeeCard
                key={item.id}
                item={item}
                selected={selected.includes(item.id)}
                menuOpen={menu?.id === item.id}
                onToggle={() => toggle(item.id)}
                onOpen={next => openProfile(item, next)}
                onManageShift={() => openProfile(item, 'edit', true)}
                onMenu={() => {
                  if (menu?.id === item.id) closeMenu();
                  else {
                    setMenu(item);
                    setAccessOpen(false);
                    setAccessProfile(null);
                    setAccessMessage('');
                    setQuickMessage('');
                    setPendingStatus(null);
                    setPendingShiftId(null);
                  }
                }}
                onDeactivate={() => confirmDeactivate(item)}
              />
            ))
          )
        ) : null}
        {!loading && !phone ? (
          <View style={styles.table}>
            <View style={styles.tableHead}>
              <View style={styles.checkCol} />
              <Text style={[styles.headCell, styles.employeeCol]}>Employee</Text>
              {layout.desktop ? <Text style={styles.headCell}>Employee ID</Text> : null}
              <Text style={styles.headCell}>Contact</Text>
              {layout.desktop ? <Text style={styles.headCell}>Designation</Text> : null}
              <Text style={styles.headCell}>Shift</Text>
              {/* {layout.desktop ? <Text style={styles.headCell}>Joined</Text> : null} */}
              <Text style={[styles.headLabel, styles.statusCol]}>Status</Text>
              <Text style={[styles.headLabel, styles.actionCol]}>Actions</Text>
            </View>
            {items.length === 0 ? (
              <Text style={styles.empty}>No records</Text>
            ) : (
              items.map(item => (
                <View key={item.id} style={styles.row}>
                  <CheckBox label={`Select ${item.name}`} checked={selected.includes(item.id)} onPress={() => toggle(item.id)} />
                  <View style={[styles.person, styles.employeeCol]}>
                    {item.photo_path ? (
                      <Image source={{ uri: photoUri(item.photo_path) }} style={styles.avatarImage} />
                    ) : (
                      <View style={styles.avatar}><Text style={styles.avatarText}>{initials(item.name)}</Text></View>
                    )}
                    <Pressable accessibilityRole="button" accessibilityLabel={`Open profile for ${item.name}`} onPress={() => openProfile(item, 'view')} style={styles.personText}>
                      <Text style={styles.link} numberOfLines={1}>{item.name}</Text>
                      {/* <Text style={styles.meta} numberOfLines={1}>{item.designation || 'No designation'}</Text> */}
                    </Pressable>
                  </View>
                  {layout.desktop ? <Text style={styles.cell} numberOfLines={1}>{item.staff_code || '—'}</Text> : null}
                  <Text style={styles.cell} numberOfLines={1}>{item.phone || '—'}</Text>
                  {layout.desktop ? <Text style={styles.cell} numberOfLines={1}>{item.designation || '—'}</Text> : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={`Shift assignment for ${item.name}`} onPress={() => openProfile(item, 'shift')} style={styles.cell}>
                    <Text style={styles.link} numberOfLines={1}>{item.shift}</Text>
                  </Pressable>
                  {/* {layout.desktop ? <Text style={styles.cell} numberOfLines={1}>{prettyDate(item.joining_date)}</Text> : null} */}
                  <Pressable accessibilityRole="button" accessibilityLabel={`Status details for ${item.name}`} onPress={() => openProfile(item, 'status')} style={styles.statusCol}>
                    <StatusChip label={item.display_status} />
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${item.name}`} onPress={() => {
                  if (menu?.id === item.id) closeMenu();
                  else {
                    setMenu(item);
                    setAccessOpen(false);
                    setAccessProfile(null);
                    setAccessMessage('');
                    setQuickMessage('');
                    setPendingStatus(null);
                    setPendingShiftId(null);
                  }
                }} style={indicated([buttonStyles.secondary, styles.actionCol])}>
                  <Text style={buttonStyles.secondaryText}>Actions</Text>
                </Pressable>
                </View>
              ))
            )}
          </View>
        ) : null}
        <View style={styles.pager}>
          <View style={styles.tools}>
            <Text style={styles.meta}>Rows per page</Text>
            {pageSizes.map(size => (
              <Pressable key={size} accessibilityRole="button" accessibilityState={{ selected: filters.page_size === size }} onPress={() => updateFilters({ page_size: size })} style={indicated([buttonStyles.secondary, filters.page_size === size && buttonStyles.selected])}>
                <Text style={[buttonStyles.secondaryText, filters.page_size === size && buttonStyles.selectedText]}>{size}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.tools}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous page" onPress={() => updateFilters({ page: Math.max(1, page - 1) })} style={indicated(buttonStyles.secondary)}>
              <Text style={buttonStyles.secondaryText}>Previous</Text>
            </Pressable>
            {pageNumbers.map(item => (
              <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: page === item }} accessibilityLabel={`Page ${item}`} onPress={() => updateFilters({ page: item })} style={indicated([buttonStyles.secondary, page === item && buttonStyles.selected])}>
                <Text style={[buttonStyles.secondaryText, page === item && buttonStyles.selectedText]}>{item}</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" accessibilityLabel="Next page" onPress={() => updateFilters({ page: Math.min(pages, page + 1) })} style={indicated(buttonStyles.secondary)}>
              <Text style={buttonStyles.secondaryText}>Next</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </ScrollView>
    <AppModal
      visible={menu !== null}
      title={menu ? `Actions for ${menu.name}` : 'Actions'}
      onClose={closeMenu}
      onSave={saveQuickChanges}
      saving={quickSaving}
      saveDisabled={!quickDirty}
    >
      {menu ? (
        <ActionMenu
          item={menu}
          accessOpen={accessOpen}
          accessProfile={accessProfile}
          accessEmail={accessEmail}
          accessPassword={accessPassword}
          accessRole={accessRole}
          accessMessage={accessMessage}
          accessSaving={accessSaving}
          quickMessage={quickMessage}
          quickSaving={quickSaving}
          pendingStatus={pendingStatus}
          pendingShiftId={pendingShiftId}
          canEditStatus={privateView}
          shifts={options?.shifts || []}
          onQuickStatus={quickStatus}
          onQuickShift={quickShift}
          onOpen={next => openProfile(menu, next)}
          onManageShift={() => openProfile(menu, 'edit', true)}
          onDeactivate={() => confirmDeactivate(menu)}
          onAccess={() => openAccess(menu)}
          onAccessEmail={setAccessEmail}
          onAccessPassword={setAccessPassword}
          onAccessRole={setAccessRole}
          onSaveAccess={saveAccess}
        />
      ) : null}
    </AppModal>
    </>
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

function Dropdown<T extends string | number>({
  label,
  value,
  options,
  open,
  onOpen,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  open: boolean;
  onOpen: () => void;
  onChange: (value: T) => void;
}) {
  const current = options.find(option => option[0] === value)?.[1] || label;
  return (
    <View style={styles.dropdown}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={onOpen} style={styles.dropdownButton}>
        <Text style={styles.dropdownText}>{current}</Text>
        <Text style={styles.dropdownText}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.dropdownList}>
          {options.map(([key, text]) => (
            <Pressable key={String(key)} accessibilityRole="button" accessibilityState={{ selected: value === key }} onPress={() => onChange(key)} style={styles.dropdownItem}>
              <Text style={styles.dropdownText}>{text}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CheckBox({ label, checked, onPress }: { label: string; checked: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }} onPress={onPress} style={styles.check}>
      <Text style={styles.checkMark}>{checked ? '✓' : ''}</Text>
    </Pressable>
  );
}

function StatusChip({ label }: { label: string }) {
  const tone = label === 'Active' ? styles.statusActive : label === 'On Leave' ? styles.statusLeave : styles.statusOther;
  return (
    <View style={[styles.statusChip, tone]}>
      <Text style={styles.statusText}>{label}</Text>
    </View>
  );
}

function EmployeeCard({
  item,
  selected,
  menuOpen,
  onToggle,
  onOpen,
  onManageShift,
  onMenu,
  onDeactivate,
}: {
  item: DirectoryItem;
  selected: boolean;
  menuOpen: boolean;
  onToggle: () => void;
  onOpen: (mode: DetailMode) => void;
  onManageShift: () => void;
  onMenu: () => void;
  onDeactivate: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.person}>
        <CheckBox label={`Select ${item.name}`} checked={selected} onPress={onToggle} />
        {item.photo_path ? (
          <Image source={{ uri: photoUri(item.photo_path) }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatar}><Text style={styles.avatarText}>{initials(item.name)}</Text></View>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={`Open profile for ${item.name}`} onPress={() => onOpen('view')} style={styles.grow}>
          <Text style={styles.link}>{item.name}</Text>
          <Text style={styles.meta}>{item.staff_code || 'No ID'} · {item.designation || 'No designation'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Actions for ${item.name}`} onPress={onMenu} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Actions</Text>
        </Pressable>
      </View>
      <Text style={styles.meta}>Phone {item.phone || '—'}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Shift assignment for ${item.name}`} onPress={() => onOpen('shift')}>
        <Text style={styles.link}>Shift: {item.shift}</Text>
      </Pressable>
      <Text style={styles.meta}>Joined {prettyDate(item.joining_date)}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`Status details for ${item.name}`} onPress={() => onOpen('status')}>
        <StatusChip label={item.display_status} />
      </Pressable>
    </View>
  );
}

function ActionMenu({
  item,
  accessOpen,
  accessProfile,
  accessEmail,
  accessPassword,
  accessRole,
  accessMessage,
  accessSaving,
  quickMessage,
  quickSaving,
  pendingStatus,
  pendingShiftId,
  canEditStatus,
  shifts,
  onQuickStatus,
  onQuickShift,
  onOpen,
  onManageShift,
  onDeactivate,
  onAccess,
  onAccessEmail,
  onAccessPassword,
  onAccessRole,
  onSaveAccess,
}: {
  item: DirectoryItem;
  accessOpen: boolean;
  accessProfile: EmployeeProfile | null;
  accessEmail: string;
  accessPassword: string;
  accessRole: string;
  accessMessage: string;
  accessSaving: boolean;
  quickMessage: string;
  quickSaving: boolean;
  pendingStatus: string | null;
  pendingShiftId: number | null;
  canEditStatus: boolean;
  shifts: { id: number; name: string; start_time: string; end_time: string }[];
  onQuickStatus: (status: string) => void;
  onQuickShift: (shiftId: number) => void;
  onOpen: (mode: DetailMode) => void;
  onManageShift: () => void;
  onDeactivate: () => void;
  onAccess: () => void;
  onAccessEmail: (value: string) => void;
  onAccessPassword: (value: string) => void;
  onAccessRole: (value: string) => void;
  onSaveAccess: (action: 'create' | 'grant' | 'revoke') => void;
}) {
  const hasLogin = Boolean(accessProfile?.login_id);
  const loginOn = (accessProfile?.login_status || '').toLowerCase() === 'active';
  const savedStatus = item.status.trim().toLowerCase() === 'deactivated' ? 'inactive' : item.status.trim().toLowerCase();
  const currentStatus = pendingStatus ?? savedStatus;
  const shiftLabel = item.shift.trim().toLowerCase();
  const savedShiftId = (!shiftLabel || shiftLabel === 'not set' || shiftLabel === '—')
    ? 0
    : (shifts.find(shift => {
      const name = shift.name.trim().toLowerCase();
      return shiftLabel === name || shiftLabel.startsWith(`${name} (`) || shiftLabel.startsWith(`${name}(`);
    })?.id || 0);
  const currentShiftId = pendingShiftId ?? savedShiftId;
  return (
    <View style={styles.menu}>
      <View style={styles.menuHead}>
        {item.photo_path ? (
          <Image source={{ uri: photoUri(item.photo_path) }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatar}><Text style={styles.avatarText}>{initials(item.name)}</Text></View>
        )}
        <View style={styles.personText}>
          <Text style={styles.sectionTitle} numberOfLines={2}>{item.name}</Text>
          <Text style={styles.meta}>{item.staff_code || 'No ID'} · {item.designation || 'No designation'}</Text>
        </View>
      </View>
      <View style={styles.detailGrid}>
        <Detail label="Contact" value={item.phone || '—'} />
        <Detail label="Shift" value={item.shift || '—'} />
        <Detail label="Status" value={item.display_status} />
      </View>

      <View style={styles.quickBox}>
        <Text style={styles.sectionTitle}>Quick changes</Text>
        <Text style={styles.meta}>Choose a status or default shift, then tap Save.</Text>
        <Text style={styles.detailLabel}>Status</Text>
        <View style={styles.tools}>
          {bulkStatuses.map(([status, label]) => {
            const selected = currentStatus === status;
            return (
              <Pressable
                key={status}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: quickSaving || !canEditStatus }}
                disabled={quickSaving || !canEditStatus}
                onPress={() => onQuickStatus(status)}
                style={indicated([buttonStyles.soft, selected && buttonStyles.selected, (quickSaving || !canEditStatus) && buttonStyles.disabled])}>
                <Text style={[buttonStyles.softText, selected && buttonStyles.selectedText, (quickSaving || !canEditStatus) && buttonStyles.disabledText]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        {!canEditStatus ? <Text style={styles.meta}>Status changes are limited to managers.</Text> : null}
        <Text style={styles.detailLabel}>Default shift</Text>
        <View style={styles.tools}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: currentShiftId === 0, disabled: quickSaving }}
            disabled={quickSaving}
            onPress={() => onQuickShift(0)}
            style={indicated([buttonStyles.soft, currentShiftId === 0 && buttonStyles.selected, quickSaving && buttonStyles.disabled])}>
            <Text style={[buttonStyles.softText, currentShiftId === 0 && buttonStyles.selectedText, quickSaving && buttonStyles.disabledText]}>Not set</Text>
          </Pressable>
          {shifts.map(shift => {
            const selected = currentShiftId === shift.id;
            const label = shift.start_time ? `${shift.name} (${shift.start_time} – ${shift.end_time})` : shift.name;
            return (
              <Pressable
                key={shift.id}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: quickSaving }}
                disabled={quickSaving}
                onPress={() => onQuickShift(shift.id)}
                style={indicated([buttonStyles.soft, selected && buttonStyles.selected, quickSaving && buttonStyles.disabled])}>
                <Text style={[buttonStyles.softText, selected && buttonStyles.selectedText, quickSaving && buttonStyles.disabledText]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        {shifts.length === 0 ? <Text style={styles.meta}>No active shifts are available yet.</Text> : null}
        {quickMessage ? (
          <Text style={quickMessage.toLowerCase().includes('could not') || quickMessage.toLowerCase().includes('only a manager') ? styles.error : styles.meta}>
            {quickMessage}
          </Text>
        ) : null}
      </View>

      <MenuItem label="Edit details" detail="Update this employee’s information" onPress={() => onOpen('edit')} />
      <MenuItem label="Login access" detail={hasLogin ? (loginOn ? 'POS login is on' : 'POS login is revoked') : 'No POS login yet'} onPress={onAccess} />
      <MenuItem label="View profile" detail="See complete employee details" onPress={() => onOpen('view')} />
      <MenuItem label="Manage shift" detail="Open the full shift form and weekly off settings." onPress={onManageShift} />
      <MenuItem label="Attendance history" detail="View attendance records" onPress={() => onOpen('attendance')} />
      <MenuItem label="Salary details" detail="View salary information" onPress={() => onOpen('salary')} />
      <MenuItem label="Deactivate employee" detail="Stops future scheduling and POS access. Attendance and payroll stay." tone="danger" onPress={onDeactivate} />
      {accessOpen ? (
        <View style={styles.access}>
          <Text style={styles.sectionTitle}>POS login</Text>
          {!accessProfile ? <Text style={styles.meta}>Loading login…</Text> : null}
          {accessProfile && !hasLogin ? (
            <View style={styles.accessFields}>
              <Text style={styles.meta}>This employee cannot sign in yet. Create a login.</Text>
              <TextInput accessibilityLabel="Login email" value={accessEmail} placeholder="Login email" placeholderTextColor="#737373" onChangeText={onAccessEmail} style={styles.search} />
              <TextInput accessibilityLabel="Login password" value={accessPassword} placeholder="Password" placeholderTextColor="#737373" secureTextEntry onChangeText={onAccessPassword} style={styles.search} />
              <View style={styles.tools}>
                {['Cashier', 'Manager', 'Staff'].map(choice => (
                  <Pressable key={choice} accessibilityRole="button" accessibilityState={{ selected: accessRole === choice }} onPress={() => onAccessRole(choice)} style={indicated([buttonStyles.soft, accessRole === choice && buttonStyles.selected])}>
                    <Text style={[buttonStyles.softText, accessRole === choice && buttonStyles.selectedText]}>{choice}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable accessibilityRole="button" disabled={accessSaving} onPress={() => onSaveAccess('create')} style={indicated(buttonStyles.primary)}>
                <Text style={buttonStyles.primaryText}>{accessSaving ? 'Saving…' : 'Create login'}</Text>
              </Pressable>
            </View>
          ) : null}
          {accessProfile && hasLogin ? (
            <View style={styles.accessFields}>
              <Text style={styles.meta}>{accessProfile.login_email || 'No email'} · {accessProfile.login_role || 'Staff'} · {loginOn ? 'Access on' : 'Access revoked'}</Text>
              {loginOn ? (
                <Pressable accessibilityRole="button" disabled={accessSaving} onPress={() => onSaveAccess('revoke')} style={indicated(buttonStyles.danger)}>
                  <Text style={buttonStyles.dangerText}>{accessSaving ? 'Saving…' : 'Revoke access'}</Text>
                </Pressable>
              ) : (
                <Pressable accessibilityRole="button" disabled={accessSaving} onPress={() => onSaveAccess('grant')} style={indicated(buttonStyles.primary)}>
                  <Text style={buttonStyles.primaryText}>{accessSaving ? 'Saving…' : 'Grant access'}</Text>
                </Pressable>
              )}
            </View>
          ) : null}
          {accessMessage ? <Text style={accessMessage.endsWith('.') && !accessMessage.startsWith('Could') && !accessMessage.startsWith('This') && !accessMessage.startsWith('Enter') ? styles.meta : styles.error}>{accessMessage}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

function monthKey(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(value: Date, delta: number) {
  return new Date(value.getFullYear(), value.getMonth() + delta, 1);
}

function attendanceTone(kind: string) {
  switch (kind) {
    case 'present':
      return { cell: styles.calPresent, text: styles.calPresentText, mark: 'Present' };
    case 'late':
      return { cell: styles.calLate, text: styles.calLateText, mark: 'Late' };
    case 'absent':
      return { cell: styles.calAbsent, text: styles.calAbsentText, mark: 'Absent' };
    case 'incomplete':
    case 'on_break':
      return { cell: styles.calOther, text: styles.calOtherText, mark: kind === 'on_break' ? 'Break' : 'Incomplete' };
    case 'leave':
      return { cell: styles.calLeave, text: styles.calLeaveText, mark: 'Leave' };
    case 'holiday':
      return { cell: styles.calHoliday, text: styles.calHolidayText, mark: 'Holiday' };
    case 'day_off':
      return { cell: styles.calOff, text: styles.calOffText, mark: 'Day off' };
    case 'upcoming':
      return { cell: styles.calUpcoming, text: styles.calUpcomingText, mark: 'Planned' };
    case 'no_mark':
      return { cell: styles.calNoMark, text: styles.calNoMarkText, mark: 'No mark' };
    case 'before_join':
      return { cell: styles.calBeforeJoin, text: styles.calBeforeJoinText, mark: 'Not joined' };
    case 'outside':
      return { cell: styles.calOutside, text: styles.calOutsideText, mark: '' };
    default:
      return { cell: styles.calEmpty, text: styles.calEmptyText, mark: '' };
  }
}

type CalendarCell = {
  key: string;
  inMonth: boolean;
  item: AttendanceCalendarDay;
};

function buildMonthGrid(cursor: Date, dayMap: Map<string, AttendanceCalendarDay>): CalendarCell[][] {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const weeks: CalendarCell[][] = [];
  const cursorDay = new Date(start);
  for (let week = 0; week < 6; week += 1) {
    const row: CalendarCell[] = [];
    for (let dow = 0; dow < 7; dow += 1) {
      const iso = isoDate(cursorDay);
      const inMonth = cursorDay.getMonth() === month;
      const fallback: AttendanceCalendarDay = {
        work_date: iso,
        day: cursorDay.getDate(),
        kind: inMonth ? 'empty' : 'outside',
        label: '—',
        shift: '',
        status: '',
        check_in: '',
        check_out: '',
        holiday: '',
        on_leave: false,
        day_off: false,
      };
      const item = inMonth ? (dayMap.get(iso) || fallback) : { ...fallback, kind: 'outside' };
      row.push({ key: iso, inMonth, item });
      cursorDay.setDate(cursorDay.getDate() + 1);
    }
    weeks.push(row);
    if (cursorDay.getMonth() !== month && week >= 3) break;
  }
  return weeks;
}

function moneyLabel(value: number) {
  return Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function EmployeeProfileCard({
  schemaName,
  storeId,
  role,
  profile,
  onBack,
  onAttendance,
  onSalary,
  onEdit,
}: {
  schemaName: string;
  storeId: number;
  role: string;
  profile: EmployeeProfile;
  onBack: () => void;
  onAttendance: () => void;
  onSalary: () => void;
  onEdit: () => void;
}) {
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const month = monthKey(cursor);
  const monthQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'directory', profile.id, 'profile-month', month, role),
    queryFn: () => loadAttendanceCalendar(schemaName, storeId, profile.id, month, role),
    enabled: storeId > 0 && profile.id > 0,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const data = monthQuery.data ?? null;
  const counts = data?.counts || {};
  const income = data?.income;
  const presents = Number(counts.present || 0) + Number(counts.late || 0);
  const absents = Number(counts.absent || 0);
  const late = Number(counts.late || 0);
  const leave = Number(counts.leave || 0);
  const dayOff = Number(counts.day_off || 0);
  const loadError = monthQuery.error instanceof Error ? monthQuery.error.message : '';
  const statusLabel = (profile.status || 'active').replace(/_/g, ' ');

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.profileHero}>
        {profile.photo_path ? (
          <Image source={{ uri: photoUri(profile.photo_path) }} style={styles.profilePhoto} />
        ) : (
          <View style={styles.profilePhotoFallback}>
            <Text style={styles.profileInitials}>{initials(profile.name)}</Text>
          </View>
        )}
        <View style={styles.profileHeroText}>
          <Text style={styles.title}>{profile.name}</Text>
          <Text style={styles.meta}>{profile.staff_code || 'No ID'} · {profile.designation || 'No designation'}</Text>
          <View style={[styles.statusChip, styles.statusActive, { alignSelf: 'flex-start', marginTop: 8 }]}>
            <Text style={styles.statusText}>{statusLabel}</Text>
          </View>
          <Text style={styles.meta}>Phone {profile.phone || '—'} · Joined {prettyDate(profile.joining_date)}</Text>
          <Text style={styles.meta}>
            Default shift: {profile.shift_name || profile.shift_preference || 'Not set'}
            {profile.weekly_off ? ` · Weekly off ${profile.weekly_off}` : ''}
          </Text>
          {profile.exit_date ? <Text style={styles.meta}>Exit date {prettyDate(profile.exit_date)}</Text> : null}
        </View>
      </View>

      <View style={styles.tools}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setCursor(current => shiftMonth(current, -1))} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Previous</Text>
        </Pressable>
        <Text style={styles.sectionTitle}>{data?.month_label || `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setCursor(current => shiftMonth(current, 1))} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Next</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="This month"
          onPress={() => setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}
          style={indicated(buttonStyles.soft)}
        >
          <Text style={buttonStyles.softText}>This month</Text>
        </Pressable>
      </View>

      {loadError ? <Text style={styles.error}>{loadError}</Text> : null}
      {monthQuery.isPending ? <Text style={styles.meta}>Loading month summary…</Text> : null}

      <View style={styles.summary}>
        <View style={[styles.count, { backgroundColor: '#e5f6ec' }]}>
          <Text style={styles.countValue}>{presents}</Text>
          <Text style={styles.countLabel}>Presents</Text>
          <Text style={styles.meta}>{late ? `${late} late included` : 'Present or late days'}</Text>
        </View>
        <View style={[styles.count, { backgroundColor: '#fee2e2' }]}>
          <Text style={styles.countValue}>{absents}</Text>
          <Text style={styles.countLabel}>Absents</Text>
          <Text style={styles.meta}>Marked absent this month</Text>
        </View>
        <View style={[styles.count, { backgroundColor: '#fff3df' }]}>
          <Text style={styles.countValue}>{leave}</Text>
          <Text style={styles.countLabel}>Leave</Text>
          <Text style={styles.meta}>{dayOff ? `${dayOff} day offs also` : 'Approved leave days'}</Text>
        </View>
      </View>

      <View style={styles.incomeCard}>
        <Text style={styles.sectionTitle}>Month income</Text>
        {income?.salary_hidden || profile.salary_hidden ? (
          <Text style={styles.meta}>Income is visible to managers only.</Text>
        ) : !income?.has_structure && income ? (
          <Text style={styles.meta}>No active salary structure yet. Add pay details to see income.</Text>
        ) : (
          <>
            <View style={styles.incomeRow}>
              <Text style={styles.meta}>Salary</Text>
              <Text style={styles.incomeValue}>{moneyLabel(income?.salary || 0)}</Text>
            </View>
            <View style={styles.incomeRow}>
              <Text style={styles.meta}>OT</Text>
              <Text style={styles.incomeValue}>{moneyLabel(income?.ot_pay || 0)}</Text>
            </View>
            <View style={[styles.incomeRow, styles.incomeTotalRow]}>
              <Text style={styles.sectionTitle}>Total income</Text>
              <Text style={styles.incomeTotal}>{moneyLabel(income?.total_income || 0)}</Text>
            </View>
            {Number(income?.deductions || 0) > 0 ? (
              <Text style={styles.meta}>
                Deductions {moneyLabel(income?.deductions || 0)} · Net {moneyLabel(income?.net || 0)}
              </Text>
            ) : null}
          </>
        )}
      </View>

      <View style={styles.detailGrid}>
        <Detail label="Email" value={profile.email || '—'} />
        <Detail label="Employment" value={(profile.employment_type || '—').replace(/_/g, ' ')} />
        <Detail label="Pay basis" value={profile.salary_hidden ? 'Hidden' : (profile.pay_basis || '—')} />
        <Detail label="Emergency" value={profile.emergency_phone ? `${profile.emergency_name || 'Contact'} · ${profile.emergency_phone}` : '—'} />
      </View>

      <View style={styles.tools}>
        <Pressable accessibilityRole="button" onPress={onAttendance} style={indicated(buttonStyles.primary)}>
          <Text style={buttonStyles.primaryText}>Attendance calendar</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onSalary} style={indicated(buttonStyles.soft)}>
          <Text style={buttonStyles.softText}>Salary details</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onEdit} style={indicated(buttonStyles.soft)}>
          <Text style={buttonStyles.softText}>Edit details</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionTitle}>Status history</Text>
      {profile.status_history.length === 0 ? <Text style={styles.meta}>No status changes yet.</Text> : null}
      {profile.status_history.slice(0, 5).map(item => (
        <Text key={item.changed_at} style={styles.meta}>
          {(item.changed_at || '').slice(0, 10)} · {item.status}{item.note ? ` · ${item.note}` : ''}
        </Text>
      ))}

      <Pressable accessibilityRole="button" onPress={onBack} style={indicated(buttonStyles.secondary)}>
        <Text style={buttonStyles.secondaryText}>Back to directory</Text>
      </Pressable>
    </ScrollView>
  );
}

function AttendanceHistoryCalendar({
  schemaName,
  storeId,
  profile,
  onBack,
}: {
  schemaName: string;
  storeId: number;
  profile: EmployeeProfile;
  onBack: () => void;
}) {
  const todayIso = isoDate(new Date());
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState<AttendanceCalendarDay | null>(null);
  const [nowLabel, setNowLabel] = useState(() => new Date().toLocaleString());
  const month = monthKey(cursor);
  const calendarQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'directory', profile.id, 'attendance-calendar', month),
    queryFn: () => loadAttendanceCalendar(schemaName, storeId, profile.id, month, ''),
    enabled: storeId > 0 && profile.id > 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: 30_000,
  });
  const data = calendarQuery.data ?? null;
  const days = data?.days || [];
  const dayMap = useMemo(() => new Map(days.map(item => [item.work_date, item])), [days]);
  const weeks = useMemo(() => buildMonthGrid(cursor, dayMap), [cursor, dayMap]);
  const counts = data?.counts || {};
  const loadError = calendarQuery.error instanceof Error ? calendarQuery.error.message : '';

  useEffect(() => {
    const timer = setInterval(() => setNowLabel(new Date().toLocaleString()), 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>Attendance history</Text>
      <Text style={styles.meta}>{profile.name}</Text>
      <Text style={styles.meta}>
        Joined {prettyDate(data?.joining_date || profile.joining_date)} · Live calendar · {nowLabel}
      </Text>
      <View style={styles.tools}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => { setSelected(null); setCursor(current => shiftMonth(current, -1)); }} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Previous</Text>
        </Pressable>
        <Text style={styles.sectionTitle}>{data?.month_label || `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => { setSelected(null); setCursor(current => shiftMonth(current, 1)); }} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Next</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Jump to today" onPress={() => { setSelected(null); setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); void calendarQuery.refetch(); }} style={indicated(buttonStyles.soft)}>
          <Text style={buttonStyles.softText}>Today</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh calendar" onPress={() => { void calendarQuery.refetch(); setNowLabel(new Date().toLocaleString()); }} style={indicated(buttonStyles.soft)}>
          <Text style={buttonStyles.softText}>{calendarQuery.isFetching ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
      </View>
      <View style={styles.calLegend}>
        <LegendSwatch style={styles.calPresent} label={`Present ${counts.present || 0}`} />
        <LegendSwatch style={styles.calLate} label={`Late ${counts.late || 0}`} />
        <LegendSwatch style={styles.calAbsent} label={`Absent ${counts.absent || 0}`} />
        <LegendSwatch style={styles.calLeave} label={`Leave ${counts.leave || 0}`} />
        <LegendSwatch style={styles.calHoliday} label={`Holiday ${counts.holiday || 0}`} />
        <LegendSwatch style={styles.calOff} label={`Day off ${counts.day_off || 0}`} />
      </View>
      {loadError ? <Text style={styles.error}>{loadError}</Text> : null}
      {calendarQuery.isPending ? <Text style={styles.meta}>Loading calendar…</Text> : null}
      <View style={styles.calBoard}>
        <View style={styles.calWeekRow}>
          {WEEKDAYS.map(label => (
            <View key={label} style={styles.calWeekHead}>
              <Text style={[styles.calWeekLabel, label === 'Sun' && styles.calSundayLabel]}>{label}</Text>
            </View>
          ))}
        </View>
        {weeks.map((row, weekIndex) => (
          <View key={`week-${weekIndex}`} style={styles.calWeekRow}>
            {row.map((cell, dow) => {
              const tone = attendanceTone(cell.inMonth ? cell.item.kind : 'outside');
              const chosen = selected?.work_date === cell.item.work_date;
              const isToday = cell.item.work_date === todayIso;
              const isSunday = dow === 0;
              return (
                <Pressable
                  key={cell.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${prettyDate(cell.item.work_date)}. ${tone.mark || cell.item.label}. ${cell.item.shift || 'No shift'}`}
                  accessibilityState={{ selected: chosen }}
                  disabled={!cell.inMonth}
                  onPress={() => cell.inMonth && setSelected(cell.item)}
                  style={indicated([
                    styles.calCell,
                    cell.inMonth ? tone.cell : styles.calOutside,
                    isSunday && cell.inMonth && styles.calSunday,
                    isToday && styles.calToday,
                    chosen && styles.calSelected,
                  ])}
                >
                  <Text style={[styles.calDayNum, cell.inMonth ? tone.text : styles.calOutsideText, isToday && styles.calTodayText]}>
                    {cell.item.day}
                  </Text>
                  {cell.inMonth ? (
                    <>
                      <Text style={[styles.calMark, tone.text]} numberOfLines={1}>{tone.mark || '—'}</Text>
                      <Text style={[styles.calShift, tone.text]} numberOfLines={1}>
                        {cell.item.shift || (cell.item.kind === 'day_off' ? 'Off' : ' ')}
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.calOutsideText}> </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {selected ? (
        <View style={styles.calDetail}>
          <Text style={styles.sectionTitle}>{prettyDate(selected.work_date)}</Text>
          <Text style={styles.meta}>Status: {selected.label}</Text>
          <Text style={styles.meta}>Shift: {selected.shift || '—'}</Text>
          <Text style={styles.meta}>Check-in: {selected.check_in || '—'} · Check-out: {selected.check_out || '—'}</Text>
          {selected.holiday ? <Text style={styles.meta}>Holiday: {selected.holiday}</Text> : null}
          {selected.on_leave ? <Text style={styles.meta}>Approved leave on this day.</Text> : null}
          {selected.day_off ? <Text style={styles.meta}>Weekly day off.</Text> : null}
        </View>
      ) : (
        <Text style={styles.meta}>Tap a day to see shift and punch times. Sundays are in the first column.</Text>
      )}
      <Pressable accessibilityRole="button" onPress={onBack} style={indicated(buttonStyles.secondary)}>
        <Text style={buttonStyles.secondaryText}>Back to directory</Text>
      </Pressable>
    </ScrollView>
  );
}

function LegendSwatch({ style, label }: { style: object; label: string }) {
  return (
    <View style={styles.calLegendItem}>
      <View style={[styles.calLegendDot, style]} />
      <Text style={styles.meta}>{label}</Text>
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailItem}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.name} numberOfLines={2}>{value}</Text>
    </View>
  );
}

function MenuItem({ label, detail, onPress, tone = 'soft' }: { label: string; detail: string; onPress: () => void; tone?: 'soft' | 'danger' }) {
  const danger = tone === 'danger';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}. ${detail}`} onPress={onPress} style={indicated(danger ? buttonStyles.danger : buttonStyles.soft)}>
      <Text style={danger ? buttonStyles.dangerText : buttonStyles.softText}>{label}</Text>
      <Text style={styles.meta}>{detail}</Text>
    </Pressable>
  );
}
