import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type StaffRecord = ScreenRecord & {
  name?: string;
  role?: string;
  shift?: string;
  phone?: string;
  status?: string;
  hours?: string;
  salary?: number;
};

export const staffTable = 'Staff';

export function loadStaffRows() {
  return screenRows(staffTable) as StaffRecord[];
}

export function saveStaffRow(row: StaffRecord) {
  return saveScreenRow(staffTable, row);
}
