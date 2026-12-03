import { saveScreenRow, screenRows, type ScreenRecord } from '../../../data/local/screenTable';

export type RefundRecord = ScreenRecord & {
  method?: string;
  amount?: string;
  reason?: string;
  customer?: string;
};

export const refundsTable = 'Refunds';

export function loadRefundRows() {
  return screenRows(refundsTable) as RefundRecord[];
}

export function saveRefundRow(row: RefundRecord) {
  return saveScreenRow(refundsTable, row);
}
