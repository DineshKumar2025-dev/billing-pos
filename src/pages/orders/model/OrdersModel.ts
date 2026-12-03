import { useEffect, useSyncExternalStore } from 'react';
import { loadAppRecords, saveAppRecords } from '../../../shared/storeData';

export type HistoryOrder = {
  id: string;
  type: string;
  table: string;
  customer: string;
  orderedAt: string;
  kot: string;
  payment: string;
  kitchen: string;
  total: string;
  totalValue: number;
  status: 'Open' | 'Completed';
  items: { name: string; qty: number; price: number }[];
};

let historyOrders: HistoryOrder[] = [];

export function ordersSnapshot() {
  return { orders: historyOrders };
}

const orderListeners = new Set<() => void>();

function publishOrders() {
  historyOrders = historyOrders.map(order => ({ ...order, items: order.items.map(item => ({ ...item })) }));
  orderListeners.forEach(listener => listener());
  saveAppRecords('orders', historyOrders);
}

export function useHistoryOrders() {
  useEffect(() => {
    void loadAppRecords<HistoryOrder>('orders').then(rows => {
      if (!rows.length) {
        return;
      }
      historyOrders = rows;
      orderListeners.forEach(listener => listener());
    });
  }, []);
  return useSyncExternalStore(subscribeOrders, () => historyOrders);
}

function subscribeOrders(listener: () => void) {
  orderListeners.add(listener);
  return () => orderListeners.delete(listener);
}

export function restoreOrders(payload: { orders?: HistoryOrder[] } | HistoryOrder[] | null) {
  const next = Array.isArray(payload) ? payload : payload?.orders;
  if (!next?.length) {
    return;
  }
  historyOrders = next.map(order => ({ ...order, items: (order.items || []).map(item => ({ ...item })) }));
  orderListeners.forEach(listener => listener());
}

export function recordBill(input: {
  id: string;
  type: string;
  table: string;
  customer: string;
  kot: string;
  payment: string;
  total: number;
  status: 'Open' | 'Completed';
  items: { name: string; qty: number; price: number }[];
}) {
  const orderedAt = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const next: HistoryOrder = {
    id: input.id,
    type: input.type,
    table: input.table || '—',
    customer: input.customer || '—',
    orderedAt,
    kot: input.kot || '—',
    payment: input.payment || '—',
    kitchen: input.kot ? 'In kitchen' : '—',
    total: `₹${input.total.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    totalValue: input.total,
    status: input.status,
    items: input.items,
  };
  historyOrders = [next, ...historyOrders.filter(order => order.id !== input.id)];
  publishOrders();
}
