import { apiFetch } from '../../../data/net/apiClient';

const API = 'http://127.0.0.1:8000';

export const SHIFT_COLORS = [
  ['#1d4ed8', 'Blue'],
  ['#7c3aed', 'Purple'],
  ['#b45309', 'Amber'],
  ['#047857', 'Green'],
  ['#b91c1c', 'Red'],
  ['#0f766e', 'Teal'],
] as const;

export type ShiftBreak = {
  name: string;
  start_time: string;
  end_time: string;
  duration_minutes: string;
  is_paid: boolean;
  is_mandatory: boolean;
  is_flexible: boolean;
};

export type ShiftDraft = {
  name: string;
  code: string;
  description: string;
  color: string;
  is_active: boolean;
  start_time: string;
  end_time: string;
  ends_next_day: boolean;
  grace_minutes: string;
  early_checkin_minutes: string;
  late_checkout_minutes: string;
  min_working_hours: string;
  half_day_hours: string;
  overtime_eligible: boolean;
  overtime_after_hours: string;
  auto_absent: '' | 'yes' | 'no';
  department_ids: number[];
  designation_ids: number[];
  allow_swaps: boolean;
  require_swap_approval: boolean;
  min_rest_hours: string;
  notes: string;
  effective_from: string;
  breaks: ShiftBreak[];
};

export type ShiftListItem = {
  id: number;
  name: string;
  code: string;
  color: string;
  time_label: string;
  ends_next_day: boolean;
  detail: string;
  is_active: boolean;
  assigned: number;
  applies_from: string;
  overtime_eligible?: boolean;
  overtime_after_hours?: number;
};

export type ShiftSummary = {
  ready: boolean;
  message: string;
  total: number;
  active: number;
  inactive: number;
  assigned: number;
  assigned_ready: boolean;
  coverage: number | null;
  coverage_ready: boolean;
  changes: number;
  changes_ready: boolean;
  week_start: string;
  week_end: string;
};

export type ShiftPreview = {
  ready: boolean;
  message: string;
  week_start: string;
  week_end?: string;
  days: { date: string; label: string }[];
  people: { name: string; cells: string[] }[];
  more: number;
};

export type ShiftRecord = {
  id: number;
  name: string;
  code: string;
  description: string;
  color: string;
  start_time: string;
  end_time: string;
  ends_next_day: boolean;
  grace_minutes: number;
  early_checkin_minutes: number;
  late_checkout_minutes: number;
  min_working_hours: number;
  half_day_hours: number | null;
  overtime_eligible: boolean;
  overtime_after_hours: number;
  auto_absent: boolean | null;
  allow_swaps: boolean;
  require_swap_approval: boolean;
  min_rest_hours: number | null;
  notes: string;
  is_active: boolean;
  breaks: {
    name: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    is_paid: boolean;
    is_mandatory: boolean;
    is_flexible: boolean;
  }[];
  department_ids: number[];
  designation_ids: number[];
};

export const emptyBreak = (): ShiftBreak => ({
  name: '',
  start_time: '',
  end_time: '',
  duration_minutes: '',
  is_paid: false,
  is_mandatory: true,
  is_flexible: false,
});

export function todayIso() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

export function mondayIso(weekOffset: number) {
  const today = new Date();
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const mondayOffset = (day.getDay() + 6) % 7;
  day.setDate(day.getDate() - mondayOffset + weekOffset * 7);
  const month = String(day.getMonth() + 1).padStart(2, '0');
  const date = String(day.getDate()).padStart(2, '0');
  return `${day.getFullYear()}-${month}-${date}`;
}

export const emptyDraft = (): ShiftDraft => ({
  name: '',
  code: '',
  description: '',
  color: '#1d4ed8',
  is_active: true,
  start_time: '',
  end_time: '',
  ends_next_day: false,
  grace_minutes: '15',
  early_checkin_minutes: '30',
  late_checkout_minutes: '60',
  min_working_hours: '',
  half_day_hours: '',
  overtime_eligible: false,
  overtime_after_hours: '',
  auto_absent: '',
  department_ids: [],
  designation_ids: [],
  allow_swaps: true,
  require_swap_approval: true,
  min_rest_hours: '',
  notes: '',
  effective_from: todayIso(),
  breaks: [],
});

export function draftFromShift(shift: ShiftRecord): ShiftDraft {
  return {
    name: shift.name,
    code: shift.code,
    description: shift.description,
    color: shift.color,
    is_active: shift.is_active,
    start_time: shift.start_time,
    end_time: shift.end_time,
    ends_next_day: shift.ends_next_day,
    grace_minutes: String(shift.grace_minutes ?? 0),
    early_checkin_minutes: String(shift.early_checkin_minutes ?? 0),
    late_checkout_minutes: String(shift.late_checkout_minutes ?? 0),
    min_working_hours: shift.min_working_hours ? String(shift.min_working_hours) : '',
    half_day_hours: shift.half_day_hours == null ? '' : String(shift.half_day_hours),
    overtime_eligible: shift.overtime_eligible,
    overtime_after_hours: shift.overtime_after_hours ? String(shift.overtime_after_hours) : '',
    auto_absent: shift.auto_absent == null ? '' : shift.auto_absent ? 'yes' : 'no',
    department_ids: shift.department_ids,
    designation_ids: shift.designation_ids,
    allow_swaps: shift.allow_swaps,
    require_swap_approval: shift.require_swap_approval,
    min_rest_hours: shift.min_rest_hours == null ? '' : String(shift.min_rest_hours),
    notes: shift.notes,
    effective_from: todayIso(),
    breaks: shift.breaks.map(item => ({
      name: item.name,
      start_time: item.start_time,
      end_time: item.end_time,
      duration_minutes: item.duration_minutes ? String(item.duration_minutes) : '',
      is_paid: item.is_paid,
      is_mandatory: item.is_mandatory,
      is_flexible: item.is_flexible,
    })),
  };
}

export function clockMinutes(value: string): number | null {
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(value.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  const suffix = (match[3] || '').toUpperCase();
  if (minute > 59) return null;
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    if (suffix === 'AM') hour = hour === 12 ? 0 : hour;
    else if (hour !== 12) hour += 12;
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

export function shiftMath(draft: ShiftDraft) {
  const start = clockMinutes(draft.start_time);
  const end = clockMinutes(draft.end_time);
  if (start == null || end == null) return null;
  let span = end - start;
  if (draft.ends_next_day) {
    if (end >= start) return null;
    span = 1440 - start + end;
  } else if (span <= 0) {
    return null;
  }
  let unpaid = 0;
  let paid = 0;
  draft.breaks.forEach(item => {
    const stated = Number(item.duration_minutes);
    const begin = clockMinutes(item.start_time);
    const finish = clockMinutes(item.end_time);
    let minutes = Number.isFinite(stated) && stated > 0 ? stated : 0;
    if (begin != null && finish != null) {
      let window = finish - begin;
      if (draft.ends_next_day && finish < begin) window = finish + 1440 - begin;
      if (!item.is_flexible || !minutes) minutes = Math.max(0, window);
    }
    if (item.is_paid) paid += minutes;
    else unpaid += minutes;
  });
  return { span, unpaid, paid, working: Math.max(0, span - unpaid) };
}

function offsetOnShift(minute: number, start: number, crosses: boolean) {
  if (crosses && minute < start) return minute + 1440;
  return minute;
}

/** Client-side timing checks before save. Returns the first clear error, or "". */
export function validateShiftDraft(draft: ShiftDraft): string {
  const start = clockMinutes(draft.start_time);
  const end = clockMinutes(draft.end_time);
  if (!draft.start_time.trim() || start == null) return 'Choose a valid start time.';
  if (!draft.end_time.trim() || end == null) return 'Choose a valid end time.';
  if (draft.ends_next_day) {
    if (end >= start) {
      return 'For an overnight shift, end time must be after midnight and before the start time. Turn off Ends next day if both times are on the same day.';
    }
  } else if (end === start) {
    return 'End time cannot be the same as start time.';
  } else if (end < start) {
    return 'End time cannot be before start time. Turn on Ends next day for an overnight shift.';
  }

  const crosses = draft.ends_next_day;
  const span = crosses ? 1440 - start + end : end - start;
  const shiftEnd = start + span;
  const windows: { begin: number; finish: number; label: string }[] = [];

  for (let index = 0; index < draft.breaks.length; index += 1) {
    const item = draft.breaks[index];
    const label = item.name.trim() || `Break ${index + 1}`;
    const begin = clockMinutes(item.start_time);
    const finish = clockMinutes(item.end_time);
    const hasStart = Boolean(item.start_time.trim());
    const hasEnd = Boolean(item.end_time.trim());
    const duration = Number(item.duration_minutes);

    if (!item.is_flexible) {
      if (!hasStart || begin == null) return `${label}: choose a valid start time.`;
      if (!hasEnd || finish == null) return `${label}: choose a valid end time.`;
    } else if (hasStart !== hasEnd) {
      return `${label}: enter both start and end, or leave both empty and set a duration.`;
    } else if (!hasStart && (!Number.isFinite(duration) || duration <= 0)) {
      return `${label}: choose a duration in minutes.`;
    }

    if (begin != null && finish != null) {
      let beginAt = offsetOnShift(begin, start, crosses);
      let finishAt = offsetOnShift(finish, start, crosses);
      if (crosses && finish < begin) finishAt = finish + 1440;
      if (finishAt <= beginAt) {
        return `${label}: end time cannot be before or the same as start time.`;
      }
      if (beginAt < start || finishAt > shiftEnd) {
        return `${label}: break must sit inside the shift (${draft.start_time} – ${draft.end_time}).`;
      }
      if (item.is_flexible && Number.isFinite(duration) && duration > 0 && duration > finishAt - beginAt) {
        return `${label}: duration is longer than the time window.`;
      }
      windows.push({ begin: beginAt, finish: finishAt, label });
    }
  }

  windows.sort((a, b) => a.begin - b.begin);
  for (let index = 1; index < windows.length; index += 1) {
    if (windows[index].begin < windows[index - 1].finish) {
      return `${windows[index].label} overlaps ${windows[index - 1].label}.`;
    }
  }

  const math = shiftMath(draft);
  if (math && math.unpaid > math.span) {
    return 'Unpaid breaks are longer than the shift.';
  }
  return '';
}

export function quantityLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  const text = (minutes / 60).toFixed(1).replace(/\.0$/, '');
  return `${text} hours`;
}

function query(schemaName: string, storeId: number, extra?: Record<string, string>) {
  const params = new URLSearchParams({ schema_name: schemaName, store_id: String(storeId) });
  Object.entries(extra || {}).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  return params.toString();
}

async function readJson<T>(url: string, fallback: string): Promise<T> {
  const response = await apiFetch(url);
  if (!response.ok) {
    let detail = fallback;
    try {
      const body = await response.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      detail = fallback;
    }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

export function loadShiftSummary(schemaName: string, storeId: number, week: string) {
  return readJson<ShiftSummary>(`${API}/employees/shifts/summary?${query(schemaName, storeId, { week })}`, 'Could not load shift counts.');
}

export function loadShifts(schemaName: string, storeId: number) {
  return readJson<{ ready: boolean; message: string; items: ShiftListItem[] }>(`${API}/employees/shifts?${query(schemaName, storeId)}`, 'Could not load shifts.');
}

export function loadShiftPreview(schemaName: string, storeId: number, week: string) {
  return readJson<ShiftPreview>(`${API}/employees/shifts/preview?${query(schemaName, storeId, { week })}`, 'Could not load the schedule preview.');
}

export function loadShift(schemaName: string, storeId: number, shiftId: number) {
  return readJson<ShiftRecord>(`${API}/employees/shifts/${shiftId}?${query(schemaName, storeId)}`, 'Could not open this shift.');
}

export function loadShiftEmployees(schemaName: string, storeId: number, shiftId: number) {
  return readJson<{ ready: boolean; message: string; items: { id: number; staff_code: string; name: string; how: string }[] }>(
    `${API}/employees/shifts/${shiftId}/employees?${query(schemaName, storeId)}`,
    'Could not load assigned employees.',
  );
}

export function loadShiftHistory(schemaName: string, storeId: number, shiftId: number) {
  return readJson<{
    ready: boolean;
    message: string;
    versions: { version_no: number; effective_from: string; effective_to: string; time_label: string; note: string; unpaid_break_minutes: number; paid_break_minutes: number }[];
    events: { event: string; note: string; changed_at: string }[];
  }>(`${API}/employees/shifts/${shiftId}/history?${query(schemaName, storeId)}`, 'Could not load shift history.');
}

export function payloadFromDraft(draft: ShiftDraft, confirm: boolean) {
  return {
    ...draft,
    grace_minutes: draft.grace_minutes,
    early_checkin_minutes: draft.early_checkin_minutes,
    late_checkout_minutes: draft.late_checkout_minutes,
    min_working_hours: draft.min_working_hours,
    half_day_hours: draft.half_day_hours || null,
    overtime_after_hours: draft.overtime_after_hours,
    min_rest_hours: draft.min_rest_hours || null,
    auto_absent: draft.auto_absent === '' ? null : draft.auto_absent === 'yes',
    confirm,
    breaks: draft.breaks
      .filter(item => item.name.trim() || item.start_time.trim() || item.end_time.trim() || item.duration_minutes.trim())
      .map(item => ({
        ...item,
        duration_minutes: item.duration_minutes === '' ? 0 : Number(item.duration_minutes),
      })),
  };
}

async function send(method: 'POST' | 'PUT', url: string, body: unknown) {
  const response = await apiFetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let detail = 'Could not save this shift.';
    try {
      const text = await response.text();
      if (text) {
        try {
          const payload = JSON.parse(text);
          if (typeof payload?.detail === 'string') {
            detail = payload.detail;
          } else if (Array.isArray(payload?.detail)) {
            detail = payload.detail
              .map((item: { msg?: string }) => item?.msg)
              .filter(Boolean)
              .join(' · ') || detail;
          } else {
            detail = text;
          }
        } catch {
          detail = text;
        }
      }
    } catch {
      detail = 'Could not save this shift.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<ShiftRecord>;
}

export function saveShift(schemaName: string, storeId: number, draft: ShiftDraft, shiftId: number | null, confirm: boolean) {
  const body = payloadFromDraft(draft, confirm);
  const base = `${API}/employees/shifts`;
  if (shiftId) return send('PUT', `${base}/${shiftId}?${query(schemaName, storeId)}`, body);
  return send('POST', `${base}?${query(schemaName, storeId)}`, body);
}

export async function setShiftActive(schemaName: string, storeId: number, shiftId: number, active: boolean) {
  const action = active ? 'activate' : 'deactivate';
  const response = await apiFetch(`${API}/employees/shifts/${shiftId}/${action}?${query(schemaName, storeId)}`, { method: 'POST' });
  if (!response.ok) {
    let detail = 'Could not update this shift.';
    try {
      const payload = await response.json();
      if (payload?.detail) detail = String(payload.detail);
    } catch {
      detail = 'Could not update this shift.';
    }
    throw new Error(detail);
  }
  return response.json() as Promise<{ id: number; is_active: boolean }>;
}
