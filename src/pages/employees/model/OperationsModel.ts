import { apiFetch } from '../../../data/net/apiClient';

const API = 'http://127.0.0.1:8000';

function query(schemaName: string, storeId: number, role = '', extra?: Record<string, string>) {
  const params = new URLSearchParams({ schema_name: schemaName, store_id: String(storeId) });
  if (role) params.set('role', role);
  Object.entries(extra || {}).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return params.toString();
}

export async function employeeApi<T>(method: 'GET' | 'POST', path: string, schemaName: string, storeId: number, role = '', body?: unknown, extra?: Record<string, string>): Promise<T> {
  const response = await apiFetch(`${API}${path}?${query(schemaName, storeId, role, extra)}`, method === 'GET' ? undefined : {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  if (!response.ok) {
    let detail = 'Could not complete that action.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not complete that action.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export type RosterPayload = {
  ready: boolean;
  message: string;
  week_start: string;
  week_end: string;
  days: { date: string; label: string }[];
  shifts: { id: number; name: string; code: string; time_label: string }[];
  employees: { id: number; staff_code: string; name: string; weekly_off: string }[];
  cells: { staff_id: number; work_date: string; shift_id: number | null; weekly_off: boolean; status: string; note: string; label: string }[];
  conflicts: { staff_id: number; work_date: string; message: string }[];
  coverage: { scheduled: number; employees: number };
};

export type AttendancePayload = {
  ready: boolean;
  message: string;
  work_date: string;
  now?: string;
  locked?: boolean;
  counts: Record<string, number>;
  shifts?: { id: number; name: string; code: string; time_label: string; employee_count: number }[];
  rows: {
    staff_id: number;
    staff_code: string;
    name: string;
    shift_id?: number;
    shift: string;
    planned: string;
    check_in: string;
    check_out: string;
    break_minutes: number;
    net_label: string;
    late_minutes: number;
    overtime_minutes: number;
    status: string;
    punches: { event_type: string; at: string; note: string }[];
  }[];
};

export type LeavePayload = {
  ready: boolean;
  message: string;
  pending: number;
  types: { id: number; name: string; code: string; days_per_year: number; is_paid: boolean }[];
  requests: { id: number; name: string; staff_code: string; leave_type: string; start_date: string; end_date: string; days: number; reason: string; status: string }[];
  balances: { name: string; leave_type: string; year: number; allocated: number; used: number; remaining: number }[];
  employees: { id: number; staff_code: string; name: string }[];
};

export type HolidayPayload = {
  ready: boolean;
  message: string;
  holidays: { id: number; name: string; holiday_date: string; kind: string; is_paid: boolean; notes: string; is_active: boolean }[];
  patterns: { id: number; staff_code: string; name: string; weekly_off: string }[];
  exceptions: { staff_id: number; work_date: string; is_off: boolean; reason: string }[];
};

export type PayrollPayload = {
  ready: boolean;
  message: string;
  period_start?: string;
  period_end?: string;
  runs: { id: number; period_start: string; period_end: string; status: string; note: string }[];
  employees?: {
    staff_id: number;
    name: string;
    salary: number;
    ot_pay: number;
    total_income: number;
    deductions: number;
    net: number;
  }[];
  slips: {
    id: number;
    payroll_run_id: number | null;
    name: string;
    salary?: number;
    ot_pay?: number;
    gross: number;
    deductions: number;
    net: number;
    status: string;
    explanation: string;
  }[];
};

export type DocumentPayload = {
  ready: boolean;
  message: string;
  items: { id: number; name: string; staff_code: string; doc_type: string; title: string; issue_date: string; expiry_date: string; status: string }[];
  employees: { id: number; name: string }[];
};

export type ReportPayload = { ready: boolean; message: string; columns: string[]; rows: string[][] };

export type RoleAccess = {
  view_salary: boolean;
  edit_salary: boolean;
  approve_attendance: boolean;
  approve_overtime: boolean;
  approve_leave: boolean;
  generate_payroll: boolean;
  mark_salary_paid: boolean;
  view_employees: boolean;
};

export type RolePolicy = {
  id: number;
  designation_id: number | null;
  name: string;
  description: string;
  pay_basis: string;
  basic_salary: number;
  ot_min_minutes: number;
  ot_hourly_rate: number;
  ot_multiplier: number;
  ot_approval_required: boolean;
  ot_max_hours_month: number;
  late_grace_minutes: number;
  late_mark_minutes: number;
  late_review_minutes: number;
  permission_hours_month: number;
  permission_paid: boolean;
  paid_leaves_year: number;
  casual_leaves_year: number;
  sick_leaves_year: number;
  is_default: boolean;
  access: RoleAccess;
  is_active: boolean;
};

export type SettingsPayload = {
  ready: boolean;
  message: string;
  departments: { id: number; name: string }[];
  designations: { id: number; name: string; department_id: number | null }[];
  roles?: RolePolicy[];
  settings: Record<string, string>;
};
