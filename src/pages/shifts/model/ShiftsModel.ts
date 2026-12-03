import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type ShiftRecord = ScreenRecord & { detail?: string };

export const shiftsTable = 'Shifts';

export function loadShiftRows() {
  return screenRows(shiftsTable) as ShiftRecord[];
}

export function saveShiftRow(row: ShiftRecord) {
  return saveScreenRow(shiftsTable, row);
}
