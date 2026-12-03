import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { employeeKey } from '../../../../data/net/queryClient';
import { buttonStyles } from '../../../../shared/buttonStyles';
import { loadAttendanceDaySummary } from '../../model/EmployeeDirectoryModel';
import { indicated, WorkTitle, workStyles } from '../shared/workUi';
import { attendanceHistoryStyles as styles } from '../../employeesstyles';

type AttendanceHistoryPanelProps = {
  schemaName: string;
  storeId: number;
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

function isoDate(value: Date) {
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${value.getFullYear()}-${month}-${day}`;
}

function shiftMonth(value: Date, delta: number) {
  return new Date(value.getFullYear(), value.getMonth() + delta, 1);
}

function monthKey(value: Date) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
}

function prettyDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value || '—';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

type CalendarCell = {
  key: string;
  day: number;
  inMonth: boolean;
  iso: string;
};

function buildMonthGrid(cursor: Date): CalendarCell[][] {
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
      row.push({ key: iso, day: cursorDay.getDate(), inMonth, iso });
      cursorDay.setDate(cursorDay.getDate() + 1);
    }
    weeks.push(row);
    if (cursorDay.getMonth() !== month && week >= 3) break;
  }
  return weeks;
}

function nameLine(names: string[], total: number) {
  if (!names.length) return '';
  const shown = names.slice(0, 4);
  const rest = Math.max(total - shown.length, 0);
  if (!rest) return shown.join(', ');
  return `${shown.join(', ')} and ${rest} more`;
}

export function AttendanceHistoryPanel({ schemaName, storeId }: AttendanceHistoryPanelProps) {
  const today = isoDate(new Date());
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(today);
  const [branchCreated, setBranchCreated] = useState('');
  const [nowLabel, setNowLabel] = useState(() => new Date().toLocaleString());
  const weeks = useMemo(() => buildMonthGrid(cursor), [cursor]);
  const historyStart = branchCreated || '';
  const canGoPrev = !historyStart || monthKey(cursor) > monthKey(new Date(`${historyStart}T00:00:00`));
  const canGoNext = monthKey(cursor) < monthKey(new Date());

  const summaryQuery = useQuery({
    queryKey: employeeKey(schemaName, storeId, 'attendance-day-summary', selectedDate),
    queryFn: () => loadAttendanceDaySummary(schemaName, storeId, selectedDate),
    enabled: storeId > 0 && Boolean(selectedDate) && (!historyStart || selectedDate >= historyStart),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchInterval: selectedDate === today ? 30_000 : false,
  });

  const data = summaryQuery.data ?? null;
  const loadError = summaryQuery.error instanceof Error ? summaryQuery.error.message : '';

  useEffect(() => {
    const timer = setInterval(() => setNowLabel(new Date().toLocaleString()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const next = String(data?.branch_created_date || '').slice(0, 10);
    if (!next) return;
    setBranchCreated(current => (current === next ? current : next));
    if (selectedDate < next) {
      setSelectedDate(next);
      setCursor(new Date(Number(next.slice(0, 4)), Number(next.slice(5, 7)) - 1, 1));
    }
  }, [data?.branch_created_date, selectedDate]);

  return (
    <ScrollView contentContainerStyle={workStyles.content}>
      <WorkTitle
        title="Attendance history"
        subtitle="Pick a date on the calendar to see store-wide present, absent, leave, and day-off totals."
      />
      <View style={workStyles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          disabled={!canGoPrev}
          onPress={() => canGoPrev && setCursor(current => shiftMonth(current, -1))}
          style={indicated([buttonStyles.secondary, !canGoPrev && buttonStyles.disabled])}
        >
          <Text style={[buttonStyles.secondaryText, !canGoPrev && buttonStyles.disabledText]}>Previous</Text>
        </Pressable>
        <Text style={workStyles.section}>{MONTH_NAMES[cursor.getMonth()]} {cursor.getFullYear()}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next month"
          disabled={!canGoNext}
          onPress={() => canGoNext && setCursor(current => shiftMonth(current, 1))}
          style={indicated([buttonStyles.secondary, !canGoNext && buttonStyles.disabled])}
        >
          <Text style={[buttonStyles.secondaryText, !canGoNext && buttonStyles.disabledText]}>Next</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to today"
          onPress={() => {
            setCursor(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
            setSelectedDate(today);
            void summaryQuery.refetch();
          }}
          style={indicated(buttonStyles.soft)}
        >
          <Text style={buttonStyles.softText}>Today</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh day summary"
          onPress={() => {
            void summaryQuery.refetch();
            setNowLabel(new Date().toLocaleString());
          }}
          style={indicated(buttonStyles.soft)}
        >
          <Text style={buttonStyles.softText}>{summaryQuery.isFetching ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
      </View>
      <Text style={workStyles.meta}>
        Selected {prettyDate(selectedDate)} · Live · {nowLabel}
        {historyStart ? ` · From branch created ${prettyDate(historyStart)}` : ''}
      </Text>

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
              const chosen = selectedDate === cell.iso;
              const isToday = cell.iso === today;
              const isSunday = dow === 0;
              const beforeBranch = Boolean(historyStart && cell.iso < historyStart);
              const blocked = !cell.inMonth || cell.iso > today || beforeBranch;
              return (
                <Pressable
                  key={cell.key}
                  accessibilityRole="button"
                  accessibilityLabel={prettyDate(cell.iso)}
                  accessibilityState={{ selected: chosen, disabled: blocked }}
                  disabled={blocked}
                  onPress={() => !blocked && setSelectedDate(cell.iso)}
                  style={indicated([
                    styles.calCell,
                    !cell.inMonth && styles.calOutside,
                    cell.inMonth && !blocked && styles.calInMonth,
                    isSunday && cell.inMonth && styles.calSunday,
                    isToday && styles.calToday,
                    chosen && styles.calSelected,
                    blocked && cell.inMonth && styles.calFuture,
                  ])}
                >
                  <Text
                    style={[
                      styles.calDayNum,
                      !cell.inMonth && styles.calOutsideText,
                      isToday && styles.calTodayText,
                      chosen && styles.calSelectedText,
                      blocked && cell.inMonth && styles.calFutureText,
                    ]}
                  >
                    {cell.day}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {loadError ? <Text style={workStyles.error}>{loadError}</Text> : null}
      {summaryQuery.isPending ? <Text style={workStyles.meta}>Loading day summary…</Text> : null}
      {data && !data.ready ? <Text style={workStyles.meta}>{data.message || 'Attendance tables are not ready.'}</Text> : null}

      {data?.ready ? (
        <>
          <View style={styles.summaryHead}>
            <Text style={workStyles.section}>{data.work_label || prettyDate(selectedDate)}</Text>
            {data.holiday ? <Text style={styles.holidayBadge}>Holiday · {data.holiday}</Text> : null}
          </View>
          <View style={styles.summary}>
            <SummaryCard label="Staff" value={String(data.total || 0)} tone="slate" />
            <SummaryCard label="Present" value={String(data.present || 0)} tone="green" detail={nameLine(data.present_names || [], Number(data.present || 0))} />
            <SummaryCard label="Late" value={String(data.late || 0)} tone="amber" detail={nameLine(data.late_names || [], Number(data.late || 0))} />
            <SummaryCard label="Absent" value={String(data.absent || 0)} tone="red" detail={nameLine(data.absent_names || [], Number(data.absent || 0))} />
            <SummaryCard label="On leave" value={String(data.on_leave || 0)} tone="orange" detail={nameLine(data.leave_names || [], Number(data.on_leave || 0))} />
            <SummaryCard label="Day off" value={String(data.day_off || 0)} tone="gray" />
            <SummaryCard label="Unmarked" value={String(data.unmarked || 0)} tone="blue" />
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  detail,
}: {
  label: string;
  value: string;
  tone: 'slate' | 'green' | 'amber' | 'red' | 'orange' | 'gray' | 'blue';
  detail?: string;
}) {
  const background =
    tone === 'green' ? '#e5f6ec'
      : tone === 'amber' ? '#fef3c7'
        : tone === 'red' ? '#fee2e2'
          : tone === 'orange' ? '#fff3df'
            : tone === 'gray' ? '#e5e7eb'
              : tone === 'blue' ? '#e0f2fe'
                : '#f1f5f9';
  return (
    <View style={[styles.summaryCard, { backgroundColor: background }]}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
      {detail ? <Text style={styles.summaryDetail} numberOfLines={2}>{detail}</Text> : null}
    </View>
  );
}
