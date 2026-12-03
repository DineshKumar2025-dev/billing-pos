import { useSyncExternalStore } from 'react';
import { apiFetch } from '../../../data/net/apiClient';

export type KotStatus = 'New' | 'Preparing' | 'Ready' | 'Serve' | 'Completed';

export type KotItem = { id: string; name: string; qty: number; status: KotStatus; code: string };

export type KotTicket = {
  id: string;
  status: KotStatus;
  type: string;
  place: string;
  items: KotItem[];
  doneAt?: string;
  createdOn: string;
  completedOn?: string;
};

export const kotColumns: KotStatus[] = ['New', 'Preparing', 'Ready', 'Serve', 'Completed'];

const nextStatus: Record<KotStatus, KotStatus | null> = {
  New: 'Preparing',
  Preparing: 'Ready',
  Ready: 'Serve',
  Serve: 'Completed',
  Completed: null,
};

const statusRank: Record<KotStatus, number> = {
  New: 0,
  Preparing: 1,
  Ready: 2,
  Serve: 3,
  Completed: 4,
};

function earliestStatus(items: KotItem[]): KotStatus {
  return items.reduce<KotStatus>((earliest, item) =>
    statusRank[item.status] < statusRank[earliest] ? item.status : earliest,
  'Completed');
}

let sequence = 20;
let tickets: KotTicket[] = [];
const listeners = new Set<() => void>();
let kotSchema = '';
let kotStoreId = 0;

const API = 'http://127.0.0.1:8000';

export function setKotStore(schemaName: string, storeId: number) {
  kotSchema = schemaName || '';
  kotStoreId = storeId || 0;
}

function todayStamp() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function storeQuery() {
  return `schema_name=${encodeURIComponent(kotSchema)}&store_id=${kotStoreId}`;
}

function persist(id: string) {
  const ticket = tickets.find(item => item.id === id);
  if (!ticket || (!kotSchema && !kotStoreId)) {
    return;
  }
  void apiFetch(`${API}/kot?${storeQuery()}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ticket),
  });
}

export async function loadKotTickets() {
  if (!kotSchema && !kotStoreId) {
    return;
  }
  const response = await apiFetch(`${API}/kot?${storeQuery()}`);
  if (!response.ok) {
    throw new Error('Could not load KOT tickets.');
  }
  const rows = (await response.json()) as KotTicket[];
  const local = new Map(tickets.map(ticket => [ticket.id, ticket]));
  const seen = new Set<string>();
  const merged = rows.map(row => {
    const remote = normalizeTicket(row);
    seen.add(remote.id);
    const current = local.get(remote.id);
    if (!current) {
      return remote;
    }
    const remoteItems = new Map(remote.items.map(item => [item.id, item]));
    const items = current.items.map(item => {
      const saved = remoteItems.get(item.id);
      if (saved && statusRank[saved.status] > statusRank[item.status]) {
        return { ...item, status: saved.status, code: saved.code || item.code };
      }
      return item;
    });
    const open = items.filter(item => item.status !== 'Completed');
    return {
      ...remote,
      items,
      status: open.length > 0 ? earliestStatus(open) : 'Completed' as const,
    };
  });
  local.forEach(ticket => {
    if (!seen.has(ticket.id)) {
      merged.unshift(ticket);
    }
  });
  tickets = merged;
  sequence = tickets.reduce((max, ticket) => Math.max(max, Number(ticket.id.replace(/\D/g, '')) || 0), sequence);
  publish();
}

function normalizeTicket(row: KotTicket): KotTicket {
  return {
    id: row.id,
    status: row.status,
    type: row.type || '',
    place: row.place || '',
    items: (row.items || []).map(item => ({
      id: String(item.id),
      name: item.name,
      qty: Number(item.qty) || 0,
      status: item.status || 'New',
      code: item.code || row.id,
    })),
    doneAt: row.doneAt || undefined,
    createdOn: (row.createdOn || todayStamp()).slice(0, 10),
    completedOn: row.completedOn ? row.completedOn.slice(0, 10) : undefined,
  };
}

function publish() {
  tickets = tickets.map(ticket => ({ ...ticket, items: ticket.items.map(item => ({ ...item })) }));
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useKotTickets() {
  return useSyncExternalStore(subscribe, () => tickets);
}

export function findKotTicket(id: string) {
  return tickets.find(ticket => ticket.id === id);
}

export function productKey(id: string) {
  return String(id).split('#')[0];
}

/** One kitchen row for every single quantity, so each one keeps its own status. */
export function splitKotUnits(items: KotItem[]) {
  const units: KotItem[] = [];
  items.forEach(item => {
    const count = Math.max(1, Math.round(Number(item.qty) || 1));
    const key = productKey(item.id);
    for (let index = 0; index < count; index += 1) {
      units.push({
        ...item,
        id: count === 1 ? String(item.id) : `${key}#${item.id}-${index}`,
        qty: 1,
      });
    }
  });
  return units;
}

export function unitsForProduct(items: KotItem[], productId: string) {
  const key = productKey(productId);
  return items.filter(item => productKey(item.id) === key);
}

function unitRows(items: { id: string; name: string; qty: number }[], status: KotStatus, code: string) {
  const units: KotItem[] = [];
  items.forEach(item => {
    const count = Math.max(1, Math.round(Number(item.qty) || 1));
    const key = productKey(item.id);
    for (let index = 0; index < count; index += 1) {
      units.push({
        id: `${key}#${Date.now()}-${units.length}-${index}`,
        name: item.name,
        qty: 1,
        status,
        code,
      });
    }
  });
  return units;
}

export function addKotTicket(input: { type: string; place: string; items: { id: string; name: string; qty: number }[] }) {
  sequence += 1;
  const id = `KOT-${sequence}`;
  const items = unitRows(input.items, 'New', id);
  tickets = [
    {
      id,
      status: earliestStatus(items),
      type: input.type,
      place: input.place,
      items,
      createdOn: todayStamp(),
    },
    ...tickets,
  ];
  publish();
  persist(id);
  return id;
}

export function syncKotItems(ticketId: string, items: { id: string; name: string; qty: number }[]) {
  tickets = tickets.map(ticket => {
    if (ticket.id !== ticketId) {
      return ticket;
    }
    const next = splitKotUnits(ticket.items).flatMap(item => {
      const key = productKey(item.id);
      const wanted = items
        .filter(line => productKey(line.id) === key)
        .reduce((sum, line) => sum + (Number(line.qty) || 0), 0);
      return { item, key, wanted };
    });
    const grouped = new Map<string, { item: KotItem; wanted: number }[]>();
    next.forEach(entry => {
      grouped.set(entry.key, [...(grouped.get(entry.key) || []), entry]);
    });
    const kept: KotItem[] = [];
    grouped.forEach(group => {
      const wanted = group[0]?.wanted ?? 0;
      const completed = group.filter(entry => entry.item.status === 'Completed').map(entry => entry.item);
      const busy = group.filter(entry => entry.item.status !== 'Completed' && entry.item.status !== 'New').map(entry => entry.item);
      const fresh = group.filter(entry => entry.item.status === 'New').map(entry => entry.item);
      const room = Math.max(0, wanted - completed.length);
      kept.push(...completed, ...[...busy, ...fresh].slice(0, room));
    });
    const open = kept.filter(item => item.status !== 'Completed');
    return {
      ...ticket,
      items: kept,
      status: open.length > 0 ? earliestStatus(open) : 'Completed',
    };
  });
  publish();
  persist(ticketId);
}

/** Adds only items that are not already on this KOT. */
export function appendKotItems(ticketId: string, items: { id: string; name: string; qty: number }[]) {
  tickets = tickets.map(ticket => {
    if (ticket.id !== ticketId) {
      return ticket;
    }
    const next = splitKotUnits(ticket.items);
    unitRows(items, 'New', ticket.id).forEach(incoming => {
      if (next.some(item => item.id === incoming.id)) {
        return;
      }
      next.push(incoming);
    });
    const open = next.filter(item => item.status !== 'Completed');
    return {
      ...ticket,
      items: next,
      status: open.length > 0 ? earliestStatus(open) : 'Completed',
      doneAt: open.length > 0 ? undefined : ticket.doneAt,
      completedOn: open.length > 0 ? undefined : ticket.completedOn,
    };
  });
  publish();
  persist(ticketId);
}

export function removeKotTicket(id: string) {
  tickets = tickets.filter(ticket => ticket.id !== id);
  publish();
  if (kotSchema || kotStoreId) {
    void apiFetch(`${API}/kot/${encodeURIComponent(id)}?${storeQuery()}`, { method: 'DELETE' });
  }
}

const codeLetter: Record<KotStatus, string> = {
  New: 'N',
  Preparing: 'P',
  Ready: 'R',
  Serve: 'S',
  Completed: 'C',
};

function nextItemCode(ticket: KotTicket, status: KotStatus) {
  const prefix = `${ticket.id}-${codeLetter[status]}`;
  const used = ticket.items.filter(item => item.code.startsWith(prefix)).length;
  return `${prefix}${used + 1}`;
}

/** Moves one item into the next stage and gives that item its own code. */
export function advanceKotItem(ticketId: string, itemId: string) {
  tickets = tickets.map(ticket => {
    if (ticket.id !== ticketId) {
      return ticket;
    }
    const current = ticket.items.find(item => item.id === itemId);
    const status = current ? nextStatus[current.status] : null;
    if (!current || !status || status === 'Completed') {
      return ticket;
    }
    const code = nextItemCode(ticket, status);
    const items = ticket.items.map(item => (item.id === itemId ? { ...item, status, code } : item));
    return { ...ticket, items, status: earliestStatus(items), doneAt: undefined };
  });
  publish();
  persist(ticketId);
}

/** Closes the whole KOT after every item has been served. */
export function completeKot(ticketId: string) {
  tickets = tickets.map(ticket => {
    if (ticket.id !== ticketId) {
      return ticket;
    }
    const pending = ticket.items.filter(item => item.status !== 'Completed');
    if (pending.length === 0 || pending.some(item => item.status !== 'Serve')) {
      return ticket;
    }
    const items = ticket.items.map(item => (
      item.status === 'Serve' ? { ...item, status: 'Completed' as const } : item
    ));
    const open = items.filter(item => item.status !== 'Completed');
    return {
      ...ticket,
      items,
      status: open.length > 0 ? earliestStatus(open) : 'Completed' as const,
      doneAt: open.length > 0 ? ticket.doneAt : new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
      completedOn: open.length > 0 ? ticket.completedOn : todayStamp(),
    };
  });
  publish();
  persist(ticketId);
}
