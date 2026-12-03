import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type BillProduct = {
  id: string;
  name: string;
  code: string;
  price: number;
  category: string;
  stock: string;
  tone: 'ok' | 'low' | 'out';
  image: string;
};

export type BillCategory = { name: string; count: number };

export type BillRecord = ScreenRecord & {
  customer?: string;
  phone?: string;
  total?: number;
  pay?: string;
};

export const billingTable = 'Billing';

export function loadBillRows() {
  return screenRows(billingTable) as BillRecord[];
}

export function saveBillRow(row: BillRecord) {
  return saveScreenRow(billingTable, row);
}
