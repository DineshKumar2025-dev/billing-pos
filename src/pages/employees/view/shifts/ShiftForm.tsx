import type { ReactNode } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { DirectoryOptions } from '../../model/EmployeeDirectoryModel';
import {
  SHIFT_COLORS,
  quantityLabel,
  shiftMath,
  validateShiftDraft,
  type ShiftBreak,
  type ShiftDraft,
} from '../../model/ShiftsModel';
import { OptionField, PickerScope, SegmentField, TimeField, hourOptions, minuteOptions } from '../shared/pickers';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { indicated } from '../shared/workUi';
import { shiftFormStyles as styles } from '../../employeesstyles';

type ShiftFormProps = {
  title: string;
  draft: ShiftDraft;
  options: DirectoryOptions | null;
  readOnly: boolean;
  saving: boolean;
  error: string;
  onChange: (draft: ShiftDraft) => void;
  onSave: () => void;
  onEdit: () => void;
  onClose: () => void;
};

const HOURS = [4, 5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 10, 12];
const BREAK_MINUTES = [5, 10, 15, 20, 30, 45, 60, 90];

export function ShiftForm(props: ShiftFormProps) {
  return (
    <PickerScope>
      <ShiftFormBody {...props} />
    </PickerScope>
  );
}

function ShiftFormBody({ title, draft, readOnly, saving, error, onChange, onSave, onEdit, onClose }: ShiftFormProps) {
  const math = shiftMath(draft);
  const timingError = validateShiftDraft(draft);
  const set = (patch: Partial<ShiftDraft>) => onChange({ ...draft, ...patch });

  function updateBreak(index: number, patch: Partial<ShiftBreak>) {
    set({ breaks: draft.breaks.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)) });
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.headCopy}>
          <Text style={styles.kicker}>Shift definition</Text>
          <Text style={styles.title}>{title}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close shift form" onPress={onClose} style={indicated(buttonStyles.secondary)}>
          <Text style={buttonStyles.secondaryText}>Close</Text>
        </Pressable>
      </View>

      <Section index="1" title="Basic information" detail="Name and code identify this shift on the roster.">
        <View style={styles.grid}>
          <TextField label="Shift name" value={draft.name} placeholder="Morning Shift" editable={!readOnly} onChangeText={name => set({ name })} />
          <TextField label="Shift code" value={draft.code} placeholder="MORN" editable={!readOnly} onChangeText={code => set({ code: code.toUpperCase() })} />
        </View>
        <TextField label="Description" value={draft.description} placeholder="Who this shift is for" editable={!readOnly} onChangeText={description => set({ description })} />
        <Text style={styles.label}>Color</Text>
        <View style={styles.colorRow}>
          {SHIFT_COLORS.map(([color, name]) => {
            const selected = draft.color === color;
            return (
              <Pressable key={color} accessibilityRole="button" accessibilityLabel={`${name} color`} accessibilityState={{ selected }} disabled={readOnly} onPress={() => set({ color })} style={styles.colorItem}>
                <View style={[styles.swatch, { backgroundColor: color }, selected && styles.swatchOn]} />
                <Text style={selected ? styles.colorNameOn : styles.colorName}>{name}</Text>
              </Pressable>
            );
          })}
        </View>
        <SegmentField label="Status" value={draft.is_active ? 'active' : 'inactive'} disabled={readOnly} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} onChange={value => set({ is_active: value === 'active' })} />
      </Section>

      <Section index="2" title="Timing" detail="Working time is the shift length minus unpaid breaks. End time lists only times after start (or before start if Ends next day).">
        <View style={styles.grid}>
          <TimeField id="shift-start" label="Start time" value={draft.start_time} disabled={readOnly} onChange={start_time => set({ start_time })} />
          <TimeField
            id="shift-end"
            label="End time"
            value={draft.end_time}
            disabled={readOnly}
            min={draft.ends_next_day ? undefined : draft.start_time || undefined}
            max={draft.ends_next_day ? draft.start_time || undefined : undefined}
            minExclusive={!draft.ends_next_day}
            maxExclusive={draft.ends_next_day}
            onChange={end_time => set({ end_time })}
          />
        </View>
        <SegmentField label="Ends next day" value={draft.ends_next_day ? 'yes' : 'no'} disabled={readOnly} options={[{ value: 'no', label: 'Same day' }, { value: 'yes', label: 'Ends next day' }]} onChange={value => set({ ends_next_day: value === 'yes' })} />
        {timingError && (draft.start_time || draft.end_time) ? <Text style={styles.error}>{timingError}</Text> : null}
        <View style={styles.summary}>
          <SummaryItem label="Total" value={math ? quantityLabel(math.span) : '—'} />
          <SummaryItem label="Unpaid break" value={math ? quantityLabel(math.unpaid) : '—'} />
          <SummaryItem label="Working" value={math ? quantityLabel(math.working) : '—'} />
        </View>
      </Section>

      <Section index="3" title="Breaks" detail="Break times only list options inside the shift. Break end only lists times after break start.">
        {draft.breaks.map((item, index) => (
          <View key={`break-${index}`} style={styles.breakCard}>
            <View style={styles.breakHead}>
              <Text style={styles.breakTitle}>Break {index + 1}</Text>
              {readOnly ? null : (
                <Pressable accessibilityRole="button" onPress={() => set({ breaks: draft.breaks.filter((_, itemIndex) => itemIndex !== index) })} style={indicated(buttonStyles.danger)}>
                  <Text style={buttonStyles.dangerText}>Remove</Text>
                </Pressable>
              )}
            </View>
            <TextField label="Break name" value={item.name} placeholder="Tea break" editable={!readOnly} onChangeText={name => updateBreak(index, { name })} />
            <SegmentField label="Timing" value={item.is_flexible ? 'flexible' : 'fixed'} disabled={readOnly} options={[{ value: 'fixed', label: 'Fixed times' }, { value: 'flexible', label: 'Flexible' }]} onChange={value => updateBreak(index, { is_flexible: value === 'flexible' })} />
            <View style={styles.grid}>
              <TimeField
                id={`break-${index}-start`}
                label="Start"
                value={item.start_time}
                placeholder={item.is_flexible ? 'Optional window' : 'Required'}
                allowEmpty={item.is_flexible}
                disabled={readOnly}
                min={draft.start_time || undefined}
                max={draft.end_time || undefined}
                overnight={draft.ends_next_day}
                onChange={start_time => updateBreak(index, { start_time })}
              />
              <TimeField
                id={`break-${index}-end`}
                label="End"
                value={item.end_time}
                placeholder={item.is_flexible ? 'Optional window' : 'Required'}
                allowEmpty={item.is_flexible}
                disabled={readOnly}
                min={item.start_time || draft.start_time || undefined}
                max={draft.end_time || undefined}
                minExclusive={Boolean(item.start_time)}
                overnight={draft.ends_next_day}
                onChange={end_time => updateBreak(index, { end_time })}
              />
            </View>
            <OptionField id={`break-${index}-duration`} label="Duration" value={item.duration_minutes} placeholder={item.is_flexible ? 'Select duration' : 'Use the time window'} options={minuteOptions(BREAK_MINUTES, item.is_flexible ? undefined : 'Use the time window')} disabled={readOnly} onChange={duration_minutes => updateBreak(index, { duration_minutes })} />
            <View style={styles.grid}>
              <SegmentField label="Pay" value={item.is_paid ? 'paid' : 'unpaid'} disabled={readOnly} options={[{ value: 'unpaid', label: 'Unpaid' }, { value: 'paid', label: 'Paid' }]} onChange={value => updateBreak(index, { is_paid: value === 'paid' })} />
              <SegmentField label="Requirement" value={item.is_mandatory ? 'mandatory' : 'optional'} disabled={readOnly} options={[{ value: 'mandatory', label: 'Mandatory' }, { value: 'optional', label: 'Optional' }]} onChange={value => updateBreak(index, { is_mandatory: value === 'mandatory' })} />
            </View>
          </View>
        ))}
        {readOnly ? null : (
          <Pressable accessibilityRole="button" onPress={() => set({ breaks: [...draft.breaks, { name: '', start_time: '', end_time: '', duration_minutes: '', is_paid: false, is_mandatory: true, is_flexible: false }] })} style={indicated(buttonStyles.soft)}>
            <Text style={buttonStyles.softText}>Add break</Text>
          </Pressable>
        )}
      </Section>

      <Section index="4" title="Overtime" detail="When eligible, overtime minutes start after the working hours you set below. Assign the shift in Scheduling for these rules to apply.">
        <SegmentField
          label="Overtime eligible"
          value={draft.overtime_eligible ? 'yes' : 'no'}
          disabled={readOnly}
          options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]}
          onChange={value => set({ overtime_eligible: value === 'yes' })}
        />
        <OptionField
          id="after"
          label="Overtime starts after"
          value={draft.overtime_after_hours}
          placeholder="Not set"
          options={hourOptions(HOURS, 'Not set')}
          disabled={readOnly || !draft.overtime_eligible}
          onChange={overtime_after_hours => set({ overtime_after_hours })}
        />
        {!draft.overtime_eligible ? (
          <Text style={styles.note}>Turn on overtime eligible to set when OT begins for this shift.</Text>
        ) : (
          <Text style={styles.note}>
            {draft.overtime_after_hours
              ? `OT counts after ${draft.overtime_after_hours} working hours on this shift.`
              : 'If you leave this blank, OT uses the full shift length minus unpaid breaks.'}
          </Text>
        )}
      </Section>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!error && timingError && (draft.start_time || draft.end_time || draft.breaks.length > 0) ? (
        <Text style={styles.error}>{timingError}</Text>
      ) : null}
      <View style={styles.actions}>
        {readOnly ? (
          <Pressable accessibilityRole="button" onPress={onEdit} style={indicated([buttonStyles.primary, styles.wide])}>
            <Text style={buttonStyles.primaryText}>Edit shift</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={saving || Boolean(timingError)}
            onPress={onSave}
            style={indicated([buttonStyles.primary, styles.wide, (saving || Boolean(timingError)) && buttonStyles.disabled])}>
            <Text style={[buttonStyles.primaryText, (saving || Boolean(timingError)) && buttonStyles.disabledText]}>
              {saving ? 'Saving…' : 'Save shift'}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function Section({ index, title, detail, children }: { index: string; title: string; detail: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <View style={styles.index}><Text style={styles.indexText}>{index}</Text></View>
        <View style={styles.sectionCopy}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.note}>{detail}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryItem}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

function TextField({ label, value, placeholder, editable, onChangeText }: { label: string; value: string; placeholder: string; editable: boolean; onChangeText: (value: string) => void }) {
  return (
    <View style={styles.textField}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} editable={editable} value={value} placeholder={placeholder} placeholderTextColor="#6b7280" onChangeText={onChangeText} style={styles.input} />
    </View>
  );
}
