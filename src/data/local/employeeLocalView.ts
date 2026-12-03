import { readRows, writeCache } from './database';
import type { CacheRow } from './schemas';

type Json = Record<string, unknown>;

function text(value: unknown) {
  return value == null ? '' : String(value);
}

function pathId(pathname: string) {
  const match = pathname.match(/\/(-?\d+)(?:\/|$)/);
  return match ? Number(match[1]) : null;
}

function parseCache(row: CacheRow) {
  if (!row.id.startsWith('GET ')) return null;
  let cached: URL;
  try {
    cached = new URL(row.id.slice(4));
  } catch {
    return null;
  }
  let data: Json;
  try {
    data = JSON.parse(row.body) as Json;
  } catch {
    return null;
  }
  return { cached, data };
}

function sameStore(request: URL, cached: URL) {
  return request.searchParams.get('store_id') === cached.searchParams.get('store_id')
    && request.searchParams.get('schema_name') === cached.searchParams.get('schema_name');
}

function upsertById(items: Json[], item: Json) {
  const index = items.findIndex(row => row.id === item.id);
  if (index >= 0) {
    items[index] = { ...items[index], ...item };
    return false;
  }
  items.unshift(item);
  return true;
}

function employeeName(request: URL, staffId: number) {
  for (const row of readRows<CacheRow>('HttpCache')) {
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    if (parsed.cached.pathname.replace(/\/$/, '') !== '/employees/directory') continue;
    const items = Array.isArray(parsed.data.items) ? parsed.data.items as Json[] : [];
    const match = items.find(item => Number(item.id) === staffId);
    if (match) return { name: text(match.name), staff_code: text(match.staff_code) };
  }
  return { name: '', staff_code: '' };
}

function addDays(iso: string, count: number) {
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  parsed.setDate(parsed.getDate() + count);
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${parsed.getFullYear()}-${month}-${day}`;
}

function weekdayOff(pattern: string, iso: string) {
  const weeklyOff = pattern.trim().toLowerCase();
  if (!weeklyOff) return false;
  const parsed = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  const full = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][parsed.getDay()];
  const short = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][parsed.getDay()];
  return weeklyOff.includes(full) || weeklyOff.includes(short);
}

function rosterDays(data: Json) {
  return Array.isArray(data.days) ? data.days as Json[] : [];
}

function rosterIncludes(data: Json, iso: string) {
  const days = rosterDays(data);
  if (days.length === 0) return false;
  return days.some(day => text(day.date) === iso);
}

function employeeOff(data: Json, staffId: number, iso: string) {
  const employees = Array.isArray(data.employees) ? data.employees as Json[] : [];
  const person = employees.find(item => Number(item.id) === staffId);
  return weekdayOff(text(person?.weekly_off), iso);
}

function putRosterCell(cells: Json[], next: Json) {
  const index = cells.findIndex(cell => Number(cell.staff_id) === Number(next.staff_id) && text(cell.work_date) === text(next.work_date));
  if (index >= 0) cells[index] = { ...cells[index], ...next };
  else cells.push(next);
}

function shiftName(request: URL, shiftId: number) {
  for (const row of readRows<CacheRow>('HttpCache')) {
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    if (parsed.cached.pathname.replace(/\/$/, '') !== '/employees/shifts') continue;
    const items = Array.isArray(parsed.data.items) ? parsed.data.items as Json[] : [];
    const match = items.find(item => Number(item.id) === shiftId);
    if (match) return text(match.name);
  }
  return '';
}

function readAttendanceStatuses(request: URL, workDate: string) {
  const statuses = new Map<number, string>();
  for (const row of readRows<CacheRow>('HttpCache')) {
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    if (parsed.cached.pathname.replace(/\/$/, '') !== '/employees/attendance') continue;
    if (parsed.cached.searchParams.get('work_date') !== workDate) continue;
    const rows = Array.isArray(parsed.data.rows) ? parsed.data.rows as Json[] : [];
    rows.forEach(item => {
      statuses.set(Number(item.staff_id), text(item.status));
    });
  }
  return statuses;
}

function patchList(
  cachePath: string,
  requestPath: string,
  method: string,
  body: Json,
  id: number | null,
  data: Json,
  cached: URL,
  fresh: boolean,
  previousStatuses?: Map<number, string>,
) {
  if (requestPath === '/employees/directory' && method === 'POST' && cachePath === '/employees/directory' && id != null) {
    const page = Number(cached.searchParams.get('page') || '1');
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    data.items = items;
    const added = page <= 1 && upsertById(items, {
      id,
      staff_code: text(body.staff_code) || 'New',
      name: text(body.name),
      phone: text(body.phone),
      department: '',
      designation: text(body.designation),
      shift: '',
      joining_date: text(body.joining_date),
      status: text(body.status) || 'active',
      display_status: text(body.status) || 'Active',
      photo_path: text(body.photo_path),
      on_leave: false,
      leave_label: '',
    });
    if (added) data.total = Number(data.total || 0) + 1;
    return true;
  }
  if (fresh && requestPath === '/employees/directory' && method === 'POST' && cachePath === '/employees/directory/summary') {
    data.total = Number(data.total || 0) + 1;
    return true;
  }
  const directoryId = pathId(requestPath);
  if (method === 'PUT' && requestPath.startsWith('/employees/directory/') && cachePath === '/employees/directory' && directoryId != null) {
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    const current = items.find(item => Number(item.id) === directoryId);
    if (!current) return false;
    Object.assign(current, {
      name: text(body.name || current.name),
      phone: text(body.phone ?? current.phone),
      designation: text(body.designation ?? current.designation),
      joining_date: text(body.joining_date ?? current.joining_date),
      status: text(body.status || current.status),
      display_status: text(body.status || current.display_status),
      photo_path: text(body.photo_path ?? current.photo_path),
    });
    return true;
  }
  if (requestPath.endsWith('/deactivate') && requestPath.includes('/directory/') && cachePath === '/employees/directory' && directoryId != null) {
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    const current = items.find(item => Number(item.id) === directoryId);
    if (!current) return false;
    current.status = 'inactive';
    current.display_status = 'Inactive';
    return true;
  }
  if (requestPath === '/employees/directory/status' && cachePath === '/employees/directory') {
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    let changed = false;
    items.forEach(item => {
      if (!ids.includes(Number(item.id))) return;
      item.status = text(body.status);
      item.display_status = text(body.status);
      changed = true;
    });
    return changed;
  }
  if (requestPath === '/employees/shifts' && method === 'POST' && cachePath === '/employees/shifts' && id != null) {
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    data.items = items;
    const added = upsertById(items, {
      id,
      name: text(body.name),
      code: text(body.code),
      color: text(body.color),
      time_label: `${text(body.start_time)} – ${text(body.end_time)}`,
      ends_next_day: Boolean(body.ends_next_day),
      detail: text(body.description),
      is_active: body.is_active !== false,
      assigned: 0,
      applies_from: '',
    });
    return added || true;
  }
  if (requestPath === '/employees/shifts' && method === 'POST' && cachePath === '/employees/directory/options' && id != null) {
    const shifts = Array.isArray(data.shifts) ? data.shifts as Json[] : [];
    data.shifts = shifts;
    upsertById(shifts, {
      id,
      name: text(body.name),
      start_time: text(body.start_time),
      end_time: text(body.end_time),
    });
    return true;
  }
  if (requestPath === '/employees/shifts' && method === 'POST' && cachePath === '/employees/roster' && id != null) {
    const shifts = Array.isArray(data.shifts) ? data.shifts as Json[] : [];
    data.shifts = shifts;
    upsertById(shifts, {
      id,
      name: text(body.name),
      code: text(body.code),
      time_label: `${text(body.start_time)} – ${text(body.end_time)}`,
    });
    return true;
  }
  if (fresh && requestPath === '/employees/shifts' && method === 'POST' && cachePath === '/employees/shifts/summary') {
    data.total = Number(data.total || 0) + 1;
    if (body.is_active !== false) data.active = Number(data.active || 0) + 1;
    return true;
  }
  if (method === 'PUT' && requestPath.startsWith('/employees/shifts/') && cachePath === '/employees/shifts' && directoryId != null) {
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    const current = items.find(item => Number(item.id) === directoryId);
    if (!current) return false;
    Object.assign(current, {
      name: text(body.name || current.name),
      code: text(body.code ?? current.code),
      color: text(body.color ?? current.color),
      time_label: `${text(body.start_time || '')} – ${text(body.end_time || '')}`,
      ends_next_day: Boolean(body.ends_next_day),
      detail: text(body.description ?? current.detail),
      is_active: body.is_active !== false,
    });
    return true;
  }
  if (/\/employees\/shifts\/-?\d+\/(activate|deactivate)$/.test(requestPath) && cachePath === '/employees/shifts' && directoryId != null) {
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    const current = items.find(item => Number(item.id) === directoryId);
    if (!current) return false;
    current.is_active = requestPath.endsWith('/activate');
    return true;
  }
  if (requestPath === '/employees/leave/requests' && cachePath === '/employees/leave' && id != null) {
    const requests = Array.isArray(data.requests) ? data.requests as Json[] : [];
    data.requests = requests;
    const person = employeeName(cached, Number(body.staff_id || 0));
    const start = text(body.start_date);
    const end = text(body.end_date);
    const startTime = Date.parse(start);
    const endTime = Date.parse(end);
    const days = Number.isFinite(startTime) && Number.isFinite(endTime)
      ? Math.max(1, Math.round((endTime - startTime) / 86400000) + 1)
      : 1;
    const added = upsertById(requests, {
      id,
      name: person.name,
      staff_code: person.staff_code,
      leave_type: 'Leave',
      start_date: start,
      end_date: end,
      days,
      reason: '',
      status: 'pending',
    });
    if (added) data.pending = Number(data.pending || 0) + 1;
    return true;
  }
  if (requestPath === '/employees/attendance/punch' && cachePath === '/employees/attendance') {
    if (cached.searchParams.get('work_date') !== text(body.work_date)) return false;
    const rows = Array.isArray(data.rows) ? data.rows as Json[] : [];
    const current = rows.find(row => Number(row.staff_id) === Number(body.staff_id));
    if (!current) return false;
    const event = text(body.event_type);
    if (event === 'in') current.check_in = text(body.at || current.check_in);
    if (event === 'out') current.check_out = text(body.at || current.check_out);
    current.status = 'Present';
    return true;
  }
  if ((requestPath === '/employees/attendance/correct' || requestPath === '/employees/attendance/absent') && cachePath === '/employees/attendance') {
    if (cached.searchParams.get('work_date') !== text(body.work_date)) return false;
    const rows = Array.isArray(data.rows) ? data.rows as Json[] : [];
    const current = rows.find(row => Number(row.staff_id) === Number(body.staff_id));
    if (!current) return false;
    if (requestPath.endsWith('/absent')) {
      current.status = 'Absent';
      return true;
    }
    current.check_in = text(body.check_in || current.check_in);
    current.check_out = text(body.check_out || current.check_out);
    current.status = 'Present';
    return true;
  }
  if (requestPath === '/employees/attendance/mark' && cachePath === '/employees/attendance') {
    if (cached.searchParams.get('work_date') !== text(body.work_date)) return false;
    const rows = Array.isArray(data.rows) ? data.rows as Json[] : [];
    const marks = Array.isArray(body.marks) ? body.marks as Json[] : [];
    let changed = false;
    let present = 0;
    let absent = 0;
    marks.forEach(mark => {
      const current = rows.find(row => Number(row.staff_id) === Number(mark.staff_id));
      if (!current) return;
      const status = text(mark.status).toLowerCase();
      if (status !== 'present' && status !== 'absent') return;
      current.status = status === 'present' ? 'Present' : 'Absent';
      changed = true;
    });
    rows.forEach(row => {
      const status = text(row.status).toLowerCase();
      if (status === 'present' || status === 'late' || status === 'incomplete' || status === 'on_break') present += 1;
      if (status === 'absent') absent += 1;
    });
    data.counts = { ...(typeof data.counts === 'object' && data.counts ? data.counts as Json : {}), present, absent };
    return changed;
  }
  if (requestPath === '/employees/roster/assign' && cachePath === '/employees/roster') {
    const cells = Array.isArray(data.cells) ? data.cells as Json[] : [];
    data.cells = cells;
    const staffId = Number(body.staff_id || 0);
    const workDate = text(body.work_date);
    const shiftId = body.shift_id == null ? null : Number(body.shift_id);
    const assigningShift = Boolean(shiftId) && !body.weekly_off && !body.clear;
    const dates = [workDate];
    if (!body.clear) {
      const nextDate = addDays(workDate, 7);
      if (!(assigningShift && employeeOff(data, staffId, nextDate))) dates.push(nextDate);
    }
    const label = body.weekly_off ? 'Weekly off' : shiftName(cached, Number(shiftId || 0)) || 'Shift';
    let changed = false;
    dates.forEach(date => {
      if (!rosterIncludes(data, date)) return;
      putRosterCell(cells, {
        staff_id: staffId,
        work_date: date,
        shift_id: body.clear || body.weekly_off ? null : shiftId,
        weekly_off: Boolean(body.weekly_off),
        status: 'draft',
        note: text(body.note),
        label: body.clear ? '' : label,
      });
      changed = true;
    });
    return changed;
  }
  if (requestPath === '/employees/roster/fill' && cachePath === '/employees/roster') {
    const week = text(body.week);
    const start = text(data.week_start);
    if (start !== week && start !== addDays(week, 7)) return false;
    const cells = Array.isArray(data.cells) ? data.cells as Json[] : [];
    data.cells = cells;
    const employees = Array.isArray(data.employees) ? data.employees as Json[] : [];
    const shiftId = Number(body.shift_id || 0);
    const shiftLabel = text(body.shift_name) || shiftName(cached, shiftId) || 'Shift';
    employees.forEach(person => {
      rosterDays(data).forEach(day => {
        const date = text(day.date);
        const existing = cells.find(cell => Number(cell.staff_id) === Number(person.id) && text(cell.work_date) === date);
        const status = text(existing?.status);
        if (status === 'leave' || status === 'holiday') return;
        const off = weekdayOff(text(person.weekly_off), date);
        putRosterCell(cells, {
          staff_id: Number(person.id),
          work_date: date,
          shift_id: off ? null : shiftId,
          weekly_off: off,
          status: 'draft',
          note: '',
          label: off ? 'Weekly off' : shiftLabel,
        });
      });
    });
    return true;
  }
  if (requestPath === '/employees/roster/publish' && cachePath === '/employees/roster') {
    if (text(body.week) && text(data.week_start) && text(body.week) !== text(data.week_start)) return false;
    const cells = Array.isArray(data.cells) ? data.cells as Json[] : [];
    let changed = false;
    cells.forEach(cell => {
      if (text(cell.status).toLowerCase() !== 'draft') return;
      cell.status = 'published';
      changed = true;
    });
    return changed;
  }
  if (requestPath === '/employees/holidays' && method === 'POST' && cachePath === '/employees/holidays' && id != null) {
    const holidays = Array.isArray(data.holidays) ? data.holidays as Json[] : [];
    data.holidays = holidays;
    upsertById(holidays, {
      id,
      name: text(body.name),
      holiday_date: text(body.holiday_date),
      kind: text(body.kind),
      is_paid: body.is_paid !== false,
      notes: text(body.notes),
      is_active: true,
    });
    return true;
  }
  if (requestPath.endsWith('/deactivate') && requestPath.includes('/holidays/') && cachePath === '/employees/holidays' && directoryId != null) {
    const holidays = Array.isArray(data.holidays) ? data.holidays as Json[] : [];
    const current = holidays.find(item => Number(item.id) === directoryId);
    if (!current) return false;
    current.is_active = false;
    return true;
  }
  if (requestPath === '/employees/holidays/weekly-off' && cachePath === '/employees/holidays') {
    const patterns = Array.isArray(data.patterns) ? data.patterns as Json[] : [];
    const current = patterns.find(item => Number(item.id) === Number(body.staff_id));
    if (!current) return false;
    current.weekly_off = text(body.weekly_off);
    return true;
  }
  if (requestPath === '/employees/holidays/exceptions' && cachePath === '/employees/holidays') {
    const exceptions = Array.isArray(data.exceptions) ? data.exceptions as Json[] : [];
    data.exceptions = exceptions;
    exceptions.unshift({
      staff_id: Number(body.staff_id || 0),
      work_date: text(body.work_date),
      is_off: Boolean(body.is_off),
      reason: text(body.reason),
    });
    return true;
  }
  if (requestPath === '/employees/documents' && cachePath === '/employees/documents' && id != null) {
    const items = Array.isArray(data.items) ? data.items as Json[] : [];
    data.items = items;
    const person = employeeName(cached, Number(body.staff_id || 0));
    upsertById(items, {
      id,
      name: person.name,
      staff_code: person.staff_code,
      doc_type: text(body.doc_type),
      title: text(body.title),
      issue_date: '',
      expiry_date: text(body.expiry_date),
      status: 'saved',
    });
    return true;
  }
  if (requestPath === '/employees/payroll/runs' && cachePath === '/employees/payroll' && id != null) {
    const runs = Array.isArray(data.runs) ? data.runs as Json[] : [];
    data.runs = runs;
    upsertById(runs, {
      id,
      period_start: text(body.period_start),
      period_end: text(body.period_end),
      status: 'draft',
      note: '',
    });
    return true;
  }
  if (requestPath === '/employees/settings/values' && cachePath === '/employees/settings') {
    const settings = data.settings && typeof data.settings === 'object' ? data.settings as Json : {};
    settings[text(body.key)] = text(body.value);
    data.settings = settings;
    return true;
  }
  if (requestPath === '/employees/settings/departments' && cachePath === '/employees/settings' && id != null) {
    const departments = Array.isArray(data.departments) ? data.departments as Json[] : [];
    data.departments = departments;
    upsertById(departments, { id, name: text(body.name) });
    return true;
  }
  if (requestPath === '/employees/settings/designations' && cachePath === '/employees/settings' && id != null) {
    const designations = Array.isArray(data.designations) ? data.designations as Json[] : [];
    data.designations = designations;
    upsertById(designations, { id, name: text(body.name), department_id: null });
    return true;
  }
  return false;
}

function recomputeSummaryCards(request: URL, workDate: string) {
  let present = 0;
  let absent = 0;
  for (const row of readRows<CacheRow>('HttpCache')) {
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    if (parsed.cached.pathname.replace(/\/$/, '') !== '/employees/attendance') continue;
    if (parsed.cached.searchParams.get('work_date') !== workDate) continue;
    const rows = Array.isArray(parsed.data.rows) ? parsed.data.rows as Json[] : [];
    rows.forEach(item => {
      const status = text(item.status).toLowerCase();
      if (['present', 'late', 'incomplete', 'on_break', 'on break'].includes(status)) present += 1;
      if (status === 'absent') absent += 1;
    });
  }
  for (const row of readRows<CacheRow>('HttpCache')) {
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    if (parsed.cached.pathname.replace(/\/$/, '') !== '/employees/directory/summary') continue;
    parsed.data.present = present;
    parsed.data.absent = absent;
    parsed.data.attendance_ready = true;
    writeCache(row.id, row.status || 200, JSON.stringify(parsed.data));
  }
}

/** Reflect a queued employee change in the saved screens immediately. */
export function applyEmployeeLocalChange(requestUrl: string, method: string, bodyText: string, localId: number | null, fresh = true, onlyCacheId = '') {
  let body: Json = {};
  try {
    body = bodyText ? JSON.parse(bodyText) as Json : {};
  } catch {
    body = {};
  }
  const request = new URL(requestUrl);
  const requestPath = request.pathname.replace(/\/$/, '');
  const previousStatuses = requestPath === '/employees/attendance/mark'
    ? readAttendanceStatuses(request, text(body.work_date))
    : undefined;
  for (const row of readRows<CacheRow>('HttpCache')) {
    if (onlyCacheId && row.id !== onlyCacheId) continue;
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    const cachePath = parsed.cached.pathname.replace(/\/$/, '');
    if (patchList(cachePath, requestPath, method, body, localId, parsed.data, parsed.cached, fresh, previousStatuses)) {
      writeCache(row.id, row.status || 200, JSON.stringify(parsed.data));
    }
  }
  if (requestPath === '/employees/attendance/mark' && !onlyCacheId) {
    recomputeSummaryCards(request, text(body.work_date));
  }
}

/** Drop a row that was saved only on this device and then removed before sync. */
export function removeEmployeeLocalChange(requestUrl: string, localId: number) {
  const request = new URL(requestUrl);
  for (const row of readRows<CacheRow>('HttpCache')) {
    const parsed = parseCache(row);
    if (!parsed || !sameStore(request, parsed.cached)) continue;
    let changed = false;
    (['items', 'requests', 'holidays', 'runs'] as const).forEach(key => {
      const list = parsed.data[key];
      if (!Array.isArray(list)) return;
      const next = (list as Json[]).filter(item => Number(item.id) !== localId);
      if (next.length !== list.length) {
        parsed.data[key] = next;
        if (key === 'items' && typeof parsed.data.total === 'number') parsed.data.total = Math.max(0, parsed.data.total - 1);
        if (key === 'requests' && typeof parsed.data.pending === 'number') parsed.data.pending = Math.max(0, parsed.data.pending - 1);
        changed = true;
      }
    });
    if (changed) writeCache(row.id, row.status || 200, JSON.stringify(parsed.data));
  }
}
