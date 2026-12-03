import { useMemo, useState } from 'react';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import { useHistoryOrders, type HistoryOrder } from '../model/OrdersModel';

export class OrdersScreenModel extends BaseViewModel {}

export function useOrdersViewModel() {
  const historyOrders = useHistoryOrders();
  const [type, setType] = useState('All');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<HistoryOrder | null>(null);

  const orders = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return historyOrders.filter(order => {
      if (type === 'Delivery' && !['Delivery', 'Zomato', 'Swiggy'].includes(order.type)) {
        return false;
      }
      if (type !== 'All' && type !== 'Delivery' && order.type !== type) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return (
        order.id.toLowerCase().includes(needle) ||
        order.customer.toLowerCase().includes(needle) ||
        order.table.toLowerCase().includes(needle)
      );
    });
  }, [historyOrders, query, type]);

  const sales = historyOrders.reduce((sum, order) => sum + order.totalValue, 0);
  return {
    type,
    setType,
    query,
    setQuery,
    orders,
    summary: {
      total: historyOrders.length,
      completed: historyOrders.filter(order => order.status === 'Completed').length,
      open: historyOrders.filter(order => order.status === 'Open').length,
      sales: `₹${sales.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    },
    selected,
    setSelected,
  };
}
