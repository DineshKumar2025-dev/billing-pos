import { useSyncExternalStore } from 'react';
import { saveStoreModule, storePersistEnabled } from '../../../shared/storeData';

export type TablePhase = 'empty' | 'saved' | 'kot' | 'done';

export type StoredLine = {
  id: string;
  name: string;
  price: number;
  qty: number;
};

export type TableSeat = {
  id: string;
  pax: number;
  phase: TablePhase;
  amount: number;
  lines: StoredLine[];
  customer: string;
  phone: string;
  pay: string;
  discountMode: 'amount' | 'percent';
  discountDraft: string;
  appliedRaw: number;
  appliedMode: 'amount' | 'percent';
  kotId: string;
  orderId: string;
};

export type BillDraft = {
  lines: StoredLine[];
  customer: string;
  phone: string;
  pay: string;
  discountMode: 'amount' | 'percent';
  discountDraft: string;
  appliedRaw: number;
  appliedMode: 'amount' | 'percent';
  amount: number;
};

const emptyDraft = {
  customer: '',
  phone: '',
  pay: 'Not Paid',
  discountMode: 'amount' as const,
  discountDraft: '0',
  appliedRaw: 0,
  appliedMode: 'amount' as const,
  kotId: '',
  orderId: '',
};

const pax = [4, 2, 6, 4, 4, 2, 6, 8, 4, 2, 4, 6];

let seats: TableSeat[] = pax.map((count, index) => ({
  id: `T${index + 1}`,
  pax: count,
  phase: 'empty',
  amount: 0,
  lines: [],
  ...emptyDraft,
}));

let takeaway: BillDraft | null = null;
let takeawayKotId = '';

export type TableBooking = {
  id: string;
  tableId: string;
  extraTableIds: string[];
  floor: string;
  date: string;
  name: string;
  phone: string;
  guests: number;
  time: string;
  note: string;
};

let bookings: TableBooking[] = [];
let bookingSequence = 1;
let orderSequence = 1001;

function nextOrderId() {
  const id = `ORD-${orderSequence}`;
  orderSequence += 1;
  return id;
}

function sameOrderIds(id: string) {
  const orderId = seats.find(seat => seat.id === id)?.orderId;
  if (!orderId) {
    return [id];
  }
  const ids = seats.filter(seat => seat.orderId === orderId).map(seat => seat.id);
  return ids.length > 0 ? ids : [id];
}

const listeners = new Set<() => void>();
let tablesRevision = 0;
let ignorePressUntil = 0;

export function currentTablesRevision() {
  return tablesRevision;
}

export function tablePressIgnored() {
  return Date.now() < ignorePressUntil;
}

function publish() {
  tablesRevision += 1;
  seats = seats.map(seat => ({ ...seat, lines: seat.lines.map(line => ({ ...line })) }));
  listeners.forEach(listener => listener());
  persistTables();
}

function persistTables() {
  if (!storePersistEnabled()) {
    return;
  }
  saveStoreModule('tables', tablesSnapshot());
}

export function tablesSnapshot() {
  return {
    seats,
    bookings,
    takeaway,
    takeawayKotId,
    bookingSequence,
    orderSequence,
  };
}

export function restoreTables(payload: {
  seats?: TableSeat[];
  bookings?: TableBooking[];
  takeaway?: BillDraft | null;
  takeawayKotId?: string;
  bookingSequence?: number;
  orderSequence?: number;
}) {
  if (payload.seats?.length) {
    seats = payload.seats.map(seat => ({ ...seat, lines: (seat.lines || []).map(line => ({ ...line })) }));
  }
  if (payload.bookings) {
    bookings = payload.bookings.map(booking => ({ ...booking, extraTableIds: booking.extraTableIds ?? [] }));
  }
  takeaway = payload.takeaway ?? null;
  takeawayKotId = payload.takeawayKotId || '';
  if (payload.bookingSequence) {
    bookingSequence = payload.bookingSequence;
  }
  if (payload.orderSequence) {
    orderSequence = payload.orderSequence;
  }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTableSeats() {
  return useSyncExternalStore(subscribe, () => seats);
}

export function useTableBookings() {
  return useSyncExternalStore(subscribe, () => bookings);
}

export function getTableSeat(id: string) {
  return seats.find(seat => seat.id === id);
}

function draftHasDetails(draft: BillDraft) {
  return (
    draft.lines.length > 0 ||
    draft.customer.trim() !== '' ||
    draft.phone.trim() !== '' ||
    draft.pay !== 'Not Paid' ||
    Number(draft.discountDraft) > 0 ||
    draft.appliedRaw > 0
  );
}

export function saveTableDraft(id: string, draft: BillDraft) {
  const ids = sameOrderIds(id);
  const current = seats.find(seat => seat.id === id);
  const orderId = current?.orderId || (draft.lines.length > 0 ? nextOrderId() : '');
  seats = seats.map(seat => {
    if (!ids.includes(seat.id)) {
      return seat;
    }
    const phase = seat.phase === 'kot' || seat.phase === 'done'
      ? seat.phase
      : draftHasDetails(draft) ? 'saved' : 'empty';
    return {
      ...seat,
      phase,
      amount: draft.amount,
      lines: draft.lines.map(line => ({ ...line })),
      customer: draft.customer,
      phone: draft.phone,
      pay: draft.pay,
      discountMode: draft.discountMode,
      discountDraft: draft.discountDraft,
      appliedRaw: draft.appliedRaw,
      appliedMode: draft.appliedMode,
      kotId: current?.kotId && ids.includes(seat.id) ? current.kotId : seat.kotId,
      orderId: orderId || seat.orderId,
    };
  });
  publish();
}

export function setTableKotId(id: string, kotId: string) {
  const ids = sameOrderIds(id);
  seats = seats.map(seat => (ids.includes(seat.id) ? { ...seat, kotId, phase: 'kot' } : seat));
  publish();
}

export function updateTableOrder(id: string, phase: Exclude<TablePhase, 'empty'>, amount: number, lines: StoredLine[]) {
  const ids = sameOrderIds(id);
  const orderId = seats.find(seat => seat.id === id)?.orderId || nextOrderId();
  seats = seats.map(seat =>
    ids.includes(seat.id)
      ? { ...seat, phase, amount, orderId, lines: lines.map(line => ({ ...line })) }
      : seat,
  );
  publish();
}

export function clearTable(id: string) {
  ignorePressUntil = Date.now() + 700;
  const ids = sameOrderIds(id);
  seats = seats.map(seat =>
    ids.includes(seat.id) ? { ...seat, phase: 'empty', amount: 0, lines: [], ...emptyDraft } : seat,
  );
  publish();
}

/** One customer, one order, every table in the pre-booking. */
export function mergeBookedTables(ids: string[], customer: string, phone: string) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) {
    return '';
  }
  const orderId = nextOrderId();
  const primary = seats.find(seat => seat.id === unique[0]);
  seats = seats.map(seat => {
    if (!unique.includes(seat.id)) {
      return seat;
    }
    return {
      ...seat,
      orderId,
      phase: 'saved' as const,
      customer,
      phone,
      amount: primary?.amount ?? 0,
      lines: (primary?.lines ?? []).map(line => ({ ...line })),
      pay: primary?.pay ?? 'Not Paid',
      discountMode: primary?.discountMode ?? 'amount',
      discountDraft: primary?.discountDraft ?? '0',
      appliedRaw: primary?.appliedRaw ?? 0,
      appliedMode: primary?.appliedMode ?? 'amount',
    };
  });
  publish();
  return orderId;
}

export function getTakeawayDraft() {
  return takeaway;
}

export function getTakeawayKotId() {
  return takeawayKotId;
}

export function setTakeawayKotId(kotId: string) {
  takeawayKotId = kotId;
  persistTables();
}

export function saveTakeawayDraft(draft: BillDraft | null) {
  takeaway = draft;
  persistTables();
}

export function clearTakeawayDraft() {
  takeaway = null;
  takeawayKotId = '';
  persistTables();
}

/** Rebuilds the floor from each floor's table list. Seat counts stay on the matching table. */
export function applyFloorPlan(plan: number[][]) {
  const next: TableSeat[] = [];
  plan.forEach((tables, floorIndex) => {
    tables.forEach((count, tableIndex) => {
      const id = `L${floorIndex + 1}-T${tableIndex + 1}`;
      const existing = seats.find(seat => seat.id === id);
      const pax = Math.max(1, Math.round(count) || 4);
      next.push(existing ? { ...existing, pax } : {
        id,
        pax,
        phase: 'empty',
        amount: 0,
        lines: [],
        ...emptyDraft,
      });
    });
  });
  seats = next;
  bookings = bookings
    .filter(booking => next.some(seat => seat.id === booking.tableId))
    .map(booking => ({
      ...booking,
      extraTableIds: (booking.extraTableIds ?? []).filter(id => next.some(seat => seat.id === id)),
    }));
  publish();
}

export function addTableBooking(input: Omit<TableBooking, 'id' | 'extraTableIds'> & { extraTableIds?: string[] }) {
  const name = input.name.trim();
  if (!name) {
    return 'Enter the customer name.';
  }
  const chosen = [input.tableId, ...(input.extraTableIds ?? [])].filter(Boolean);
  if (chosen.length === 0 || chosen.some(id => !seats.some(seat => seat.id === id))) {
    return 'Choose an available table.';
  }
  const seatsHeld = chosen.reduce((sum, id) => sum + (seats.find(seat => seat.id === id)?.pax ?? 0), 0);
  if ((input.guests || 1) > seatsHeld) {
    return 'Add another table. These seats do not cover the guests.';
  }
  const clash = bookings.some(booking =>
    booking.date === input.date
    && booking.time === input.time
    && [booking.tableId, ...booking.extraTableIds].some(id => chosen.includes(id)),
  );
  if (clash) {
    return 'One of those tables is already booked at this time.';
  }
  bookingSequence += 1;
  bookings = [
    {
      ...input,
      id: `B${bookingSequence}`,
      tableId: chosen[0],
      extraTableIds: chosen.slice(1),
      name,
      phone: input.phone.trim(),
      guests: Math.max(1, input.guests || 1),
      note: input.note.trim(),
    },
    ...bookings,
  ];
  publish();
  return '';
}

export function moveTableBooking(id: string, nextTableId: string) {
  const booking = bookings.find(item => item.id === id);
  const table = seats.find(seat => seat.id === nextTableId);
  if (!booking || !table) {
    return 'Choose another table.';
  }
  const clash = bookings.some(item =>
    item.id !== id
    && item.date === booking.date
    && item.time === booking.time
    && [item.tableId, ...item.extraTableIds].includes(nextTableId),
  );
  if (clash || booking.extraTableIds.includes(nextTableId)) {
    return 'That table is already booked at this time.';
  }
  bookings = bookings.map(item => item.id === id ? { ...item, tableId: nextTableId, floor: nextTableId.split('-')[0] } : item);
  publish();
  return '';
}

export function addBookingTable(id: string, nextTableId: string) {
  const booking = bookings.find(item => item.id === id);
  const table = seats.find(seat => seat.id === nextTableId);
  if (!booking || !table) {
    return 'Choose another table.';
  }
  if (booking.tableId === nextTableId || booking.extraTableIds.includes(nextTableId)) {
    return '';
  }
  const clash = bookings.some(item =>
    item.id !== id
    && item.date === booking.date
    && item.time === booking.time
    && [item.tableId, ...item.extraTableIds].includes(nextTableId),
  );
  if (clash) {
    return 'That table is already booked at this time.';
  }
  bookings = bookings.map(item => item.id === id ? { ...item, extraTableIds: [...item.extraTableIds, nextTableId] } : item);
  publish();
  return '';
}

/** Swaps a busy booked table for a free one and keeps the party on one order. */
export function replaceBookedTable(bookingId: string, fromId: string, toId: string) {
  const booking = bookings.find(item => item.id === bookingId);
  const target = seats.find(seat => seat.id === toId);
  if (!booking || !target) {
    return 'Choose another table.';
  }
  if (target.phase !== 'empty') {
    return 'That table is not available right now.';
  }
  const currentIds = [booking.tableId, ...(booking.extraTableIds ?? [])];
  if (!currentIds.includes(fromId) || currentIds.includes(toId)) {
    return 'Choose a different table.';
  }
  const nextIds = currentIds.map(id => (id === fromId ? toId : id));
  bookings = bookings.map(item =>
    item.id === bookingId ? { ...item, tableId: nextIds[0], extraTableIds: nextIds.slice(1) } : item,
  );
  publish();
  return '';
}

export function cancelTableBooking(id: string) {
  bookings = bookings.filter(item => item.id !== id);
  publish();
}
