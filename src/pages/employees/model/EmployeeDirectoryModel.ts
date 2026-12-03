import { apiFetch } from '../../../data/net/apiClient';

const API = 'http://127.0.0.1:8000';

export type DirectoryFilters = {
  q: string;
  department_id: number;
  designation: string;
  employment_type: string;
  status: string;
  shift: string;
  joined_from: string;
  joined_to: string;
  page: number;
  page_size: number;
};

export const emptyFilters: DirectoryFilters = {
  q: '',
  department_id: 0,
  designation: '',
  employment_type: '',
  status: '',
  shift: '',
  joined_from: '',
  joined_to: '',
  page: 1,
  page_size: 10,
};

export type DirectoryItem = {
  id: number;
  staff_code: string;
  name: string;
  phone: string;
  department: string;
  designation: string;
  shift: string;
  joining_date: string;
  status: string;
  display_status: string;
  photo_path: string;
  on_leave: boolean;
  leave_label: string;
};

export type DirectoryPage = {
  profile_ready: boolean;
  page: number;
  page_size: number;
  total: number;
  items: DirectoryItem[];
};

export type DirectorySummary = {
  total: number;
  present: number;
  absent: number;
  on_leave: number;
  day_off: number;
  day_off_names?: string[];
  attendance_ready: boolean;
};

export type DirectoryOptions = {
  profile_ready: boolean;
  departments: { id: number; name: string }[];
  designations: { id: number; name: string; department_id: number | null }[];
  shifts: { id: number; name: string; start_time: string; end_time: string }[];
  roles: { id: number; name: string }[];
};

export type EmployeeProfile = {
  profile_ready: boolean;
  salary_hidden: boolean;
  id: number;
  staff_code: string;
  name: string;
  phone: string;
  email: string;
  date_of_birth: string;
  gender: string;
  address: string;
  emergency_name: string;
  emergency_phone: string;
  photo_path: string;
  joining_date: string;
  employment_type: string;
  department_id: number | null;
  department: string;
  designation_id: number | null;
  designation: string;
  shift_preference: string;
  default_shift_id: number | null;
  shift_name: string;
  weekly_off: string;
  shift_effective_from: string;
  status: string;
  exit_date: string;
  login_id: string;
  login_email: string;
  login_role: string;
  login_status: string;
  pay_basis: string;
  salary_amount: number | null;
  allowances: number | null;
  documents: { doc_type: string; title: string; file_name: string }[];
  attendance: { work_date: string; status: string; check_in: string; check_out: string }[];
  status_history: { status: string; note: string; changed_at: string }[];
};

function query(schemaName: string, storeId: number, role: string, filters?: Partial<DirectoryFilters>) {
  const params = new URLSearchParams({
    schema_name: schemaName,
    store_id: String(storeId),
    role,
  });
  if (filters) {
    if (filters.q) params.set('q', filters.q);
    if (filters.department_id) params.set('department_id', String(filters.department_id));
    if (filters.designation) params.set('designation', filters.designation);
    if (filters.employment_type) params.set('employment_type', filters.employment_type);
    if (filters.status) params.set('status', filters.status);
    if (filters.shift) params.set('shift', filters.shift);
    if (filters.joined_from) params.set('joined_from', filters.joined_from);
    if (filters.joined_to) params.set('joined_to', filters.joined_to);
    if (filters.page) params.set('page', String(filters.page));
    if (filters.page_size) params.set('page_size', String(filters.page_size));
  }
  return params.toString();
}

async function readJson<T>(url: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) {
    let detail = 'Could not load employees.';
    try {
      const body = await response.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      detail = 'Could not load employees.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export function loadDirectorySummary(schemaName: string, storeId: number) {
  return readJson<DirectorySummary>(`${API}/employees/directory/summary?${query(schemaName, storeId, '')}`);
}

export function loadDirectory(schemaName: string, storeId: number, filters: DirectoryFilters) {
  return readJson<DirectoryPage>(`${API}/employees/directory?${query(schemaName, storeId, '', filters)}`);
}

/** One fetch of the full directory. Filters and paging happen on the device. */
export async function loadDirectoryCatalog(schemaName: string, storeId: number): Promise<DirectoryPage> {
  const pageSize = 50;
  const first = await loadDirectory(schemaName, storeId, { ...emptyFilters, page: 1, page_size: pageSize });
  const items = [...first.items];
  const pages = Math.max(1, Math.ceil(first.total / pageSize));
  for (let page = 2; page <= pages; page += 1) {
    const next = await loadDirectory(schemaName, storeId, { ...emptyFilters, page, page_size: pageSize });
    items.push(...next.items);
  }
  return {
    profile_ready: first.profile_ready,
    page: 1,
    page_size: pageSize,
    total: items.length,
    items,
  };
}

export function filterDirectoryItems(items: DirectoryItem[], filters: DirectoryFilters): DirectoryItem[] {
  const q = filters.q.trim().toLowerCase();
  const designation = filters.designation.trim().toLowerCase();
  const status = filters.status.trim().toLowerCase();
  const shift = filters.shift.trim().toLowerCase();
  return items.filter(item => {
    if (q) {
      const haystack = `${item.name} ${item.staff_code} ${item.phone}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (designation && item.designation.trim().toLowerCase() !== designation) return false;
    if (status === 'inactive') {
      if (!['inactive', 'deactivated'].includes(item.status.trim().toLowerCase())) return false;
    } else if (status && item.status.trim().toLowerCase() !== status) {
      return false;
    }
    if (shift === 'rotational') {
      if (!item.shift.toLowerCase().includes('rotational')) return false;
    } else if (shift && item.shift.trim().toLowerCase() !== shift) {
      return false;
    }
    const joined = (item.joining_date || '').slice(0, 10);
    if (filters.joined_from && joined && joined < filters.joined_from) return false;
    if (filters.joined_to && joined && joined > filters.joined_to) return false;
    return true;
  });
}

export function loadDirectoryOptions(schemaName: string, storeId: number) {
  return readJson<DirectoryOptions>(`${API}/employees/directory/options?${query(schemaName, storeId, '')}`);
}

export function loadEmployee(schemaName: string, storeId: number, staffId: number, role: string) {
  return readJson<EmployeeProfile>(`${API}/employees/directory/${staffId}?${query(schemaName, storeId, role)}`);
}

export type AttendanceCalendarDay = {
  work_date: string;
  day: number;
  kind: string;
  label: string;
  shift: string;
  status: string;
  check_in: string;
  check_out: string;
  holiday: string;
  on_leave: boolean;
  day_off: boolean;
};

export type MonthIncome = {
  month: string;
  month_label: string;
  period_start: string;
  period_end: string;
  salary_hidden: boolean;
  salary: number;
  ot_pay: number;
  total_income: number;
  deductions: number;
  net: number;
  has_structure: boolean;
};

export type AttendanceCalendar = {
  ready: boolean;
  message: string;
  staff_id: number;
  name: string;
  joining_date?: string;
  month: string;
  month_label: string;
  counts: Record<string, number>;
  days: AttendanceCalendarDay[];
  income?: MonthIncome;
};

export function loadAttendanceCalendar(schemaName: string, storeId: number, staffId: number, month: string, role = '') {
  const params = new URLSearchParams({
    schema_name: schemaName,
    store_id: String(storeId),
    role,
  });
  if (month) params.set('month', month);
  return readJson<AttendanceCalendar>(`${API}/employees/directory/${staffId}/attendance-calendar?${params.toString()}`);
}

export type AttendanceDaySummary = {
  ready: boolean;
  message: string;
  work_date: string;
  work_label: string;
  branch_created_date?: string;
  total: number;
  present: number;
  late: number;
  absent: number;
  on_leave: number;
  day_off: number;
  unmarked: number;
  holiday: string;
  present_names: string[];
  late_names: string[];
  absent_names: string[];
  leave_names: string[];
};

export function loadAttendanceDaySummary(schemaName: string, storeId: number, workDate: string) {
  const params = new URLSearchParams({
    schema_name: schemaName,
    store_id: String(storeId),
    work_date: workDate,
  });
  return readJson<AttendanceDaySummary>(`${API}/employees/attendance/day-summary?${params.toString()}`);
}

async function fetchSave(path: string, schemaName: string, storeId: number, role: string, body: Record<string, unknown>) {
  const response = await apiFetch(`${API}${path}?${query(schemaName, storeId, role)}`, {
    method: path.endsWith('directory') ? 'POST' : 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let detail = 'Could not save this employee.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not save this employee.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<EmployeeProfile>;
}

export function saveNewEmployee(schemaName: string, storeId: number, role: string, body: Record<string, unknown>) {
  return fetchSave('/employees/directory', schemaName, storeId, role, body);
}

export function saveExistingEmployee(schemaName: string, storeId: number, role: string, staffId: number, body: Record<string, unknown>) {
  return fetchSave(`/employees/directory/${staffId}`, schemaName, storeId, role, body);
}

export async function updateEmployeeDefaultShift(
  schemaName: string,
  storeId: number,
  staffId: number,
  defaultShiftId: number | null,
  shiftPreference = '',
) {
  const response = await apiFetch(`${API}/employees/directory/${staffId}/default-shift?${query(schemaName, storeId, '')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      default_shift_id: defaultShiftId,
      shift_preference: shiftPreference || (defaultShiftId ? 'fixed' : 'flexible'),
    }),
  });
  if (!response.ok) {
    let detail = 'Could not update the default shift.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not update the default shift.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<EmployeeProfile>;
}

export async function setEmployeeAccess(
  schemaName: string,
  storeId: number,
  role: string,
  staffId: number,
  body: { action: 'create' | 'grant' | 'revoke'; email?: string; password?: string; role?: string },
) {
  const response = await apiFetch(`${API}/employees/directory/${staffId}/access?${query(schemaName, storeId, role)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let detail = 'Could not update login access.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not update login access.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<EmployeeProfile>;
}

export async function deactivateEmployee(schemaName: string, storeId: number, staffId: number) {
  const response = await apiFetch(`${API}/employees/directory/${staffId}/deactivate?${query(schemaName, storeId, '')}`, {
    method: 'POST',
  });
  if (!response.ok) {
    let detail = 'Could not deactivate this employee.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not deactivate this employee.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<{ id: number; status: string }>;
}

export function exportDirectory(schemaName: string, storeId: number, filters: DirectoryFilters, ids: number[] = []) {
  const extra = ids.length ? `&ids=${ids.join(',')}` : '';
  return readJson<{ path: string; rows: number }>(`${API}/employees/directory/export?${query(schemaName, storeId, '', filters)}${extra}`);
}

export async function updateEmployeeStatuses(schemaName: string, storeId: number, ids: number[], status: string) {
  const response = await apiFetch(`${API}/employees/directory/status?${query(schemaName, storeId, '')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, status }),
  });
  if (!response.ok) {
    let detail = 'Could not update these employees.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not update these employees.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<{ updated: number; status: string }>;
}

export async function pickEmployeePhoto() {
  const response = await fetch(`${API}/inventory/pick-image`, { method: 'POST' });
  if (!response.ok) {
    throw new Error('Could not open the image folder.');
  }
  const body = await response.json();
  return typeof body.path === 'string' ? body.path : '';
}
