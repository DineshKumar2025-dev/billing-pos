import { apiFetch } from '../../../data/net/apiClient';

const API = 'http://127.0.0.1:8000';

export type Headcount = { ready: boolean; message: string; total: number };
export type AttendanceToday = {
  ready: boolean;
  message: string;
  present: number;
  absent: number;
  absent_names: string[];
  day_off?: number;
  day_off_names?: string[];
};
export type LeaveToday = { ready: boolean; message: string; on_leave: number; names: string[] };

export type UpcomingShift = {
  employee_name: string;
  designation: string;
  work_date: string;
  shift_name: string;
  start_time: string;
  end_time: string;
};

export type UpcomingShifts = { ready: boolean; message: string; items: UpcomingShift[] };

export type WeekDay = {
  date: string;
  label: string;
  present: number;
  absent: number;
  on_leave: number;
};

export type WeekAttendance = { ready: boolean; message: string; days: WeekDay[] };
export type DepartmentRow = { name: string; count: number };
export type Departments = { ready: boolean; message: string; items: DepartmentRow[] };
export type ActivityRow = { kind: string; text: string; detail: string; at: string };
export type ActivityFeed = { ready: boolean; message: string; items: ActivityRow[] };

export type BirthdayRow = {
  employee_name: string;
  date_of_birth: string;
  next_on: string;
  days_until: number;
};

export type Birthdays = { ready: boolean; message: string; items: BirthdayRow[] };

function storeQuery(schemaName: string, storeId: number) {
  return `schema_name=${encodeURIComponent(schemaName)}&store_id=${storeId}`;
}

async function readJson<T>(path: string, schemaName: string, storeId: number): Promise<T> {
  const response = await apiFetch(`${API}${path}?${storeQuery(schemaName, storeId)}`);
  if (!response.ok) {
    let detail = 'Could not load employee data.';
    try {
      const body = await response.json();
      if (body?.detail) {
        detail = String(body.detail);
      }
    } catch {
      detail = 'Could not load employee data.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export function loadHeadcount(schemaName: string, storeId: number) {
  return readJson<Headcount>('/employees/dashboard/headcount', schemaName, storeId);
}

export function loadAttendanceToday(schemaName: string, storeId: number) {
  return readJson<AttendanceToday>('/employees/dashboard/attendance', schemaName, storeId);
}

export function loadLeaveToday(schemaName: string, storeId: number) {
  return readJson<LeaveToday>('/employees/dashboard/leave', schemaName, storeId);
}

export function loadUpcomingShifts(schemaName: string, storeId: number) {
  return readJson<UpcomingShifts>('/employees/dashboard/upcoming-shifts', schemaName, storeId);
}

export function loadBirthdays(schemaName: string, storeId: number) {
  return readJson<Birthdays>('/employees/dashboard/birthdays', schemaName, storeId);
}

export function loadWeek(schemaName: string, storeId: number) {
  return readJson<WeekAttendance>('/employees/dashboard/week', schemaName, storeId);
}

export function loadDepartments(schemaName: string, storeId: number) {
  return readJson<Departments>('/employees/dashboard/departments', schemaName, storeId);
}

export function loadActivity(schemaName: string, storeId: number) {
  return readJson<ActivityFeed>('/employees/dashboard/activity', schemaName, storeId);
}
