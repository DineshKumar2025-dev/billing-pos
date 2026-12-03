import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BillingView } from '../../pages/billing/view/BillingView';
import { DashboardView } from '../../pages/dashboard/view/DashboardView';
import { DayClosingView } from '../../pages/dayClosing/view/DayClosingView';
import { ExpensesView } from '../../pages/expenses/view/ExpensesView';
import { InventoryView } from '../../pages/inventory/view/InventoryView';
import { setKotStore } from '../../pages/kitchen/model/KitchenModel';
import { KitchenView } from '../../pages/kitchen/view/KitchenView';
import { LoyaltyView } from '../../pages/loyalty/view/LoyaltyView';
import { OrdersView } from '../../pages/orders/view/OrdersView';
import { PaymentsView } from '../../pages/payments/view/PaymentsView';
import { PurchasesView } from '../../pages/purchases/view/PurchasesView';
import { RefundsView } from '../../pages/refunds/view/RefundsView';
import { ReportsView } from '../../pages/reports/view/ReportsView';
import { SettingsView } from '../../pages/settings/view/SettingsView';
import { ShiftsView } from '../../pages/shifts/view/ShiftsView';
import { EmployeesView } from '../../pages/employees/view/EmployeesView';
import { StaffView } from '../../pages/staff/view/StaffView';
import { TablesView } from '../../pages/tables/view/TablesView';
import type { LoginResult } from '../../pages/login/model/LoginModel';
import { ordersSnapshot, restoreOrders } from '../../pages/orders/model/OrdersModel';
import { paymentsSnapshot, restorePayments } from '../../pages/payments/model/PaymentsModel';
import { isStoreAdmin, restoreSettings, settingsSnapshot } from '../../pages/settings/model/SettingsModel';
import { currentTablesRevision, restoreTables, tablesSnapshot } from '../../pages/tables/model/TablesModel';
import { loadRecipes } from '../../pages/inventory/model/MaterialsModel';
import { enableStorePersist, ensureStoreLoaded, saveStoreModule, setStoreContext, syncStoreOnce } from '../../shared/storeData';
import type { ScreenName } from '../../shared/ScreenName';
import { BootstrapFrame, useWindowBootstrap } from '../../shared/bootstrap';
import { AQUA } from '../../shared/theme';
import { useNavigationViewModel, type OrderTarget } from '../viewmodel/NavigationViewModel';
import { PosTopBar } from './PosTopBar';
import { SideBar } from './SideBar';

type WorkspaceViewProps = {
  onSignOut: () => void;
  session: LoginResult;
};

export function WorkspaceView({ onSignOut, session }: WorkspaceViewProps) {
  setKotStore(session.schema_name, session.store_id || 0);
  setStoreContext(session.schema_name, session.store_id || 0);
  const navigation = useNavigationViewModel();
  const layout = useWindowBootstrap();

  useEffect(() => {
    setKotStore(session.schema_name, session.store_id || 0);
  }, [session.schema_name, session.store_id]);

  useEffect(() => {
    let alive = true;
    const tablesAtLoad = currentTablesRevision();
    ensureStoreLoaded().then(data => {
      if (!alive) {
        return;
      }
      const saved = data as {
        settings?: Parameters<typeof restoreSettings>[0];
        tables?: Parameters<typeof restoreTables>[0];
        orders?: Parameters<typeof restoreOrders>[0];
        payments?: Parameters<typeof restorePayments>[0];
      };
      if (saved.settings) {
        restoreSettings(saved.settings);
      }
      if (saved.tables && currentTablesRevision() === tablesAtLoad) {
        restoreTables(saved.tables);
      }
      if (saved.orders) {
        restoreOrders(saved.orders);
      }
      if (saved.payments) {
        restorePayments(saved.payments);
      }
      enableStorePersist();
      if (!saved.tables) {
        saveStoreModule('tables', tablesSnapshot());
      }
      if (!saved.settings) {
        saveStoreModule('settings', settingsSnapshot());
      }
      if (!saved.orders) {
        saveStoreModule('orders', ordersSnapshot());
      }
      if (!saved.payments) {
        saveStoreModule('payments', paymentsSnapshot());
      }
    });
    return () => {
      alive = false;
    };
  }, [session.schema_name, session.store_id]);

  useEffect(() => {
    if (!layout.desktop) {
      navigation.closeDrawer();
    }
  }, [layout.desktop]);

  useEffect(() => {
    void syncStoreOnce(session.schema_name, session.store_id || 0);
    void loadRecipes(session.schema_name, session.store_id || 0);
  }, [navigation.screen, session.schema_name, session.store_id]);

  const sidebar = (
    <SideBar
      open
      active={navigation.screen}
      onClose={navigation.closeDrawer}
      onOpen={navigation.openScreen}
      onSignOut={onSignOut}
      session={session}
    />
  );

  return (
    <View style={styles.workspace}>
      {layout.desktop && navigation.drawerOpen ? sidebar : null}
      <View style={styles.main}>
        <PosTopBar
          active={navigation.screen}
          onMenu={navigation.toggleDrawer}
          onOpen={navigation.openScreen}
          onNewOrder={navigation.openTakeaway}
          session={session}
        />
        <BootstrapFrame>
          <View style={styles.content}>
            {renderScreen(
              navigation.screen,
              navigation.openScreen,
              navigation.openTableOrder,
              navigation.order,
              session.schema_name,
              session.store_id || 0,
              session.role,
            )}
          </View>
        </BootstrapFrame>
      </View>
      {!layout.desktop && navigation.drawerOpen ? (
        <View style={styles.overlay}>
          {sidebar}
          <Pressable accessibilityRole="button" onPress={navigation.closeDrawer} style={styles.scrim} />
        </View>
      ) : null}
    </View>
  );
}

function renderScreen(
  screen: ScreenName,
  openScreen: (name: ScreenName) => void,
  openTableOrder: (tableId: string) => void,
  order: OrderTarget,
  schemaName: string,
  storeId: number,
  role: string,
) {
  switch (screen) {
    case 'Dashboard':
      return <DashboardView onOpen={openScreen} />;
    case 'Billing':
      return (
        <BillingView
          orderKind={order.kind}
          tableId={order.kind === 'table' ? order.tableId : ''}
          onBack={() => openScreen('Tables')}
        />
      );
    case 'Orders':
      return <OrdersView />;
    case 'Tables':
      return <TablesView onOpenBilling={openTableOrder} />;
    case 'Kitchen':
      return <KitchenView />;
    case 'Payments':
      return <PaymentsView />;
    case 'Inventory':
      return <InventoryView schemaName={schemaName} storeId={storeId} />;
    case 'Purchases':
      return <PurchasesView />;
    case 'Expenses':
      return <ExpensesView />;
    case 'Reports':
      return <ReportsView />;
    case 'Shifts':
      return <ShiftsView />;
    case 'DayClosing':
      return <DayClosingView />;
    case 'Staff':
      return <StaffView />;
    case 'Employees':
      return <EmployeesView schemaName={schemaName} storeId={storeId} role={role} />;
    case 'Loyalty':
      return <LoyaltyView />;
    case 'Refunds':
      return <RefundsView />;
    case 'Settings':
      return isStoreAdmin(role) ? <SettingsView role={role} /> : <DashboardView onOpen={openScreen} />;
    default:
      return <DashboardView onOpen={openScreen} />;
  }
}

const styles = StyleSheet.create({
  workspace: { backgroundColor: AQUA.page, flex: 1, flexDirection: 'row' },
  main: { flex: 1, overflow: 'visible', zIndex: 1 },
  content: { flex: 1, zIndex: 0 },
  overlay: { bottom: 0, flexDirection: 'row', left: 0, position: 'absolute', right: 0, top: 0, zIndex: 30 },
  scrim: { backgroundColor: 'rgba(17,17,17,0.35)', flex: 1 },
});
