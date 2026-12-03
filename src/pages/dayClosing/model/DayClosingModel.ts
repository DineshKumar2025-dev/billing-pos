import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type DayClosingRecord = ScreenRecord & { detail?: string };

export const dayClosingTable = 'DayClosing';

export function loadDayClosingRows() {
  return screenRows(dayClosingTable) as DayClosingRecord[];
}

export function saveDayClosingRow(row: DayClosingRecord) {
  return saveScreenRow(dayClosingTable, row);
}
