import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type ReportRecord = ScreenRecord & { qty?: string };

export const reportsTable = 'Reports';

export function loadReportRows() {
  return screenRows(reportsTable) as ReportRecord[];
}

export function saveReportRow(row: ReportRecord) {
  return saveScreenRow(reportsTable, row);
}
