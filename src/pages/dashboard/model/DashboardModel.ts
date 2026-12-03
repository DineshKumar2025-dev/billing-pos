import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type DashboardRecord = ScreenRecord & {
  sales?: string;
  orders?: string;
  bills?: string;
  average?: string;
};

export const dashboardTable = 'Dashboard';

export function loadDashboardRows() {
  return screenRows(dashboardTable) as DashboardRecord[];
}

export function saveDashboardRow(row: DashboardRecord) {
  return saveScreenRow(dashboardTable, row);
}
