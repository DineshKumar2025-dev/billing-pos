import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type HomeRecord = ScreenRecord & { label?: string };

export const homeTable = 'Home';

export function loadHomeRows() {
  return screenRows(homeTable) as HomeRecord[];
}

export function saveHomeRow(row: HomeRecord) {
  return saveScreenRow(homeTable, row);
}
