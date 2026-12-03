import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { employeeKey, refreshEmployees } from '../../../data/net/queryClient';
import {
  loadActivity,
  loadAttendanceToday,
  loadDepartments,
  loadHeadcount,
  loadLeaveToday,
  loadUpcomingShifts,
  loadWeek,
  type ActivityRow,
  type DepartmentRow,
  type UpcomingShift,
  type WeekDay,
} from '../model/EmployeeDashboardModel';
import { loadDirectorySummary } from '../model/EmployeeDirectoryModel';

export type CountSlot = {
  loading: boolean;
  ready: boolean;
  value: number | null;
  message: string;
};

export type ListSlot<T> = {
  loading: boolean;
  ready: boolean;
  items: T[];
  message: string;
};

const loadingCount = (): CountSlot => ({ loading: true, ready: true, value: null, message: '' });
const loadingList = <T,>(): ListSlot<T> => ({ loading: true, ready: true, items: [], message: '' });
const blockedCount = (): CountSlot => ({ loading: false, ready: false, value: null, message: 'Open a store to load employee management.' });
const blockedList = <T,>(): ListSlot<T> => ({ loading: false, ready: false, items: [], message: 'Open a store to load employee management.' });

function failedCount(error: unknown): CountSlot {
  const message = error instanceof Error ? error.message : 'Could not load this section.';
  return { loading: false, ready: false, value: null, message };
}

function failedList<T>(error: unknown): ListSlot<T> {
  const message = error instanceof Error ? error.message : 'Could not load this section.';
  return { loading: false, ready: false, items: [], message };
}

function countSlot<T extends { ready: boolean; message: string }>(blocked: boolean, query: UseQueryResult<T>, pick: (result: T) => number): CountSlot {
  if (blocked) return blockedCount();
  if (query.isPending) return loadingCount();
  if (query.isError || !query.data) return failedCount(query.error);
  return { loading: false, ready: query.data.ready, value: query.data.ready ? pick(query.data) : null, message: query.data.message };
}

function listSlot<T extends { ready: boolean; message: string }, Item>(blocked: boolean, query: UseQueryResult<T>, pick: (result: T) => Item[]): ListSlot<Item> {
  if (blocked) return blockedList();
  if (query.isPending) return loadingList();
  if (query.isError || !query.data) return failedList(query.error);
  return { loading: false, ready: query.data.ready, items: query.data.ready ? pick(query.data) : [], message: query.data.message };
}

export function useEmployeeDashboard(schemaName: string, storeId: number) {
  const blocked = !storeId;
  const [headcount, attendance, leave, summary, shiftsQuery, weekQuery, departmentsQuery, activityQuery] = useQueries({
    queries: [
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'headcount'), queryFn: () => loadHeadcount(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'attendance'), queryFn: () => loadAttendanceToday(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'leave'), queryFn: () => loadLeaveToday(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'directory', 'summary'), queryFn: () => loadDirectorySummary(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'shifts'), queryFn: () => loadUpcomingShifts(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'week'), queryFn: () => loadWeek(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'departments'), queryFn: () => loadDepartments(schemaName, storeId), enabled: !blocked },
      { queryKey: employeeKey(schemaName, storeId, 'dashboard', 'activity'), queryFn: () => loadActivity(schemaName, storeId), enabled: !blocked },
    ],
  });

  const dayOffFromSummary = (() => {
    if (blocked) return blockedCount();
    if (summary.isPending) return loadingCount();
    if (summary.isError || !summary.data) return failedCount(summary.error);
    if (!summary.data.attendance_ready) {
      return { loading: false, ready: false, value: null as number | null, message: 'Day-off counts need the employee tables.' };
    }
    return { loading: false, ready: true, value: Number(summary.data.day_off || 0), message: '' };
  })();

  return {
    total: countSlot(blocked, headcount, result => result.total),
    present: countSlot(blocked, attendance, result => result.present),
    absent: countSlot(blocked, attendance, result => result.absent),
    absentNames: !blocked && attendance.data?.ready ? attendance.data.absent_names || [] : [],
    dayOff: dayOffFromSummary,
    dayOffNames: !blocked && summary.data?.attendance_ready ? summary.data.day_off_names || [] : [],
    onLeave: countSlot(blocked, leave, result => result.on_leave),
    leaveNames: !blocked && leave.data?.ready ? leave.data.names || [] : [],
    shifts: listSlot<Awaited<ReturnType<typeof loadUpcomingShifts>>, UpcomingShift>(blocked, shiftsQuery, result => result.items),
    week: listSlot<Awaited<ReturnType<typeof loadWeek>>, WeekDay>(blocked, weekQuery, result => result.days),
    departmentList: listSlot<Awaited<ReturnType<typeof loadDepartments>>, DepartmentRow>(blocked, departmentsQuery, result => result.items),
    activity: listSlot<Awaited<ReturnType<typeof loadActivity>>, ActivityRow>(blocked, activityQuery, result => result.items),
    reload: () => { void refreshEmployees(schemaName, storeId); },
  };
}
