/** One local table for each screen, plus the saved login and store. */
export const SCREEN_TABLES = [
  'Dashboard',
  'Billing',
  'Orders',
  'Tables',
  'Kitchen',
  'Payments',
  'Inventory',
  'Purchases',
  'Expenses',
  'Reports',
  'Shifts',
  'DayClosing',
  'Staff',
  'Employees',
  'Loyalty',
  'Refunds',
  'Settings',
  'Home',
] as const;

export type ScreenTable = (typeof SCREEN_TABLES)[number];

export type LocalRow = {
  id: string;
  [key: string]: unknown;
};

export type LoginRow = {
  id: 'current';
  ok: boolean;
  email: string;
  role: string;
  schema_name: string;
  store_id: number;
  signed_in_at: string;
};

export type StoreRow = {
  id: string;
  schema_name: string;
  email: string;
  role: string;
};

export type CacheRow = {
  id: string;
  status: number;
  body: string;
};

export type OutboxRow = {
  id: string;
  url: string;
  method: string;
  body: string;
  email: string;
  created_at: string;
  sync_after?: string;
  local_id?: number;
};
