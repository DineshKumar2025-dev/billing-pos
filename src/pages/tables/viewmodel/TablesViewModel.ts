import { useEffect, useMemo, useState } from 'react';
import { BaseViewModel } from '../../../core/viewmodels/BaseViewModel';
import { moduleControlValue, useFloorPlan, useModuleControls } from '../../settings/model/SettingsModel';
import { addBookingTable, addTableBooking, cancelTableBooking, mergeBookedTables, moveTableBooking, replaceBookedTable, useTableBookings, useTableSeats } from '../model/TablesModel';

export const bookingTimes = ['6:00 PM', '6:30 PM', '7:00 PM', '7:30 PM', '8:00 PM', '8:30 PM', '9:00 PM'];

function formatBookingDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function isBookingToday(iso: string) {
  return iso === formatBookingDate(new Date());
}

export function bookingDateLabel(iso: string) {
  const today = formatBookingDate(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (iso === today) {
    return 'Today';
  }
  if (iso === formatBookingDate(tomorrow)) {
    return 'Tomorrow';
  }
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function slotMinutes(slot: string) {
  const match = slot.match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!match) {
    return 0;
  }
  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === 'PM') {
    hour += 12;
  }
  return hour * 60 + Number(match[2]);
}

export function bookingInstant(date: string, time: string) {
  const [year, month, day] = date.split('-').map(Number);
  const minutes = slotMinutes(time);
  return new Date(year, (month || 1) - 1, day || 1, Math.floor(minutes / 60), minutes % 60, 0, 0).getTime();
}

export function openBookingTimes(date: string) {
  if (date !== formatBookingDate(new Date())) {
    return bookingTimes;
  }
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  return bookingTimes.filter(slot => slotMinutes(slot) > now);
}

export class TablesScreenModel extends BaseViewModel {}

export function useTablesViewModel() {
  const seats = useTableSeats();
  const allBookings = useTableBookings();
  const plan = useFloorPlan();
  const floors = plan.map((_, index) => `L${index + 1}`);
  const [notice, setNotice] = useState('');
  const [floor, setFloor] = useState('L1');
  const [bookingOpen, setBookingOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [guests, setGuests] = useState('2');
  const [time, setTime] = useState('');
  const [date, setDate] = useState(formatBookingDate(new Date()));
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  useModuleControls();
  const dayCount = Math.min(60, Math.max(1, Number(moduleControlValue('Tables', 'bookingDays')) || 7));
  const dates = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return Array.from({ length: dayCount }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      return formatBookingDate(day);
    });
  }, [dayCount]);
  const activeDate = dates.includes(date) ? date : dates[0];
  const times = useMemo(() => openBookingTimes(activeDate), [activeDate]);
  const activeTime = times.includes(time) ? time : times[0] || '';
  const activeFloor = floors.includes(floor) ? floor : floors[0] || 'L1';
  const tables = seats.filter(seat => seat.id.startsWith(`${activeFloor}-`));
  const takenIds = useMemo(() => {
    const ids = new Set<string>();
    allBookings.forEach(booking => {
      if (booking.date !== activeDate || booking.time !== activeTime) {
        return;
      }
      ids.add(booking.tableId);
      (booking.extraTableIds ?? []).forEach(id => ids.add(id));
    });
    return ids;
  }, [activeDate, activeTime, allBookings]);
  const availableTables = tables.filter(table => !takenIds.has(table.id));
  const chosenIds = pickedIds.filter(id => availableTables.some(table => table.id === id));
  const chosenSeats = chosenIds.reduce((sum, id) => sum + (tables.find(table => table.id === id)?.pax ?? 0), 0);
  const guestCount = Math.max(1, Number(guests) || 1);
  const bookings = allBookings.filter(item => item.floor === activeFloor && item.date === activeDate);
  useEffect(() => {
    if (time !== activeTime) {
      setTime(activeTime);
    }
  }, [activeTime, time]);
  const summary = useMemo(() => {
    const occupied = tables.filter(table => table.phase !== 'empty').length;
    const vacant = tables.length - occupied;
    const kots = tables.filter(table => table.phase === 'kot').length;
    return {
      total: tables.length,
      occupied,
      vacant,
      percent: tables.length ? Math.round((occupied / tables.length) * 100) : 0,
      kots,
    };
  }, [tables]);
  const merged = tables.some(table => table.orderId && tables.filter(item => item.orderId === table.orderId).length > 1);

  return {
    floors,
    floor: activeFloor,
    setFloor,
    tables,
    bookings,
    bookingOn: (tableId: string) => {
      const matches = allBookings.filter(item => item.tableId === tableId || (item.extraTableIds ?? []).includes(tableId));
      return matches.sort((left, right) => bookingInstant(left.date, left.time) - bookingInstant(right.date, right.time))[0];
    },
    bookingOpen,
    openBooking: () => {
      setPickedIds([]);
      setNotice('');
      setBookingOpen(true);
    },
    closeBooking: () => setBookingOpen(false),
    name,
    setName,
    phone,
    setPhone,
    guests,
    setGuests,
    time: activeTime,
    setTime,
    times,
    dates,
    date: activeDate,
    setDate,
    tableId: chosenIds[0] ?? '',
    pickedIds: chosenIds,
    toggleTable: (id: string) => {
      setPickedIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    },
    swapPicked: (fromId: string, toId: string) => {
      setPickedIds(current => [...current.filter(id => id !== fromId && id !== toId), toId]);
    },
    unavailablePicked: tables.filter(table => chosenIds.includes(table.id) && table.phase !== 'empty'),
    openTables: tables.filter(table => table.phase === 'empty' && !chosenIds.includes(table.id)),
    availableTables,
    chosenSeats,
    seatsShort: Math.max(0, guestCount - chosenSeats),
    note,
    setNote,
    saveBooking: () => {
      if (!activeTime) {
        setNotice('No times left for this day.');
        return;
      }
      if (chosenIds.length === 0) {
        setNotice(`Choose ${activeFloor} tables for this booking.`);
        return;
      }
      if (tables.some(table => chosenIds.includes(table.id) && table.phase !== 'empty')) {
        setNotice('This table is not available right now. Select another table.');
        return;
      }
      const message = addTableBooking({
        tableId: chosenIds[0],
        extraTableIds: chosenIds.slice(1),
        floor: activeFloor,
        date: activeDate,
        name,
        phone,
        guests: guestCount,
        time: activeTime,
        note,
      });
      setNotice(message || `Booked ${chosenIds.join(', ')} for ${name.trim()} on ${bookingDateLabel(activeDate)} at ${activeTime}.`);
      if (!message) {
        setName('');
        setPhone('');
        setNote('');
        setPickedIds([]);
        setBookingOpen(false);
      }
    },
    cancelBooking: cancelTableBooking,
    transferBooking: (id: string, nextTableId: string) => {
      const message = moveTableBooking(id, nextTableId);
      setNotice(message || `Moved the booking to ${nextTableId}.`);
    },
    addTable: (id: string, nextTableId: string) => {
      const message = addBookingTable(id, nextTableId);
      setNotice(message || `Added ${nextTableId} to the booking.`);
    },
    freeTablesFor: (id: string, onlyEmpty = true) => {
      const booking = allBookings.find(item => item.id === id);
      if (!booking) {
        return [];
      }
      const held = new Set([booking.tableId, ...(booking.extraTableIds ?? [])]);
      allBookings.forEach(item => {
        if (item.id === id || item.date !== booking.date || item.time !== booking.time) {
          return;
        }
        held.add(item.tableId);
        (item.extraTableIds ?? []).forEach(table => held.add(table));
      });
      return seats.filter(table =>
        table.id.startsWith(`${booking.floor}-`)
        && !held.has(table.id)
        && (!onlyEmpty || table.phase === 'empty'),
      );
    },
    blockedTables: (id: string) => {
      const booking = allBookings.find(item => item.id === id);
      if (!booking) {
        return [];
      }
      const ids = [booking.tableId, ...(booking.extraTableIds ?? [])];
      const orderId = seats.find(seat => seat.id === booking.tableId)?.orderId ?? '';
      return seats.filter(seat => {
        if (!ids.includes(seat.id)) {
          return false;
        }
        if (seat.phase === 'empty') {
          return false;
        }
        return !(orderId && seat.orderId === orderId && seat.phase !== 'done');
      });
    },
    replaceTable: (id: string, fromId: string, toId: string) => {
      const message = replaceBookedTable(id, fromId, toId);
      setNotice(message || `${fromId} was not available. ${toId} is on this booking.`);
    },
    needsAnotherTable: (id: string) => {
      const booking = allBookings.find(item => item.id === id);
      if (!booking) {
        return false;
      }
      const held = [booking.tableId, ...(booking.extraTableIds ?? [])];
      const capacity = held.reduce((sum, table) => sum + (seats.find(seat => seat.id === table)?.pax ?? 0), 0);
      return booking.guests > capacity;
    },
    seatBooking: (id: string) => {
      const booking = allBookings.find(item => item.id === id);
      const table = booking ? seats.find(seat => seat.id === booking.tableId) : undefined;
      if (!booking || !table) {
        return '';
      }
      if (booking.date !== formatBookingDate(new Date())) {
        setNotice('Seat a booking on the day it is reserved.');
        return '';
      }
      const ids = [booking.tableId, ...(booking.extraTableIds ?? [])];
      const blocked = seats.filter(seat => ids.includes(seat.id) && seat.phase !== 'empty');
      if (blocked.length > 0) {
        setNotice(`${blocked.map(seat => seat.id).join(', ')} is not available right now. Select another table.`);
        return '';
      }
      mergeBookedTables(ids, booking.name, booking.phone);
      cancelTableBooking(id);
      return ids[0];
    },
    summary,
    merged,
    notice,
    transfer: () => setNotice('Choose a running table, then the empty table to transfer.'),
    merge: () => setNotice('Choose two running tables to merge the bill.'),
  };
}
