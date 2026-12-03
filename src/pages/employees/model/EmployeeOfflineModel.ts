import {
  emptyFilters,
  loadDirectory,
  loadDirectoryOptions,
  loadDirectorySummary,
  loadEmployee,
} from './EmployeeDirectoryModel';
import {
  loadActivity,
  loadAttendanceToday,
  loadBirthdays,
  loadDepartments,
  loadHeadcount,
  loadLeaveToday,
  loadUpcomingShifts,
  loadWeek,
} from './EmployeeDashboardModel';
import { employeeApi } from './OperationsModel';
import {
  loadShift,
  loadShiftEmployees,
  loadShiftHistory,
  loadShiftPreview,
  loadShifts,
  loadShiftSummary,
  mondayIso,
} from './ShiftsModel';

const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * Warms every employee-management list into the durable HTTP cache.
 * Detail records are also fetched so profiles and shift drawers remain usable offline.
 */
export async function syncEmployeeOffline(schemaName: string, storeId: number, role: string) {
  if (!schemaName || !storeId) return;
  const week = mondayIso(0);
  const today = todayIso();
  const directoryJob = loadDirectory(schemaName, storeId, { ...emptyFilters, page_size: 50 });
  const shiftsJob = loadShifts(schemaName, storeId);

  const results = await Promise.allSettled([
    directoryJob,
    shiftsJob,
    loadDirectorySummary(schemaName, storeId),
    loadDirectoryOptions(schemaName, storeId),
    loadHeadcount(schemaName, storeId),
    loadAttendanceToday(schemaName, storeId),
    loadLeaveToday(schemaName, storeId),
    loadUpcomingShifts(schemaName, storeId),
    loadBirthdays(schemaName, storeId),
    loadWeek(schemaName, storeId),
    loadDepartments(schemaName, storeId),
    loadActivity(schemaName, storeId),
    loadShiftSummary(schemaName, storeId, week),
    loadShiftPreview(schemaName, storeId, week),
    employeeApi('GET', '/employees/roster', schemaName, storeId, role, undefined, { week }),
    employeeApi('GET', '/employees/attendance', schemaName, storeId, role, undefined, { work_date: today }),
    employeeApi('GET', '/employees/leave', schemaName, storeId, role),
    employeeApi('GET', '/employees/holidays', schemaName, storeId, role),
    employeeApi('GET', '/employees/payroll', schemaName, storeId, role),
    employeeApi('GET', '/employees/documents', schemaName, storeId, role),
    employeeApi('GET', '/employees/settings', schemaName, storeId, role),
    ...['attendance', 'late', 'overtime', 'leave', 'coverage', 'payroll', 'headcount'].map(report =>
      employeeApi('GET', '/employees/reports', schemaName, storeId, role, undefined, { report }),
    ),
  ]);

  const directory = results[0].status === 'fulfilled' ? results[0].value : null;
  const shifts = results[1].status === 'fulfilled' ? results[1].value : null;
  const detailJobs: Promise<unknown>[] = [];

  if (directory) {
    const pages = Math.ceil(directory.total / directory.page_size);
    for (let page = 2; page <= pages; page += 1) {
      detailJobs.push(loadDirectory(schemaName, storeId, { ...emptyFilters, page, page_size: 50 }));
    }
    directory.items.forEach(employee => {
      detailJobs.push(loadEmployee(schemaName, storeId, employee.id, role));
    });
  }
  if (shifts?.items) {
    shifts.items.forEach(shift => {
      detailJobs.push(loadShift(schemaName, storeId, shift.id));
      detailJobs.push(loadShiftEmployees(schemaName, storeId, shift.id));
      detailJobs.push(loadShiftHistory(schemaName, storeId, shift.id));
    });
  }
  await Promise.allSettled(detailJobs);
}
