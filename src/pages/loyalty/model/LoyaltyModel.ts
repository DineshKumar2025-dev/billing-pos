import { useEffect } from 'react';
import { saveAppRecords, useAppRecords } from '../../../shared/storeData';

export type LoyaltyCustomer = {
  phone: string;
  name: string;
  visits: number;
};

let customers: LoyaltyCustomer[] = [];
const listeners = new Set<() => void>();

function publish(next: LoyaltyCustomer[]) {
  customers = next.map(row => ({ ...row }));
  listeners.forEach(listener => listener());
}

export function loyaltyPhone(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 10);
  return digits.length === 10 ? digits : '';
}

export function loyaltyVisits(phone: string) {
  const key = loyaltyPhone(phone);
  if (!key) {
    return 0;
  }
  return customers.find(row => row.phone === key)?.visits || 0;
}

/** This bill is the next visit. The customer is eligible on each loyalty-count visit. */
export function loyaltyEligible(phone: string, goal: number) {
  const key = loyaltyPhone(phone);
  const count = Math.max(1, goal || 1);
  if (!key) {
    return false;
  }
  return (loyaltyVisits(key) + 1) % count === 0;
}

export function useLoyaltyCustomers() {
  const [rows] = useAppRecords<LoyaltyCustomer>('loyalty-customers');
  useEffect(() => {
    publish(rows);
  }, [rows]);
  return rows;
}

export function addLoyaltyVisit(phone: string, name: string) {
  const key = loyaltyPhone(phone);
  if (!key) {
    return 0;
  }
  const next = customers.map(row => ({ ...row }));
  const found = next.find(row => row.phone === key);
  if (found) {
    found.visits += 1;
    if (name.trim()) {
      found.name = name.trim();
    }
  } else {
    next.push({ phone: key, name: name.trim(), visits: 1 });
  }
  publish(next);
  saveAppRecords('loyalty-customers', next);
  return next.find(row => row.phone === key)?.visits || 0;
}
