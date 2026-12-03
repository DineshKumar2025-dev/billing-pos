import { useEffect, useMemo, useState } from 'react';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import { advanceKotItem, completeKot, kotColumns, loadKotTickets, useKotTickets, type KotStatus, type KotTicket } from '../model/KitchenModel';

function isoDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function kotDateLabel(iso: string) {
  const today = isoDate(new Date());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (iso === today) {
    return 'Today';
  }
  if (iso === isoDate(yesterday)) {
    return 'Yesterday';
  }
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export class KitchenScreenModel extends BaseViewModel {
  load() {
    return this.executeApi(() => loadKotTickets(), { key: 'kot', kind: 'load', dedupeKey: 'kot' });
  }
}

export function useKitchenViewModel() {
  const screenModel = useMemo(() => new KitchenScreenModel(), []);
  const allTickets = useKotTickets();
  const [layout, setLayout] = useState<'board' | 'table'>('board');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<KotStatus | 'All'>('All');
  const [kind, setKind] = useState('All');
  const [date, setDate] = useState(isoDate(new Date()));
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    screenModel.load().then(result => {
      if (alive && !result.ok) {
        setNotice(result.error.userMessage);
      }
    });
    return () => {
      alive = false;
      screenModel.dispose();
    };
  }, [screenModel]);

  const dates = useMemo(() => {
    const start = new Date();
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() - index);
      return isoDate(day);
    });
  }, []);
  const activeDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : dates[0];
  const needle = query.trim().toLowerCase();
  const kinds = useMemo(
    () => ['All', ...Array.from(new Set(allTickets.map(ticket => ticket.type).filter(Boolean)))],
    [allTickets],
  );
  const activeKind = kinds.includes(kind) ? kind : 'All';
  const completedOnDate = allTickets.filter(ticket => ticket.completedOn === activeDate).length;
  const orderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    allTickets.forEach(ticket => {
      [ticket.createdOn, ticket.completedOn].filter(Boolean).forEach(day => {
        counts[day as string] = (counts[day as string] || 0) + 1;
      });
    });
    return counts;
  }, [allTickets]);
  const dated = allTickets.filter(ticket => ticket.createdOn === activeDate || ticket.completedOn === activeDate);

  const tickets = useMemo(() => {
    return dated.filter(ticket => {
      if (activeKind !== 'All' && ticket.type !== activeKind) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return matchesTicket(ticket, needle) || ticket.items.some(item => matchesItem(item, needle));
    });
  }, [activeKind, dated, needle]);

  const columns = kotColumns.map(column => ({
    status: column,
    cards: tickets.flatMap(ticket => cardsInColumn(ticket, column, needle)),
  }));
  const visibleColumns = status === 'All' ? columns : columns.filter(column => column.status === status);

  return {
    layout,
    setLayout,
    query,
    setQuery,
    status,
    setStatus,
    kind: activeKind,
    setKind,
    kinds,
    date: activeDate,
    setDate,
    dates,
    orderCounts,
    completedOnDate,
    notice,
    columns,
    visibleColumns,
    total: tickets.length,
    advanceItem: advanceKotItem,
    complete: completeKot,
  };
}

function matchesTicket(ticket: KotTicket, needle: string) {
  return ticket.id.toLowerCase().includes(needle)
    || ticket.place.toLowerCase().includes(needle)
    || ticket.type.toLowerCase().includes(needle);
}

function matchesItem(item: KotTicket['items'][number], needle: string) {
  return item.name.toLowerCase().includes(needle) || item.code.toLowerCase().includes(needle);
}

function cardsInColumn(ticket: KotTicket, status: KotStatus, needle: string) {
  const ticketMatch = !needle || matchesTicket(ticket, needle);
  const items = ticket.items.filter(item => item.status === status && (ticketMatch || matchesItem(item, needle)));
  if (items.length === 0) {
    return [];
  }
  const open = ticket.items.filter(item => item.status !== 'Completed');
  const allServed = open.length > 0 && open.every(item => item.status === 'Serve');
  if (status === 'Serve' && allServed) {
    return [{ key: `${ticket.id}-serve`, code: ticket.id, ticket, items: open, allServed: true }];
  }
  if (status === 'Completed') {
    return [{ key: `${ticket.id}-done`, code: ticket.id, ticket, items, allServed: false }];
  }
  const codes = [...new Set(items.map(item => item.code))];
  return codes.map(code => ({
    key: `${ticket.id}-${code}`,
    code,
    ticket,
    items: items.filter(item => item.code === code),
    allServed: false,
  }));
}
