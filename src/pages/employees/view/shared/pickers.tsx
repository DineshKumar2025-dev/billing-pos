import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

const MenuContext = createContext<{ open: string; setOpen: (id: string) => void } | null>(null);

export function PickerScope({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState('');
  return <MenuContext.Provider value={{ open, setOpen }}>{children}</MenuContext.Provider>;
}

function useMenu(id: string) {
  const menu = useContext(MenuContext);
  const [local, setLocal] = useState(false);
  if (!menu) {
    return { open: local, toggle: () => setLocal(value => !value), close: () => setLocal(false) };
  }
  return {
    open: menu.open === id,
    toggle: () => menu.setOpen(menu.open === id ? '' : id),
    close: () => menu.setOpen(''),
  };
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HOURS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0'));
const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

export type Choice = { value: string; label: string };

export function TimeField({
  id,
  label,
  value,
  placeholder = 'Select time',
  allowEmpty = false,
  disabled = false,
  min,
  max,
  minExclusive = false,
  maxExclusive = false,
  overnight = false,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  allowEmpty?: boolean;
  disabled?: boolean;
  /** Earliest allowed clock time, e.g. "09:00 AM". */
  min?: string;
  /** Latest allowed clock time, e.g. "05:00 PM". */
  max?: string;
  minExclusive?: boolean;
  maxExclusive?: boolean;
  /** When true with min+max, times after min or before max are allowed (overnight window). */
  overnight?: boolean;
  onChange: (value: string) => void;
}) {
  const parsed = parseClock(value);
  const hourMenu = useMenu(`${id}-hour`);
  const minuteMenu = useMenu(`${id}-minute`);
  const periodMenu = useMenu(`${id}-period`);
  const hour = parsed?.hour || '';
  const minute = parsed?.minute || '';
  const period = parsed?.period || '';
  const bounds = { min, max, minExclusive, maxExclusive, overnight };
  const hourOptions = HOURS.filter(item =>
    timePartAllowed('hour', item, hour, minute, period, bounds),
  ).map(item => ({ value: item, label: item }));
  const minuteOptionsList = minuteList(minute)
    .filter(item => timePartAllowed('minute', item, hour, minute, period, bounds))
    .map(item => ({ value: item, label: item }));
  const periodOptions = (['AM', 'PM'] as const)
    .filter(item => timePartAllowed('period', item, hour, minute, period, bounds))
    .map(item => ({ value: item, label: item }));

  function choose(nextHour: string, nextMinute: string, nextPeriod: string) {
    const next = `${nextHour || '09'}:${nextMinute || '00'} ${nextPeriod || 'AM'}`;
    if (!clockAllowed(clockPartsMinutes(nextHour || '09', nextMinute || '00', nextPeriod || 'AM'), bounds)) {
      return;
    }
    onChange(next);
    hourMenu.close();
    minuteMenu.close();
    periodMenu.close();
  }

  return (
    <View style={pickerStyles.field}>
      <Text style={pickerStyles.label}>{label}</Text>
      <View style={pickerStyles.timeRow}>
        <TimePart label={`${label} hour`} text={hour || 'Hour'} open={hourMenu.open} disabled={disabled} onPress={hourMenu.toggle} />
        <Text style={pickerStyles.colon}>:</Text>
        <TimePart label={`${label} minute`} text={minute || 'Min'} open={minuteMenu.open} disabled={disabled} onPress={minuteMenu.toggle} />
        <TimePart label={`${label} AM or PM`} text={period || 'AM/PM'} open={periodMenu.open} disabled={disabled} onPress={periodMenu.toggle} />
        {allowEmpty && value && !disabled ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Clear ${label}`} onPress={() => { onChange(''); hourMenu.close(); minuteMenu.close(); periodMenu.close(); }} style={pickerStyles.clear}>
            <Text style={pickerStyles.clearText}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      {!value ? <Text style={pickerStyles.hint}>{placeholder}</Text> : null}
      {hourMenu.open ? <ChoiceList label={label} options={hourOptions} selected={hour} onSelect={item => choose(item, minute, period)} /> : null}
      {minuteMenu.open ? <ChoiceList label={label} options={minuteOptionsList} selected={minute} onSelect={item => choose(hour, item, period)} /> : null}
      {periodMenu.open ? <ChoiceList label={label} options={periodOptions} selected={period} onSelect={item => choose(hour, minute, item)} /> : null}
    </View>
  );
}

function TimePart({ label, text, open, disabled, onPress }: { label: string; text: string; open: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={onPress} style={[pickerStyles.timePart, open && pickerStyles.controlOpen, disabled && pickerStyles.disabled]}>
      <Text style={pickerStyles.controlText}>{text}</Text>
      <Text style={pickerStyles.chevron}>{open ? '▴' : '▾'}</Text>
    </Pressable>
  );
}

export function DateField({ id, label, value, placeholder = 'Select date', allowEmpty = false, disabled = false, fromYear, toYear, max, min, onChange }: { id: string; label: string; value: string; placeholder?: string; allowEmpty?: boolean; disabled?: boolean; fromYear?: number; toYear?: number; max?: string; min?: string; onChange: (value: string) => void }) {
  const menu = useMenu(id);
  const selected = parseIso(value);
  const [cursor, setCursor] = useState(() => selected || new Date());
  const [panel, setPanel] = useState<'month' | 'year' | ''>('');
  const yearList = useRef<ScrollView>(null);
  const nowYear = new Date().getFullYear();
  const minYear = min ? Number(min.slice(0, 4)) : undefined;
  const maxYear = max ? Number(max.slice(0, 4)) : undefined;
  const firstYear = Math.max(fromYear ?? nowYear - 100, minYear ?? Number.NEGATIVE_INFINITY);
  const lastYear = Math.min(toYear ?? nowYear + 5, maxYear ?? Number.POSITIVE_INFINITY);
  const years = Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, index) => lastYear - index);
  const year = Math.min(lastYear, Math.max(firstYear, cursor.getFullYear()));
  const month = cursor.getMonth();
  const prevMonthDate = new Date(year, month, 0);
  const nextMonthDate = new Date(year, month + 1, 1);
  const prevMonthBlocked = Boolean(min && isoFrom(prevMonthDate.getFullYear(), prevMonthDate.getMonth(), prevMonthDate.getDate()) < min);
  const nextMonthBlocked = Boolean(max && isoFrom(nextMonthDate.getFullYear(), nextMonthDate.getMonth(), 1) > max);
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [...Array(firstWeekday).fill(0), ...Array.from({ length: days }, (_, index) => index + 1)];

  useEffect(() => {
    if (panel !== 'year') return;
    const index = lastYear - year;
    yearList.current?.scrollTo({ y: Math.max(0, index * 42 - 84), animated: false });
  }, [panel, year, lastYear]);

  function openCalendar() {
    const start = selected || new Date();
    let next = start;
    if (min && isoFrom(next.getFullYear(), next.getMonth(), next.getDate()) < min) {
      const parts = min.split('-').map(Number);
      next = new Date(parts[0], parts[1] - 1, parts[2]);
    }
    if (max && isoFrom(next.getFullYear(), next.getMonth(), next.getDate()) > max) {
      const parts = max.split('-').map(Number);
      next = new Date(parts[0], parts[1] - 1, parts[2]);
    }
    setCursor(next);
    setPanel('');
    menu.toggle();
  }

  function pickDay(iso: string) {
    if ((min && iso < min) || (max && iso > max)) return;
    onChange(iso);
    menu.close();
  }

  return (
    <View style={pickerStyles.field}>
      <Text style={pickerStyles.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: menu.open, disabled }} disabled={disabled} onPress={openCalendar} style={[pickerStyles.control, menu.open && pickerStyles.controlOpen, disabled && pickerStyles.disabled]}>
        <Text style={value ? pickerStyles.controlText : pickerStyles.placeholder}>{value ? dateLabel(value) : placeholder}</Text>
        <Text style={pickerStyles.chevron}>{menu.open ? '▴' : '▾'}</Text>
      </Pressable>
      {menu.open ? (
        <View style={pickerStyles.panel}>
          <View style={pickerStyles.monthRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous month" disabled={prevMonthBlocked} onPress={() => { if (prevMonthBlocked) return; setPanel(''); setCursor(new Date(year, month - 1, 1)); }} style={[pickerStyles.monthButton, prevMonthBlocked && pickerStyles.disabled]}><Text style={pickerStyles.controlText}>‹</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Select month" accessibilityState={{ expanded: panel === 'month' }} onPress={() => setPanel(panel === 'month' ? '' : 'month')} style={[pickerStyles.headerChoice, panel === 'month' && pickerStyles.controlOpen]}>
              <Text style={pickerStyles.monthLabel}>{MONTHS[month]}</Text>
              <Text style={pickerStyles.chevron}>{panel === 'month' ? '▴' : '▾'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Select year" accessibilityState={{ expanded: panel === 'year' }} onPress={() => setPanel(panel === 'year' ? '' : 'year')} style={[pickerStyles.headerChoice, panel === 'year' && pickerStyles.controlOpen]}>
              <Text style={pickerStyles.monthLabel}>{year}</Text>
              <Text style={pickerStyles.chevron}>{panel === 'year' ? '▴' : '▾'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Next month" disabled={nextMonthBlocked} onPress={() => { if (nextMonthBlocked) return; setPanel(''); setCursor(new Date(year, month + 1, 1)); }} style={[pickerStyles.monthButton, nextMonthBlocked && pickerStyles.disabled]}><Text style={pickerStyles.controlText}>›</Text></Pressable>
          </View>
          {panel === 'month' ? (
            <View>
              {MONTHS.map((name, index) => (
                <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: index === month }} onPress={() => { setCursor(new Date(year, index, 1)); setPanel(''); }} style={[pickerStyles.option, index === month && pickerStyles.optionOn]}>
                  <Text style={index === month ? pickerStyles.optionTextOn : pickerStyles.optionText}>{name}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {panel === 'year' ? (
            <ScrollView ref={yearList} style={pickerStyles.list} nestedScrollEnabled>
              {years.map(item => (
                <Pressable key={item} accessibilityRole="button" accessibilityLabel={String(item)} accessibilityState={{ selected: item === year }} onPress={() => { setCursor(new Date(item, month, 1)); setPanel(''); }} style={[pickerStyles.option, item === year && pickerStyles.optionOn]}>
                  <Text style={item === year ? pickerStyles.optionTextOn : pickerStyles.optionText}>{item}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {panel === '' ? (
            <>
              <View style={pickerStyles.weekRow}>
                {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(day => <Text key={day} style={pickerStyles.weekLabel}>{day}</Text>)}
              </View>
              <View style={pickerStyles.dayGrid}>
                {cells.map((day, index) => {
                  const iso = day ? isoFrom(year, month, day) : '';
                  const blocked = Boolean(iso && ((max && iso > max) || (min && iso < min)));
                  const on = Boolean(iso && iso === value);
                  return day ? (
                    <Pressable key={iso} accessibilityRole="button" accessibilityLabel={dateLabel(iso)} accessibilityState={{ selected: on, disabled: blocked }} disabled={blocked} onPress={() => pickDay(iso)} style={[pickerStyles.day, on && pickerStyles.dayOn, blocked && pickerStyles.disabled]}>
                      <Text style={on ? pickerStyles.dayTextOn : pickerStyles.dayText}>{day}</Text>
                    </Pressable>
                  ) : <View key={`empty-${index}`} style={pickerStyles.day} />;
                })}
              </View>
            </>
          ) : null}
          <View style={pickerStyles.monthRow}>
            <Pressable accessibilityRole="button" onPress={() => { const today = new Date(); const iso = isoFrom(today.getFullYear(), today.getMonth(), today.getDate()); if ((min && iso < min) || (max && iso > max)) return; onChange(iso); setCursor(today); menu.close(); }} style={pickerStyles.linkButton}><Text style={pickerStyles.linkText}>Today</Text></Pressable>
            {allowEmpty ? <Pressable accessibilityRole="button" onPress={() => { onChange(''); menu.close(); }} style={pickerStyles.linkButton}><Text style={pickerStyles.linkText}>Clear</Text></Pressable> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function OptionField({ id, label, value, options, placeholder = 'Select', disabled = false, searchable = false, searchPlaceholder = 'Search…', onChange }: { id: string; label: string; value: string; options: Choice[]; placeholder?: string; disabled?: boolean; searchable?: boolean; searchPlaceholder?: string; onChange: (value: string) => void }) {
  const menu = useMenu(id);
  const [query, setQuery] = useState('');
  const items = value && !options.some(item => item.value === value) ? [{ value, label: value }, ...options] : options;
  const current = items.find(item => item.value === value);
  const filtered = useMemo(() => {
    if (!searchable) return items;
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(item => item.label.toLowerCase().includes(needle) || item.value.toLowerCase().includes(needle));
  }, [items, query, searchable]);

  useEffect(() => {
    if (!menu.open) setQuery('');
  }, [menu.open]);

  return (
    <View style={[pickerStyles.field, menu.open && pickerStyles.fieldOpen]}>
      <Text style={pickerStyles.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: menu.open, disabled }} disabled={disabled} onPress={menu.toggle} style={[pickerStyles.control, menu.open && pickerStyles.controlOpen, disabled && pickerStyles.disabled]}>
        <Text style={current ? pickerStyles.controlText : pickerStyles.placeholder}>{current?.label || placeholder}</Text>
        <Text style={pickerStyles.chevron}>{menu.open ? '▴' : '▾'}</Text>
      </Pressable>
      {menu.open ? (
        <ChoiceList
          label={label}
          options={filtered}
          selected={value}
          searchable={searchable}
          search={query}
          searchPlaceholder={searchPlaceholder}
          emptyLabel={options.length === 0 ? 'No employees available' : 'No matches'}
          onSearch={setQuery}
          onSelect={item => { onChange(item); menu.close(); }}
        />
      ) : null}
    </View>
  );
}

export function MultiField({ id, label, value, options, emptyLabel, disabled = false, onChange }: { id: string; label: string; value: string[]; options: Choice[]; emptyLabel: string; disabled?: boolean; onChange: (value: string[]) => void }) {
  const menu = useMenu(id);
  const names = options.filter(item => value.includes(item.value)).map(item => item.label);
  return (
    <View style={pickerStyles.field}>
      <Text style={pickerStyles.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: menu.open, disabled }} disabled={disabled} onPress={menu.toggle} style={[pickerStyles.control, menu.open && pickerStyles.controlOpen, disabled && pickerStyles.disabled]}>
        <Text style={pickerStyles.controlText}>{names.length ? names.join(', ') : emptyLabel}</Text>
        <Text style={pickerStyles.chevron}>{menu.open ? '▴' : '▾'}</Text>
      </Pressable>
      {menu.open ? (
        <View style={pickerStyles.panel}>
          <Pressable accessibilityRole="button" onPress={() => onChange([])} style={pickerStyles.option}>
            <Text style={pickerStyles.optionText}>{value.length === 0 ? '✓  ' : ''}{emptyLabel}</Text>
          </Pressable>
          <ScrollView style={pickerStyles.list} nestedScrollEnabled>
            {options.map(item => {
              const selected = value.includes(item.value);
              return (
                <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onChange(selected ? value.filter(entry => entry !== item.value) : [...value, item.value])} style={[pickerStyles.option, selected && pickerStyles.optionOn]}>
                  <Text style={selected ? pickerStyles.optionTextOn : pickerStyles.optionText}>{selected ? '✓  ' : ''}{item.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

export function WeekdaysField({ id, label, value, disabled = false, onChange }: { id: string; label: string; value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const tokens = value.split(/[,/]+/).map(item => item.trim().toLowerCase()).filter(Boolean);
  const selected = WEEKDAYS.filter(day => tokens.some(token => day.toLowerCase() === token || day.slice(0, 3).toLowerCase() === token));
  return (
    <MultiField
      id={id}
      label={label}
      value={selected}
      options={WEEKDAYS.map(day => ({ value: day, label: day }))}
      emptyLabel="No weekly off"
      disabled={disabled}
      onChange={days => onChange(days.join(', '))}
    />
  );
}

export function SegmentField({ label, value, options, disabled = false, onChange }: { label: string; value: string; options: Choice[]; disabled?: boolean; onChange: (value: string) => void }) {
  return (
    <View style={pickerStyles.field}>
      <Text style={pickerStyles.label}>{label}</Text>
      <View style={pickerStyles.segment}>
        {options.map(item => {
          const selected = item.value === value;
          return (
            <Pressable key={item.value || 'blank'} accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={() => onChange(item.value)} style={[pickerStyles.segmentItem, selected && pickerStyles.segmentOn]}>
              <Text style={selected ? pickerStyles.segmentTextOn : pickerStyles.segmentText}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export const TIMEZONES: Choice[] = [
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore' },
  { value: 'Asia/Kathmandu', label: 'Asia/Kathmandu' },
  { value: 'Europe/London', label: 'Europe/London' },
  { value: 'America/New_York', label: 'America/New_York' },
  { value: 'UTC', label: 'UTC' },
];

export function minuteOptions(values: number[], blankLabel?: string): Choice[] {
  const options = values.map(value => ({ value: String(value), label: value === 1 ? '1 minute' : `${value} minutes` }));
  return blankLabel ? [{ value: '', label: blankLabel }, ...options] : options;
}

export function hourOptions(values: number[], blankLabel?: string): Choice[] {
  const options = values.map(value => ({ value: String(value), label: value === 1 ? '1 hour' : `${value} hours` }));
  return blankLabel ? [{ value: '', label: blankLabel }, ...options] : options;
}

function ChoiceList({
  label,
  options,
  selected,
  searchable = false,
  search = '',
  searchPlaceholder = 'Search…',
  emptyLabel = 'No options',
  onSearch,
  onSelect,
}: {
  label: string;
  options: Choice[];
  selected: string;
  searchable?: boolean;
  search?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  onSearch?: (value: string) => void;
  onSelect: (value: string) => void;
}) {
  return (
    <View style={pickerStyles.panel}>
      {searchable ? (
        <TextInput
          accessibilityLabel={`${label} search`}
          value={search}
          placeholder={searchPlaceholder}
          placeholderTextColor="#6b7280"
          onChangeText={onSearch}
          style={pickerStyles.search}
          autoCorrect={false}
        />
      ) : null}
      <ScrollView style={pickerStyles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {options.length === 0 ? (
          <View style={pickerStyles.option}>
            <Text style={pickerStyles.placeholder}>{emptyLabel}</Text>
          </View>
        ) : null}
        {options.map(item => {
          const on = item.value === selected;
          return (
            <Pressable key={`${label}-${item.value}`} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: on }} onPress={() => onSelect(item.value)} style={[pickerStyles.option, on && pickerStyles.optionOn]}>
              <Text style={on ? pickerStyles.optionTextOn : pickerStyles.optionText}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function parseClock(value: string) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  return { hour: String(hour).padStart(2, '0'), minute: String(minute).padStart(2, '0'), period: match[3].toUpperCase() };
}

function clockPartsMinutes(hourText: string, minuteText: string, periodText: string) {
  let hour = Number(hourText);
  const minute = Number(minuteText);
  const period = periodText.toUpperCase();
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || minute > 59) return null;
  if (hour < 1 || hour > 12) return null;
  if (period === 'AM') hour = hour === 12 ? 0 : hour;
  else if (period === 'PM') hour = hour === 12 ? 12 : hour + 12;
  else return null;
  return hour * 60 + minute;
}

function clockValueMinutes(value?: string) {
  if (!value) return null;
  const parsed = parseClock(value);
  if (!parsed) return null;
  return clockPartsMinutes(parsed.hour, parsed.minute, parsed.period);
}

type TimeBounds = {
  min?: string;
  max?: string;
  minExclusive?: boolean;
  maxExclusive?: boolean;
  overnight?: boolean;
};

function clockAllowed(minutes: number | null, bounds: TimeBounds) {
  if (minutes == null) return false;
  const min = clockValueMinutes(bounds.min);
  const max = clockValueMinutes(bounds.max);
  if (bounds.overnight && min != null && max != null) {
    const afterStart = bounds.minExclusive ? minutes > min : minutes >= min;
    const beforeEnd = bounds.maxExclusive ? minutes < max : minutes <= max;
    return afterStart || beforeEnd;
  }
  if (min != null) {
    if (bounds.minExclusive ? minutes <= min : minutes < min) return false;
  }
  if (max != null) {
    if (bounds.maxExclusive ? minutes >= max : minutes > max) return false;
  }
  return true;
}

function timePartAllowed(
  part: 'hour' | 'minute' | 'period',
  candidate: string,
  hour: string,
  minute: string,
  period: string,
  bounds: TimeBounds,
) {
  if (!bounds.min && !bounds.max) return true;
  const hours = part === 'hour' ? [candidate] : hour ? [hour] : HOURS;
  const minutes = part === 'minute' ? [candidate] : minute ? [minute] : minuteList(minute);
  const periods = part === 'period' ? [candidate] : period ? [period] : ['AM', 'PM'];
  return hours.some(nextHour =>
    minutes.some(nextMinute =>
      periods.some(nextPeriod => clockAllowed(clockPartsMinutes(nextHour, nextMinute, nextPeriod), bounds)),
    ),
  );
}

function minuteList(current: string) {
  return current && !MINUTES.includes(current) ? [...MINUTES, current].sort() : MINUTES;
}

function parseIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.getFullYear() === Number(match[1]) ? date : null;
}

function isoFrom(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function dateLabel(value: string) {
  const date = parseIso(value);
  if (!date) return value;
  return `${date.getDate()} ${MONTHS[date.getMonth()].slice(0, 3)} ${date.getFullYear()}`;
}

export const pickerStyles = StyleSheet.create({
  field: { gap: 6, minWidth: 180, flexGrow: 1, zIndex: 1 },
  fieldOpen: { zIndex: 40 },
  label: { color: '#111111', fontSize: 13, fontWeight: '700' },
  hint: { color: '#4b5563', fontSize: 12 },
  control: { alignItems: 'center', backgroundColor: '#f8fafc', borderColor: '#d7dee8', borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 46, paddingHorizontal: 12 },
  controlOpen: { borderColor: '#1d4ed8', backgroundColor: '#ffffff' },
  controlText: { color: '#111111', fontSize: 15, fontWeight: '600' },
  placeholder: { color: '#6b7280', fontSize: 15 },
  chevron: { color: '#374151', fontSize: 12, marginLeft: 8 },
  disabled: { opacity: 0.7 },
  panel: { backgroundColor: '#ffffff', borderColor: '#d7dee8', borderRadius: 12, borderWidth: 1, elevation: 8, marginTop: 4, overflow: 'hidden', shadowColor: '#0f172a', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 10, zIndex: 50 },
  search: { backgroundColor: '#f8fafc', borderBottomColor: '#e5e7eb', borderBottomWidth: 1, color: '#111111', fontSize: 15, minHeight: 44, paddingHorizontal: 12 },
  list: { maxHeight: 260 },
  option: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 12 },
  optionOn: { backgroundColor: '#e7eefc' },
  optionText: { color: '#111111', fontSize: 14 },
  optionTextOn: { color: '#1d4ed8', fontSize: 14, fontWeight: '700' },
  timeRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  timePart: { alignItems: 'center', backgroundColor: '#f8fafc', borderColor: '#d7dee8', borderRadius: 12, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 46, minWidth: 78, paddingHorizontal: 12 },
  colon: { color: '#111111', fontSize: 18, fontWeight: '700' },
  clear: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 8 },
  clearText: { color: '#1d4ed8', fontWeight: '700' },
  monthRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 6 },
  monthButton: { alignItems: 'center', height: 36, justifyContent: 'center', width: 36 },
  monthLabel: { color: '#111111', fontWeight: '700' },
  headerChoice: { alignItems: 'center', borderColor: '#d7dee8', borderRadius: 10, borderWidth: 1, flexDirection: 'row', minHeight: 36, paddingHorizontal: 10 },
  weekRow: { flexDirection: 'row' },
  weekLabel: { color: '#4b5563', flex: 1, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { alignItems: 'center', height: 36, justifyContent: 'center', width: '14.28%' },
  dayOn: { backgroundColor: '#1d4ed8', borderRadius: 18 },
  dayText: { color: '#111111' },
  dayTextOn: { color: '#ffffff', fontWeight: '700' },
  linkButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
  linkText: { color: '#1d4ed8', fontWeight: '700' },
  segment: { backgroundColor: '#f3f4f6', borderRadius: 12, flexDirection: 'row', padding: 3 },
  segmentItem: { alignItems: 'center', borderRadius: 10, flex: 1, justifyContent: 'center', minHeight: 40, paddingHorizontal: 8 },
  segmentOn: { backgroundColor: '#ffffff', borderColor: '#d7dee8', borderWidth: 1 },
  segmentText: { color: '#374151', fontWeight: '700' },
  segmentTextOn: { color: '#111111', fontWeight: '700' },
});
