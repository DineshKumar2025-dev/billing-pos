import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { MODULE_LABELS } from '../../../shared/ScreenName';
import { useRealmPath } from '../../../shared/storeData';
import { AQUA } from '../../../shared/theme';
import { Chip, PageHead } from '../../../shared/ui';
import {
  CONTROLLABLE_MODULES,
  CONTROLLED_ROLES,
  MODULE_CONTROLS,
  isStoreAdmin,
  moduleControlValue,
  setFloorCount,
  setFloorTableCount,
  setModuleControl,
  setTableSeats,
  toggleRoleModule,
  useFloorPlan,
  useModuleControls,
  useRoleAccess,
  type ControlledRole,
} from '../model/SettingsModel';
import type { ScreenName } from '../../../shared/ScreenName';

type SettingsViewProps = {
  role?: string;
};

const tabs = ['Modules', 'Users & Access', 'Business & Billing', 'Preferences', 'System'];

export function SettingsView({ role = '' }: SettingsViewProps) {
  const access = useRoleAccess();
  useModuleControls();
  const admin = isStoreAdmin(role);
  const realmPath = useRealmPath();
  const [tab, setTab] = useState(tabs[0]);
  const [openModule, setOpenModule] = useState<ScreenName | null>(null);
  const [gst, setGst] = useState('5');
  const [discount, setDiscount] = useState('0');
  const [saved, setSaved] = useState('');

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <PageHead
        title="Settings"
        subtitle="Access, billing, floors, and loyalty for this branch"
      />
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Realm path</Text>
        <Text selectable style={styles.path}>
          {realmPath}
        </Text>
      </View>
      <View style={styles.filters}>
        {tabs.map(label => (
          <Chip key={label} label={label} selected={tab === label} onPress={() => setTab(label)} />
        ))}
      </View>

      {tab === 'Modules' && openModule ? (
        <ModuleControls
          name={openModule}
          admin={admin}
          access={access}
          onBack={() => setOpenModule(null)}
        />
      ) : null}
      {tab === 'Modules' && !openModule ? (
        <View style={styles.grid}>
          {CONTROLLABLE_MODULES.map(name => (
            <Pressable key={name} onPress={() => setOpenModule(name)} style={styles.moduleCard}>
              <View style={styles.moduleCopy}>
                <Text style={styles.moduleTitle}>{MODULE_LABELS[name]}</Text>
                <Text style={styles.moduleMeta}>{MODULE_CONTROLS[name].length} controls</Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {tab === 'Users & Access' ? (
        <View style={styles.stack}>
          <Text style={styles.note}>
            Store admin keeps every module. Turn Manager and Staff modules on or off here. A roster job such as Cashier is separate from the login role.
          </Text>
          {CONTROLLED_ROLES.map(loginRole => (
            <View key={loginRole} style={styles.card}>
              <Text style={styles.cardTitle}>{loginRole}</Text>
              <Text style={styles.moduleMeta}>
                {loginRole === 'Manager'
                  ? 'Dashboard, billing, tables, orders, kitchen, payments, reports, attendance, and employees.'
                  : 'Kitchen, unless an admin turns another module on.'}
              </Text>
              <View style={styles.filters}>
                {CONTROLLABLE_MODULES.map(name => {
                  const on = access[loginRole].includes(name);
                  return (
                    <Pressable
                      key={name}
                      disabled={!admin}
                      onPress={() => toggleRoleModule(loginRole as ControlledRole, name as ScreenName)}
                      style={[styles.switch, on && styles.switchOn, !admin && styles.switchLocked]}
                    >
                      <Text style={[styles.switchText, on && styles.switchTextOn]}>
                        {MODULE_LABELS[name]} · {on ? 'On' : 'Off'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {tab === 'Business & Billing' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>GST, discount, floors, and bookings</Text>
          <Field label="GST %" value={gst} onChange={setGst} />
          <Field label="Default discount %" value={discount} onChange={setDiscount} />
          <Text style={styles.note}>Each floor’s table count and each table’s seats are under Modules, then Tables.</Text>
          <Field
            label="Pre-booking days"
            value={String(moduleControlValue('Tables', 'bookingDays') || '7')}
            onChange={value => setModuleControl('Tables', 'bookingDays', value.replace(/\D/g, '').slice(0, 2))}
          />
          <Pressable
            style={styles.save}
            onPress={() => setSaved(`Saved · GST ${gst}% · discount ${discount}% · pre-booking ${moduleControlValue('Tables', 'bookingDays') || '7'} days`)}
          >
            <Text style={styles.saveText}>Save</Text>
          </Pressable>
          {saved ? <Text style={styles.note}>{saved}</Text> : null}
        </View>
      ) : null}

      {tab === 'Business & Billing' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Loyalty</Text>
          <Text style={styles.note}>Turn loyalty on, set how many visits earn a reward, and name the free item.</Text>
          <Pressable
            disabled={!admin}
            onPress={() => setModuleControl('Loyalty', 'enabled', moduleControlValue('Loyalty', 'enabled') === false)}
            style={[styles.controlRow, !admin && styles.switchLocked]}
          >
            <Text style={styles.moduleTitle}>Enable loyalty</Text>
            <Text style={styles.moduleMeta}>{moduleControlValue('Loyalty', 'enabled') === false ? 'Off' : 'On'}</Text>
          </Pressable>
          <Field
            label="Loyalty count"
            value={String(moduleControlValue('Loyalty', 'visits') || '10')}
            onChange={value => setModuleControl('Loyalty', 'visits', value.replace(/\D/g, '').slice(0, 3))}
          />
          <Field
            label="Free item"
            value={String(moduleControlValue('Loyalty', 'reward') || '')}
            keyboardType="default"
            onChange={value => setModuleControl('Loyalty', 'reward', value)}
          />
        </View>
      ) : null}

      {tab === 'Preferences' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Theme</Text>
          <Text style={styles.note}>Plain black, white, and gray for every module.</Text>
          <View style={styles.swatchRow}>
            <View style={[styles.swatch, { backgroundColor: '#111111' }]} />
            <View style={[styles.swatch, { backgroundColor: '#ffffff', borderColor: '#e5e5e5', borderWidth: 1 }]} />
            <View style={[styles.swatch, { backgroundColor: '#f5f5f5', borderColor: '#e5e5e5', borderWidth: 1 }]} />
          </View>
        </View>
      ) : null}

      {tab === 'System' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Branch</Text>
          <Text style={styles.note}>KelvinScale POS · Vizag · Restaurant billing</Text>
          <Text style={styles.note}>Signed in as {role || 'store admin'}</Text>
          <Text style={styles.note}>Online deliveries (Swiggy, Zomato, Others) are marked coming soon.</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

function Field({
  label,
  value,
  onChange,
  keyboardType = 'numeric',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  keyboardType?: 'numeric' | 'default';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} keyboardType={keyboardType} style={styles.input} />
    </View>
  );
}

function FloorPlanEditor({ admin }: { admin: boolean }) {
  const plan = useFloorPlan();
  return (
    <View style={styles.floorPlan}>
      <Stepper
        label="Floors"
        value={plan.length}
        disabled={!admin}
        onChange={setFloorCount}
      />
      {plan.map((tables, floorIndex) => (
        <View key={`L${floorIndex + 1}`} style={styles.floorBlock}>
          <Stepper
            label={`L${floorIndex + 1} tables`}
            value={tables.length}
            disabled={!admin}
            onChange={count => setFloorTableCount(floorIndex, count)}
          />
          {tables.map((seats, tableIndex) => (
            <Stepper
              key={`L${floorIndex + 1}-T${tableIndex + 1}`}
              label={`L${floorIndex + 1}-T${tableIndex + 1} seats`}
              value={seats}
              disabled={!admin}
              onChange={count => setTableSeats(floorIndex, tableIndex, count)}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

function Stepper({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.controlRow}>
      <Text style={styles.moduleTitle}>{label}</Text>
      <View style={styles.stepper}>
        <Pressable disabled={disabled || value <= 1} onPress={() => onChange(value - 1)} style={styles.stepButton}>
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <Text style={styles.stepValue}>{value}</Text>
        <Pressable disabled={disabled} onPress={() => onChange(value + 1)} style={styles.stepButton}>
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ModuleControls({
  name,
  admin,
  access,
  onBack,
}: {
  name: ScreenName;
  admin: boolean;
  access: ReturnType<typeof useRoleAccess>;
  values?: Record<string, string | boolean>;
  onBack: () => void;
}) {
  useModuleControls();
  return (
    <View style={styles.card}>
      <Pressable onPress={onBack} style={styles.back}>
        <Text style={styles.backText}>‹  Modules</Text>
      </Pressable>
      <Text style={styles.cardTitle}>{MODULE_LABELS[name]}</Text>
      <Text style={styles.note}>Who can open this module. Store admin always can.</Text>
      <View style={styles.filters}>
        {CONTROLLED_ROLES.map(loginRole => {
          const on = access[loginRole].includes(name);
          return (
            <Pressable
              key={loginRole}
              disabled={!admin}
              onPress={() => toggleRoleModule(loginRole, name)}
              style={[styles.switch, on && styles.switchOn]}
            >
              <Text style={[styles.switchText, on && styles.switchTextOn]}>
                {loginRole} · {on ? 'On' : 'Off'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {name === 'Tables' ? <FloorPlanEditor admin={admin} /> : null}
      {MODULE_CONTROLS[name].map(control => {
        const value = moduleControlValue(name, control.key);
        if (control.kind === 'switch') {
          const on = value !== false;
          return (
            <Pressable
              key={control.key}
              disabled={!admin}
              onPress={() => setModuleControl(name, control.key, !on)}
              style={[styles.controlRow, !admin && styles.switchLocked]}
            >
              <Text style={styles.moduleTitle}>{control.label}</Text>
              <Text style={styles.moduleMeta}>{on ? 'On' : 'Off'}</Text>
            </Pressable>
          );
        }
        return (
          <View key={control.key} style={styles.field}>
            <Text style={styles.fieldLabel}>{control.label}</Text>
            <TextInput
              editable={admin}
              value={String(value ?? '')}
              onChangeText={next => setModuleControl(name, control.key, next)}
              style={styles.input}
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { backgroundColor: AQUA.page, flex: 1 },
  content: { gap: 14, padding: 16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stack: { gap: 12 },
  moduleCard: {
    alignItems: 'center',
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    minWidth: 180,
    padding: 14,
    width: '31%',
  },
  moduleCopy: { flex: 1 },
  chevron: { color: AQUA.ink, fontSize: 22, fontWeight: '700' },
  back: { alignSelf: 'flex-start' },
  backText: { color: AQUA.ink, fontWeight: '700' },
  controlRow: {
    alignItems: 'center',
    borderTopColor: AQUA.line,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  floorPlan: { gap: 8, marginTop: 8 },
  floorBlock: { borderColor: AQUA.line, borderRadius: 12, borderWidth: 1, marginTop: 8, paddingHorizontal: 12 },
  stepper: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  stepButton: { alignItems: 'center', backgroundColor: '#f3f3f3', borderRadius: 8, height: 32, justifyContent: 'center', width: 32 },
  stepText: { color: '#111111', fontSize: 18, fontWeight: '700' },
  stepValue: { color: AQUA.ink, fontWeight: '800', minWidth: 24, textAlign: 'center' },
  moduleTitle: { color: AQUA.ink, fontWeight: '700' },
  moduleMeta: { color: AQUA.muted, fontSize: 12, marginTop: 6 },
  card: {
    backgroundColor: AQUA.card,
    borderColor: AQUA.line,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  cardTitle: { color: AQUA.ink, fontSize: 16, fontWeight: '700' },
  note: { color: AQUA.muted, lineHeight: 18 },
  path: { color: AQUA.ink, fontSize: 14, lineHeight: 20 },
  switch: { backgroundColor: '#f3f3f3', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  switchOn: { backgroundColor: '#111111' },
  switchLocked: { opacity: 0.7 },
  switchText: { color: '#111111', fontSize: 12, fontWeight: '700' },
  switchTextOn: { color: '#ffffff' },
  field: { gap: 6, maxWidth: 280 },
  fieldLabel: { color: AQUA.muted, fontSize: 12, fontWeight: '700' },
  input: {
    backgroundColor: '#f8faf8',
    borderColor: AQUA.line,
    borderRadius: 10,
    borderWidth: 1,
    color: AQUA.ink,
    height: 44,
    paddingHorizontal: 12,
  },
  save: { alignSelf: 'flex-start', backgroundColor: '#111111', borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10 },
  saveText: { color: '#fff', fontWeight: '700' },
  swatchRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  swatch: { borderRadius: 8, height: 36, width: 36 },
});
