import { useState } from 'react';
import { BaseViewModel } from '../../core/viewmodels/BaseViewModel';
import type { ScreenName } from '../../shared/ScreenName';

export class NavigationScreenModel extends BaseViewModel {}

export type OrderTarget =
  | { kind: 'takeaway' }
  | { kind: 'table'; tableId: string };

/** Tracks the open screen and the sidebar. UI flow only. */
export function useNavigationViewModel() {
  const [screen, setScreen] = useState<ScreenName>('Dashboard');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [order, setOrder] = useState<OrderTarget>({ kind: 'takeaway' });

  function toggleDrawer() {
    setDrawerOpen(open => !open);
  }

  function closeDrawer() {
    setDrawerOpen(false);
  }

  function openScreen(name: ScreenName) {
    setDrawerOpen(false);
    setScreen(name);
  }

  function openTakeaway() {
    setOrder({ kind: 'takeaway' });
    openScreen('Billing');
  }

  function openTableOrder(tableId: string) {
    setOrder({ kind: 'table', tableId });
    openScreen('Billing');
  }

  return {
    screen,
    drawerOpen,
    order,
    toggleDrawer,
    closeDrawer,
    openScreen,
    openTakeaway,
    openTableOrder,
  };
}
