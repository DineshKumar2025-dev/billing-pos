import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type ExpenseRecord = ScreenRecord & {
  note?: string;
  category?: string;
  amount?: number;
  when?: string;
};

export const expensesTable = 'Expenses';

export function loadExpenseRows() {
  return screenRows(expensesTable) as ExpenseRecord[];
}

export function saveExpenseRow(row: ExpenseRecord) {
  return saveScreenRow(expensesTable, row);
}
