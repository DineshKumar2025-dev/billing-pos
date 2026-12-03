import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { DirectoryOptions, EmployeeProfile } from '../../model/EmployeeDirectoryModel';
import { pickEmployeePhoto } from '../../model/EmployeeDirectoryModel';
import { todayIso } from '../../model/ShiftsModel';
import { DateField, OptionField, PickerScope, type Choice } from '../shared/pickers';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { indicated } from '../shared/workUi';
import { employeeFormStyles as styles } from '../../employeesstyles';

export type EmployeeDraft = {
  name: string;
  phone: string;
  email: string;
  date_of_birth: string;
  gender: string;
  address: string;
  emergency_name: string;
  emergency_phone: string;
  photo_path: string;
  staff_code: string;
  joining_date: string;
  employment_type: string;
  designation: string;
  shift_preference: string;
  default_shift_id: number;
  weekly_off: string;
  status: string;
  pay_basis: string;
  salary_amount: string;
  allowances: string;
  login_email: string;
  login_password: string;
  login_role: string;
  id_proof: string;
  agreement: string;
  certificates: string;
};

export const emptyDraft: EmployeeDraft = {
  name: '',
  phone: '',
  email: '',
  date_of_birth: '',
  gender: '',
  address: '',
  emergency_name: '',
  emergency_phone: '',
  photo_path: '',
  staff_code: '',
  joining_date: '',
  employment_type: 'full_time',
  designation: '',
  shift_preference: 'flexible',
  default_shift_id: 0,
  weekly_off: '',
  status: 'active',
  pay_basis: 'monthly',
  salary_amount: '',
  allowances: '',
  login_email: '',
  login_password: '',
  login_role: 'Staff',
  id_proof: '',
  agreement: '',
  certificates: '',
};

export function draftFromProfile(profile: EmployeeProfile): EmployeeDraft {
  const document = (type: string) => profile.documents.find(item => item.doc_type === type)?.title || '';
  return {
    ...emptyDraft,
    name: profile.name,
    phone: profile.phone,
    email: profile.email,
    date_of_birth: profile.date_of_birth,
    gender: profile.gender,
    address: profile.address,
    emergency_name: profile.emergency_name,
    emergency_phone: profile.emergency_phone,
    photo_path: profile.photo_path,
    staff_code: profile.staff_code,
    joining_date: profile.joining_date,
    employment_type: profile.employment_type || 'full_time',
    designation: profile.designation || '',
    shift_preference: profile.shift_preference || 'flexible',
    default_shift_id: profile.default_shift_id || 0,
    weekly_off: profile.weekly_off,
    status: profile.status === 'deactivated' ? 'inactive' : profile.status || 'active',
    pay_basis: profile.pay_basis || 'monthly',
    salary_amount: profile.salary_amount == null ? '' : String(profile.salary_amount),
    allowances: profile.allowances == null ? '' : String(profile.allowances),
    login_email: profile.login_email,
    login_role: profile.login_role || 'Staff',
    id_proof: document('id_proof'),
    agreement: document('agreement'),
    certificates: document('certificate'),
  };
}

const employment = [
  ['full_time', 'Full-time'],
  ['part_time', 'Part-time'],
  ['contract', 'Contract'],
  ['daily_wage', 'Daily wage'],
] as const;

const preferences = [
  ['fixed', 'Fixed'],
  ['rotational', 'Rotational'],
  ['flexible', 'Flexible'],
] as const;

const statuses = [
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['suspended', 'Suspended'],
  ['resigned', 'Resigned'],
] as const;

const weeklyOffDays = [
  ['Monday', 'Monday'],
  ['Tuesday', 'Tuesday'],
  ['Wednesday', 'Wednesday'],
  ['Thursday', 'Thursday'],
  ['Friday', 'Friday'],
  ['Saturday', 'Saturday'],
  ['Sunday', 'Sunday'],
] as const;

const pay = [
  ['monthly', 'Monthly'],
  ['daily', 'Daily'],
  ['hourly', 'Hourly'],
  ['per_shift', 'Per shift'],
] as const;

type EmployeeFormProps = {
  title: string;
  draft: EmployeeDraft;
  options: DirectoryOptions;
  canViewPrivate: boolean;
  saving: boolean;
  error: string;
  focusShift?: boolean;
  onChange: (next: EmployeeDraft) => void;
  onSave: () => void;
  onCancel: () => void;
};

export function EmployeeForm({
  title,
  draft,
  options,
  canViewPrivate,
  saving,
  error,
  focusShift,
  onChange,
  onSave,
  onCancel,
}: EmployeeFormProps) {
  const [photoError, setPhotoError] = useState('');
  const set = (patch: Partial<EmployeeDraft>) => onChange({ ...draft, ...patch });

  return (
    <PickerScope>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.note}>The shift saved here is the default assignment. A day’s actual shift stays in Scheduling.</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Section index="01" title="Personal information">
        <Field label="Name" value={draft.name} onChangeText={name => set({ name })} />
        <DateField id="birth" label="Date of birth" value={draft.date_of_birth} allowEmpty fromYear={new Date().getFullYear() - 100} toYear={new Date().getFullYear()} max={todayIso()} onChange={date_of_birth => set({ date_of_birth })} />
        <Field label="Phone" value={draft.phone} keyboardType="phone-pad" digitsOnly maxLength={15} onChangeText={phone => set({ phone })} />
        <Field label="Email" value={draft.email} keyboardType="email-address" onChangeText={email => set({ email })} />
        <Field label="Address" value={draft.address} onChangeText={address => set({ address })} />
        <Field label="Emergency contact name" value={draft.emergency_name} onChangeText={emergency_name => set({ emergency_name })} />
        <Field label="Emergency contact phone" value={draft.emergency_phone} keyboardType="phone-pad" digitsOnly maxLength={15} onChangeText={emergency_phone => set({ emergency_phone })} />
        <Text style={styles.label}>Photo</Text>
        <Text style={styles.meta}>{draft.photo_path || 'No photo selected'}</Text>
        <Pressable
          accessibilityRole="button"
          style={indicated(buttonStyles.secondary)}
          onPress={() => {
            setPhotoError('');
            void pickEmployeePhoto().then(path => {
              if (path) set({ photo_path: path });
            }).catch(() => setPhotoError('Could not open the image folder.'));
          }}>
          <Text style={buttonStyles.secondaryText}>Choose photo</Text>
        </Pressable>
        {photoError ? <Text style={styles.error}>{photoError}</Text> : null}
      </Section>

      <Section index="02" title="Employment information">
        <Field label="Employee ID" value={draft.staff_code} placeholder="Leave blank to generate" onChangeText={staff_code => set({ staff_code })} />
        <DateField id="joining" label="Joining date" value={draft.joining_date} allowEmpty onChange={joining_date => set({ joining_date })} />
        <OptionField id="designation" label="Designation" value={draft.designation} placeholder="Select designation" options={(options.roles || []).map(item => ({ value: item.name, label: item.name }))} onChange={designation => set({ designation })} />
        {(options.roles || []).length === 0 ? <Text style={styles.meta}>No roles are available yet.</Text> : null}
        <OptionField id="employment" label="Employment type" value={draft.employment_type} options={pairs(employment)} onChange={employment_type => set({ employment_type })} />
        <OptionField id="status" label="Status" value={draft.status} options={pairs(statuses)} onChange={status => set({ status })} />
      </Section>

      <Section index="03" title="Shift assignment">
        {focusShift ? <Text style={styles.meta}>Changing the default shift keeps the previous assignment in shift history.</Text> : null}
        <OptionField id="preference" label="Assignment" value={draft.shift_preference} options={pairs(preferences)} onChange={shift_preference => set({ shift_preference })} />
        <OptionField id="default-shift" label="Default shift" value={draft.default_shift_id ? String(draft.default_shift_id) : ''} placeholder="None" options={options.shifts.map(item => ({ value: String(item.id), label: item.start_time ? `${item.name} (${item.start_time} – ${item.end_time})` : item.name }))} onChange={value => set({ default_shift_id: Number(value || 0) })} />
        <OptionField id="weekly-off" label="Weekly off" value={draft.weekly_off} placeholder="Select one day" options={pairs(weeklyOffDays)} onChange={weekly_off => set({ weekly_off })} />
        <Text style={styles.meta}>A new or changed default shift starts automatically the next day.</Text>
      </Section>

      {canViewPrivate ? (
        <Section index="04" title="Salary information">
          <OptionField id="pay" label="Pay basis" value={draft.pay_basis} options={pairs(pay)} onChange={pay_basis => set({ pay_basis })} />
          <Field label="Salary amount" value={draft.salary_amount} onChangeText={salary_amount => set({ salary_amount })} />
          {/* <Field label="Allowances" value={draft.allowances} onChangeText={allowances => set({ allowances })} /> */}
        </Section>
      ) : (
        <Section index="04" title="Salary information">
          <Text style={styles.meta}>Salary is visible to managers only.</Text>
        </Section>
      )}

      <Section index="05" title="POS access">
        <Field label="Login email" value={draft.login_email} onChangeText={login_email => set({ login_email })} />
        <Field label="Password" value={draft.login_password} placeholder="Leave blank to keep the current password" onChangeText={login_password => set({ login_password })} />
        <OptionField id="role" label="POS role" value={draft.login_role} options={[{ value: 'Cashier', label: 'Cashier' }, { value: 'Manager', label: 'Manager' }, { value: 'Staff', label: 'Staff' }]} onChange={login_role => set({ login_role })} />
      </Section>

      {/* {canViewPrivate ? (
        <Section index="06" title="Documents">
          <Field label="ID proof" value={draft.id_proof} onChangeText={id_proof => set({ id_proof })} />
          <Field label="Employment agreement" value={draft.agreement} onChangeText={agreement => set({ agreement })} />
          <Field label="Certificates" value={draft.certificates} onChangeText={certificates => set({ certificates })} />
        </Section>
      ) : (
        <Section index="06" title="Documents">
          <Text style={styles.meta}>Personal documents are visible to managers only.</Text>
        </Section>
      )} */}

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Cancel</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onSave} style={indicated(buttonStyles.primary)}>
          <Text style={buttonStyles.primaryText}>{saving ? 'Saving…' : 'Save'}</Text>
        </Pressable>
      </View>
    </ScrollView>
    </PickerScope>
  );
}

function Section({ index, title, children }: { index: string; title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionIndex}>{index}</Text>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Field({
  label,
  value,
  placeholder,
  keyboardType = 'default',
  digitsOnly = false,
  maxLength,
  onChangeText,
}: {
  label: string;
  value: string;
  placeholder?: string;
  keyboardType?: 'default' | 'email-address' | 'phone-pad';
  digitsOnly?: boolean;
  maxLength?: number;
  onChangeText: (value: string) => void;
}) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        placeholder={placeholder}
        placeholderTextColor="#737373"
        onChangeText={text => onChangeText(digitsOnly ? text.replace(/\D/g, '') : text)}
        keyboardType={keyboardType}
        maxLength={maxLength}
        style={styles.input}
      />
    </View>
  );
}

function pairs(options: readonly (readonly [string, string])[]): Choice[] {
  return options.map(([value, label]) => ({ value, label }));
}
