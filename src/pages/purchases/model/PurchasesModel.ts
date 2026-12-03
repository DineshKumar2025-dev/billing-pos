import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type PurchaseRecord = ScreenRecord & {
  supplier?: string;
  category?: string;
  amount?: number;
  status?: string;
};

export const purchasesTable = 'Purchases';

export function loadPurchaseRows() {
  return screenRows(purchasesTable) as PurchaseRecord[];
}

export function savePurchaseRow(row: PurchaseRecord) {
  return saveScreenRow(purchasesTable, row);
}
