import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import { addKotTicket, appendKotItems, findKotTicket, loadKotTickets, productKey, removeKotTicket, splitKotUnits, syncKotItems, unitsForProduct, useKotTickets } from '../../kitchen/model/KitchenModel';
import {
  clearTable,
  clearTakeawayDraft,
  getTableSeat,
  getTakeawayDraft,
  getTakeawayKotId,
  saveTableDraft,
  saveTakeawayDraft,
  setTableKotId,
  setTakeawayKotId,
  updateTableOrder,
  type BillDraft,
} from '../../tables/model/TablesModel';
import { recordBill } from '../../orders/model/OrdersModel';
import { addLoyaltyVisit, loyaltyPhone } from '../../loyalty/model/LoyaltyModel';
import { moduleControlValue } from '../../settings/model/SettingsModel';
import { readLogin } from '../../../data/local/database';
import { noteAdjustment } from '../../inventory/model/AdjustmentsModel';
import { consumeSale, loadMaterials, loadRecipes, saleAdjustmentNotes } from '../../inventory/model/MaterialsModel';
import { recordPayment } from '../../payments/model/PaymentsModel';
import { currentStore } from '../../../shared/storeData';
import {
  hydrateInventoryFromRealm,
  peekInventory,
  subscribeInventory,
  type InventoryItem,
} from '../../inventory/model/InventoryModel';
import { type BillProduct } from '../model/BillingModel';

function stockTone(item: InventoryItem): BillProduct['tone'] {
  if (item.uses_materials) {
    if (item.out_of_stock) {
      return 'out';
    }
    if (item.low) {
      return 'low';
    }
    return 'ok';
  }
  if (item.out_of_stock || Number(item.quantity) <= 0) {
    return 'out';
  }
  if (item.low) {
    return 'low';
  }
  return 'ok';
}

function billImage(value: string) {
  if (!value || value.startsWith('http://') || value.startsWith('https://') || value.startsWith('file:')) {
    return value;
  }
  return `file:///${encodeURI(value.replace(/\\/g, '/'))}`;
}

function inventoryProducts(items: InventoryItem[]): BillProduct[] {
  return items.map(item => ({
    id: String(item.id),
    name: item.name,
    code: item.sku || String(item.id),
    price: Number(item.unit_cost) || 0,
    category: item.category || 'General',
    stock: item.stock || `${item.quantity} ${item.unit}`,
    tone: stockTone(item),
    image: billImage(item.image_url || ''),
  }));
}

export type CartLine = { id: string; name: string; price: number; qty: number };
export type DiscountMode = 'amount' | 'percent';
export type OrderMode = 'Dine-In' | 'Delivery' | 'Pick-Up';

function savedBill(orderKind: 'takeaway' | 'table', tableId: string): BillDraft | null {
  if (orderKind === 'table') {
    const seat = getTableSeat(tableId);
    if (!seat || seat.phase === 'empty' || seat.phase === 'done') {
      return null;
    }
    return seat;
  }
  return getTakeawayDraft();
}

export class BillingScreenModel extends BaseViewModel {}

export function useBillingViewModel(orderKind: 'takeaway' | 'table' = 'takeaway', tableId = '') {
  const existing = savedBill(orderKind, tableId);
  const store = currentStore();
  const saved = useSyncExternalStore(subscribeInventory, () => peekInventory(store.schemaName, store.storeId));
  const stockItems = saved.items;
  useEffect(() => {
    if (stockItems.length > 0 || !store.schemaName || !store.storeId) {
      return;
    }
    hydrateInventoryFromRealm(store.schemaName, store.storeId).catch(() => undefined);
  }, [stockItems.length, store.schemaName, store.storeId]);
  useEffect(() => {
    void loadRecipes(store.schemaName, store.storeId);
    void loadMaterials(store.schemaName, store.storeId).catch(() => undefined);
    void loadKotTickets().catch(() => undefined);
  }, [store.schemaName, store.storeId]);
  const catalog = useMemo(() => inventoryProducts(stockItems), [stockItems]);
  const catalogCategories = useMemo(() => {
    const counts = new Map<string, number>();
    (saved.categories || [])
      .filter(row => (row.stock_type || 'item') === 'item' && row.category_name.trim())
      .forEach(row => counts.set(row.category_name.trim(), 0));
    stockItems.forEach(item => {
      const name = (item.category || 'General').trim() || 'General';
      counts.set(name, (counts.get(name) || 0) + 1);
    });
    return Array.from(counts, ([name, count]) => ({ name, count }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [saved.categories, stockItems]);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [mode, setMode] = useState<OrderMode>(orderKind === 'table' ? 'Dine-In' : 'Pick-Up');
  const [bookedTable, setBookedTable] = useState(tableId);
  const [lines, setLines] = useState<CartLine[]>(existing?.lines ?? []);
  const [pay, setPay] = useState(existing?.pay || 'Not Paid');
  const [phone, setPhone] = useState(existing?.phone || '');
  const [customer, setCustomer] = useState(existing?.customer || '');
  const [note, setNote] = useState('');
  const [discountMode, setDiscountMode] = useState<DiscountMode>(existing?.discountMode || 'amount');
  const [discountDraft, setDiscountDraft] = useState(existing?.discountDraft || '0');
  const [appliedRaw, setAppliedRaw] = useState(existing?.appliedRaw || 0);
  const [appliedMode, setAppliedMode] = useState<DiscountMode>(existing?.appliedMode || 'amount');
  const [kotId, setKotId] = useState(orderKind === 'table' ? getTableSeat(tableId)?.kotId || '' : getTakeawayKotId());
  const [notice, setNotice] = useState('');
  const [canForceStock, setCanForceStock] = useState(false);
  const tickets = useKotTickets();
  const activeKotId = kotId || (orderKind === 'table' ? getTableSeat(tableId)?.kotId || '' : getTakeawayKotId());
  const orderTicket = tickets.find(ticket => ticket.id === activeKotId);
  const kotUnits = splitKotUnits(orderTicket?.items || []);
  function sentCount(id: string) {
    return unitsForProduct(kotUnits, id).length;
  }
  function doneCount(id: string) {
    return unitsForProduct(kotUnits, id).filter(unit => unit.status === 'Completed').length;
  }
  const newLines = lines.filter(line => line.qty > sentCount(line.id));

  const activeCategory = category !== 'All' && catalogCategories.some(item => item.name === category)
    ? category
    : '';

  const products = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog.filter(item => {
      if (activeCategory && item.category !== activeCategory) {
        return false;
      }
      if (inStockOnly && item.tone === 'out') {
        return false;
      }
      if (!needle) {
        return true;
      }
      return item.name.toLowerCase().includes(needle) || item.code.toLowerCase().includes(needle);
    });
  }, [activeCategory, catalog, inStockOnly, query]);

  function addItem(item: BillProduct) {
    if (item.tone === 'out') {
      return;
    }
    setNotice('');
    setLines(current => {
      const found = current.find(line => productKey(line.id) === item.id);
      if (found) {
        return current.map(line => (line.id === found.id ? { ...line, qty: line.qty + 1 } : line));
      }
      return [...current, { id: item.id, name: item.name, price: item.price, qty: 1 }];
    });
  }

  function changeQty(id: string, delta: number) {
    setLines(current =>
      current.flatMap(line => {
        if (line.id !== id) {
          return [line];
        }
        const next = line.qty + delta;
        if (next < doneCount(line.id)) {
          return [line];
        }
        return next > 0 ? [{ ...line, qty: next }] : [];
      }),
    );
  }

  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const discountValue =
    appliedMode === 'percent'
      ? (subtotal * Math.min(100, appliedRaw)) / 100
      : Math.min(subtotal, appliedRaw);
  const taxable = Math.max(0, subtotal - discountValue);
  const gst = Math.round(taxable * 0.05 * 100) / 100;
  const total = Math.round((taxable + gst) * 100) / 100;

  useEffect(() => {
    const draft: BillDraft = {
      lines,
      customer,
      phone,
      pay,
      discountMode,
      discountDraft,
      appliedRaw,
      appliedMode,
      amount: total,
    };
    if (mode === 'Dine-In' && bookedTable) {
      saveTableDraft(bookedTable, draft);
      return;
    }
    const hasDetails =
      lines.length > 0 ||
      customer.trim() !== '' ||
      phone.trim() !== '' ||
      pay !== 'Not Paid' ||
      Number(discountDraft) > 0 ||
      appliedRaw > 0;
    saveTakeawayDraft(hasDetails ? draft : null);
  }, [appliedMode, appliedRaw, bookedTable, customer, discountDraft, discountMode, lines, mode, pay, phone, total]);

  useEffect(() => {
    if (!activeKotId) {
      return;
    }
    syncKotItems(activeKotId, lines.map(line => ({ id: line.id, name: line.name, qty: line.qty })));
  }, [activeKotId, lines]);

  function applyDiscount() {
    const raw = Math.max(0, Number(discountDraft) || 0);
    setAppliedRaw(discountMode === 'percent' ? Math.min(100, raw) : raw);
    setAppliedMode(discountMode);
    setNotice('');
  }

  async function finish(kind: 'save' | 'kot' | 'paid', allowNegative = false) {
    if (lines.length === 0) {
      setNotice('Add items before continuing.');
      return false;
    }
    if (!customer.trim()) {
      setNotice('Enter the customer name.');
      return false;
    }
    if (mode === 'Dine-In' && !bookedTable) {
      setNotice('Open a table from the floor to start a dine-in bill.');
      return false;
    }
    const label = kind === 'save' ? 'Order saved' : kind === 'kot' ? 'KOT sent' : 'Order finished';
    const where = mode === 'Dine-In' ? bookedTable : 'Takeaway';
    const orderId = (mode === 'Dine-In' && bookedTable ? getTableSeat(bookedTable)?.orderId : '') || kotId || `BILL-${Date.now()}`;
    if (mode === 'Dine-In' && bookedTable) {
      const phase = kind === 'paid' ? 'done' : kind === 'kot' || kotId ? 'kot' : 'saved';
      updateTableOrder(bookedTable, phase, total, lines);
    }
    if (kind === 'kot') {
      const ticketId = activeKotId;
      const existing = splitKotUnits(findKotTicket(ticketId)?.items || []);
      const fresh = lines.flatMap(line => {
        const need = line.qty - unitsForProduct(existing, line.id).length;
        return need > 0 ? [{ id: productKey(line.id), name: line.name, qty: need }] : [];
      });
      if (ticketId && findKotTicket(ticketId)) {
        if (fresh.length === 0) {
          setNotice('This order is already in KOT.');
          return false;
        }
        appendKotItems(ticketId, fresh.map(line => ({ id: line.id, name: line.name, qty: line.qty })));
        if (kotId !== ticketId) {
          setKotId(ticketId);
          if (mode === 'Dine-In' && bookedTable) {
            setTableKotId(bookedTable, ticketId);
          } else {
            setTakeawayKotId(ticketId);
          }
        }
      } else if (fresh.length > 0) {
        const id = addKotTicket({
          type: mode === 'Dine-In' ? 'Dine-In' : 'Takeaway',
          place: mode === 'Dine-In' ? bookedTable : 'Takeaway',
          items: fresh.map(line => ({ id: line.id, name: line.name, qty: line.qty })),
        });
        setKotId(id);
        if (mode === 'Dine-In' && bookedTable) {
          setTableKotId(bookedTable, id);
        } else {
          setTakeawayKotId(id);
        }
      }
    }
    recordBill({
      id: orderId,
      type: mode,
      table: where,
      customer: customer.trim(),
      kot: kotId,
      payment: kind === 'paid' ? pay : '',
      total,
      status: kind === 'paid' ? 'Completed' : 'Open',
      items: lines.map(line => ({ name: line.name, qty: line.qty, price: line.price })),
    });
    if (kind === 'paid' && moduleControlValue('Loyalty', 'enabled') !== false && loyaltyPhone(phone)) {
      addLoyaltyVisit(phone, customer.trim());
    }
    if (kind === 'paid' && (pay === 'Cash' || pay === 'Card' || pay === 'UPI')) {
      recordPayment({
        id: orderId,
        customer: customer.trim(),
        phone,
        table: where,
        mode: pay,
        amount: total,
        items: lines.map(line => ({ name: line.name, qty: line.qty, price: line.price })),
        subtotal,
        discount: discountValue,
        gst,
      });
    }
    if (kind === 'paid') {
      const orderLines = lines
        .map(line => ({ inventory_id: Number(String(line.id).split('#')[0]), quantity: line.qty }))
        .filter(line => line.inventory_id > 0 && line.quantity > 0);
      if (orderLines.length > 0) {
        void consumeSale(store.schemaName, store.storeId, orderId, orderLines, allowNegative);
        const actor = readLogin()?.email || '';
        saleAdjustmentNotes(store.schemaName, store.storeId, orderLines).forEach(note => {
          noteAdjustment(store.schemaName, store.storeId, {
            ...note,
            client_id: `sale-${orderId}-${note.target_kind}-${note.target_id}`,
            adjust_type: 'Sale',
            actor,
          });
        });
      }
    }
    setNotice(`${label} · ${where} · ${money(total)}`);
    return true;
  }

  function cancelOrder() {
    if (kotId) {
      removeKotTicket(kotId);
    }
    if (mode === 'Dine-In' && bookedTable) {
      clearTable(bookedTable);
      return;
    }
    clearTakeawayDraft();
  }

  return {
    categories: catalogCategories,
    category: activeCategory,
    setCategory,
    query,
    setQuery,
    layout,
    setLayout,
    inStockOnly,
    setInStockOnly,
    products,
    mode,
    setMode,
    bookedTable,
    setBookedTable,
    lines,
    addItem,
    changeQty,
    clear: () => {
      setLines(current => current.flatMap(line => {
        const done = doneCount(line.id);
        return done > 0 ? [{ ...line, qty: done }] : [];
      }));
      setNotice('');
    },
    doneCount,
    kotLabel: (id: string) => {
      const units = unitsForProduct(kotUnits, id);
      if (units.length === 0) {
        return '';
      }
      const counts = new Map<string, number>();
      units.forEach(unit => {
        const label = unit.status === 'Completed' ? 'Served' : unit.status === 'New' ? 'KOT sent' : unit.status;
        counts.set(label, (counts.get(label) || 0) + 1);
      });
      return Array.from(counts, ([label, count]) => (count > 1 ? `${count} ${label}` : label)).join(' · ');
    },
    pay,
    setPay,
    phone,
    setPhone: (value: string) => setPhone(value.replace(/\D/g, '').slice(0, 10)),
    customer,
    setCustomer,
    note,
    setNote,
    discountMode,
    setDiscountMode,
    discountDraft,
    setDiscountDraft,
    applyDiscount,
    appliedMode,
    appliedRaw,
    subtotal,
    discountValue,
    gst,
    total,
    notice,
    canForceStock,
    kotLocked: activeKotId !== '' && newLines.length === 0,
    finish,
    cancelOrder,
  };
}

function money(value: number) {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
