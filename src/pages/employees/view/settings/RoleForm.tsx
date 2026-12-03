import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { RoleAccess, RolePolicy } from '../../model/OperationsModel';
import { PickerScope, SegmentField } from '../shared/pickers';
import { WorkButton, WorkField, WorkTitle, indicated, workStyles } from '../shared/workUi';
import { roleFormStyles as styles } from '../../employeesstyles';

const STEPS = [
  { id: 'basic', label: '01 Basic Details' },
  { id: 'salary', label: '02 Salary & OT' },
  { id: 'attendance', label: '03 Attendance' },
  { id: 'leave', label: '04 Leave' },
  { id: 'access', label: '05 Permissions' },
] as const;

export const ROLE_TEMPLATES = [
  { name: 'Store Manager', description: 'Full branch operations and staff oversight.' },
  { name: 'Assistant Manager', description: 'Supports the store manager with floor and staff control.' },
  { name: 'Cashier', description: 'POS billing and cash handling.' },
  { name: 'Chef', description: 'Responsible for kitchen operations.' },
  { name: 'Kitchen Assistant', description: 'Assists the chef with food preparation.' },
  { name: 'Waiter', description: 'Tables, orders, and guest service.' },
  { name: 'Delivery Staff', description: 'Order delivery and customer handoff.' },
  { name: 'Cleaning Staff', description: 'Hygiene and premises upkeep.' },
] as const;

const ACCESS_LABELS: { key: keyof RoleAccess; label: string; detail: string }[] = [
  { key: 'view_employees', label: 'View employees', detail: 'Open employee directory and profiles' },
  { key: 'view_salary', label: 'View salary', detail: 'See salary and payslip amounts' },
  { key: 'edit_salary', label: 'Edit salary', detail: 'Change salary structures' },
  { key: 'approve_attendance', label: 'Approve attendance', detail: 'Correct punches and lock days' },
  { key: 'approve_overtime', label: 'Approve overtime', detail: 'Approve OT windows and pay' },
  { key: 'approve_leave', label: 'Approve leave', detail: 'Decide leave requests' },
  { key: 'generate_payroll', label: 'Generate payroll', detail: 'Create payroll drafts' },
  { key: 'mark_salary_paid', label: 'Mark salary paid', detail: 'Close payslips as paid' },
];

export type RoleDraft = {
  id: number;
  name: string;
  description: string;
  pay_basis: string;
  basic_salary: string;
  ot_min_minutes: string;
  ot_hourly_rate: string;
  ot_multiplier: string;
  ot_approval_required: boolean;
  ot_max_hours_month: string;
  late_grace_minutes: string;
  late_mark_minutes: string;
  late_review_minutes: string;
  permission_hours_month: string;
  permission_paid: boolean;
  paid_leaves_year: string;
  casual_leaves_year: string;
  sick_leaves_year: string;
  is_default: boolean;
  access: RoleAccess;
};

export function emptyRoleDraft(): RoleDraft {
  return {
    id: 0,
    name: '',
    description: '',
    pay_basis: 'monthly',
    basic_salary: '',
    ot_min_minutes: '60',
    ot_hourly_rate: '',
    ot_multiplier: '1',
    ot_approval_required: true,
    ot_max_hours_month: '',
    late_grace_minutes: '10',
    late_mark_minutes: '30',
    late_review_minutes: '30',
    permission_hours_month: '2',
    permission_paid: false,
    paid_leaves_year: '12',
    casual_leaves_year: '6',
    sick_leaves_year: '6',
    is_default: true,
    access: {
      view_salary: false,
      edit_salary: false,
      approve_attendance: false,
      approve_overtime: false,
      approve_leave: false,
      generate_payroll: false,
      mark_salary_paid: false,
      view_employees: true,
    },
  };
}

export function draftFromRole(role: RolePolicy): RoleDraft {
  return {
    id: role.id,
    name: role.name,
    description: role.description,
    pay_basis: role.pay_basis || 'monthly',
    basic_salary: role.basic_salary ? String(role.basic_salary) : '',
    ot_min_minutes: String(role.ot_min_minutes ?? 60),
    ot_hourly_rate: role.ot_hourly_rate ? String(role.ot_hourly_rate) : '',
    ot_multiplier: String(role.ot_multiplier ?? 1),
    ot_approval_required: role.ot_approval_required,
    ot_max_hours_month: role.ot_max_hours_month ? String(role.ot_max_hours_month) : '',
    late_grace_minutes: String(role.late_grace_minutes ?? 10),
    late_mark_minutes: String(role.late_mark_minutes ?? 30),
    late_review_minutes: String(role.late_review_minutes ?? 30),
    permission_hours_month: String(role.permission_hours_month ?? 2),
    permission_paid: role.permission_paid,
    paid_leaves_year: String(role.paid_leaves_year ?? 12),
    casual_leaves_year: String(role.casual_leaves_year ?? 6),
    sick_leaves_year: String(role.sick_leaves_year ?? 6),
    is_default: role.is_default,
    access: { ...emptyRoleDraft().access, ...(role.access || {}) },
  };
}

type RoleFormProps = {
  initial?: RoleDraft;
  saving: boolean;
  message: string;
  onCancel: () => void;
  onSave: (draft: RoleDraft) => void;
};

export function RoleForm({ initial, saving, message, onCancel, onSave }: RoleFormProps) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<RoleDraft>(initial || emptyRoleDraft());
  const editing = draft.id > 0;
  const stepId = STEPS[step]?.id || 'basic';

  const summary = useMemo(() => {
    const parts = [draft.pay_basis || 'monthly'];
    if (draft.basic_salary) parts.push(`basic ${draft.basic_salary}`);
    if (draft.ot_hourly_rate) parts.push(`OT ${draft.ot_hourly_rate}/hr`);
    return parts.join(' · ');
  }, [draft.basic_salary, draft.ot_hourly_rate, draft.pay_basis]);

  function set<K extends keyof RoleDraft>(key: K, value: RoleDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
  }

  function applyTemplate(name: string, description: string) {
    const manager = /manager|admin/i.test(name);
    setDraft(current => ({
      ...current,
      name,
      description,
      access: {
        ...current.access,
        view_salary: manager,
        edit_salary: manager,
        approve_attendance: manager,
        approve_overtime: manager,
        approve_leave: manager,
        generate_payroll: manager,
        mark_salary_paid: manager,
        view_employees: true,
      },
    }));
  }

  function validateStep() {
    if (stepId === 'basic' && !draft.name.trim()) {
      return 'Enter a role name.';
    }
    return '';
  }

  function goNext() {
    const error = validateStep();
    if (error) {
      return error;
    }
    setStep(current => Math.min(current + 1, STEPS.length - 1));
    return '';
  }

  const [localError, setLocalError] = useState('');

  return (
    <PickerScope>
      <ScrollView contentContainerStyle={workStyles.content}>
        <WorkTitle
          title={editing ? 'Edit role' : 'Create new role'}
          subtitle="Job role policies for salary, attendance, leave, and app access. Separate from POS login roles."
        />
        <View style={styles.stepRow}>
          {STEPS.map((item, index) => {
            const selected = index === step;
            const done = index < step;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => setStep(index)}
                style={indicated([styles.stepChip, selected && styles.stepOn, done && styles.stepDone])}
              >
                <Text style={[styles.stepText, selected && styles.stepTextOn]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {stepId === 'basic' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Basic information</Text>
            {!editing ? (
              <>
                <Text style={workStyles.meta}>Suggested restaurant roles. Tap one to prefill.</Text>
                <View style={workStyles.row}>
                  {ROLE_TEMPLATES.map(item => (
                    <Pressable key={item.name} accessibilityRole="button" onPress={() => applyTemplate(item.name, item.description)} style={indicated(styles.template)}>
                      <Text style={styles.templateText}>{item.name}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}
            <WorkField label="Role name" value={draft.name} placeholder="Chef" onChangeText={value => set('name', value)} />
            <WorkField label="Description" value={draft.description} placeholder="Responsible for kitchen operations" onChangeText={value => set('description', value)} />
            <SegmentField
              label="Default role policy"
              value={draft.is_default ? 'yes' : 'no'}
              options={[
                { value: 'yes', label: 'Enabled' },
                { value: 'no', label: 'Off' },
              ]}
              onChange={value => set('is_default', value === 'yes')}
            />
            <Text style={workStyles.meta}>New employees assigned this role inherit its default salary and attendance settings.</Text>
          </View>
        ) : null}

        {stepId === 'salary' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Salary & overtime</Text>
            <SegmentField
              label="Salary type"
              value={draft.pay_basis}
              options={[
                { value: 'monthly', label: 'Monthly' },
                { value: 'daily', label: 'Daily' },
                { value: 'hourly', label: 'Hourly' },
              ]}
              onChange={value => set('pay_basis', value)}
            />
            <WorkField label="Basic salary" value={draft.basic_salary} placeholder="18000" onChangeText={value => set('basic_salary', value)} />
            <WorkField label="Minimum OT duration (minutes)" value={draft.ot_min_minutes} placeholder="60" onChangeText={value => set('ot_min_minutes', value)} />
            <WorkField label="OT rate / hour" value={draft.ot_hourly_rate} placeholder="100" onChangeText={value => set('ot_hourly_rate', value)} />
            <WorkField label="OT multiplier" value={draft.ot_multiplier} placeholder="1 or 2" onChangeText={value => set('ot_multiplier', value)} />
            <WorkField label="OT maximum hours / month" value={draft.ot_max_hours_month} placeholder="Optional cap" onChangeText={value => set('ot_max_hours_month', value)} />
            <SegmentField
              label="OT approval required"
              value={draft.ot_approval_required ? 'yes' : 'no'}
              options={[
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
              ]}
              onChange={value => set('ot_approval_required', value === 'yes')}
            />
            <Text style={workStyles.meta}>OT should come from approved extra time. Keep rates configurable and legally compliant.</Text>
          </View>
        ) : null}

        {stepId === 'attendance' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Attendance & permission</Text>
            <WorkField label="Late grace period (minutes)" value={draft.late_grace_minutes} placeholder="10" onChangeText={value => set('late_grace_minutes', value)} />
            <WorkField label="Late mark threshold (minutes)" value={draft.late_mark_minutes} placeholder="30" onChangeText={value => set('late_mark_minutes', value)} />
            <WorkField label="Manager review after (minutes)" value={draft.late_review_minutes} placeholder="30" onChangeText={value => set('late_review_minutes', value)} />
            <WorkField label="Permission allowance (hours / month)" value={draft.permission_hours_month} placeholder="2" onChangeText={value => set('permission_hours_month', value)} />
            <SegmentField
              label="Permission type"
              value={draft.permission_paid ? 'paid' : 'unpaid'}
              options={[
                { value: 'paid', label: 'Paid' },
                { value: 'unpaid', label: 'Unpaid' },
              ]}
              onChange={value => set('permission_paid', value === 'paid')}
            />
            <Text style={workStyles.meta}>
              Suggested flow: within grace = no penalty · after grace = record late · above review threshold = manager review · approved permission is not unauthorized late.
            </Text>
            <Text style={workStyles.meta}>Do not assume fixed wage deductions. Keep penalties authorized and compliant.</Text>
          </View>
        ) : null}

        {stepId === 'leave' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Leave configuration</Text>
            <WorkField label="Paid leaves / year" value={draft.paid_leaves_year} placeholder="12" onChangeText={value => set('paid_leaves_year', value)} />
            <WorkField label="Casual leaves / year" value={draft.casual_leaves_year} placeholder="6" onChangeText={value => set('casual_leaves_year', value)} />
            <WorkField label="Sick leaves / year" value={draft.sick_leaves_year} placeholder="6" onChangeText={value => set('sick_leaves_year', value)} />
            <Text style={workStyles.meta}>Illustrative defaults only. Actual leave depends on law and establishment type. Weekly offs stay on the roster; public holidays stay on the branch calendar.</Text>
          </View>
        ) : null}

        {stepId === 'access' ? (
          <View style={workStyles.card}>
            <Text style={workStyles.section}>Access permissions</Text>
            <Text style={workStyles.meta}>Job role is not the same as POS login. These flags control employee-management actions.</Text>
            {ACCESS_LABELS.map(item => {
              const on = Boolean(draft.access[item.key]);
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => set('access', { ...draft.access, [item.key]: !on })}
                  style={indicated([styles.accessRow, on && styles.accessOn])}
                >
                  <View style={styles.grow}>
                    <Text style={workStyles.cell}>{item.label}</Text>
                    <Text style={workStyles.meta}>{item.detail}</Text>
                  </View>
                  <Text style={styles.accessFlag}>{on ? 'On' : 'Off'}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {draft.name ? <Text style={workStyles.meta}>{draft.name} · {summary}</Text> : null}
        {localError || message ? <Text style={workStyles.error}>{localError || message}</Text> : null}

        <View style={workStyles.row}>
          <WorkButton label="Cancel" onPress={onCancel} />
          {step > 0 ? (
            <WorkButton
              label="Back"
              onPress={() => {
                setLocalError('');
                setStep(current => Math.max(current - 1, 0));
              }}
            />
          ) : null}
          {step < STEPS.length - 1 ? (
            <WorkButton
              label="Continue"
              primary
              onPress={() => {
                const error = goNext();
                setLocalError(error);
              }}
            />
          ) : (
            <WorkButton
              label={saving ? 'Saving…' : editing ? 'Save role' : 'Save role'}
              primary
              onPress={() => {
                const error = validateStep();
                if (error) {
                  setLocalError(error);
                  return;
                }
                setLocalError('');
                onSave(draft);
              }}
            />
          )}
        </View>
      </ScrollView>
    </PickerScope>
  );
}
