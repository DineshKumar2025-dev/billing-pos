import { useMemo, useRef, useState } from 'react';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import { reloadPayments, usePaymentRows } from '../model/PaymentsModel';

export class PaymentsScreenModel extends BaseViewModel {}

export function usePaymentsViewModel() {
  const paymentRows = usePaymentRows();
  const [method, setMethod] = useState<'All' | 'Cash' | 'Card' | 'UPI'>('All');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshMark = useRef(0);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return paymentRows.filter(row => {
      if (method !== 'All' && row.mode !== method) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return (
        row.id.toLowerCase().includes(needle) ||
        row.customer.toLowerCase().includes(needle) ||
        row.phone.includes(needle) ||
        row.table.toLowerCase().includes(needle)
      );
    });
  }, [method, paymentRows, query]);

  return {
    method,
    setMethod,
    query,
    setQuery,
    rows,
    summary: {
      orders: paymentRows.length,
      paid: `₹${paymentRows.filter(row => row.status === 'Paid').reduce((sum, row) => sum + row.amountValue, 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      refunded: `₹${paymentRows.filter(row => row.status === 'Refunded').reduce((sum, row) => sum + row.amountValue, 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      net: `₹${paymentRows.reduce((sum, row) => sum + (row.status === 'Refunded' ? -row.amountValue : row.amountValue), 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      cash: paymentRows.filter(row => row.mode === 'Cash').length,
      card: paymentRows.filter(row => row.mode === 'Card').length,
      upi: paymentRows.filter(row => row.mode === 'UPI').length,
    },
    openId,
    refreshing,
    refresh() {
      const mark = refreshMark.current + 1;
      refreshMark.current = mark;
      setRefreshing(true);
      void reloadPayments().finally(() => {
        if (refreshMark.current === mark) {
          setRefreshing(false);
        }
      });
    },
    toggle(id: string) {
      setOpenId(current => (current === id ? null : id));
    },
  };
}
