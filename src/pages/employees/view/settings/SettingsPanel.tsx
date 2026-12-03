import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { employeeKey, refreshEmployees } from '../../../../data/net/queryClient';
import { employeeApi, type RolePolicy, type SettingsPayload } from '../../model/OperationsModel';
import { OptionField, PickerScope, TIMEZONES, hourOptions } from '../shared/pickers';
import { WorkButton, WorkField, WorkTitle, indicated, workStyles } from '../shared/workUi';
import { RoleForm, draftFromRole, emptyRoleDraft, type RoleDraft } from './RoleForm';
import { settingsStyles as styles } from '../../employeesstyles';

type SectionId = 'roles' | 'work' | 'leave' | 'payroll' | 'attendance' | 'permissions';

const SECTIONS: { id: SectionId; label: string; detail: string }[] = [
  // { id: 'roles', label: 'Roles & Policies', detail: 'Create roles and salary rules' },
  // { id: 'work', label: 'Work & Shifts', detail: 'Working hours and shifts' },
  // { id: 'leave', label: 'Leave Policies', detail: 'Paid leaves and holidays' },
  { id: 'payroll', label: 'Payroll Rules', detail: 'Salary and deductions' },
  { id: 'attendance', label: 'Attendance Rules', detail: 'Late arrivals and permissions' },
  { id: 'permissions', label: 'Permissions', detail: 'Manager and staff access' },
];

export function SettingsPanel({ schemaName, storeId, role = 'admin' }: { schemaName: string; storeId: number; role?: string }) {
  const settingsQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'settings', role),
    queryFn: () => employeeApi<SettingsPayload>('GET', '/employees/settings', schemaName, storeId, role),
    enabled: storeId > 0,
  });
  const data = settingsQuery.data ?? null;
  const [section, setSection] = useState<SectionId>('roles');
  const [mode, setMode] = useState<'hub' | 'role-form'>('hub');
  const [editing, setEditing] = useState<RoleDraft | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const loadMessage = settingsQuery.error instanceof Error ? settingsQuery.error.message : '';
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [maxHours, setMaxHours] = useState('');
  const [dayRate, setDayRate] = useState('');
  const [otRate, setOtRate] = useState('');
  const [lateGrace, setLateGrace] = useState('10');
  const [lateMark, setLateMark] = useState('30');
  const [lateReview, setLateReview] = useState('30');
  const [permissionHours, setPermissionHours] = useState('2');
  const [leaveRoleId, setLeaveRoleId] = useState(0);
  const [paidLeaves, setPaidLeaves] = useState('12');
  const [casualLeaves, setCasualLeaves] = useState('6');
  const [sickLeaves, setSickLeaves] = useState('6');
  const [leaveSaving, setLeaveSaving] = useState(false);

  useEffect(() => {
    if (!data?.settings) return;
    if (data.settings.timezone) setTimezone(data.settings.timezone);
    setMaxHours(data.settings.max_week_hours || '');
    setDayRate(data.settings.unpaid_leave_day_rate || '');
    setOtRate(data.settings.overtime_hourly_rate || '');
    setLateGrace(data.settings.late_grace_minutes || '10');
    setLateMark(data.settings.late_mark_minutes || '30');
    setLateReview(data.settings.late_review_minutes || '30');
    setPermissionHours(data.settings.permission_hours_month || '2');
  }, [data]);

  useEffect(() => {
    const rolesList = data?.roles || [];
    if (!rolesList.length) {
      setLeaveRoleId(0);
      return;
    }
    const selected = rolesList.find(item => item.id === leaveRoleId) || rolesList[0];
    if (selected.id !== leaveRoleId) {
      setLeaveRoleId(selected.id);
      setPaidLeaves(String(selected.paid_leaves_year ?? 12));
      setCasualLeaves(String(selected.casual_leaves_year ?? 6));
      setSickLeaves(String(selected.sick_leaves_year ?? 6));
    }
  }, [data?.roles, leaveRoleId]);

  function saveSetting(key: string, value: string, okText: string) {
    void employeeApi('POST', '/employees/settings/values', schemaName, storeId, role, { key, value })
      .then(() => {
        setMessage(okText);
        void refreshEmployees(schemaName, storeId);
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the setting.'));
  }

  async function ensureTables() {
    try {
      await employeeApi('POST', '/employees/ensure-schema', schemaName, storeId, role);
      setMessage('Employee tables are ready.');
      void refreshEmployees(schemaName, storeId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not prepare employee tables.');
    }
  }

  function openCreate() {
    setEditing(emptyRoleDraft());
    setMode('role-form');
    setMessage('');
  }

  function openEdit(item: RolePolicy) {
    setEditing(draftFromRole(item));
    setMode('role-form');
    setMessage('');
  }

  function rolePayload(draft: RoleDraft) {
    return {
      id: draft.id,
      name: draft.name,
      description: draft.description,
      pay_basis: draft.pay_basis,
      basic_salary: draft.basic_salary,
      ot_min_minutes: draft.ot_min_minutes,
      ot_hourly_rate: draft.ot_hourly_rate,
      ot_multiplier: draft.ot_multiplier,
      ot_approval_required: draft.ot_approval_required,
      ot_max_hours_month: draft.ot_max_hours_month,
      late_grace_minutes: draft.late_grace_minutes,
      late_mark_minutes: draft.late_mark_minutes,
      late_review_minutes: draft.late_review_minutes,
      permission_hours_month: draft.permission_hours_month,
      permission_paid: draft.permission_paid,
      paid_leaves_year: draft.paid_leaves_year,
      casual_leaves_year: draft.casual_leaves_year,
      sick_leaves_year: draft.sick_leaves_year,
      is_default: draft.is_default,
      access: draft.access,
    };
  }

  function saveRole(draft: RoleDraft) {
    setSaving(true);
    void employeeApi('POST', '/employees/settings/roles', schemaName, storeId, role, rolePayload(draft))
      .then(() => {
        setMessage(draft.id ? 'Role updated.' : 'Role saved. New employees can inherit these defaults.');
        setMode('hub');
        setSection('roles');
        setEditing(null);
        void refreshEmployees(schemaName, storeId);
      })
      .catch(error => {
        const text = error instanceof Error ? error.message : 'Could not save the role.';
        if (text.toLowerCase().includes('ensure-schema') || text.toLowerCase().includes('tables')) {
          setMessage(`${text} Tap Prepare tables, then save again.`);
        } else {
          setMessage(text);
        }
      })
      .finally(() => setSaving(false));
  }

  function selectLeaveRole(roleId: number) {
    const selected = (data?.roles || []).find(item => item.id === roleId);
    setLeaveRoleId(roleId);
    if (!selected) return;
    setPaidLeaves(String(selected.paid_leaves_year ?? 12));
    setCasualLeaves(String(selected.casual_leaves_year ?? 6));
    setSickLeaves(String(selected.sick_leaves_year ?? 6));
  }

  function saveLeavePolicy() {
    const selected = (data?.roles || []).find(item => item.id === leaveRoleId);
    if (!selected) {
      setMessage('Select a role first. Create roles under Roles & Policies.');
      return;
    }
    const draft = draftFromRole(selected);
    draft.paid_leaves_year = paidLeaves;
    draft.casual_leaves_year = casualLeaves;
    draft.sick_leaves_year = sickLeaves;
    setLeaveSaving(true);
    void employeeApi('POST', '/employees/settings/roles', schemaName, storeId, role, rolePayload(draft))
      .then(() => {
        setMessage(`Leave policy saved for ${selected.name}.`);
        void refreshEmployees(schemaName, storeId);
      })
      .catch(error => setMessage(error instanceof Error ? error.message : 'Could not save the leave policy.'))
      .finally(() => setLeaveSaving(false));
  }

  if (mode === 'role-form' && editing) {
    return (
      <RoleForm
        initial={editing}
        saving={saving}
        message={message}
        onCancel={() => {
          setMode('hub');
          setEditing(null);
          setMessage('');
        }}
        onSave={saveRole}
      />
    );
  }

  const roles = data?.roles || [];

  return (
    <PickerScope>
      <ScrollView contentContainerStyle={workStyles.content}>
        <WorkTitle title="Settings" subtitle="Roles, work rules, leave, payroll, attendance, and access — organized by section." />
        {message || loadMessage ? (
          <Text style={message.toLowerCase().includes('saved') || message.toLowerCase().includes('ready') || message.toLowerCase().includes('updated') ? workStyles.meta : workStyles.error}>
            {message || loadMessage}
          </Text>
        ) : null}
        {data && !data.ready ? (
          <View style={workStyles.card}>
            <Text style={workStyles.meta}>{data.message}</Text>
            <WorkButton label="Prepare tables" primary onPress={() => { void ensureTables(); }} />
          </View>
        ) : null}

        <View style={styles.nav}>
          {SECTIONS.map(item => {
            const selected = section === item.id;
            return (
              <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setSection(item.id)} style={indicated([styles.navCard, selected && styles.navOn])}>
                <Text style={[styles.navLabel, selected && styles.navLabelOn]}>{item.label}</Text>
                <Text style={workStyles.meta}>{item.detail}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* {section === 'roles' ? (
          <View style={workStyles.card}>
            <View style={styles.headRow}>
              <Text style={workStyles.section}>Roles & policies</Text>
              <WorkButton label="Create new role" primary onPress={openCreate} />
            </View>
            <Text style={workStyles.meta}>
              Designations only. Each role carries its own salary, OT, attendance, leave, and access policy. This is separate from POS login roles.
            </Text>
            <WorkButton label="Prepare / refresh tables" onPress={() => { void ensureTables(); }} />
            {roles.length === 0 ? <Text style={workStyles.meta}>No designations yet. Create Store Manager, Cashier, Chef, and the rest for your branch.</Text> : null}
            {roles.map(item => (
              <Pressable key={item.id} accessibilityRole="button" onPress={() => openEdit(item)} style={indicated(styles.roleCard)}>
                <Text style={workStyles.cell}>{item.name}</Text>
                <Text style={workStyles.meta}>{item.description || 'No description'}</Text>
                <Text style={workStyles.meta}>
                  {item.pay_basis} · basic {item.basic_salary} · OT {item.ot_hourly_rate}/hr × {item.ot_multiplier}
                  {item.is_default ? ' · default policy' : ''}
                </Text>
                <Text style={workStyles.link}>Edit role</Text>
              </Pressable>
            ))}
          </View>
        ) : null} */}

        {/* {section === 'work' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Work & shifts</Text>
            <Text style={workStyles.meta}>Shift timings live under Shifts. Here you set branch timezone and weekly hour guidance.</Text>
            <OptionField id="timezone" label="Timezone" value={timezone} options={TIMEZONES} onChange={setTimezone} />
            <WorkButton label="Save timezone" primary onPress={() => saveSetting('timezone', timezone, 'Timezone saved.')} />
            <OptionField id="max-hours" label="Max scheduled hours in a week" value={maxHours} placeholder="No warning" options={hourOptions([36, 40, 42, 44, 48, 54, 60], 'No warning')} onChange={setMaxHours} />
            <WorkButton label="Save hour limit" primary onPress={() => saveSetting('max_week_hours', maxHours, 'Weekly hour limit saved.')} />
          </View>
        ) : null} */}

        {/* {section === 'leave' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Leave policies</Text>
            <Text style={workStyles.meta}>
              Select an existing designation, then set its leave allowances. Create designations under Roles & Policies — not here.
            </Text>
            {roles.length === 0 ? (
              <Text style={workStyles.meta}>No roles yet. Go to Roles & Policies and create a designation first.</Text>
            ) : (
              <>
                <OptionField
                  id="leave-role"
                  label="Role / designation"
                  value={leaveRoleId ? String(leaveRoleId) : ''}
                  placeholder="Select role"
                  options={roles.map(item => ({ value: String(item.id), label: item.name }))}
                  onChange={value => selectLeaveRole(Number(value || 0))}
                />
                <WorkField label="Paid leaves / year" value={paidLeaves} placeholder="12" onChangeText={setPaidLeaves} />
                <WorkField label="Casual leaves / year" value={casualLeaves} placeholder="6" onChangeText={setCasualLeaves} />
                <WorkField label="Sick leaves / year" value={sickLeaves} placeholder="6" onChangeText={setSickLeaves} />
                <Text style={workStyles.meta}>Day-to-day requests stay in Attendance → Leave. Public holidays stay in Attendance → Holidays.</Text>
                <WorkButton label={leaveSaving ? 'Saving…' : 'Save leave policy'} primary onPress={saveLeavePolicy} />
              </>
            )}
          </View>
        ) : null} */}

        {section === 'payroll' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Payroll rules</Text>
            <Text style={workStyles.meta}>Fallback rates used when a role or OT assignment does not set its own values. Prefer role policies and OT Scheduling rates.</Text>
            <WorkField label="Unpaid leave day rate" value={dayRate} placeholder="Blank means do not deduct" onChangeText={setDayRate} />
            <WorkButton label="Save day rate" primary onPress={() => saveSetting('unpaid_leave_day_rate', dayRate, dayRate.trim() ? 'Day rate saved.' : 'Day rate cleared.')} />
            <WorkField label="OT hourly rate" value={otRate} placeholder="Blank means do not price OT" onChangeText={setOtRate} />
            <WorkButton label="Save OT rate" primary onPress={() => saveSetting('overtime_hourly_rate', otRate, otRate.trim() ? 'OT rate saved.' : 'OT rate cleared.')} />
            {/* <Text style={workStyles.meta}>Advances, incentives, salary revision history, and pay cycles can plug into Payroll next.</Text> */}
          </View>
        ) : null}

        {section === 'attendance' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Attendance rules</Text>
            <Text style={workStyles.meta}>Branch defaults. Role policies can override grace and permission hours.</Text>
            <WorkField label="Late grace (minutes)" value={lateGrace} placeholder="10" onChangeText={setLateGrace} />
            <WorkButton label="Save grace" primary onPress={() => saveSetting('late_grace_minutes', lateGrace, 'Grace period saved.')} />
            <WorkField label="Late mark after (minutes)" value={lateMark} placeholder="30" onChangeText={setLateMark} />
            <WorkButton label="Save late mark" primary onPress={() => saveSetting('late_mark_minutes', lateMark, 'Late mark threshold saved.')} />
            <WorkField label="Manager review after (minutes)" value={lateReview} placeholder="30" onChangeText={setLateReview} />
            <WorkButton label="Save review threshold" primary onPress={() => saveSetting('late_review_minutes', lateReview, 'Review threshold saved.')} />
            <WorkField label="Permission hours / month" value={permissionHours} placeholder="2" onChangeText={setPermissionHours} />
            <WorkButton label="Save permission allowance" primary onPress={() => saveSetting('permission_hours_month', permissionHours, 'Permission allowance saved.')} />
            <Text style={workStyles.meta}>Record late minutes first. Avoid automatic fines unless authorized and compliant.</Text>
          </View>
        ) : null}

        {section === 'permissions' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Permissions</Text>
            <Text style={workStyles.meta}>
              Application access is configured on each role: view/edit salary, approve attendance, OT, leave, generate payroll, and mark paid.
            </Text>
            <Text style={workStyles.meta}>POS login roles (Cashier / Manager / Staff) stay on the employee login screen. Do not mix them with these HR permissions.</Text>
            {/* <WorkButton label="Manage role permissions" primary onPress={openCreate} /> */}
            {roles.length ? (
              <View style={{ gap: 8, marginTop: 8 }}>
                {roles.map(item => {
                  const on = Object.entries(item.access || {})
                    .filter(([, value]) => value)
                    .map(([key]) => key.replace(/_/g, ' '));
                  return (
                    <Text key={item.id} style={workStyles.meta}>
                      {item.name}: {on.length ? on.join(', ') : 'no special access'}
                    </Text>
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </PickerScope>
  );
}
