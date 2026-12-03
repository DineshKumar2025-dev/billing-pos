import { useSyncExternalStore } from 'react';
import { saveStoreModule, storePersistEnabled } from '../../../shared/storeData';
import { applyFloorPlan } from '../../tables/model/TablesModel';
import { SCREEN_NAMES, SIDEBAR_SCREENS, type ScreenName } from '../../../shared/ScreenName';

const ADMIN_ROLES = new Set(['admin', 'storeadmin', 'store admin', 'superadmin', 'super admin']);

export function isStoreAdmin(role: string) {
  return ADMIN_ROLES.has(role.trim().toLowerCase());
}

export const CONTROLLED_ROLES = ['Manager', 'Staff'] as const;
export type ControlledRole = (typeof CONTROLLED_ROLES)[number];

/** Modules an admin can turn on or off. Settings stays with the store admin. */
export const CONTROLLABLE_MODULES: ScreenName[] = SCREEN_NAMES.filter(name => name !== 'Settings');

export const DEFAULT_ROLE_ACCESS: Record<ControlledRole, ScreenName[]> = {
  Manager: ['Dashboard', 'Billing', 'Tables', 'Orders', 'Kitchen', 'Payments', 'Reports', 'Staff', 'Employees'],
  Staff: ['Kitchen'],
};

let access: Record<ControlledRole, ScreenName[]> = {
  Manager: [...DEFAULT_ROLE_ACCESS.Manager],
  Staff: [...DEFAULT_ROLE_ACCESS.Staff],
};

const listeners = new Set<() => void>();

function publish() {
  access = { Manager: [...access.Manager], Staff: [...access.Staff] };
  listeners.forEach(listener => listener());
  if (storePersistEnabled()) {
    saveStoreModule('settings', { access, controls, floorPlan });
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRoleAccess() {
  return useSyncExternalStore(subscribe, () => access);
}

export function toggleRoleModule(role: ControlledRole, name: ScreenName) {
  if (name === 'Settings') {
    return;
  }
  const current = access[role];
  const next = current.includes(name) ? current.filter(item => item !== name) : [...current, name];
  access = { ...access, [role]: next };
  publish();
}

export function roleHasModule(role: ControlledRole, name: ScreenName) {
  return access[role].includes(name);
}

/** Sidebar links for the signed-in role. Store admin keeps every module. */
export function sidebarFor(loginRole: string): ScreenName[] {
  if (isStoreAdmin(loginRole)) {
    return [...SIDEBAR_SCREENS];
  }
  const key = controlledRole(loginRole);
  if (!key) {
    return SIDEBAR_SCREENS.filter(name => name !== 'Settings');
  }
  return access[key].filter(name => name !== 'Settings' && SIDEBAR_SCREENS.includes(name));
}

export type SettingControl =
  | { kind: 'switch'; key: string; label: string }
  | { kind: 'text'; key: string; label: string };

export const MODULE_CONTROLS: Record<ScreenName, SettingControl[]> = {
  Dashboard: [
    { kind: 'switch', key: 'sales', label: 'Show sales cards' },
    { kind: 'switch', key: 'orders', label: 'Show orders' },
    { kind: 'switch', key: 'tables', label: 'Show open tables' },
    { kind: 'switch', key: 'stock', label: 'Show low stock' },
  ],
  Billing: [
    { kind: 'switch', key: 'gst', label: 'GST' },
    { kind: 'text', key: 'gstRate', label: 'GST %' },
    { kind: 'switch', key: 'gstIncluded', label: 'GST included in price' },
    { kind: 'switch', key: 'tax', label: 'Tax' },
    { kind: 'text', key: 'taxRate', label: 'Tax %' },
    { kind: 'switch', key: 'discount', label: 'Discount' },
  ],
  Orders: [
    { kind: 'switch', key: 'dine', label: 'Dine-In' },
    { kind: 'switch', key: 'pickup', label: 'Pick-Up' },
    { kind: 'switch', key: 'delivery', label: 'Delivery' },
    { kind: 'switch', key: 'open', label: 'Keep unpaid bills Open' },
  ],
  Tables: [
    { kind: 'text', key: 'bookingDays', label: 'Pre-booking days' },
    { kind: 'switch', key: 'bookings', label: 'Show today’s bookings' },
  ],
  Kitchen: [
    { kind: 'switch', key: 'new', label: 'New' },
    { kind: 'switch', key: 'preparing', label: 'Preparing' },
    { kind: 'switch', key: 'ready', label: 'Ready' },
    { kind: 'switch', key: 'serve', label: 'Serve' },
    { kind: 'switch', key: 'completed', label: 'Completed' },
    { kind: 'switch', key: 'notes', label: 'Show item notes' },
  ],
  Payments: [
    { kind: 'switch', key: 'cash', label: 'Cash' },
    { kind: 'switch', key: 'card', label: 'Card' },
    { kind: 'switch', key: 'upi', label: 'UPI' },
    { kind: 'switch', key: 'refunds', label: 'Show refunds on the list' },
  ],
  Inventory: [
    { kind: 'switch', key: 'reorder', label: 'Reorder levels' },
    { kind: 'switch', key: 'value', label: 'Stock value' },
    { kind: 'switch', key: 'images', label: 'Item images' },
    { kind: 'text', key: 'lowAt', label: 'Low-stock warning at' },
  ],
  Purchases: [
    { kind: 'switch', key: 'groceries', label: 'Groceries' },
    { kind: 'switch', key: 'dairy', label: 'Dairy' },
    { kind: 'switch', key: 'received', label: 'Received updates stock' },
    { kind: 'switch', key: 'chart', label: 'Month chart' },
  ],
  Expenses: [
    { kind: 'switch', key: 'today', label: 'Today' },
    { kind: 'switch', key: 'month', label: 'This month' },
    { kind: 'switch', key: 'calendar', label: 'Calendar day' },
    { kind: 'switch', key: 'chart', label: 'Month chart' },
  ],
  Reports: [
    { kind: 'switch', key: 'sales', label: 'Sales overview' },
    { kind: 'switch', key: 'products', label: 'Products' },
    { kind: 'switch', key: 'orders', label: 'Orders' },
    { kind: 'switch', key: 'payments', label: 'Payments' },
    { kind: 'switch', key: 'purchases', label: 'Purchases' },
    { kind: 'switch', key: 'export', label: 'Export' },
  ],
  Shifts: [
    { kind: 'switch', key: 'opening', label: 'Opening cash required' },
    { kind: 'text', key: 'float', label: 'Default opening cash' },
  ],
  DayClosing: [
    { kind: 'switch', key: 'sales', label: 'Include sales' },
    { kind: 'switch', key: 'refunds', label: 'Include refunds' },
    { kind: 'switch', key: 'cash', label: 'Include cash' },
  ],
  Staff: [
    { kind: 'switch', key: 'present', label: 'Present' },
    { kind: 'switch', key: 'absent', label: 'Absent' },
    { kind: 'switch', key: 'leave', label: 'Leave' },
    { kind: 'switch', key: 'permission', label: 'Permission' },
    { kind: 'switch', key: 'holiday', label: 'Holiday' },
    { kind: 'switch', key: 'pay', label: 'Show salary and payable' },
  ],
  Employees: [],
  Loyalty: [
    { kind: 'switch', key: 'enabled', label: 'Enable loyalty' },
    { kind: 'text', key: 'visits', label: 'Loyalty count' },
    { kind: 'text', key: 'reward', label: 'Free item' },
    { kind: 'switch', key: 'showOnBill', label: 'Show visits left on the bill' },
  ],
  Refunds: [
    { kind: 'switch', key: 'remark', label: 'Remark required' },
    { kind: 'switch', key: 'cash', label: 'Cash' },
    { kind: 'switch', key: 'card', label: 'Card' },
    { kind: 'switch', key: 'upi', label: 'UPI' },
  ],
  Settings: [],
};

function defaultControlValue(control: SettingControl) {
  if (control.kind === 'switch') {
    return true;
  }
  if (control.key === 'gstRate' || control.key === 'taxRate') {
    return '5';
  }
  if (control.key === 'floors') {
    return '3';
  }
  if (control.key === 'tables') {
    return '4';
  }
  if (control.key === 'seats') {
    return '4';
  }
  if (control.key === 'bookingDays') {
    return '7';
  }
  if (control.key === 'visits') {
    return '10';
  }
  if (control.key === 'reward') {
    return 'Vanilla Scoop';
  }
  if (control.key === 'float') {
    return '5000';
  }
  if (control.key === 'lowAt') {
    return '5';
  }
  return '';
}

export type ControlValue = string | boolean;
export type ControlMap = Record<string, ControlValue>;

let controls: Partial<Record<ScreenName, ControlMap>> = {};

function controlsFor(name: ScreenName): ControlMap {
  const saved = controls[name];
  if (saved) {
    return saved;
  }
  return Object.fromEntries(MODULE_CONTROLS[name].map(control => [control.key, defaultControlValue(control)]));
}

export function useModuleControls() {
  useSyncExternalStore(subscribe, () => controls);
  return controls;
}

export function moduleControlValue(name: ScreenName, key: string): ControlValue {
  return controlsFor(name)[key];
}

export function setModuleControl(name: ScreenName, key: string, value: ControlValue) {
  controls = { ...controls, [name]: { ...controlsFor(name), [key]: value } };
  publish();
}

/** Seats for every table, one list per floor. Each floor can have a different table count. */
let floorPlan: number[][] = [
  [4, 2, 6, 4],
  [4, 2, 6, 8],
  [4, 2, 4, 6],
];

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function rememberPlan(next: number[][]) {
  floorPlan = next.map(floor => [...floor]);
  publish();
  applyFloorPlan(floorPlan);
}

export function useFloorPlan() {
  useSyncExternalStore(subscribe, () => floorPlan);
  return floorPlan;
}

export function setFloorCount(count: number) {
  const nextCount = clamp(Math.round(count) || 1, 1, 8);
  const next = floorPlan.map(floor => [...floor]);
  while (next.length < nextCount) {
    next.push([4, 4]);
  }
  rememberPlan(next.slice(0, nextCount));
}

export function setFloorTableCount(floorIndex: number, count: number) {
  const next = floorPlan.map(floor => [...floor]);
  const floor = [...(next[floorIndex] ?? [4])];
  const nextCount = clamp(Math.round(count) || 1, 1, 20);
  while (floor.length < nextCount) {
    floor.push(4);
  }
  next[floorIndex] = floor.slice(0, nextCount);
  rememberPlan(next);
}

export function setTableSeats(floorIndex: number, tableIndex: number, seats: number) {
  const next = floorPlan.map(floor => [...floor]);
  const floor = [...(next[floorIndex] ?? [])];
  if (!floor[tableIndex] && floor[tableIndex] !== 0) {
    return;
  }
  floor[tableIndex] = clamp(Math.round(seats) || 1, 1, 20);
  next[floorIndex] = floor;
  rememberPlan(next);
}

applyFloorPlan(floorPlan);

export function restoreSettings(payload: {
  access?: Record<ControlledRole, ScreenName[]>;
  controls?: Partial<Record<ScreenName, ControlMap>>;
  floorPlan?: number[][];
}) {
  if (payload.access?.Manager && payload.access?.Staff) {
    access = { Manager: [...payload.access.Manager], Staff: [...payload.access.Staff] };
  }
  if (payload.controls) {
    controls = payload.controls;
  }
  if (payload.floorPlan?.length) {
    floorPlan = payload.floorPlan.map(floor => [...floor]);
    applyFloorPlan(floorPlan);
  }
  listeners.forEach(listener => listener());
}

export function settingsSnapshot() {
  return { access, controls, floorPlan };
}

function controlledRole(loginRole: string): ControlledRole | null {
  const value = loginRole.trim().toLowerCase();
  if (value === 'manager') {
    return 'Manager';
  }
  if (value === 'staff') {
    return 'Staff';
  }
  return null;
}
