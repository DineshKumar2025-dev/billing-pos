import { useEffect, useSyncExternalStore } from 'react';
import { loadAppRecords, reloadAppRecords, saveAppRecords } from '../../../shared/storeData';

export type PaymentRow = {
  id: string;
  customer: string;
  phone: string;
  table: string;
  mode: 'Cash' | 'Card' | 'UPI';
  paidAt: string;
  amount: string;
  amountValue: number;
  status: 'Paid' | 'Refunded';
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  discount: number;
  gst: number;
};

let paymentRows: PaymentRow[] = [];
let paymentReload = 0;

export function paymentsSnapshot() {
  return { rows: paymentRows };
}

const paymentListeners = new Set<() => void>();

function publishPayments() {
  paymentRows = paymentRows.map(row => ({ ...row, items: row.items.map(item => ({ ...item })) }));
  paymentListeners.forEach(listener => listener());
  saveAppRecords('payments', paymentRows);
}

export function usePaymentRows() {
  useEffect(() => {
    void loadAppRecords<PaymentRow>('payments').then(rows => {
      if (!rows.length) {
        return;
      }
      paymentRows = rows;
      paymentListeners.forEach(listener => listener());
    });
  }, []);
  return useSyncExternalStore(
    listener => {
      paymentListeners.add(listener);
      return () => paymentListeners.delete(listener);
    },
    () => paymentRows,
  );
}

export async function reloadPayments() {
  const mark = ++paymentReload;
  const rows = await reloadAppRecords<PaymentRow>('payments');
  if (mark !== paymentReload) {
    return;
  }
  paymentRows = rows.map(row => ({ ...row, items: (row.items || []).map(item => ({ ...item })) }));
  paymentListeners.forEach(listener => listener());
}

export function restorePayments(payload: { rows?: PaymentRow[] } | null) {
  if (!payload?.rows?.length) {
    return;
  }
  paymentRows = payload.rows.map(row => ({ ...row, items: (row.items || []).map(item => ({ ...item })) }));
  paymentListeners.forEach(listener => listener());
}

export function recordPayment(input: {
  id: string;
  customer: string;
  phone: string;
  table: string;
  mode: 'Cash' | 'Card' | 'UPI';
  amount: number;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  discount: number;
  gst: number;
}) {
  const paidAt = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const next: PaymentRow = {
    id: input.id,
    customer: input.customer || '—',
    phone: input.phone,
    table: input.table || '—',
    mode: input.mode,
    paidAt,
    amount: `₹${input.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    amountValue: input.amount,
    status: 'Paid',
    items: input.items,
    subtotal: input.subtotal,
    discount: input.discount,
    gst: input.gst,
  };
  paymentRows = [next, ...paymentRows.filter(row => row.id !== input.id)];
  publishPayments();
}
