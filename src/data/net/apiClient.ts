import { beginSyncActivity, endSyncActivity } from '../../shared/syncActivity';
import {
  clearLogin,
  enqueueOutbox,
  notifyOutbox,
  openDatabase,
  readCache,
  readLastUsername,
  readLogin,
  readOutbox,
  rememberUsername,
  removeMatchingOutbox,
  saveLogin,
  upsertRow,
  writeCache,
  deleteRow,
} from '../local/database';
import { applyEmployeeLocalChange, removeEmployeeLocalChange } from '../local/employeeLocalView';
import { queryClient } from './queryClient';

export const API = 'http://127.0.0.1:8000';

let lastCheck = 0;
let lastOnline = false;
let flushChain: Promise<void> = Promise.resolve();
const employeeRefreshes = new Map<string, Promise<void>>();
const EMPLOYEE_REQUEST_TIMEOUT_MS = 45000;
const EMPLOYEE_SYNC_DELAY_MS = 2 * 60 * 1000;
let employeeSyncTimer: ReturnType<typeof setTimeout> | null = null;

function employeeRequest(url: string) {
  return url.includes('/employees/');
}

function localTodayIso() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

/** Attendance reads and writes stay on the local calendar day. */
function attendanceDateError(url: string, method: string, sentBody = '') {
  if (!url.includes('/employees/attendance')) return '';
  // History day-summary is allowed for any past or present work date.
  if (url.includes('/employees/attendance/day-summary')) return '';
  const today = localTodayIso();
  if (method === 'GET') {
    const workDate = new URL(url).searchParams.get('work_date') || today;
    return workDate === today ? '' : 'Attendance can only be recorded for today.';
  }
  if (!url.includes('/employees/attendance/')) return '';
  try {
    const body = JSON.parse(sentBody || '{}') as { work_date?: string };
    const workDate = String(body.work_date || today).slice(0, 10);
    return workDate === today ? '' : 'Attendance can only be recorded for today.';
  } catch {
    return '';
  }
}

/** New leave requests cannot start before today. */
function leaveDateError(url: string, method: string, sentBody = '') {
  if (method === 'GET' || !url.includes('/employees/leave/requests') || url.includes('/decide')) return '';
  try {
    const body = JSON.parse(sentBody || '{}') as { start_date?: string; end_date?: string };
    const today = localTodayIso();
    const start = String(body.start_date || '').slice(0, 10);
    const end = String(body.end_date || '').slice(0, 10);
    if (start && start < today) return 'The from date cannot be in the past.';
    if (start && end && end < start) return 'The to date cannot be before the from date.';
    return '';
  } catch {
    return '';
  }
}

function requiresOnline(url: string, method: string) {
  if (!employeeRequest(url) || method === 'GET') return false;
  if (url.includes('/directory/') && url.includes('/access')) return true;
  // Roster writes must hit the server before Publish. Offline queueing left drafts only in Realm.
  if (
    url.includes('/roster/assign')
    || url.includes('/roster/fill')
    || url.includes('/roster/copy')
    || url.includes('/roster/publish')
  ) {
    return true;
  }
  // Leave create + decide need a real server id. Offline create used local ids like -1.
  if (url.includes('/employees/leave/requests')) return true;
  // OT assign/remove must hit the server so the live OT board shows the saved windows.
  if (url.includes('/employees/ot/')) return true;
  return [
    '/attendance/lock',
    '/payroll/runs/',
  ].some(fragment => url.includes(fragment))
    && (
      url.includes('/lock')
      || url.includes('/status')
    );
}

async function networkFetch(url: string, init?: RequestInit) {
  if (!employeeRequest(url) || init?.signal) return fetch(url, init);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMPLOYEE_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function refreshEmployeeCache(url: string, key: string, previousBody: string) {
  const existing = employeeRefreshes.get(key);
  if (existing) return existing;
  const run = networkFetch(url)
    .then(async response => {
      if (!response.ok) return;
      lastOnline = true;
      lastCheck = Date.now();
      const body = await response.text();
      writeCache(key, response.status, body);
      const shown = mergePendingEmployeeGet(key, body);
      if (shown !== previousBody) {
        await queryClient.invalidateQueries({ queryKey: ['employees'] });
      }
    })
    .catch(() => {
      lastOnline = false;
      lastCheck = Date.now();
    })
    .finally(() => {
      employeeRefreshes.delete(key);
    });
  employeeRefreshes.set(key, run);
  return run;
}

function employeeOutboxPending() {
  return readOutbox().some(job => employeeRequest(job.url));
}

function nextLocalId() {
  const used = readOutbox().map(job => Number(job.local_id || 0)).filter(id => id < 0);
  return (used.length ? Math.min(...used) : 0) - 1;
}

function batchDeadline() {
  const now = Date.now();
  const waiting = readOutbox()
    .map(job => (job.sync_after ? Date.parse(job.sync_after) : 0))
    .filter(time => Number.isFinite(time) && time > now);
  return new Date((waiting.length ? Math.min(...waiting) : now + EMPLOYEE_SYNC_DELAY_MS)).toISOString();
}

function createsEmployee(url: string, method: string) {
  if (method !== 'POST') return false;
  const path = new URL(url).pathname.replace(/\/$/, '');
  return [
    '/employees/directory',
    '/employees/shifts',
    '/employees/holidays',
    '/employees/documents',
    '/employees/payroll/runs',
    '/employees/settings/departments',
    '/employees/settings/designations',
  ].includes(path);
}

/** Remove offline leave creates that never received a real server id. */
function dropPendingLeaveCreates() {
  let changed = false;
  readOutbox().forEach(job => {
    if (!employeeRequest(job.url) || job.method !== 'POST') return;
    const path = new URL(job.url).pathname.replace(/\/$/, '');
    if (path !== '/employees/leave/requests') return;
    const localId = Number(job.local_id || 0);
    deleteRow('Outbox', job.id);
    if (localId < 0) removeEmployeeLocalChange(job.url, localId);
    changed = true;
  });
  if (changed) notifyOutbox();
}

function pathRecordId(url: string) {
  const match = new URL(url).pathname.match(/\/(-?\d+)(?:\/|$)/);
  return match ? Number(match[1]) : null;
}

let employeeChangesReplayed = false;

function replayEmployeeChanges() {
  if (employeeChangesReplayed) return;
  employeeChangesReplayed = true;
  readOutbox().forEach(job => {
    if (!employeeRequest(job.url)) return;
    applyEmployeeLocalChange(job.url, job.method, job.body, job.local_id ?? pathRecordId(job.url), false);
  });
}

/** A server list does not contain a shift that is still waiting in Realm. Put those rows back before the screen reads the list. */
function mergePendingEmployeeGet(key: string, body: string) {
  if (!employeeOutboxPending()) return body;
  readOutbox().forEach(job => {
    if (!employeeRequest(job.url)) return;
    applyEmployeeLocalChange(job.url, job.method, job.body, job.local_id ?? pathRecordId(job.url), true, key);
  });
  return readCache(key)?.body || body;
}

/** Save the employee change on this device and show it at once. The server receives the batch after two minutes. */
function acceptEmployeeWrite(url: string, method: string, sentBody: string) {
  const recordId = pathRecordId(url);
  if (recordId != null && recordId < 0) {
    const pending = readOutbox().find(job => job.local_id === recordId);
    if (pending && new URL(url).pathname.endsWith('/deactivate')) {
      deleteRow('Outbox', pending.id);
      removeEmployeeLocalChange(url, recordId);
      notifyOutbox();
      armEmployeeSync();
      return JSON.stringify({ ok: true, id: recordId, pending: true });
    }
    if (pending) {
      let merged = sentBody;
      try {
        merged = JSON.stringify({ ...JSON.parse(pending.body || '{}'), ...JSON.parse(sentBody || '{}') });
      } catch {
        merged = sentBody;
      }
      upsertRow('Outbox', { ...pending, body: merged });
      applyEmployeeLocalChange(pending.url, pending.method, merged, recordId, false);
      notifyOutbox();
      armEmployeeSync();
      return JSON.stringify({ ok: true, id: recordId, pending: true });
    }
  }
  const localId = createsEmployee(url, method) ? nextLocalId() : recordId;
  enqueueOutbox(url, method, sentBody, readLogin()?.email || '', {
    sync_after: batchDeadline(),
    ...(createsEmployee(url, method) && localId != null ? { local_id: localId } : {}),
  });
  applyEmployeeLocalChange(url, method, sentBody, localId, true);
  armEmployeeSync();
  void queryClient.invalidateQueries({ queryKey: ['employees'] });
  let written = 0;
  if (url.includes('/attendance/mark')) {
    try {
      const parsed = JSON.parse(sentBody || '{}') as { marks?: { status?: string }[] };
      written = Array.isArray(parsed.marks)
        ? parsed.marks.filter(item => {
          const status = String(item?.status || '').toLowerCase();
          return status === 'present' || status === 'absent';
        }).length
        : 0;
    } catch {
      written = 0;
    }
  }
  return JSON.stringify({ ok: true, id: localId, pending: true, ...(url.includes('/attendance/mark') ? { written } : {}) });
}

export function armEmployeeSync() {
  const now = Date.now();
  const times = readOutbox().flatMap(job => {
    if (!job.sync_after) return [];
    const at = Date.parse(job.sync_after);
    if (!Number.isFinite(at)) return [];
    return [at > now ? at : now + 15000];
  });
  if (employeeSyncTimer) clearTimeout(employeeSyncTimer);
  employeeSyncTimer = null;
  if (times.length === 0) return;
  const wait = Math.max(250, Math.min(...times) - now);
  employeeSyncTimer = setTimeout(() => {
    employeeSyncTimer = null;
    void releaseDueEmployeeWrites();
  }, wait);
}

async function releaseDueEmployeeWrites() {
  try {
    lastOnline = await pingServer();
  } catch {
    lastOnline = false;
  }
  lastCheck = Date.now();
  if (lastOnline) {
    await flushOutbox(readLogin()?.email || '');
    return;
  }
  armEmployeeSync();
}

function pingServer() {
  return new Promise<boolean>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 5000);
    fetch(`${API}/`)
      .then(response => {
        clearTimeout(timer);
        resolve(response.status > 0);
      })
      .catch(error => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

export async function isOnline(force = false) {
  const now = Date.now();
  if (!force && now - lastCheck < 2500) {
    return lastOnline;
  }
  try {
    lastOnline = await pingServer();
  } catch {
    lastOnline = false;
  }
  lastCheck = now;
  if (lastOnline) {
    void flushOutbox(readLogin()?.email || '');
  }
  return lastOnline;
}

function cacheKey(url: string, method: string) {
  return `${method} ${url}`;
}

function asResponse(status: number, body: string, contentType = 'application/json', offline = false) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': contentType,
      ...(offline ? { 'X-Offline': '1' } : {}),
    },
  });
}

function rememberScreen(url: string, body: string) {
  const match = url.match(/\/store-data\/([^?]+)/);
  if (!match) {
    return;
  }
  const table = decodeURIComponent(match[1]);
  upsertRow(table, { id: 'snapshot', payload: body });
}

/**
 * Employee reads come from the saved copy immediately.
 * Employee saves are stored locally first. The database receives that batch two minutes later.
 */
export async function apiFetch(url: string, init?: RequestInit) {
  await openDatabase();
  replayEmployeeChanges();
  const method = (init?.method || 'GET').toUpperCase();
  const loginCall = url.includes('/login');
  const key = cacheKey(url, method);
  const sentBody = typeof init?.body === 'string' ? init.body : '';
  const attendanceError = attendanceDateError(url, method, sentBody);
  if (attendanceError) {
    return asResponse(400, JSON.stringify({ detail: attendanceError }), 'application/json', true);
  }
  const leaveError = leaveDateError(url, method, sentBody);
  if (leaveError) {
    return asResponse(400, JSON.stringify({ detail: leaveError }), 'application/json', true);
  }
  if (employeeRequest(url) && method !== 'GET' && !loginCall && !requiresOnline(url, method)) {
    return asResponse(200, acceptEmployeeWrite(url, method, sentBody), 'application/json', true);
  }
  // Attendance: after a local mark, paint from Realm first. Directory summary cards and the
  // leave board always load live so Approve / Reject use real server request ids.
  const attendanceList = method === 'GET' && url.includes('/employees/attendance') && !url.includes('/employees/attendance/');
  const directorySummary = method === 'GET' && url.includes('/employees/directory/summary');
  const leaveBoardGet = method === 'GET' && url.includes('/employees/leave') && !url.includes('/employees/leave/');
  const otBoardGet = method === 'GET' && url.includes('/employees/ot') && !url.includes('/employees/ot/');
  const pendingAttendanceMark = attendanceList && readOutbox().some(job => job.url.includes('/attendance/mark'));
  if (method === 'GET' && employeeRequest(url) && !directorySummary && !leaveBoardGet && !otBoardGet && (!attendanceList || pendingAttendanceMark)) {
    const local = readCache(key);
    if (local) {
      if (!employeeOutboxPending()) void refreshEmployeeCache(url, key, local.body);
      else if (pendingAttendanceMark) void refreshEmployeeCache(url, key, local.body);
      return asResponse(local.status, mergePendingEmployeeGet(key, local.body), 'application/json', true);
    }
  }

  try {
    if (
      url.includes('/roster/publish')
      || url.includes('/employees/leave')
      || url.includes('/employees/ot')
      || (directorySummary && readOutbox().some(job => job.url.includes('/attendance/mark')))
    ) {
      lastOnline = true;
      await flushOutbox(readLogin()?.email || '', undefined, true);
      // Drop stale offline leave creates (local ids like -1) so Approve uses server rows.
      if (leaveBoardGet || url.includes('/employees/leave/requests')) {
        dropPendingLeaveCreates();
      }
    }
    const response = await networkFetch(url, init);
    lastOnline = true;
    lastCheck = Date.now();
    const body = await response.text();
    const type = response.headers.get('content-type') || 'application/json';
    if (method === 'GET' && response.ok) {
      writeCache(key, response.status, body);
      if (employeeRequest(url)) {
        // Leave board must stay on server ids; do not re-merge offline -1 rows.
        if (leaveBoardGet || otBoardGet) return asResponse(response.status, body, type);
        return asResponse(response.status, mergePendingEmployeeGet(key, body), type);
      }
    }
    if (method !== 'GET' && response.ok) {
      removeMatchingOutbox(url, method, sentBody);
      if (
        url.includes('/roster/publish')
        || url.includes('/roster/assign')
        || url.includes('/roster/fill')
        || url.includes('/roster/copy')
      ) {
        applyEmployeeLocalChange(url, method, sentBody, null, false);
      }
    }
    if (method !== 'GET' && !loginCall && response.status >= 500) {
      if (requiresOnline(url, method)) {
        return asResponse(response.status, body, type);
      }
      enqueueOutbox(url, method, sentBody, readLogin()?.email || '');
      rememberScreen(url, sentBody);
      return asResponse(200, sentBody || JSON.stringify({ ok: true, offline: true }), 'application/json', true);
    }
    if (loginCall && response.ok) {
      try {
        const parsed = JSON.parse(body) as { ok?: boolean; email?: string; role?: string; schema_name?: string; store_id?: number };
        if (parsed.ok && parsed.email) {
          saveLogin({
            ok: true,
            email: parsed.email,
            role: String(parsed.role || 'home'),
            schema_name: String(parsed.schema_name || ''),
            store_id: Number(parsed.store_id || 0),
          });
        }
      } catch {
        // The login body was not JSON.
      }
    }
    return asResponse(response.status, body, type);
  } catch {
    lastOnline = false;
    lastCheck = Date.now();
    if (method === 'GET') {
      const cached = readCache(key);
      if (cached) {
        return asResponse(cached.status, cached.body, 'application/json', true);
      }
    } else if (!loginCall) {
      if (requiresOnline(url, method)) {
        return asResponse(503, JSON.stringify({ detail: 'This action requires an online connection.' }));
      }
      enqueueOutbox(url, method, sentBody, readLogin()?.email || '');
      rememberScreen(url, sentBody);
      return asResponse(200, sentBody || JSON.stringify({ ok: true, offline: true }), 'application/json', true);
    }
    return asResponse(503, JSON.stringify({ detail: 'The server could not be reached.' }));
  }
}

type SyncResult = (job: OutboxJob, responseText: string) => void;

type OutboxJob = { url: string; method: string; body: string };

const syncResultListeners = new Set<SyncResult>();

export function subscribeSyncResult(listener: SyncResult) {
  syncResultListeners.add(listener);
  return () => {
    syncResultListeners.delete(listener);
  };
}

/** Save the change for Sync, update Realm, and send it in the background. The screen does not wait. */
export function queueSync(url: string, method: string, payload: unknown) {
  const body = JSON.stringify(payload ?? {});
  enqueueOutbox(url, method.toUpperCase(), body, readLogin()?.email || '');
  void import('../../shared/storeData')
    .then(store => store.writeOfflineRealm())
    .catch(() => undefined);
  const email = readLogin()?.email || '';
  beginSyncActivity();
  void flushOutbox(email).finally(() => endSyncActivity());
}

export function flushOutbox(email = '', stopped?: () => boolean, force = false) {
  const run = flushChain.then(() => sendOutbox(email, stopped, force));
  flushChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

let outboxAbort: AbortController | null = null;

export function abortOutbox() {
  outboxAbort?.abort();
  outboxAbort = null;
}

/** Send every queued change for this login. One failed row does not stop the rest. */
async function sendOutbox(email = '', stopped?: () => boolean, force = false) {
  if (!lastOnline) {
    armEmployeeSync();
    return;
  }
  const owner = email.trim().toLowerCase();
  const now = Date.now();
  try {
    for (const job of readOutbox()) {
      if (stopped?.()) {
        break;
      }
      const dueAt = job.sync_after ? Date.parse(job.sync_after) : 0;
      if (!force && Number.isFinite(dueAt) && dueAt > now) {
        continue;
      }
      const jobOwner = String(job.email || '').toLowerCase();
      if (owner ? jobOwner !== owner : Boolean(jobOwner)) {
        continue;
      }
      const controller = new AbortController();
      outboxAbort = controller;
      try {
        const response = await fetch(job.url, {
          method: job.method,
          headers: job.body ? { 'Content-Type': 'application/json' } : undefined,
          body: job.body || undefined,
          signal: controller.signal,
        });
        const responseText = await response.text().catch(() => '');
        const clientError = response.status >= 400 && response.status < 500;
        if (response.ok || response.status === 204 || clientError) {
          deleteRow('Outbox', job.id);
          if (employeeRequest(job.url) && !employeeOutboxPending()) {
            void queryClient.invalidateQueries({ queryKey: ['employees'] });
          }
          notifyOutbox();
          if (response.ok || response.status === 204) {
            syncResultListeners.forEach(listener => {
              try {
                listener(job, responseText);
              } catch {
                // A screen refresh must not stop the rest of the queue.
              }
            });
          }
        }
      } catch {
        if (stopped?.() || controller.signal.aborted) {
          break;
        }
        lastOnline = false;
        break;
      } finally {
        if (outboxAbort === controller) {
          outboxAbort = null;
        }
      }
    }
  } finally {
    notifyOutbox();
    armEmployeeSync();
  }
}

export function pendingSyncCount(email = '') {
  const owner = email.trim().toLowerCase();
  return readOutbox().filter(job => String(job.email || '').toLowerCase() === owner).length;
}

/** Push this login's queued offline changes, then the caller can load the server copy. */
export async function syncOfflineFor(email: string, stopped?: () => boolean, force = false) {
  lastOnline = true;
  lastCheck = Date.now();
  beginSyncActivity();
  try {
    await flushOutbox(email, stopped, force);
  } finally {
    endSyncActivity();
  }
}

export { clearLogin, readLastUsername, readLogin, rememberUsername, saveLogin };
