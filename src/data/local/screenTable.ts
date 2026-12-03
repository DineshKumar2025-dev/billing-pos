import { readRows, upsertRow } from '../../data/local/database';
import type { LocalRow, ScreenTable } from '../../data/local/schemas';

export type ScreenRecord = LocalRow & {
  title?: string;
  payload?: unknown;
};

export function screenRows(table: ScreenTable | string) {
  return readRows<ScreenRecord>(table);
}

export function saveScreenRow(table: ScreenTable | string, row: ScreenRecord) {
  return upsertRow(table, row);
}
